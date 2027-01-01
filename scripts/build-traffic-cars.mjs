/**
 * Cars of the game as light street traffic: takes their models, leaves out what nobody sees from outside, thins them
 * out and puts them at the end of public/models/traffic-cars.bin and src/traffic/trafficFleet.ts.
 *
 *   node scripts/build-traffic-cars.mjs            all of them (about a minute)
 *   node scripts/build-traffic-cars.mjs vw_golf_4  only these, the others stay as they are
 *
 * The place of a car in the list is its number in the game (economy/theft.ts, city/parking.ts): new ones go to the end.
 * How many of them there are is in src/traffic/popularity.ts.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import draco3d from 'draco3d';
import sharp from 'sharp';
import * as THREE from 'three';
import { MeshoptSimplifier } from 'meshoptimizer';
import { bake, boundsOf, mergeAndWeld } from './assetto/lib/geometry.mjs';
import { cover, readPack, spread, writePack } from './assetto/lib/traffic-pack.mjs';

/**
 * [id, file in public/models, options]. length: metres, where the model has another scale; yaw: degrees, to get the
 * front to +Z; paint, glass: by name of the material or mesh; drop: leave out; limit: triangles; width: by hand
 */
const CARS = [
  ['vw_golf_4', 'mods/vw_golf_4_tdi'],
  ['bmw_e46_sedan', 'mods/bmw_e46_sedan'],
  ['bmw_e36', 'mods/bmw_m3_e36'],
  ['bmw_e60', 'mods/bmw_m5_e60'],
  ['bmw_e92', 'mods/bmw_m3_e92'],
  ['bmw_f20', 'mods/bmw_m140i'],
  ['bmw_f11', 'bmw_f11_bogdan', { length: 4.92 }],
  ['peugeot_206', 'mods/peugeot_206_gti'],
  ['peugeot_106', 'mods/peugeot_106_rallye'],
  ['renault_clio_1', 'mods/renault_clio_williams'],
  ['honda_civic_ek', 'mods/honda_civic_ek9'],
  ['honda_civic_fn2', 'mods/honda_civic_fn2'],
  ['mazda3_bl', 'mods/mazdaspeed3_bl'],
  ['mazda3_bp', 'mods/mazda3_bp'],
  ['toyota_rav4_2021', 'mods/toyota_rav4'],
  ['toyota_corolla_ae82', 'mods/toyota_corolla_ae82'],
  ['saab_93', 'mods/saab_93_aero'],
  ['subaru_forester', 'subaru_forester_ii', { length: 4.45 }],
  ['subaru_impreza_gg', 'mods/subaru_impreza_gg'],
  ['mitsubishi_lancer', 'mods/mitsubishi_evo_x'],
  ['mini_cooper', 'mini_cooper_2005', { length: 3.63, yaw: 90, paint: /interstate_blue|carrosserie1|remap_mini|matte__ffdd1|bright_white/i, glass: /vitres|translucent/i }],
  ['lexus_is200', 'lexus_is200'],
  ['lada_riva', 'mods/lada_riva'],
  ['trabant_601', 'trans_trabant', { length: 3.56, paint: /karoserie|strecha/i, glass: /okna/i }],
  ['nissan_sunny_b12', 'mods/nissan_sentra_b12'],
  ['range_rover_p38', 'range_rover_p38'],
  ['mazda_mx5_nb', '1998_mazda_mx_5_nb', { length: 3.95, yaw: 270 }],
];
const TRIANGLES = 6000;
const MAIN = 512;
const WORK = 1024;
const GLASS = { r: 22, g: 28, b: 34 };
/** As in assetto/traffic.mjs: mirrors do not count into the width */
const MIRRORS = 0.75;
/** Plain colours: cells of this size in the two free patches at the foot of the picture */
const CELL = 16;
const MODELS = path.join(import.meta.dirname, '../public/models');

const draco = await draco3d.createDecoderModule({});

