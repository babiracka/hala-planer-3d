import { clamp01, Kit, noise, type P2, type P3, type Paint } from '../city/landmarks/kit';
import type { Model, Sign } from '../city/landmarks/model';
import { GLOW } from '../utils/palette';
import { aircraft, gear, placed, vehicle } from './aircraft';
import { ACROSS, ALONG, BRIDGE_LEGS, FIELD_Y, MASTS, PARKED, STANDS, TERMINAL, toWorld, TOWER, VEHICLES } from './plan';

/** The terminal of 2012 under its wavy roof, walkways to the aircraft, the apron with all that stands on it, and the control tower */
const G = FIELD_Y;
const GLASS: Paint = { color: '#33444f', glow: GLOW.bright, gloss: 0.7 };
const FRAME: Paint = { color: '#d5d9db' };
const ROOF: Paint = { color: '#dfe3e5', gloss: 0.25 };
const SOFFIT: Paint = { color: '#c9a878', glow: '#6b5030' };
const WALL: Paint = { color: '#8d949a' };
const DARK: Paint = { color: '#3a3f44' };
const STEEL: Paint = { color: '#b9bfc3' };
const CONCRETE: Paint = { color: '#a9a8a3' };
const ORANGE: Paint = { color: '#f08a1c', glow: '#8a4a10' };

const P = (s: number, q: number): P2 => toWorld(s, q);
const V = (s: number, q: number, y: number): P3 => { const [x, z] = toWorld(s, q); return [x, G + y, z]; };
/** Direction in the world of one on the airfield */
const D = (s: number, q: number, y = 0): P3 => [ALONG[0] * s + ACROSS[0] * q, y, ALONG[1] * s + ACROSS[1] * q];
/** Places a model made in its own axes; `turn` 0 looks along the runway */
const stand = (s: number, q: number, turn: number) => { const [x, z] = toWorld(s, q); const d = D(Math.cos(turn), Math.sin(turn)); return placed(x, G, z, d[0], d[2]); };
const block = (k: Kit, s0: number, s1: number, q0: number, q1: number, y0: number, y1: number, bottom = true) => {
  const [x, z] = P((s0 + s1) / 2, (q0 + q1) / 2);
  k.box(x, z, ALONG[0], ALONG[1], s1 - s0, q1 - q0, G + y0, G + y1, bottom);
};

const { s0, s1, front, back } = TERMINAL;
const REAR = back + 12;
const WAVES = 5;
/** Top of the roof: waves along the building, highest over the hall of the departures */
const roofY = (s: number, q: number): number => {
  const t = clamp01((front - q) / (front - back));
  return 12.4 + 3.6 * Math.sin(t * Math.PI * 0.75) + 1.5 * Math.cos(((s - s0) / (s1 - s0)) * WAVES * 2 * Math.PI) * (0.5 + 0.5 * t);
};

function roof(k: Kit): void {
  const [A, B, C] = [60, 8, 0.7];
  const sAt = (i: number) => s0 - 4 + ((s1 - s0 + 8) * i) / A;
  const qAt = (j: number) => back - 2 + ((front + 5 - back + 2) * j) / B;
  for (let i = 0; i < A; i++) for (let j = 0; j < B; j++) {
    const c = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([a, b]) => [sAt(a), qAt(b)] as const);
    const light = i % 6 === 3 && j > 1 && j < B - 1;
    k.paint(light ? GLASS : ROOF, light ? 1 : 0.97 + 0.05 * noise(i, j));
    k.face(c.map(([s, q]) => V(s, q, roofY(s, q))), [0, 1, 0]);
    k.paint(SOFFIT, 1, 0.8);
    if (j < 2 || j === B - 1 || i === 0 || i === A - 1) k.face(c.map(([s, q]) => V(s, q, roofY(s, q) - C)), [0, -1, 0]);
  }
  k.paint(FRAME);
  for (let i = 0; i < A; i++) for (const [q, e] of [[qAt(0), -1], [qAt(B), 1]]) k.face([V(sAt(i), q, roofY(sAt(i), q) - C), V(sAt(i + 1), q, roofY(sAt(i + 1), q) - C), V(sAt(i + 1), q, roofY(sAt(i + 1), q)), V(sAt(i), q, roofY(sAt(i), q))], D(0, e));
  for (let j = 0; j < B; j++) for (const [s, e] of [[sAt(0), -1], [sAt(A), 1]]) k.face([V(s, qAt(j), roofY(s, qAt(j)) - C), V(s, qAt(j + 1), roofY(s, qAt(j + 1)) - C), V(s, qAt(j + 1), roofY(s, qAt(j + 1))), V(s, qAt(j), roofY(s, qAt(j)))], D(e, 0));
}

