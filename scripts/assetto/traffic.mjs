/**
 * Street traffic out of an Assetto Corsa TrafficTool pack: every car in one file for src/traffic/trafficPack.ts.
 *
 *   node scripts/assetto/traffic.mjs <folder with traffic_* cars> public/models/traffic-cars.bin
 *
 * Prints the sizes to copy into MODELS (src/traffic/trafficModels.ts), in the same order.
 * File: u32 header length, JSON header (padded to 4 bytes), then the arrays and pictures it points at.
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { decodeDds } from './lib/dds.mjs';
import { bake, boundsOf, mergeAndWeld, orientation, placeNodes } from './lib/geometry.mjs';
import { readKn5 } from './lib/kn5.mjs';

/** skin: a silver one to paint over; hue: the body's baked colour (degrees) to turn white; gain: brightens grey paint */
const CARS = [
  { id: 'vw_golf_2024' },
  { id: 'smart_fortwo' },
  { id: 'toyota_corolla' },
  { id: 'audi_a6_2021', skin: 'silber', gain: 1.45 },
  { id: 'audi_s4', skin: 'silber', gain: 1.45 },
  { id: 'mercedes_e63', hue: 225 },
  { id: 'tesla_model_y_2021' },
  { id: 'porsche_panamera' },
  { id: 'porsche_targa' },
  { id: 'audi_r8', hue: 45 },
  { id: 'audi_q5_suv', hue: 225 },
  { id: 'toyota_cruiser_j200' },
  { id: 'fiat_ducato', hue: 210 },
  { id: 'truck_medium' },
];
const MAIN = 512;
const SIDE = 256;
/** Nobody sees through the glass: it is drawn solid */
const GLASS = { r: 22, g: 28, b: 34 };
/** Mirrors start above this (m): they do not count into the width others brake for */
const MIRRORS = 0.75;

function hueOf(r, g, b) {
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (!d) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

function whiten({ data }, hue) {
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    const max = Math.max(r, g, b);
    const sat = max ? (max - Math.min(r, g, b)) / max : 0;
    const off = Math.abs(((hueOf(r, g, b) - hue + 540) % 360) - 180);
    const k = Math.min(1, Math.max(0, (sat - 0.3) / 0.3)) * (off < 25 ? 1 : 0);
    for (let c = 0; c < 3; c++) data[i + c] += (max - data[i + c]) * k;
  }
}

const picture = ({ width, height, data }, side) => sharp(Buffer.from(data), { raw: { width, height, channels: 4 } })
  .removeAlpha().resize(side, side, { fit: 'fill' }).png().toBuffer();

const middles = (g) => Array.from({ length: g.idx.length / 3 }, (_, t) => [0, 1, 2].map((c) => (g.pos[g.idx[t * 3] * 3 + c] + g.pos[g.idx[t * 3 + 1] * 3 + c] + g.pos[g.idx[t * 3 + 2] * 3 + c]) / 3));

/** Lamp covers are glass too, and solid ones would hide the lamps */
function uncover(parts) {
  const lamps = parts.filter((p) => p.lamp && p.tile).flatMap((p) => middles(p.g));
  for (const { g } of parts.filter((p) => !p.tile && !p.lamp)) {
    const keep = middles(g).map((m) => !lamps.some((l) => Math.hypot(l[0] - m[0], l[1] - m[1], l[2] - m[2]) < 0.14));
    g.idx = g.idx.filter((_, i) => keep[Math.floor(i / 3)]);
  }
}

