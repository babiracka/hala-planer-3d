/**
 * Generates public/models/street/honda_civic_67.glb: the 1967 Honda Civic of the street traffic as a car to drive.
 * Run: node scripts/build-civic-67.mjs
 *
 * The body comes from public/models/traffic-cars.bin (2real pack, see README). There it is one mesh on a shared
 * atlas, so the parts are told apart by the colour patch they use and by where they are. The wheels are new: a
 * wheel in the atlas is 45 pixels across. The numbers for src/data/streetCars.ts are printed at the end.
 */
import fs from 'node:fs';
import zlib from 'node:zlib';
import * as THREE from 'three';
import { encodeParts, writeGlb } from './assetto/lib/glb.mjs';

const root = new URL('../', import.meta.url);
const file = zlib.gunzipSync(fs.readFileSync(new URL('public/models/traffic-cars.bin', root)));
const headLength = file.readUInt32LE(0);
const car = JSON.parse(file.subarray(4, 4 + headLength)).find((c) => c.id === '1967_Honda_civic');
const span = (i) => {
  const [at, length] = car.spans[i];
  return Uint8Array.from(file.subarray(4 + headLength + at, 4 + headLength + at + length)).buffer;
};
const P = new Int16Array(span(0));
const UV = new Uint16Array(span(1));
const IDX = new Uint16Array(span(2));
const N = new Int8Array(span(3));
/** Per vertex: paint, lamp (1 = head, 2 = tail) */
const MARK = new Uint8Array(span(4));

const MATERIALS = {
  carpaint: { color: [232, 228, 214], rough: 0.35, metal: 0.2 },
  trim_black: { color: [30, 32, 33], rough: 0.6, metal: 0.1 },
  chrome: { color: [198, 203, 207], rough: 0.35, metal: 0.45 },
  badge_red: { color: [178, 16, 20], rough: 0.4, metal: 0 },
  window_glass: { color: [38, 48, 54], rough: 0.1, metal: 0.1, alpha: 0.4 },
  lamp_white: { color: [226, 230, 228], rough: 0.36, metal: 0.05 },
  lamp_red: { color: [160, 18, 22], rough: 0.38, metal: 0 },
  plate_white: { color: [232, 233, 230], rough: 0.55, metal: 0 },
  underbody: { color: [18, 19, 20], rough: 0.95, metal: 0 },
  // Dark on purpose: seen from the seat the game makes them 2.6 times brighter (cockpitShell.ts)
  interior_seat: { color: [50, 27, 19], rough: 0.9, metal: 0 },
  interior_dash: { color: [13, 13, 14], rough: 1, metal: 0 },
  interior_floor: { color: [10, 10, 11], rough: 1, metal: 0 },
  interior_steer: { color: [8, 8, 9], rough: 0.8, metal: 0 },
  tire: { color: [26, 27, 28], rough: 0.92, metal: 0 },
  rim_steel: { color: [176, 181, 185], rough: 0.45, metal: 0.4 },
  rim_cap: { color: [214, 218, 221], rough: 0.35, metal: 0.45 },
};
const parts = Object.fromEntries(Object.keys(MATERIALS).map((name) => [name, { pos: [], nrm: [], idx: [] }]));

/* ------------------------------------------------------------------ the body out of the traffic mesh */

const count = P.length / 3;
const parent = Array.from({ length: count }, (_, i) => i);
const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
const seen = new Map();
for (let i = 0; i < count; i++) {
  const key = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2], MARK[i * 2], MARK[i * 2 + 1]].join();
  if (seen.has(key)) parent[find(i)] = find(seen.get(key));
  else seen.set(key, i);
}
for (let t = 0; t < IDX.length; t += 3) for (const k of [1, 2]) parent[find(IDX[t])] = find(IDX[t + k]);
const boxes = new Map();
for (const i of IDX) {
  const r = find(i);
  if (!boxes.has(r)) boxes.set(r, new THREE.Box3());
  boxes.get(r).expandByPoint(new THREE.Vector3(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]));
}

const STEER = new THREE.Vector3(-211, 838, 332);
const WHEEL_Y = 288.5;
const AXLES = [1058, -1142];
/** Colour patches in the atlas' top row, by their column (px of 768) */
const patch = (i) => Math.floor((UV[i * 2] / 65535) * 768);

function materialOf(i) {
  const b = boxes.get(find(i));
  if (MARK[i * 2]) return 'carpaint';
  if (MARK[i * 2 + 1]) return MARK[i * 2 + 1] === 1 ? 'lamp_white' : 'lamp_red';
  // A wheel stands on the ground
  if (b.min.y < 5) return null;
  const c = patch(i);
  if (UV[i * 2 + 1] / 65535 * 512 > 100) return 'plate_white';
  if (c === 28) return 'window_glass';
  if (c === 41) return 'badge_red';
  const inside = b.min.x > -580 && b.max.x < 580 && b.min.z > -1135 && b.max.z < 730 && b.min.y > 290;
  if (inside) {
    if (b.min.x > -415 && b.max.x < -10 && b.min.y > 660 && b.max.y < 1015 && b.min.z > 230 && b.max.z < 430 && b.getCenter(new THREE.Vector3()).distanceTo(STEER) < 140) return 'interior_steer';
    return b.max.z < 330 && b.max.y < 1140 ? 'interior_seat' : 'interior_dash';
  }
  // Bumpers
  if (b.max.x - b.min.x > 1000 && b.max.y - b.min.y < 110) return 'chrome';
  return b.max.y < 350 && b.max.z < 700 ? 'underbody' : 'trim_black';
}