/** Glass wall up to the roof, from a to b along `s` (or along `q` on the ends): floors, posts and panes each lit on its own */
function facade(k: Kit, along: boolean, from: number, to: number, fixed: number, out: number, foot: number): void {
  const n = Math.round(Math.abs(to - from) / 3.3);
  const at = (t: number, d: number): [number, number] => (along ? [t, fixed + d * out] : [fixed + d * out, t]);
  const dir = along ? D(0, out) : D(out, 0);
  for (let i = 0; i < n; i++) {
    const [a, b] = [from + ((to - from) * i) / n, from + ((to - from) * (i + 1)) / n];
    const ya = roofY(...at(a, 0)) - 0.65, yb = roofY(...at(b, 0)) - 0.65;
    const pane = (y0: number, y1a: number, y1b: number) => k.face([V(...at(a, 0), y0), V(...at(b, 0), y0), V(...at(b, 0), y1b), V(...at(a, 0), y1a)], dir);
    if (foot) { k.paint(i % 4 === 1 ? DARK : WALL, 0.95 + 0.1 * noise(i, fixed)); pane(-0.3, foot, foot); }
    k.paint(GLASS, 0.8 + 0.4 * noise(i, fixed), 0.45 + 0.55 * noise(i * 3.1, fixed)); pane(foot, 5.2, 5.2);
    k.paint(FRAME, 0.9); pane(5.2, 5.7, 5.7);
    k.paint(GLASS, 0.85 + 0.35 * noise(i, fixed + 1), 0.55 + 0.45 * noise(i * 1.7, fixed)); pane(5.7, ya, yb);
    k.paint(FRAME);
    k.bar(V(...at(a, 0.08), foot), V(...at(a, 0.08), ya), 0.14);
    for (const y of [2.6, 8.4]) if (y > foot) k.bar(V(...at(a, 0.06), y), V(...at(b, 0.06), y), 0.08);
  }
}

function bridges(k: Kit): void {
  const shell = (a: P3, b: P3, w: number, h: number) => {
    const [dx, dz] = [b[0] - a[0], b[2] - a[2]];
    const l = Math.hypot(dx, dz);
    const [nx, nz] = [(-dz / l) * (w / 2), (dx / l) * (w / 2)];
    const p = (q: P3, e: number, y: number): P3 => [q[0] + nx * e, q[1] + y, q[2] + nz * e];
    for (const e of [-1, 1]) {
      const out: P3 = [nx * e, 0, nz * e];
      for (const [y0, y1, paint] of [[0, 0.9, STEEL], [0.9, 2, GLASS], [2, h, STEEL]] as const) { k.paint(paint, 1, 0.8); k.face([p(a, e, y0), p(b, e, y0), p(b, e, y1), p(a, e, y1)], out); }
    }
    k.paint(STEEL); k.face([p(a, -1, h), p(b, -1, h), p(b, 1, h), p(a, 1, h)], [0, 1, 0]);
    k.paint(DARK); k.face([p(a, -1, 0), p(b, -1, 0), p(b, 1, 0), p(a, 1, 0)], [0, -1, 0]);
    for (const [q, e] of [[a, -1], [b, 1]] as const) { k.paint(DARK); k.face([p(q, -1, 0), p(q, 1, 0), p(q, 1, h), p(q, -1, h)], [dx * e, 0, dz * e]); }
  };
  BRIDGE_LEGS.forEach(([s, q], i) => {
    shell(V(s, front, 3.1), V(s, q, 3.1), 2.8, 2.8);
    const [x, z] = P(s, q);
    k.paint(CONCRETE); k.column(x, z, 0.8, 0.8, G, G + 3, 10);
    k.paint(STEEL); k.column(x, z, 2.1, 2.1, G + 2.9, G + 6.2, 12);
    // The telescopic part ends at the front door of whoever stands there
    const [a, b] = [V(s + 1, q + 0.6, 3), V(STANDS[i][0] - 2.6, STANDS[i][1] - 12.4, 2.75)];
    const m: P3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    shell(a, m, 2.7, 2.7); shell(m, b, 2.3, 2.4);
    k.paint(ORANGE); k.bar([m[0], G, m[2]], m, 0.45); k.bar(V(s + 5.5, q + 5.4, 0.45), V(s + 8.6, q + 2.6, 0.45), 0.7);
  });
}