/** Every mesh of the file: its name, its material and its geometry in world space */
function readGlb(file) {
  const all = fs.readFileSync(file);
  const size = all.readUInt32LE(12);
  const json = JSON.parse(all.subarray(20, 20 + size));
  const bin = all.subarray(28 + size);
  const view = (i) => { const v = json.bufferViews[i]; return bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength); };
  const unpack = (ext) => {
    const data = view(ext.bufferView);
    const decoder = new draco.Decoder();
    const buffer = new draco.DecoderBuffer();
    buffer.Init(new Int8Array(data), data.length);
    const mesh = new draco.Mesh();
    if (!decoder.DecodeBufferToMesh(buffer, mesh).ok()) throw new Error(`${file}: Draco`);
    const points = mesh.num_points();
    const floats = (id, n) => {
      if (id === undefined) return new Float32Array(points * n);
      const out = new draco.DracoFloat32Array();
      decoder.GetAttributeFloatForAllPoints(mesh, decoder.GetAttributeByUniqueId(mesh, id), out);
      const a = Float32Array.from({ length: points * n }, (_, i) => out.GetValue(i));
      draco.destroy(out);
      return a;
    };
    const idx = new Uint32Array(mesh.num_faces() * 3);
    const face = new draco.DracoInt32Array();
    for (let f = 0; f < mesh.num_faces(); f++) {
      decoder.GetFaceFromMesh(mesh, f, face);
      for (let k = 0; k < 3; k++) idx[f * 3 + k] = face.GetValue(k);
    }
    const a = ext.attributes;
    const g = { pos: floats(a.POSITION, 3), nrm: floats(a.NORMAL, 3), uv: floats(a.TEXCOORD_0, 2), idx };
    for (const o of [face, mesh, buffer, decoder]) draco.destroy(o);
    return g;
  };
  const meshes = [];
  const walk = (i, parent, names) => {
    const n = json.nodes[i];
    const local = n.matrix ? new THREE.Matrix4().fromArray(n.matrix)
      : new THREE.Matrix4().compose(new THREE.Vector3(...(n.translation ?? [0, 0, 0])), new THREE.Quaternion(...(n.rotation ?? [0, 0, 0, 1])), new THREE.Vector3(...(n.scale ?? [1, 1, 1])));
    const world = parent.clone().multiply(local);
    const name = `${names} ${n.name ?? ''}`;
    if (n.mesh !== undefined) for (const p of json.meshes[n.mesh].primitives) {
      const mat = json.materials[p.material];
      const pbr = mat.pbrMetallicRoughness ?? {};
      const image = pbr.baseColorTexture && json.images[json.textures[pbr.baseColorTexture.index].source];
      meshes.push({
        name, node: { ...unpack(p.extensions.KHR_draco_mesh_compression), world },
        mat: { name: mat.name, blend: mat.alphaMode === 'BLEND', color: pbr.baseColorFactor ?? [1, 1, 1, 1], image: image ? { key: image.bufferView, data: view(image.bufferView) } : null },
      });
    }
    (n.children ?? []).forEach((c) => walk(c, world, name));
  };
  json.scenes[json.scene ?? 0].nodes.forEach((i) => walk(i, new THREE.Matrix4(), ''));
  return meshes;
}

/** Directions one can see a car from: all round at three heights, and from above */
const VIEWS = [[0, 1, 0]];
for (const up of [0.03, 0.4, 1]) for (let i = 0; i < 16; i++) VIEWS.push([Math.sin((i * Math.PI) / 8), up, Math.cos((i * Math.PI) / 8)]);
const PIXEL = 0.006;

