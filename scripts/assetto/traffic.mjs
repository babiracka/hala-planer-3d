/**
 * Street traffic out of an Assetto Corsa TrafficTool pack: every car in one file for src/traffic/trafficPack.ts.
 *
 *   node scripts/assetto/traffic.mjs <TrafficTool/data folder>
 *
 * Writes public/models/traffic-cars.bin and src/traffic/trafficFleet.ts (sizes and shares, in the same order).
 * File, gzipped: u32 header length, JSON header (padded to 4 bytes), then the arrays and pictures it points at.
 */
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import sharp from 'sharp';
import { decodeDds } from './lib/dds.mjs';
import { bake, boundsOf, mergeAndWeld, orientation, placeNodes, simplifyAll } from './lib/geometry.mjs';
import { readKn5 } from './lib/kn5.mjs';

/**
 * share: how many of them there are against the others. Options:
 * lod: which file of default_new; skin: a silver one to paint over; paint: false = keeps its own livery, or the
 * painted material; white: the paint's texture is not one, use plain white; mains: textures that get full size;
 * drawn: default_new with the windows drawn onto the paint; limit: triangles, where fewer of them break the car; width: by hand, where the measured one is off
 */
const NEW = '2real_cars_new';
const OLD = 'default_new';
const CARS = [
  [NEW, 'vw_golf_2024', 6],
  [NEW, 'smart_fortwo', 3],
  [NEW, 'toyota_corolla', 6],
  [NEW, 'audi_a6_2021', 4, { skin: 'silber' }],
  [NEW, 'audi_s4', 4, { skin: 'silber' }],
  [NEW, 'mercedes_e63', 3],
  [NEW, 'tesla_model_y_2021', 3, { width: 1.92 }],
  [NEW, 'porsche_panamera', 1.5],
  [NEW, 'porsche_targa', 1],
  [NEW, 'audi_r8', 0.7, { width: 1.94 }],
  [NEW, 'audi_q5_suv', 4],
  [NEW, 'toyota_cruiser_j200', 2],
  [NEW, 'fiat_ducato', 4, { width: 1.98 }],
  [NEW, 'truck_medium', 2, { paint: /nopaint/i, width: 2.1 }],
  [NEW, 'audi_a4_2019_np', 4],
  [NEW, 'hyundai_elantra_np', 3],
  [NEW, 'fiat_toro', 1],
  [NEW, 'toyota_avalon', 1],
  [NEW, 'toyota_supra', 0.7],
  [NEW, 'mercedes_w223', 1.5, { white: true }],
  [NEW, 'mercedes_g63', 1, { white: true }],
  [NEW, 'tesla_model_s_2018', 2, { white: true }],
  [NEW, 'audi_police', 1, { paint: false, mains: 2, limit: 7000 }],
  [NEW, 'mercedes_police', 0.7, { paint: false, mains: 2, limit: 7000 }],
  [NEW, 'mercedes_citaro', 2.5, { paint: false, mains: 2 }],
  [NEW, 'truck_huge', 1.5, { skin: 'silber', mains: 2 }],
  [OLD, 'alfa_159', 3],
  [OLD, 'alfa_mito', 3],
  [OLD, 'alfaromeo_giulietta', 3],
  [OLD, 'audi_a4_eu', 4],
  [OLD, 'bmw_1m', 1.5],
  [OLD, 'bmw_e30_w', 2, { lod: 'c' }],
  [OLD, 'volvo_v70', 4],
  [OLD, 'rtm_volkswagen_touareg_r50', 2, { lod: 'c' }],
  [OLD, 'toyota_rav4', 4],
  [OLD, 'toyota_prius_eu', 3],
  [OLD, 'toyota_camry', 2],
  [OLD, 'nissan_leaf', 2],
  [OLD, 'range_rover_ss', 2],
  [OLD, 'porsche_macan', 1.5],
  [OLD, 'mercedes_sprinter', 3, { lod: 'c' }],
  [OLD, 'beetleboi', 0.7],
  [OLD, '1967_Honda_civic', 0.5],
  [OLD, 'unissan_stagea_dspec', 0.7, { lod: 'c' }],
  [OLD, 'jeep_wrangler_rubicon', 1, { lod: 'c' }],
  [OLD, 'cadillac_escalade', 0.5],
  [OLD, 'chevy_imp', 0.5],
  [OLD, 'crown_vic', 0.4],
  [OLD, 'dodge_challenger_srt', 0.7],
  [OLD, 'dodge_charger_us_police', 0.3, { paint: false }],
  [OLD, 'dodge_grand_caravan_taxi', 0.7],
  [OLD, 'taxi_nissan_bluebird_u12', 0.5, { lod: 'c' }],
  [OLD, 'isuzu_npr', 1, { drawn: true }],
  [OLD, 'isuzu_flatbed', 0.5, { drawn: true }],
  [OLD, 'isuzu_hauler', 0.5, { drawn: true }],
  [OLD, 'isuzu_haulerb', 0.4],
  [OLD, 'isuzu_tanker', 0.7, { drawn: true }],
  [OLD, 'ra_trf_truck_05', 0.7],
  [OLD, 'truck', 1, { lod: 'c' }],
  [OLD, 'hino_rainbow_bus', 0.7, { lod: 'c' }],
];
const MAIN = 512;
/** Textures are worked on at this size at most */
const WORK = 1024;
/** Nobody sees through the glass: it is drawn solid */
const GLASS = { r: 22, g: 28, b: 34 };
/** Mirrors start above this (m): they do not count into the width others brake for */
const MIRRORS = 0.75;
const TRIANGLES = 5000;