function masts(k: Kit): void {
  for (const [s, q] of MASTS) {
    const [x, z] = P(s, q);
    k.paint(STEEL); k.column(x, z, 0.42, 0.2, G, G + 24, 8);
    block(k, s - 2.4, s + 2.4, q - 0.3, q + 0.3, 23.4, 23.7);
    for (let i = 0; i < 6; i++) { k.paint({ color: '#f5f6f2', day: 0.3, glow: '#fff6df' }); block(k, s - 2.3 + i * 0.8, s - 1.7 + i * 0.8, q + 0.2, q + 0.5, 22.9, 23.5); }
  }
}

export function airport(): Model {
  const [x, z] = toWorld(915, -500);
  const k = new Kit(x, z);
  roof(k);
  facade(k, true, s0, s1, front, 1, 3.6);
  facade(k, true, s0, s1, REAR, -1, 0);
  facade(k, false, REAR, front, s0, -1, 3.6);
  facade(k, false, REAR, front, s1, 1, 3.6);
  // Street side: leaning columns under the roof, doors, a canopy of glass
  for (let i = 0; i <= 12; i++) {
    const s = s0 + 4 + (i * (s1 - s0 - 8)) / 12;
    k.paint(FRAME);
    for (const e of [-2.6, 2.6]) k.bar(V(s, back + 4.5, 0), V(s + e, back + 1.5, roofY(s + e, back + 1.5) - 0.7), 0.42);
    k.paint(CONCRETE); { const [cx, cz] = P(s, back + 4.5); k.column(cx, cz, 0.55, 0.45, G, G + 0.8, 10); }
    if (i % 3 === 1) {
      k.paint({ color: '#eef3f5', glow: GLOW.white, day: 0.2 }, 1, 0.8); block(k, s - 3.2, s + 3.2, REAR - 1.6, REAR, 0, 3);
      k.paint(DARK); block(k, s - 1.5, s + 1.5, REAR - 1.66, REAR - 1.55, 0.05, 2.5);
      k.paint(ORANGE); block(k, s - 3.2, s + 3.2, REAR - 1.7, REAR, 3, 3.35);
    }
  }
  // Kerb of the drop-off zone, planters and benches
  k.paint(CONCRETE); block(k, s0, s1, back - 1.5, REAR, -0.3, 0.06);
  for (let s = s0 + 14; s < s1 - 6; s += 15.5) { k.paint(CONCRETE, 0.85); block(k, s - 1.6, s + 1.6, back + 0.4, back + 1.6, 0.05, 0.6); k.paint({ color: '#4c6a35' }); block(k, s - 1.4, s + 1.4, back + 0.55, back + 1.45, 0.6, 1.2); }
  // Plant on the roof
  for (let i = 0; i < 7; i++) { const [s, q] = [s0 + 20 + i * 26, -500 - (i % 2) * 16]; const y = roofY(s, q); k.paint(STEEL, 0.85); block(k, s - 2.4, s + 2.4, q - 1.5, q + 1.5, y - 0.8, y + 1.5); k.paint(DARK); block(k, s - 1.8, s + 1.8, q - 1, q + 1, y + 1.5, y + 1.7); }
  // Gates of the baggage hall
  for (let i = 0; i < 6; i++) { const s = s1 - 12 - i * 9; k.paint({ color: i % 2 ? '#e7e9ea' : '#4b5258', glow: i % 2 ? undefined : '#6b5a38' }); block(k, s - 2, s + 2, front - 0.1, front + 0.12, 0, 3.2); }
  bridges(k);
  masts(k);
  for (const [s, q, turn, livery] of PARKED) { aircraft(k, livery, stand(s, q, turn)); gear(k, stand(s, q, turn)); }
  for (const [kind, s, q, turn] of VEHICLES) vehicle(k, kind, stand(s, q, turn));
  // Chocks and cones by the stands, numbers of the gates on the wall
  for (const [s, q] of STANDS) for (const e of [-1, 1]) { const [cx, cz] = P(s + e * 19, q - 4); k.paint(ORANGE); k.column(cx, cz, 0.26, 0.04, G, G + 0.75, 6); }
  const at = (s: number, q: number, y: number): P3 => V(s, q, y);
  const signs: Sign[] = [
    { text: 'PORT LOTNICZY WROCŁAW', at: at((s0 + s1) / 2, REAR - 0.5, 7), along: [-ALONG[0], -ALONG[1]], height: 2.3, color: '#ffffff', glow: 1 },
    { text: 'ODLOTY', at: at(s0 + 45, REAR - 1.9, 4.5), along: [-ALONG[0], -ALONG[1]], height: 1.5, color: '#ffc21a', glow: 1 },
    { text: 'PRZYLOTY', at: at(s1 - 45, REAR - 1.9, 4.5), along: [-ALONG[0], -ALONG[1]], height: 1.5, color: '#ffc21a', glow: 1 },
    { text: 'WROCŁAW', at: at((s0 + s1) / 2, front + 0.5, 9.9), along: [ALONG[0], ALONG[1]], height: 2, color: '#ffffff', glow: 1 },
    ...STANDS.slice(0, 4).map(([s], i): Sign => ({ text: `${i + 1}`, at: at(s, front + 0.3, 4.4), along: [ALONG[0], ALONG[1]], height: 1.3, color: '#ffc21a', glow: 1 })),
  ];
  return { near: k.arrays(), ground: G, signs };
}