/** Leaves only the triangles that show up in at least one of the views: no cabin, no engine, no floor */
function cullHidden(parts) {
  const seen = parts.map((p) => new Uint8Array(p.g.idx.length / 3));
  const ids = [];
  parts.forEach((p, k) => { for (let t = 0; t < seen[k].length; t++) ids.push([k, t]); });
  const side = Math.ceil(6.4 / PIXEL);
  const depth = new Float32Array(side * side);
  const item = new Int32Array(side * side);
  for (const dir of VIEWS) {
    const d = new THREE.Vector3(...dir).normalize();
    const u = new THREE.Vector3(0, 1, 0).cross(d);
    if (u.length() < 0.01) u.set(1, 0, 0);
    u.normalize();
    const v = d.clone().cross(u);
    depth.fill(-Infinity);
    item.fill(-1);
    let id = 0;
    for (const { g } of parts) {
      const n = g.pos.length / 3;
      const s = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const [x, y, z] = [g.pos[i * 3], g.pos[i * 3 + 1] - 0.7, g.pos[i * 3 + 2]];
        s[i * 3] = (x * u.x + y * u.y + z * u.z) / PIXEL + side / 2;
        s[i * 3 + 1] = (x * v.x + y * v.y + z * v.z) / PIXEL + side / 2;
        s[i * 3 + 2] = x * d.x + y * d.y + z * d.z;
      }
      for (let t = 0; t < g.idx.length; t += 3, id++) {
        const [a, b, c] = [g.idx[t] * 3, g.idx[t + 1] * 3, g.idx[t + 2] * 3];
        const area = (s[b] - s[a]) * (s[c + 1] - s[a + 1]) - (s[b + 1] - s[a + 1]) * (s[c] - s[a]);
        if (Math.abs(area) < 1e-6) continue;
        const [x0, x1] = [Math.max(0, Math.floor(Math.min(s[a], s[b], s[c]))), Math.min(side - 1, Math.ceil(Math.max(s[a], s[b], s[c])))];
        const [y0, y1] = [Math.max(0, Math.floor(Math.min(s[a + 1], s[b + 1], s[c + 1]))), Math.min(side - 1, Math.ceil(Math.max(s[a + 1], s[b + 1], s[c + 1])))];
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const w1 = ((x - s[a]) * (s[c + 1] - s[a + 1]) - (y - s[a + 1]) * (s[c] - s[a])) / area;
          const w2 = ((s[b] - s[a]) * (y - s[a + 1]) - (s[b + 1] - s[a + 1]) * (x - s[a])) / area;
          if (w1 < 0 || w2 < 0 || w1 + w2 > 1) continue;
          const z = s[a + 2] + w1 * (s[b + 2] - s[a + 2]) + w2 * (s[c + 2] - s[a + 2]);
          const at = y * side + x;
          if (z > depth[at]) { depth[at] = z; item[at] = id; }
        }
      }
    }
    for (const i of item) if (i >= 0) seen[ids[i][0]][ids[i][1]] = 1;
  }
  parts.forEach((p, k) => { p.g.idx = p.g.idx.filter((_, i) => seen[k][Math.floor(i / 3)]); });
}

/** Windows are often only there for those inside the car */
function turnOutwards(g) {
  const [a, b, c] = Array.from({ length: 3 }, () => new THREE.Vector3());
  const corner = [];
  for (let t = 0; t < g.idx.length; t += 3) {
    const v = [...g.idx.subarray(t, t + 3)];
    [a, b, c].forEach((p, k) => p.fromArray(g.pos, v[k] * 3));
    const out = new THREE.Vector3(a.x, a.y - 0.8, a.z * 0.5);
    b.sub(a).cross(c.sub(a)).normalize();
    const side = b.dot(out) < 0 ? -1 : 1;
    if (side < 0) v.reverse();
    for (const i of v) {
      const n = new THREE.Vector3().fromArray(g.nrm, i * 3);
      corner.push([i, n.dot(b) * side < 0 ? n.negate() : n]);
    }
  }
  const pick = (n, fn) => Float32Array.from({ length: corner.length * n }, (_, i) => fn(corner[Math.floor(i / n)], i % n));
  Object.assign(g, { pos: pick(3, ([i], k) => g.pos[i * 3 + k]), uv: pick(2, ([i], k) => g.uv[i * 2 + k]), nrm: pick(3, ([, n], k) => n.getComponent(k)), idx: Uint32Array.from(corner, (_, i) => i) });
}

const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toByte = (v) => Math.round(255 * Math.min(1, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));

/** The picture times the colour of its material */
async function readImage({ color, image }) {
  const { data, info } = await sharp(image.data).resize({ width: WORK, height: WORK, fit: 'inside', withoutEnlargement: true }).toColourspace('srgb').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const tables = [0, 1, 2].map((c) => Uint8Array.from({ length: 256 }, (_, v) => toByte(toLinear(v / 255) * color[c])));
  for (let i = 0; i < data.length; i++) data[i] = i % 4 === 3 ? 255 : tables[i % 4][data[i]];
  return { width: info.width, height: info.height, data, area: 0, tris: [] };
}