const linear = (v) => ((v / 255 + 0.055) / 1.055) ** 2.4;

function hueOf(r, g, b) {
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (!d) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}
const saturation = (r, g, b) => { const max = Math.max(r, g, b); return max ? (max - Math.min(r, g, b)) / max : 0; };

/** Marks the texels under a triangle, its rim included */
function cover(mask, w, h, t, value) {
  const [ax, ay, bx, by, cx, cy] = [t[0] * w, t[1] * h, t[2] * w, t[3] * h, t[4] * w, t[5] * h];
  const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const edges = [[ax, ay, bx, by], [bx, by, cx, cy], [cx, cy, ax, ay]].map(([x0, y0, x1, y1]) => {
    const l = Math.hypot(x1 - x0, y1 - y0) || 1;
    const s = area < 0 ? -1 / l : 1 / l;
    return [(y0 - y1) * s, (x1 - x0) * s, (x0 * y1 - x1 * y0) * s];
  });
  const lo = (...v) => Math.max(0, Math.floor(Math.min(...v) - 0.5));
  for (let y = lo(ay, by, cy); y <= Math.min(h - 1, Math.ceil(Math.max(ay, by, cy))); y++) {
    for (let x = lo(ax, bx, cx); x <= Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx))); x++) {
      if (edges.every(([a, b, c]) => a * (x + 0.5) + b * (y + 0.5) + c > -0.75)) mask[y * w + x] = value;
    }
  }
}

/** Colours of the used texels grow into the unused ones, so that a smaller picture does not mix the background in */
function spread({ width: w, height: h, data }, mask) {
  let edge = [];
  for (let i = 0; i < mask.length; i++) if (mask[i]) edge.push(i);
  for (let round = 0; round < 8; round++) {
    const next = [];
    for (const i of edge) {
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= w * h || mask[j]) continue;
        mask[j] = 3;
        data.copyWithin(j * 4, i * 4, i * 4 + 3);
        next.push(j);
      }
    }
    edge = next;
  }
}

/** The body's own colour turned white; returns how much brighter it has to be drawn to look freshly painted */
function bleach({ data }, mask) {
  const hues = new Float64Array(36);
  let texels = 0;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] !== 2) continue;
    texels++;
    const rgb = data.subarray(i * 4, i * 4 + 3);
    if (saturation(...rgb) > 0.45 && Math.max(...rgb) > 50) hues[Math.floor(hueOf(...rgb) / 10)]++;
  }
  const top = hues.indexOf(Math.max(...hues));
  const share = (hues[top] + hues[(top + 1) % 36] + hues[(top + 35) % 36]) / (texels || 1);
  const light = [];
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] !== 2) continue;
    const [r, g, b] = data.subarray(i * 4, i * 4 + 3);
    const max = Math.max(r, g, b);
    const off = Math.abs(((hueOf(r, g, b) - (top * 10 + 5) + 540) % 360) - 180);
    const k = share > 0.12 && off < 28 ? Math.min(1, Math.max(0, (saturation(r, g, b) - 0.3) / 0.3)) : 0;
    for (let c = 0; c < 3; c++) data[i * 4 + c] += (max - data[i * 4 + c]) * k;
    light.push(max);
  }
  light.sort((a, b) => a - b);
  const paint = light[Math.floor(light.length * 0.7)] ?? 255;
  return { gain: Math.min(5, Math.max(1, 0.72 / linear(paint))), was: share > 0.12 ? `odcień ${top * 10}` : 'szary', paint };
}