export function airportTower(far: boolean): Model {
  const [x, z] = toWorld(...TOWER);
  const k = new Kit(x, z);
  const n = far ? 8 : 16;
  k.paint(CONCRETE); k.column(x, z, 5.6, 5.2, G - 0.3, G + 7, n);
  k.paint({ color: '#d4d4cf' }); k.column(x, z, 3.1, 2.8, G + 7, G + 27, n);
  if (!far) {
    k.paint(GLASS); for (let y = 9; y < 26; y += 3.2) for (const e of [-1, 1]) { const [cx, cz] = P(TOWER[0], TOWER[1] + e * 2.85); k.box(cx, cz, ALONG[0], ALONG[1], 1, 0.5, G + y, G + y + 1.8); }
    k.paint(WALL); for (let i = 0; i < 8; i++) { const a = (i / 8) * 2 * Math.PI; k.bar([x + Math.cos(a) * 3, G + 7, z + Math.sin(a) * 3], [x + Math.cos(a) * 2.9, G + 27, z + Math.sin(a) * 2.9], 0.25); }
  }
  k.paint({ color: '#c3c6c8' }); k.column(x, z, 2.9, 5.6, G + 26, G + 29, n, false);
  k.column(x, z, 5.6, 5.6, G + 29, G + 31.4, n);
  k.paint(DARK); k.column(x, z, 6.3, 6.3, G + 31.3, G + 31.6, n);
  if (!far) { k.paint(FRAME); for (let i = 0; i < 20; i++) { const [a, b] = [i, i + 1].map((v): P3 => [x + Math.cos((v / 20) * 2 * Math.PI) * 6.2, G + 32.5, z + Math.sin((v / 20) * 2 * Math.PI) * 6.2]); k.bar(a, b, 0.07); k.bar(a, [a[0], G + 31.5, a[2]], 0.07); } }
  // The glass room leans out
  k.paint({ color: '#24414a', glow: '#3f6a5c', gloss: 0.8 }); k.column(x, z, 4.4, 5.3, G + 31.6, G + 35.2, n, false);
  if (!far) { k.paint(DARK); for (let i = 0; i < 16; i++) { const a = (i / 16) * 2 * Math.PI; k.bar([x + Math.cos(a) * 4.42, G + 31.6, z + Math.sin(a) * 4.42], [x + Math.cos(a) * 5.32, G + 35.2, z + Math.sin(a) * 5.32], 0.12); } }
  k.paint({ color: '#e8eaeb' }); k.column(x, z, 5.9, 5.9, G + 35.2, G + 35.9, n); k.slab(Array.from({ length: n }, (_, i) => [x + Math.cos((i / n) * 2 * Math.PI) * 5.9, z + Math.sin((i / n) * 2 * Math.PI) * 5.9] as const), G + 35.2, false);
  k.column(x, z, 1.6, 1.4, G + 35.9, G + 37.6, 8);
  for (const [i, e] of [[0, '#c4202b'], [1, '#f2f2f0'], [2, '#c4202b']] as const) { k.paint({ color: e }); k.column(x, z, 0.16, 0.14, G + 37.6 + i * 2, G + 39.6 + i * 2, 6); }
  k.paint({ color: '#ff3020', day: 0.7, glow: '#ff2a18' }); k.column(x, z, 0.35, 0.35, G + 43.6, G + 44.3, 6);
  return { near: k.arrays(), ground: G };
}