async function convert(root, { id, skin, hue, gain = 1 }) {
  const dir = path.join(root, `traffic_${id}`);
  const file = fs.readdirSync(dir).find((f) => /_lod_d(_rad)?\.kn5$/.test(f));
  const kn5 = readKn5(fs.readFileSync(path.join(dir, file)));
  if (skin) for (const f of fs.readdirSync(path.join(dir, 'skins', skin))) kn5.textures.set(f.toLowerCase(), fs.readFileSync(path.join(dir, 'skins', skin, f)));
  placeNodes(kn5.root);
  const { matrix, notes } = orientation(kn5.root, {});
  notes.forEach((n) => console.warn(`${id}: ${n}`));

  const parts = [];
  const walk = (node) => {
    if (node.idx?.length && node.visible && node.active) {
      const mat = kn5.materials[node.material];
      const names = `${mat.name} ${node.name}`;
      const paint = /carpaint|car_nopaint/i.test(mat.name);
      if (paint || !/interior/i.test(mat.name)) {
        const g = bake({ node }, matrix);
        const lamp = /light|lamp/i.test(names) ? (g.center[2] > 0 ? 1 : 2) : 0;
        const glass = !lamp && (mat.blend === 1 || /glass/i.test(mat.name));
        parts.push({ g, lamp, paint, tile: glass || lamp && mat.blend === 1 ? null : mat.maps.get('txDiffuse').toLowerCase() });
      }
    }
    node.children.forEach(walk);
  };
  walk(kn5.root);

  uncover(parts);

  // One picture: the body's texture on the left, the others and a patch of glass on the right
  const main = parts.find((p) => p.paint).tile;
  const others = [...new Set(parts.map((p) => p.tile))].filter((t) => t && t !== main);
  if (others.length > 1 && others.length > 3) throw new Error(`${id}: za dużo tekstur (${others})`);
  const small = others.length > 1 ? SIDE / 2 : SIDE;
  const spots = new Map([[main, [0, 0, MAIN]]]);
  others.forEach((t, i) => spots.set(t, [MAIN, i * small, small]));
  const [w, h] = [MAIN + SIDE, MAIN];
  spots.set(null, [MAIN, h - 64, 64]);
  const layers = [];
  for (const [tile, [left, top, side]] of spots) {
    if (!tile) continue;
    const img = decodeDds(kn5.textures.get(tile), 1024);
    if (tile === main && hue !== undefined) whiten(img, hue);
    layers.push({ input: await picture(img, side), left, top });
  }
  const image = await sharp({ create: { width: w, height: h, channels: 3, background: GLASS } }).composite(layers).webp({ quality: 82 }).toBuffer();

  const box = boundsOf(parts.map((p) => p.g));
  const mid = (box.min.z + box.max.z) / 2;
  const out = { pos: [], nrm: [], uv: [], mark: [], idx: [] };
  let half = 0;
  for (const { g, lamp, paint, tile } of parts) {
    const [left, top, side] = spots.get(tile);
    // Every triangle gets its own corners first: a repeating texture has to come back into its tile
    const flat = { pos: [], nrm: [], uv: [], idx: [] };
    for (let t = 0; t < g.idx.length; t += 3) {
      const tri = [0, 1, 2].map((k) => g.idx[t + k]);
      const shift = [0, 1].map((c) => Math.floor(tri.reduce((s, i) => s + g.uv[i * 2 + c], 0) / 3));
      for (const i of tri) {
        flat.idx.push(flat.pos.length / 3);
        flat.pos.push(g.pos[i * 3], g.pos[i * 3 + 1] - box.min.y, g.pos[i * 3 + 2] - mid);
        flat.nrm.push(g.nrm[i * 3], g.nrm[i * 3 + 1], g.nrm[i * 3 + 2]);
        const at = [0, 1].map((c) => (tile ? Math.min(1, Math.max(0, g.uv[i * 2 + c] - shift[c])) : 0.5));
        flat.uv.push((left + 0.5 + at[0] * (side - 1)) / w, (top + 0.5 + at[1] * (side - 1)) / h);
        if (g.pos[i * 3 + 1] - box.min.y < MIRRORS) half = Math.max(half, Math.abs(g.pos[i * 3]));
      }
    }
    const m = mergeAndWeld([flat], true);
    const base = out.pos.length / 3;
    for (const v of m.pos) out.pos.push(Math.round(v * 1000));
    for (const v of m.nrm) out.nrm.push(Math.round(v * 127));
    for (const v of m.uv) out.uv.push(Math.round(v * 65535));
    for (let i = 0; i < m.pos.length / 3; i++) out.mark.push(paint ? Math.round(gain * 100) : 0, lamp);
    for (const i of m.idx) out.idx.push(i + base);
  }
  const count = out.pos.length / 3;
  if (count > 65535) throw new Error(`${id}: za dużo wierzchołków`);
  const lamps = [1, 2].map((k) => parts.some((p) => p.lamp === k));
  console.log(`  { width: ${(half * 2).toFixed(2)}, length: ${(box.max.z - box.min.z).toFixed(2)}, share: 1 }, // ${id}   (${out.idx.length / 3} trójkątów, ${count} wierzchołków, ${Math.round(image.length / 1024)} KB, lampy ${lamps}, dodatkowe tekstury ${others.length})`);
  return {
    head: { id, count, indices: out.idx.length },
    data: [Int16Array.from(out.pos), Uint16Array.from(out.uv), Uint16Array.from(out.idx), Int8Array.from(out.nrm), Uint8Array.from(out.mark), image],
  };
}

const [root, target] = process.argv.slice(2);
if (!root || !target) {
  console.error('Użycie: node scripts/assetto/traffic.mjs <folder z autami traffic_*> <plik .bin>');
  process.exit(1);
}
const chunks = [];
const cars = [];
let at = 0;
for (const spec of CARS) {
  const { head, data } = await convert(root, spec);
  const spans = data.map((d) => {
    const bytes = Buffer.from(d.buffer, d.byteOffset, d.byteLength);
    const pad = (4 - (bytes.length % 4)) % 4;
    chunks.push(bytes, Buffer.alloc(pad));
    const span = [at, bytes.length];
    at += bytes.length + pad;
    return span;
  });
  cars.push({ ...head, spans });
}
const text = Buffer.from(JSON.stringify(cars));
const header = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
const size = Buffer.alloc(4);
size.writeUInt32LE(header.length);
fs.writeFileSync(target, Buffer.concat([size, header, ...chunks]));
console.log(`${target}: ${(fs.statSync(target).size / 1e6).toFixed(2)} MB`);
