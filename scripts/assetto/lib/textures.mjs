/** Pictures of the mod -> small JPEGs a browser can read */
import sharp from 'sharp';
import { decodeDds } from './dds.mjs';

const MAX_PIXELS = 16384 * 16384;
/** What shows through the holes of a cut-out texture (grilles): the game draws them solid */
const HOLE = [12, 12, 13];

/** Raw pixels, already near the wanted size. Only formats recognised by their first bytes reach the decoder */
async function pixels(buf, side) {
  const head = buf.toString('latin1', 0, 8);
  if (head.startsWith('DDS ')) return decodeDds(buf, side);
  if (!head.startsWith('\x89PNG') && !(buf[0] === 0xff && buf[1] === 0xd8)) throw new Error('nieznany format obrazka');
  const { data, info } = await sharp(buf, { limitInputPixels: MAX_PIXELS })
    .resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true })
    .toColourspace('srgb').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data };
}

export class Textures {
  constructor(files) {
    this.files = files;
    this.cache = new Map();
    this.problems = new Map();
  }

  /**
   * { mean: [r, g, b], flat, jpeg(side) } or null when the picture is missing or unreadable.
   * `under` = colour of the detail texture: it shows where the picture's alpha is low.
   */
  async get(name, side, cutOut, under = null) {
    const key = `${name.toLowerCase()}|${cutOut}|${under ?? ''}`;
    if (!this.cache.has(key)) this.cache.set(key, this.load(key, name, side, cutOut ? HOLE : under));
    return this.cache.get(key);
  }

  /** Reads the alpha at a UV place: (u, v) => 0-1, or null */
  async alpha(name) {
    const file = this.files.get(name.toLowerCase());
    if (!file?.length) return null;
    try {
      const { width, height, data } = await pixels(file, 1024);
      const at = (v, n) => Math.min(n - 1, Math.floor((v - Math.floor(v)) * n));
      return (u, v) => (Number.isFinite(u) && Number.isFinite(v) ? data[(at(v, height) * width + at(u, width)) * 4 + 3] / 255 : 0);
    } catch {
      return null;
    }
  }

  async load(key, name, side, under) {
    const file = this.files.get(name.toLowerCase());
    if (!file?.length) {
      this.problems.set(name, 'nie ma jej w pliku modelu');
      return null;
    }
    let img;
    try {
      img = await pixels(file, side);
    } catch (e) {
      this.problems.set(name, e.message.split('\n')[0]);
      return null;
    }
    const { width, height, data } = img;
    const rgb = Buffer.alloc(width * height * 3);
    const total = [0, 0, 0];
    const square = [0, 0, 0];
    for (let i = 0; i < width * height; i++) {
      // Elsewhere alpha is a gloss mask, not a hole
      const a = under ? data[i * 4 + 3] / 255 : 1;
      for (let k = 0; k < 3; k++) {
        const v = Math.round(data[i * 4 + k] * a + (under?.[k] ?? 0) * (1 - a));
        rgb[i * 3 + k] = v;
        total[k] += v;
        square[k] += v * v;
      }
    }
    const n = width * height;
    const mean = total.map((v) => v / n);
    const flat = square.every((v, k) => Math.sqrt(Math.max(0, v / n - mean[k] ** 2)) < 3);
    const jpegs = new Map();
    const jpeg = (limit) => {
      if (!jpegs.has(limit)) {
        jpegs.set(limit, sharp(rgb, { raw: { width, height, channels: 3 } })
          .resize({ width: limit, height: limit, fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 80, mozjpeg: true }).toBuffer());
      }
      return jpegs.get(limit);
    };
    return { key, mean: mean.map(Math.round), flat, jpeg };
  }
}
