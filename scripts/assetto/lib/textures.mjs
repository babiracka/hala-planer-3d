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

  /** { mean: [r, g, b], flat, jpeg(side) } or null when the picture is missing or unreadable */
  async get(name, side, cutOut) {
    const key = `${name.toLowerCase()}|${cutOut}`;
    if (!this.cache.has(key)) this.cache.set(key, this.load(name, side, cutOut));
    return this.cache.get(key);
  }

  async load(name, side, cutOut) {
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
      const a = cutOut ? data[i * 4 + 3] / 255 : 1;
      for (let k = 0; k < 3; k++) {
        const v = Math.round(data[i * 4 + k] * a + HOLE[k] * (1 - a));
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
    return { key: `${name.toLowerCase()}|${cutOut}`, mean: mean.map(Math.round), flat, jpeg };
  }
}