const middles = (g) => Array.from({ length: g.idx.length / 3 }, (_, t) => [0, 1, 2].map((c) => (g.pos[g.idx[t * 3] * 3 + c] + g.pos[g.idx[t * 3 + 1] * 3 + c] + g.pos[g.idx[t * 3 + 2] * 3 + c]) / 3));

/** Lamp covers are glass too, and solid ones would hide the lamps */
function uncover(parts) {
  const lamps = parts.filter((p) => p.lamp && p.tile).flatMap((p) => middles(p.g));
  for (const { g } of parts.filter((p) => !p.tile && !p.lamp)) {
    const keep = middles(g).map((m) => !lamps.some((l) => Math.hypot(l[0] - m[0], l[1] - m[1], l[2] - m[2]) < 0.14));
    g.idx = g.idx.filter((_, i) => keep[Math.floor(i / 3)]);
  }
}

async function readImage(file) {
  if (file.toString('latin1', 0, 4) === 'DDS ') return decodeDds(file, WORK);
  const { data, info } = await sharp(file).resize({ width: WORK, height: WORK, fit: 'inside', withoutEnlargement: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data };
}

async function convert(root, [set, id, share, { lod = 'b', skin, paint: paintRule = /carpaint/i, white, drawn, mains = 1, width, limit = TRIANGLES } = {}]) {
  const dir = path.join(root, set, `traffic_${id}`);
  const file = set === OLD ? `lod_${lod}.kn5` : fs.readdirSync(dir).find((f) => /_lod_d(_rad)?\.kn5$/.test(f));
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
      const paint = paintRule && paintRule.test(mat.name);
      if (paint || !/interior|_seat_/i.test(mat.name)) {
        const lamp = /light|lamp|^tt_(?!atlas|wheel)/i.test(names) && !/lights_on|lightsblue|sidelights|glass_light/i.test(names);
        const glass = !lamp && (mat.blend === 1 || /glass/i.test(mat.name));
        const tile = glass || (lamp && mat.blend === 1) ? null : paint && white ? 'white' : mat.maps.get('txDiffuse').toLowerCase();
        parts.push({ g: bake({ node }, matrix), lamp, paint: !!paint, tile });
      }
    }
    node.children.forEach(walk);
  };
  walk(kn5.root);
  uncover(parts);
  const box = boundsOf(parts.map((p) => p.g));
  const mid = (box.min.z + box.max.z) / 2;

  // Triangles with UVs brought back into their picture
  const images = new Map();
  for (const { tile } of parts) if (tile && tile !== 'white' && !images.has(tile)) images.set(tile, { ...(await readImage(kn5.textures.get(tile))), area: 0, tris: [] });
  const tris = [];
  let half = 0;
  for (const { g, lamp, paint, tile } of parts) {
    const img = images.get(tile);
    for (let t = 0; t < g.idx.length; t += 3) {
      const v = [0, 1, 2].map((k) => g.idx[t + k]);
      const p = v.map((i) => [g.pos[i * 3], g.pos[i * 3 + 1] - box.min.y, g.pos[i * 3 + 2] - mid]);
      for (const [x, y] of p) if (y < MIRRORS) half = Math.max(half, Math.abs(x));
      const uv = [];
      const shift = [0, 1].map((c) => Math.floor(v.reduce((s, i) => s + g.uv[i * 2 + c], 0) / 3));
      for (const i of v) for (const c of [0, 1]) uv.push(img ? Math.min(1, Math.max(0, g.uv[i * 2 + c] - shift[c])) : 0.5);
      const tri = { p, n: v.map((i) => [g.nrm[i * 3], g.nrm[i * 3 + 1], g.nrm[i * 3 + 2]]), uv, tile, paint, lamp: lamp ? (p[0][2] > 0 ? 1 : 2) : 0 };
      if (img) {
        // default_new: the paint shows where the texture is see-through, the rest of the panel is trim
        if (paint && set === OLD) {
          const x = Math.min(img.width - 1, Math.floor(((uv[0] + uv[2] + uv[4]) / 3) * img.width));
          const y = Math.min(img.height - 1, Math.floor(((uv[1] + uv[3] + uv[5]) / 3) * img.height));
          tri.paint = img.data[(y * img.width + x) * 4 + 3] < 128;
        }
        const [a, b, c] = p;
        const [e, f] = [b.map((q, k) => q - a[k]), c.map((q, k) => q - a[k])];
        img.area += Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]) / 2;
        img.tris.push(tri);
      }
      tris.push(tri);
    }
  }

  let gain = 1;
  const info = [];
  for (const [name, img] of images) {
    img.data = Buffer.from(img.data);
    const mask = new Uint8Array(img.width * img.height);
    for (const t of img.tris) cover(mask, img.width, img.height, t.uv, 1);
    for (const t of img.tris) if (t.paint) cover(mask, img.width, img.height, t.uv, 2);
    if (set === OLD) {
      if (!drawn) for (let i = 0; i < mask.length; i++) {
        if (mask[i] !== 2) continue;
        const a = img.data[i * 4 + 3] / 255;
        for (let c = 0; c < 3; c++) img.data[i * 4 + c] = img.data[i * 4 + c] * a + 255 * (1 - a);
      }
    } else if (img.tris.some((t) => t.paint)) {
      const b = bleach(img, mask);
      gain = b.gain;
      info.push(`${b.was}, jasność ${b.paint}`);
    }
    spread(img, mask);
    // sharp weighs colours by alpha when it resizes: see-through paint would come out black
    for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
    // Only the used part goes into the sheet
    const all = img.tris.flatMap((t) => t.uv);
    const range = (c, size) => {
      const v = all.filter((_, i) => i % 2 === c).map((x) => x * size);
      const lo = Math.max(0, Math.floor(v.reduce((a, b) => Math.min(a, b), Infinity)) - 1);
      return [lo, Math.min(size, Math.ceil(v.reduce((a, b) => Math.max(a, b), 0)) + 1) - lo];
    };
    [img.x, img.w] = range(0, img.width);
    [img.y, img.h] = range(1, img.height);
    img.name = name;
  }

  // Big pictures in a row, the small ones in a column of 256 beside them, patches of glass and white at its foot
  const order = [...images.values()].sort((a, b) => b.area - a.area);
  const small = order.slice(mains);
  if (small.length > 6) throw new Error(`${id}: za dużo tekstur (${order.map((o) => o.name)})`);
  const cell = small.length > 1 ? 128 : 256;
  const [w, h] = [MAIN * mains + 256, MAIN];
  const spots = new Map([[null, [w - 256, h - 64, 64]], ['white', [w - 128, h - 64, 64]]]);
  order.slice(0, mains).forEach((o, i) => spots.set(o.name, [i * MAIN, 0, MAIN]));
  small.forEach((o, i) => spots.set(o.name, [w - 256 + (i % (256 / cell)) * cell, Math.floor(i / (256 / cell)) * cell, cell]));
  const layers = [{ input: { create: { width: 64, height: 64, channels: 3, background: '#fff' } }, left: w - 128, top: h - 64 }];
  for (const o of order) {
    const [left, top, side] = spots.get(o.name);
    layers.push({ left, top, input: await sharp(o.data, { raw: { width: o.width, height: o.height, channels: 4 } }).removeAlpha().extract({ left: o.x, top: o.y, width: o.w, height: o.h }).resize(side, side, { fit: 'fill' }).png().toBuffer() });
  }
  const image = await sharp({ create: { width: w, height: h, channels: 3, background: GLASS } }).composite(layers).webp({ quality: 82 }).toBuffer();

  const buckets = new Map();
  for (const t of tris) {
    const key = `${t.paint ? 1 : 0}${t.lamp}`;
    if (!buckets.has(key)) buckets.set(key, { pos: [], nrm: [], uv: [], idx: [] });
    const flat = buckets.get(key);
    const [left, top, side] = spots.get(t.tile);
    const o = images.get(t.tile);
    t.p.forEach((p, k) => {
      flat.idx.push(flat.pos.length / 3);
      flat.pos.push(...p);
      flat.nrm.push(...t.n[k]);
      const at = o ? [(t.uv[k * 2] * o.width - o.x) / o.w, (t.uv[k * 2 + 1] * o.height - o.y) / o.h] : [0.5, 0.5];
      flat.uv.push((left + 0.5 + at[0] * (side - 1)) / w, (top + 0.5 + at[1] * (side - 1)) / h);
    });
  }
  const meshes = [...buckets].map(([key, flat]) => ({ ...mergeAndWeld([flat], true), paint: key[0] === '1', lamp: Number(key[1]), tolerance: 1 }));
  const { before, after } = await simplifyAll(meshes, limit);
  const out = { pos: [], nrm: [], uv: [], mark: [], idx: [] };
  for (const m of meshes) {
    const base = out.pos.length / 3;
    for (const v of m.pos) out.pos.push(Math.round(v * 1000));
    for (const v of m.nrm) out.nrm.push(Math.round(v * 127));
    for (const v of m.uv) out.uv.push(Math.round(v * 65535));
    for (let i = 0; i < m.pos.length / 3; i++) out.mark.push(m.paint ? Math.round(gain * 50) : 0, m.lamp);
    for (const i of m.idx) out.idx.push(i + base);
  }
  const count = out.pos.length / 3;
  if (count > 65535) throw new Error(`${id}: za dużo wierzchołków`);
  const lamps = [1, 2].map((k) => (meshes.some((m) => m.lamp === k) ? 'tak' : 'NIE')).join('/');
  const length = box.max.z - box.min.z;
  console.log(`${id}: ${(half * 2).toFixed(2)} x ${length.toFixed(2)} m, trójkąty ${before}${after < before ? ` -> ${after}` : ''}, ${Math.round(image.length / 1024)} KB, lampy ${lamps}, lakier x${gain.toFixed(2)} ${info}`);
  return {
    row: `  { width: ${(width ?? half * 2).toFixed(2)}, length: ${length.toFixed(2)}, share: ${share} }, // ${id}`,
    head: { id, count, indices: out.idx.length },
    data: [Int16Array.from(out.pos), Uint16Array.from(out.uv), Uint16Array.from(out.idx), Int8Array.from(out.nrm), Uint8Array.from(out.mark), image],
  };
}

