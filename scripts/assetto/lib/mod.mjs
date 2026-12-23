/** Finds and reads the files of a mod folder. Everything in it is untrusted: links are not followed, sizes are capped */
import fs from 'node:fs';
import path from 'node:path';
import { readTurns } from './kn5.mjs';

const MB = 1024 * 1024;
const MAX_KN5 = 1024 * MB;
const MAX_TEXT = 4 * MB;

/** Text from a mod, safe to print: no control characters (terminal escapes) and no endless lines */
export const clean = (s, max = 200) => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').trim().slice(0, max);

/** Plain files and folders of a directory: { files: Map(lowercase name -> path), dirs: Map } */
function list(dir) {
  const out = { files: new Map(), dirs: new Map() };
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isFile()) out.files.set(e.name.toLowerCase(), path.join(dir, e.name));
    else if (e.isDirectory()) out.dirs.set(e.name.toLowerCase(), path.join(dir, e.name));
  }
  return out;
}

function decode(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.toString('utf16le', 2);
  const utf8 = buf.toString('utf8').replace(/^\uFEFF/, '');
  return utf8.includes('\uFFFD') ? buf.toString('latin1') : utf8;
}

export function readText(file) {
  return file && fs.statSync(file).size <= MAX_TEXT ? decode(fs.readFileSync(file)) : null;
}

/** INI -> Map(SECTION -> Map(KEY -> value)); comments start with ; or // */
export function parseIni(text) {
  const out = new Map();
  let section = null;
  for (const raw of (text ?? '').split(/\r?\n/)) {
    const line = raw.replace(/(;|\/\/).*$/, '').trim();
    const head = /^\[([^\]]+)\]/.exec(line);
    if (head) {
      const name = head[1].trim().toUpperCase();
      if (!out.has(name)) out.set(name, new Map());
      section = out.get(name);
      continue;
    }
    const eq = line.indexOf('=');
    if (section && eq > 0) section.set(line.slice(0, eq).trim().toUpperCase(), line.slice(eq + 1).trim());
  }
  return out;
}

/** Curve file: "x|y" per line */
export function parseLut(text) {
  return (text ?? '')
    .split(/\r?\n/)
    .map((l) => l.replace(/(;|\/\/).*$/, '').split('|').map((v) => parseFloat(v)))
    .filter((p) => p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]))
    .map(([x, y]) => [x, y]);
}

/** ui_car.json is often broken: line breaks inside strings, commas before a closing bracket */
function parseLooseJson(text) {
  if (!text) return null;
  for (const t of [text, text.replace(/[\u0000-\u001f]+/g, ' ').replace(/,\s*([}\]])/g, '$1')]) {
    try {
      const v = JSON.parse(t);
      if (v && typeof v === 'object' && !Array.isArray(v)) return v;
    } catch { /* the next, more forgiving attempt */ }
  }
  return null;
}

/** The car's folder: the given one, or the only one below it that holds a car model */
function findCarDir(root) {
  const found = [];
  const walk = (dir, depth) => {
    const { files, dirs } = list(dir);
    if ([...files.keys()].some((f) => f.endsWith('.kn5') && f !== 'collider.kn5')) return void found.push(dir);
    if (depth < 5) for (const d of dirs.values()) walk(d, depth + 1);
  };
  walk(root, 0);
  if (!found.length) throw new Error('W tym folderze nie ma żadnego modelu .kn5 auta.');
  if (found.length > 1) {
    throw new Error(`W folderze jest kilka aut. Podaj jedno z nich:\n${found.slice(0, 30).map((d) => `  ${clean(d, 400)}`).join('\n')}`);
  }
  return found[0];
}

/** Model file: LOD_0 from data/lods.ini, else the biggest .kn5 */
function pickModel(files, lods) {
  const models = [...files].filter(([n]) => n.endsWith('.kn5') && n !== 'collider.kn5').map(([name, file]) => ({ name, file, size: fs.statSync(file).size }));
  const wanted = lods.get('LOD_0')?.get('FILE')?.toLowerCase();
  const fromLods = models.find((m) => m.name === wanted);
  const pick = fromLods ?? models.sort((a, b) => b.size - a.size)[0];
  if (pick.size > MAX_KN5) throw new Error('Model jest większy niż 1 GB, przerywam.');
  return { ...pick, why: fromLods ? 'LOD_0 z data/lods.ini' : 'największy plik .kn5' };
}

const LICENCE_FILE = /^(read.?me|licen[cs]e|licencja|credits?|czytaj|autor|author|info).*\.(txt|md|rtf)$|^(licen[cs]e|readme)$/;

export function openMod(root) {
  const dir = findCarDir(path.resolve(root));
  const top = list(dir);
  const data = top.dirs.has('data') ? list(top.dirs.get('data')).files : new Map();
  const ui = top.dirs.has('ui') ? list(top.dirs.get('ui')).files : new Map();
  // Only names that really are in data/ can be opened, whatever an INI file says
  const text = (name) => readText(data.get(String(name ?? '').toLowerCase()));
  const ini = (name) => parseIni(text(name));
  // Textures that differ between the colour versions of the car: the paint is one of them
  const skins = top.dirs.has('skins') ? [...list(top.dirs.get('skins')).dirs.values()].slice(0, 50) : [];
  const skinTextures = new Set(skins.flatMap((d) => [...list(d).files.keys()]));
  const lightsAnim = top.dirs.has('animations') ? list(top.dirs.get('animations')).files.get('lights.ksanim') : undefined;
  const model = pickModel(top.files, ini('lods.ini'));
  const above = path.resolve(root) === dir ? new Map() : list(path.resolve(root)).files;
  return {
    dir,
    folder: path.basename(dir),
    model,
    skinTextures,
    lightTurns: lightsAnim && fs.statSync(lightsAnim).size <= 16 * MB ? readTurns(fs.readFileSync(lightsAnim)) : new Map(),
    hasData: data.has('car.ini'),
    hasAcd: top.files.has('data.acd'),
    ini,
    lut: (name) => parseLut(text(name)),
    ui: parseLooseJson(readText(ui.get('ui_car.json'))),
    uiBroken: ui.has('ui_car.json'),
    notes: [...above, ...top.files, ...ui]
      .filter(([n]) => LICENCE_FILE.test(n))
      .slice(0, 5)
      .map(([name, file]) => ({ name: clean(name), text: (readText(file) ?? '').split(/\r?\n/).map((l) => clean(l)).filter(Boolean).slice(0, 25) })),
  };
}