const placed = new Map();
for (let t = 0; t < IDX.length; t += 3) {
  const name = materialOf(IDX[t]);
  if (!name) continue;
  const part = parts[name];
  for (let k = 0; k < 3; k++) {
    const i = IDX[t + k];
    const key = `${name}:${i}`;
    if (!placed.has(key)) {
      placed.set(key, part.pos.length / 3);
      part.pos.push(P[i * 3] / 1000, P[i * 3 + 1] / 1000, P[i * 3 + 2] / 1000);
      const n = new THREE.Vector3(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]).normalize();
      part.nrm.push(n.x, n.y, n.z);
    }
    part.idx.push(placed.get(key));
  }
}

/* ------------------------------------------------------------------ new parts */

function add(name, geometry, matrix) {
  const g = geometry.index ? geometry : geometry.setIndex([...Array(geometry.getAttribute('position').count).keys()]);
  g.applyMatrix4(matrix);
  const part = parts[name];
  const base = part.pos.length / 3;
  part.pos.push(...g.getAttribute('position').array);
  part.nrm.push(...g.getAttribute('normal').array);
  part.idx.push(...Array.from(g.index.array, (v) => v + base));
}

/** Half sections of a wheel: [radius, distance outwards from the middle of the tyre], 135 mm tyre on 14 inches */
const R = WHEEL_Y / 1000;
const LIP = 0.19;
const SECTION = {
  tire: [[LIP - 0.004, -0.058], [0.225, -0.07], [0.266, -0.069], [R - 0.004, -0.056], [R, -0.04], [R, 0.04], [R - 0.004, 0.056], [0.266, 0.069], [0.225, 0.07], [LIP - 0.004, 0.058]],
  rim_steel: [[LIP - 0.004, -0.058], [LIP - 0.016, -0.05], [LIP - 0.02, 0.02], [LIP - 0.012, 0.05], [LIP, 0.062], [LIP - 0.006, 0.064], [LIP - 0.022, 0.046], [LIP - 0.034, 0.03], [0.12, 0.044], [0.09, 0.04], [0, 0.04]],
  rim_cap: [[0.094, 0.038], [0.092, 0.05], [0.07, 0.064], [0.035, 0.071], [0, 0.073]],
};
for (const z of AXLES) for (const side of [1, -1]) {
  // The lathe turns round Y: its Y goes to the outside of the car
  const turn = new THREE.Matrix4().makeRotationZ((-side * Math.PI) / 2);
  const at = new THREE.Matrix4().makeTranslation(side * 0.51, R, z / 1000).multiply(turn);
  for (const [name, points] of Object.entries(SECTION)) add(name, new THREE.LatheGeometry(points.map(([r, x]) => new THREE.Vector2(r, x)), 36), at);
  // Cooling holes
  for (let k = 0; k < 10; k++) {
    const hole = new THREE.CircleGeometry(0.011, 10).rotateX(-Math.PI / 2).translate(0.137, 0.0425, 0).rotateY((k * Math.PI) / 5);
    add('tire', hole, at);
  }
}
/** The pack's cabin has no floor */
const slab = (name, w, h, d, x, y, z) => add(name, new THREE.BoxGeometry(w, h, d), new THREE.Matrix4().makeTranslation(x, y, z));
slab('interior_floor', 1.1, 0.02, 1.75, 0, 0.29, -0.2);
slab('interior_floor', 1.1, 0.42, 0.02, 0, 0.5, 0.68);

/* ------------------------------------------------------------------ the file */

const list = Object.entries(parts).filter(([, p]) => p.idx.length).map(([name, p]) => ({
  name, alpha: 1, ...MATERIALS[name], pos: new Float32Array(p.pos), nrm: new Float32Array(p.nrm), idx: new Uint32Array(p.idx),
}));
const out = new URL('public/models/street/honda_civic_67.glb', root);
fs.mkdirSync(new URL('.', out), { recursive: true });
const glb = writeGlb(await encodeParts(list));
fs.writeFileSync(out, glb);
const all = new THREE.Box3();
for (const p of list) {
  const b = new THREE.Box3().setFromArray(p.pos);
  all.union(b);
  console.log(p.name.padEnd(16), String(p.idx.length / 3).padStart(5), ...[b.min, b.max].map((v) => v.toArray().map((n) => n.toFixed(3)).join(' ')));
}
console.log('size', all.getSize(new THREE.Vector3()).toArray().map((n) => n.toFixed(3)).join(' x '), `${Math.round(glb.length / 1024)} KB`);