const [root] = process.argv.slice(2);
if (!root) {
  console.error('Użycie: node scripts/assetto/traffic.mjs <folder TrafficTool/data z rozpakowanej paczki>');
  process.exit(1);
}
const repo = path.join(import.meta.dirname, '../..');
const chunks = [];
const cars = [];
const rows = [];
let at = 0;
for (const spec of CARS) {
  const { row, head, data } = await convert(root, spec);
  const spans = data.map((d) => {
    const bytes = Buffer.from(d.buffer, d.byteOffset, d.byteLength);
    const pad = (4 - (bytes.length % 4)) % 4;
    chunks.push(bytes, Buffer.alloc(pad));
    const span = [at, bytes.length];
    at += bytes.length + pad;
    return span;
  });
  cars.push({ ...head, spans });
  rows.push(row);
}
const text = Buffer.from(JSON.stringify(cars));
const header = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
const size = Buffer.alloc(4);
size.writeUInt32LE(header.length);
const target = path.join(repo, 'public/models/traffic-cars.bin');
fs.writeFileSync(target, gzipSync(Buffer.concat([size, header, ...chunks]), { level: 9 }));
fs.writeFileSync(path.join(repo, 'src/traffic/trafficFleet.ts'), `/** Written by scripts/assetto/traffic.mjs together with public/models/traffic-cars.bin, in the same order: do not edit */
export const FLEET = [
${rows.join('\n')}
];
`);
console.log(`${cars.length} aut, ${(fs.statSync(target).size / 1e6).toFixed(2)} MB`);