/** Mean colour of the texels in use */
function meanOf({ width, height, data, tris }) {
  const mask = new Uint8Array(width * height);
  for (const t of tris) cover(mask, width, height, t.uv, 1);
  const sum = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i]) { n++; for (let c = 0; c < 3; c++) sum[c] += data[i * 4 + c]; }
  return sum.map((v) => Math.round(v / (n || 1)));
}

/**
 * Thins all parts out to `limit` triangles with one error in metres. The originals are far finer than the cars of
 * assetto/traffic.mjs, so unlike there small pieces may go and hard edges and seams may collapse.
 */
function thinOut(parts, limit) {
  const count = (list) => list.reduce((s, i) => s + i.length / 3, 0);
  const run = (error) => parts.map((p) => MeshoptSimplifier.simplifyWithAttributes(p.idx, p.pos, 3, p.attr, 5, [0.15, 0.15, 0.15, 0.3, 0.3], null, 0, error, ['ErrorAbsolute', 'Prune', 'Permissive'])[0]);
  for (const p of parts) p.attr = Float32Array.from({ length: (p.pos.length / 3) * 5 }, (_, i) => (i % 5 < 3 ? p.nrm[Math.floor(i / 5) * 3 + (i % 5)] : p.uv[Math.floor(i / 5) * 2 + (i % 5) - 3]));
  let [lo, hi] = [0.0005, 0.06];
  let best = run(hi);
  for (let i = 0; i < 9; i++) {
    const mid = Math.sqrt(lo * hi);
    const now = run(mid);
    if (count(now) > limit) lo = mid;
    else { hi = mid; best = now; }
  }
  parts.forEach((p, k) => {
    const place = new Map();
    const idx = best[k].map((v) => place.get(v) ?? (place.set(v, place.size), place.size - 1));
    const pick = (src, n) => Float32Array.from([...place.keys()].flatMap((v) => [...src.subarray(v * n, v * n + n)]));
    Object.assign(p, { idx, pos: pick(p.pos, 3), nrm: pick(p.nrm, 3), uv: pick(p.uv, 2) });
  });
  return { after: count(best), error: hi };
}

