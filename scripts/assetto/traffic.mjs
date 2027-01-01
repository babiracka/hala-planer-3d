/**
 * Street traffic out of an Assetto Corsa TrafficTool pack: every car in one file for src/traffic/trafficPack.ts.
 *
 *   node scripts/assetto/traffic.mjs <TrafficTool/data folder>
 *
 * Writes public/models/traffic-cars.bin and src/traffic/trafficFleet.ts (lib/traffic-pack.mjs). The cars that come
 * from the game's own models are added by scripts/build-traffic-cars.mjs: run it afterwards.
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { decodeDds } from './lib/dds.mjs';
import { bake, boundsOf, mergeAndWeld, orientation, placeNodes, simplifyAll } from './lib/geometry.mjs';
import { readKn5 } from './lib/kn5.mjs';
import { cover, spread, writePack } from './lib/traffic-pack.mjs';

/**
 * How many of them there are is in src/traffic/popularity.ts. Options:
 * lod: which file of default_new; skin: a silver one to paint over; paint: false = keeps its own livery, or the
 * painted material; white: the paint's texture is not one, use plain white; mains: textures that get full size;
 * drawn: default_new with the windows drawn onto the paint; limit: triangles, where fewer of them break the car; width: by hand, where the measured one is off
 */
const NEW = '2real_cars_new';
const OLD = 'default_new';
const CARS = [
  [NEW, 'vw_golf_2024'],
  [NEW, 'smart_fortwo'],
  [NEW, 'toyota_corolla'],
  [NEW, 'audi_a6_2021', { skin: 'silber' }],
  [NEW, 'audi_s4', { skin: 'silber' }],
  [NEW, 'mercedes_e63'],
  [NEW, 'tesla_model_y_2021', { width: 1.92 }],
  [NEW, 'porsche_panamera'],
  [NEW, 'porsche_targa'],
  [NEW, 'audi_r8', { width: 1.94 }],
  [NEW, 'audi_q5_suv'],
  [NEW, 'toyota_cruiser_j200'],
  [NEW, 'fiat_ducato', { width: 1.98 }],
  [NEW, 'truck_medium', { paint: /nopaint/i, width: 2.1 }],
  [NEW, 'audi_a4_2019_np'],
  [NEW, 'hyundai_elantra_np'],
  [NEW, 'fiat_toro'],
  [NEW, 'toyota_avalon'],
  [NEW, 'toyota_supra'],
  [NEW, 'mercedes_w223', { white: true }],
  [NEW, 'mercedes_g63', { white: true }],
  [NEW, 'tesla_model_s_2018', { white: true }],
  [NEW, 'audi_police', { paint: false, mains: 2, limit: 7000 }],
  [NEW, 'mercedes_police', { paint: false, mains: 2, limit: 7000 }],
  [NEW, 'mercedes_citaro', { paint: false, mains: 2 }],
  [NEW, 'truck_huge', { skin: 'silber', mains: 2 }],
  [OLD, 'alfa_159'],
  [OLD, 'alfa_mito'],
  [OLD, 'alfaromeo_giulietta'],
  [OLD, 'audi_a4_eu'],
  [OLD, 'bmw_1m'],
  [OLD, 'bmw_e30_w', { lod: 'c' }],
  [OLD, 'volvo_v70'],
  [OLD, 'rtm_volkswagen_touareg_r50', { lod: 'c' }],
  [OLD, 'toyota_rav4'],
  [OLD, 'toyota_prius_eu'],
  [OLD, 'toyota_camry'],
  [OLD, 'nissan_leaf'],
  [OLD, 'range_rover_ss'],
  [OLD, 'porsche_macan'],
  [OLD, 'mercedes_sprinter', { lod: 'c' }],
  [OLD, 'beetleboi'],
  [OLD, '1967_Honda_civic'],
  [OLD, 'unissan_stagea_dspec', { lod: 'c' }],
  [OLD, 'jeep_wrangler_rubicon', { lod: 'c' }],
  [OLD, 'cadillac_escalade'],
  [OLD, 'chevy_imp'],
  [OLD, 'crown_vic'],
  [OLD, 'dodge_challenger_srt'],
  [OLD, 'dodge_charger_us_police', { paint: false }],
  [OLD, 'dodge_grand_caravan_taxi'],
  [OLD, 'taxi_nissan_bluebird_u12', { lod: 'c' }],
  [OLD, 'isuzu_npr', { drawn: true }],
  [OLD, 'isuzu_flatbed', { drawn: true }],
  [OLD, 'isuzu_hauler', { drawn: true }],
  [OLD, 'isuzu_haulerb'],
  [OLD, 'isuzu_tanker', { drawn: true }],
  [OLD, 'ra_trf_truck_05'],
  [OLD, 'truck', { lod: 'c' }],
  [OLD, 'hino_rainbow_bus', { lod: 'c' }],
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

async function convert(root, [set, id, { lod = 'b', skin, paint: paintRule = /carpaint/i, white, drawn, mains = 1, width, limit = TRIANGLES } = {}]) {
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
    head: { id, count, indices: out.idx.length, width: width ?? half * 2, length },
    data: [Int16Array.from(out.pos), Uint16Array.from(out.uv), Uint16Array.from(out.idx), Int8Array.from(out.nrm), Uint8Array.from(out.mark), image],
  };
}

const [root] = process.argv.slice(2);
if (!root) {
  console.error('Użycie: node scripts/assetto/traffic.mjs <folder TrafficTool/data z rozpakowanej paczki>');
  process.exit(1);
}
const cars = [];
for (const spec of CARS) cars.push(await convert(root, spec));
writePack(cars);
console.log('Teraz dopisz auta gry: node scripts/build-traffic-cars.mjs');