async function convert([id, file, { length: wanted, yaw = 0, paint: paintRule = /carpaint/i, glass: glassRule = /window_?glass/i, drop, limit = TRIANGLES, width } = {}]) {
  const turn = new THREE.Matrix4().makeRotationY((yaw * Math.PI) / 180);
  const images = new Map();
  let parts = [];
  for (const mesh of readGlb(path.join(MODELS, `${file}.glb`))) {
    const names = `${mesh.name} ${mesh.mat.name}`;
    const paint = paintRule.test(names);
    const glass = !paint && glassRule.test(names);
    if (drop?.test(names) || (!paint && !glass && /licplate/i.test(names))) continue;
    // Covers of the headlights would hide them; those of the tail lights are what one sees
    if (/glass_?headlight|clearglass/i.test(names)) continue;
    const tail = /glass_?taillight|redglass|orangeglass/i.test(names);
    const lamp = !paint && !glass && (tail || /lamp|light/i.test(names));
    let key = null;
    let color = null;
    if (!paint && !glass) {
      if (tail) color = /orange/i.test(names) ? [190, 90, 20] : [120, 12, 14];
      else if (mesh.mat.image) {
        key = `${mesh.mat.image.key}|${mesh.mat.color.slice(0, 3).map((v) => v.toFixed(2))}`;
        if (!images.has(key)) images.set(key, await readImage(mesh.mat));
      } else color = /tire|tyre|rubber/i.test(names) ? [30, 30, 31] : mesh.mat.color.slice(0, 3).map(toByte);
    }
    parts.push({ g: bake(mesh, turn), paint, glass, lamp, tail, key, color });
  }
  const scale = wanted ? wanted / boundsOf(parts.map((p) => p.g)).getSize(new THREE.Vector3()).z : 1;
  const box = boundsOf(parts.map((p) => p.g));
  const mid = box.getCenter(new THREE.Vector3());
  for (const { g } of parts) for (let i = 0; i < g.pos.length; i += 3) {
    g.pos[i] = (g.pos[i] - mid.x) * scale;
    g.pos[i + 1] = (g.pos[i + 1] - box.min.y) * scale;
    g.pos[i + 2] = (g.pos[i + 2] - mid.z) * scale;
  }
  for (const { g, glass, tail } of parts) {
    // The same glass at the front is a cover again
    if (tail) g.idx = g.idx.filter((_, i) => g.pos[g.idx[i - (i % 3)] * 3 + 2] < 0);
    if (glass) turnOutwards(g);
  }
  const was = parts.reduce((s, p) => s + p.g.idx.length / 3, 0);
  cullHidden(parts);
  parts = parts.filter((p) => p.g.idx.length);

  const tris = [];
  let half = 0;
  const [a, b, c] = Array.from({ length: 3 }, () => new THREE.Vector3());
  for (const { g, paint, glass, lamp, key, color } of parts) {
    const img = images.get(key);
    for (let t = 0; t < g.idx.length; t += 3) {
      const v = [0, 1, 2].map((k) => g.idx[t + k]);
      const p = v.map((i) => [...g.pos.subarray(i * 3, i * 3 + 3)]);
      for (const [x, y] of p) if (y < MIRRORS) half = Math.max(half, Math.abs(x));
      const shift = [0, 1].map((k) => Math.floor(v.reduce((s, i) => s + g.uv[i * 2 + k], 0) / 3));
      const uv = v.flatMap((i) => [0, 1].map((k) => (img ? Math.min(1, Math.max(0, g.uv[i * 2 + k] - shift[k])) : 0.5)));
      const tri = { p, n: v.map((i) => [...g.nrm.subarray(i * 3, i * 3 + 3)]), uv, paint, glass, key, color, lamp: lamp ? (p[0][2] > 0 ? 1 : 2) : 0 };
      if (img) {
        a.fromArray(p[0]);
        img.area += b.fromArray(p[1]).sub(a).cross(c.fromArray(p[2]).sub(a)).length() / 2;
        img.tris.push(tri);
      }
      tris.push(tri);
    }
  }

  // The pictures with the most of the car on them, the rest as plain colours
  const order = [...images.values()].filter((o) => o.tris.length).sort((x, y) => y.area - x.area);
  for (const o of order.splice(7)) { const color = meanOf(o); for (const t of o.tris) Object.assign(t, { key: null, color }); }
  const [w, h] = [MAIN + 256, MAIN];
  const layers = [{ input: { create: { width: 64, height: 64, channels: 3, background: '#fff' } }, left: w - 128, top: h - 64 }];
  for (const [i, o] of order.entries()) {
    const mask = new Uint8Array(o.width * o.height);
    for (const t of o.tris) cover(mask, o.width, o.height, t.uv, 1);
    spread(o, mask);
    const range = (k, size) => {
      let [lo, hi] = [1, 0];
      for (const t of o.tris) for (let j = k; j < 6; j += 2) { lo = Math.min(lo, t.uv[j]); hi = Math.max(hi, t.uv[j]); }
      const from = Math.min(size - 1, Math.max(0, Math.floor(lo * size) - 1));
      return [from, Math.max(1, Math.min(size, Math.ceil(hi * size) + 1) - from)];
    };
    [o.x, o.w] = range(0, o.width);
    [o.y, o.h] = range(1, o.height);
    const cell = order.length > 2 ? 128 : 256;
    o.spot = i === 0 ? [0, 0, MAIN] : [w - 256 + ((i - 1) % (256 / cell)) * cell, Math.floor((i - 1) / (256 / cell)) * cell, cell];
    const [left, top, side] = o.spot;
    layers.push({ left, top, input: await sharp(o.data, { raw: { width: o.width, height: o.height, channels: 4 } }).removeAlpha().extract({ left: o.x, top: o.y, width: o.w, height: o.h }).resize(side, side, { fit: 'fill' }).png().toBuffer() });
  }
  const cells = [];
  const cellOf = (rgb) => {
    let best = cells.find((o) => o.rgb.every((v, k) => Math.abs(v - rgb[k]) < 7));
    if (!best && cells.length === 32) best = cells.reduce((x, y) => (Math.hypot(...x.rgb.map((v, k) => v - rgb[k])) < Math.hypot(...y.rgb.map((v, k) => v - rgb[k])) ? x : y));
    if (!best) {
      const i = cells.length;
      best = { rgb, left: (i < 16 ? w - 192 : w - 64) + (i % 4) * CELL, top: h - 64 + Math.floor((i % 16) / 4) * CELL };
      cells.push(best);
      layers.push({ left: best.left, top: best.top, input: { create: { width: CELL, height: CELL, channels: 3, background: { r: rgb[0], g: rgb[1], b: rgb[2] } } } });
    }
    return best;
  };

  const buckets = new Map();
  for (const t of tris) {
    const name = `${t.paint ? 1 : 0}${t.lamp}`;
    if (!buckets.has(name)) buckets.set(name, { pos: [], nrm: [], uv: [], idx: [] });
    const flat = buckets.get(name);
    const o = images.get(t.key);
    const plain = t.glass ? [w - 224, h - 32] : t.paint ? [w - 96, h - 32] : null;
    const dot = o || plain ? plain : ((q) => [q.left + CELL / 2, q.top + CELL / 2])(cellOf(t.color));
    t.p.forEach((p, k) => {
      flat.idx.push(flat.pos.length / 3);
      flat.pos.push(...p);
      flat.nrm.push(...t.n[k]);
      if (!o) { flat.uv.push(dot[0] / w, dot[1] / h); return; }
      const [left, top, side] = o.spot;
      const at = [(t.uv[k * 2] * o.width - o.x) / o.w, (t.uv[k * 2 + 1] * o.height - o.y) / o.h].map((q) => Math.min(1, Math.max(0, q)));
      flat.uv.push((left + 0.5 + at[0] * (side - 1)) / w, (top + 0.5 + at[1] * (side - 1)) / h);
    });
  }
  const image = await sharp({ create: { width: w, height: h, channels: 3, background: GLASS } }).composite(layers).webp({ quality: 82 }).toBuffer();
  const meshes = [...buckets].map(([name, flat]) => ({ ...mergeAndWeld([flat], true), paint: name[0] === '1', lamp: Number(name[1]) }));
  const before = meshes.reduce((s, m) => s + m.idx.length / 3, 0);
  const { after, error } = thinOut(meshes, limit);

  const out = { pos: [], nrm: [], uv: [], mark: [], idx: [] };
  for (const m of meshes) {
    const base = out.pos.length / 3;
    for (const v of m.pos) out.pos.push(Math.round(v * 1000));
    for (const v of m.nrm) out.nrm.push(Math.round(Math.max(-1, Math.min(1, v)) * 127));
    for (const v of m.uv) out.uv.push(Math.round(v * 65535));
    for (let i = 0; i < m.pos.length / 3; i++) out.mark.push(m.paint ? 50 : 0, m.lamp);
    for (const i of m.idx) out.idx.push(i + base);
  }
  const length = (box.max.z - box.min.z) * scale;
  console.log(`${id}: ${(half * 2).toFixed(2)} x ${length.toFixed(2)} m, trójkąty ${was} -> ${before} -> ${after} (${(error * 1000).toFixed(1)} mm), ${Math.round(image.length / 1024)} KB, obrazy ${order.length}, kolory ${cells.length}`);
  return {
    head: { id, count: out.pos.length / 3, indices: out.idx.length, width: width ?? half * 2, length },
    data: [Int16Array.from(out.pos), Uint16Array.from(out.uv), Uint16Array.from(out.idx), Int8Array.from(out.nrm), Uint8Array.from(out.mark), image],
  };
}

if (isMainThread) {
  const own = new Set(CARS.map(([id]) => id));
  const old = readPack();
  const only = process.argv.slice(2);
  const made = CARS.map(([id]) => (only.length && !only.includes(id) ? old.find((c) => c.head.id === id) : undefined));
  const todo = made.flatMap((car, i) => (car ? [] : [i]));
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(todo.length, os.availableParallelism()) }, () => new Promise((done, failed) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: {} });
    const give = () => { if (next < todo.length) worker.postMessage(todo[next++]); else worker.terminate().then(done, failed); };
    worker.on('message', ({ i, car }) => { if (car) made[i] = car; give(); });
    worker.on('error', failed);
  })));
  writePack([...old.filter((c) => !own.has(c.head.id)), ...made]);
} else if (workerData) {
  await MeshoptSimplifier.ready;
  parentPort.on('message', async (i) => { parentPort.postMessage({ i, car: await convert(CARS[i]) }); });
  parentPort.postMessage({});
}
