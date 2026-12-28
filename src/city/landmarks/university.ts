import { Kit, ring, type P2, type P3, type Paint } from './kit';
import { gateWall, hipped, storeys, vault, type Gate } from './facade';
import type { Model } from './model';
import { axis, band, circle, edges, mid, scale, up } from './parts';
import { UNI_GATES } from './plans';
import { GLOW } from '../../utils/palette';

/**
 * Main building of the University: the long baroque college above the Oder with white pilasters under a dark copper
 * roof, the gate through it towards the bridge, and the Mathematical Tower with its statues over the blue door.
 */
const G = -11.25;
const CREAM: Paint = { color: '#e2c797', glow: '#4a3716' };
const PALE: Paint = { color: '#ece5d6', glow: '#46402f' };
const STONE: Paint = { color: '#cbbb9e', glow: '#33291a' };
const PLINTH: Paint = { color: '#a99c86', glow: '#1c1811' };
const SLATE: Paint = { color: '#4a4f56' };
const COPPER: Paint = { color: '#454d4e', glow: '#0a0c0c' };
const GLASS: Paint = { color: '#2f3842', glow: GLOW.amber, gloss: 0.6 };
const GOLD: Paint = { color: '#d9b045', glow: '#6a4d12' };
const BLUE: Paint = { color: '#1f6488', glow: '#0a2433' };

const [EAVES, RIDGE] = [20.5, 31.4];
const MAIN: P2[] = ring('-9279.1,2903.7 -9266.7,2896.4 -9246.4,2931.7 -9237.9,2944.2 -9209.8,2991.7 -9201,3009.5 -9185.3,3041.8 -9182,3047.3 -9193.7,3053.6 -9249.7,2955.9');
const SPINE: readonly [P2, P2] = [[-9268.6, 2907.7], [-9192.6, 3041.2]];
const NEAR: P2[] = ring('-9246.4,2931.7 -9234.2,2919.9 -9216.7,2922.5 -9237.9,2944.2');
/** Its roof runs on into that of the main wing */
const NEAR_ROOF: P2[] = ring('-9251.4,2936.7 -9234.2,2919.9 -9216.7,2922.5 -9242.9,2949.2');
const NEAR_SPINE: readonly [P2, P2] = [[-9249, 2945], [-9225.6, 2921.4]];
const HEAD: P2[] = ring('-9234.2,2919.9 -9236.6,2909 -9219.9,2908.4 -9216.7,2922.5');
const HEAD_SPINE: readonly [P2, P2] = [[-9225.6, 2924], [-9228.1, 2908.6]];
const TOWER = ring('-9217.1,3013.8 -9224.5,3001.1 -9210.2,2992 -9202.8,3005.2');
const EYE: P2 = [-9214.7, 3004];

const FLOORS = [G + 0.9, G + 4.6, G + 9, G + 13.4, G + 17.2, G + EAVES];
const LOOKS = [{ w: 1.2, sill: 0.9, head: 2.6 }, { w: 1.35, sill: 0.8, head: 3.5 }, { w: 1.35, sill: 0.7, head: 3.4 }, { w: 1.3, sill: 0.7, head: 2.8 }, { w: 1.2, sill: 0.7, head: 2.1 }];

export function university(far: boolean): Model {
  const k = new Kit(-9230, 2978);
  for (const [r, spine] of [[MAIN, SPINE], [NEAR, NEAR_SPINE], [HEAD, HEAD_SPINE]] as const) {
    for (const [a, b] of edges(r)) if (!inner(a, b)) wall(k, a, b, far);
    k.paint(SLATE); hipped(k, eaves(r === NEAR ? NEAR_ROOF : r), spine, G + EAVES, G + RIDGE - (r === MAIN ? 0 : 1.2), r === MAIN ? undefined : inner);
  }
  tower(k, far);
  if (far) return { near: k.arrays(), ground: G };
  gates(k);
  // Dormers in two long rows, chimneys on the ridge
  const l = axis(...SPINE);
  for (let i = 0; i < 12; i++) for (const side of [-1, 1]) {
    const s = 2 + i * 13.2;
    const c = l.at(s, side * 6.4);
    if (Math.hypot(c[0] - EYE[0], c[1] - EYE[1]) < 14 || (side > 0 === townSide() && Math.hypot(c[0] + 9240, c[1] - 2938) < 14)) continue;
    dormer(k, l, s, side);
  }
  for (const s of [6, 11, 16, 34, 39, 62, 84, 128, 134]) { const c = l.at(s, 1.4); k.paint(PALE, 0.9); k.box(c[0], c[1], SPINE[1][0] - SPINE[0][0], SPINE[1][1] - SPINE[0][1], 1.6, 0.9, G + RIDGE - 3, G + RIDGE + 1.7); }
  k.paint(COPPER, 0.8); k.bar(up(SPINE[0], G + RIDGE), up(SPINE[1], G + RIDGE), 0.35);
  return { near: k.arrays(), ground: G };
}

const townSide = (): boolean => axis(...SPINE).of([-9216, 2940])[1] > 0;

/** Where the wings meet there is no wall */
function inner(a: P2, b: P2): boolean {
  const [x, z] = mid(a, b);
  const hit = (px: number, pz: number, d: number) => Math.hypot(x - px, z - pz) < d;
  return hit(-9242.1, 2937.9, 1.6) || hit(-9225.5, 2921.2, 1.2) || hit(-9228.2, 2908.7, 1);
}
/** The roof stands out a little */
const eaves = (r: readonly P2[]): P2[] => (r === MAIN ? r.map((p) => { const l = axis(...SPINE); const [s, t] = l.of(p); return l.at(s < 0 ? s - 0.5 : s > l.length ? s + 0.5 : s, t * 1.06); }) : [...r]);

function wall(k: Kit, a: P2, b: P2, far: boolean): void {
  if (far) { k.paint(CREAM, 0.88); k.wall(a, b, G - 1, G + EAVES); return; }
  const l = axis(a, b);
  const gated = [riverGates(a, b), townGates(a, b)].find((g) => g.length);
  if (gated) {
    // The gate takes the ground floor of its stretch, windows go on beside it
    const s0 = Math.max(0, Math.min(...gated.map((g) => g.s - g.half)) - 1.4), s1 = Math.min(l.length, Math.max(...gated.map((g) => g.s + g.half)) + 1.4);
    const shifted = gated.map((g) => ({ ...g, s: g.s - s0 }));
    gateWall(k, l.at(s0), l.at(s1), G, FLOORS[1] + 1.2, STONE, shifted);
    for (const g of shifted) vault(k, l.at(s0), l.at(s1), G, g, 1.2, STONE);
    if (s0 > 0.1) foot(k, a, l.at(s0));
    if (l.length - s1 > 0.1) foot(k, l.at(s1), b);
    upper(k, a, b, [s0, s1]);
  } else { foot(k, a, b); upper(k, a, b); }
}

function foot(k: Kit, a: P2, b: P2): void {
  k.paint(PLINTH); k.wall(a, b, G - 1, FLOORS[0]);
  row(k, a, b, 0);
}
function row(k: Kit, a: P2, b: P2, i: number, y0 = FLOORS[i]): void {
  k.windows(a, b, y0, FLOORS[i + 1], i ? CREAM : STONE, { bay: 4.1, w: LOOKS[i].w, y0: FLOORS[i] + LOOKS[i].sill, y1: FLOORS[i] + LOOKS[i].head, glass: GLASS, frame: PALE, bars: i === 1 || i === 2 ? [2, 3] : undefined, lit: 0.45, deep: 0.35 }, i * 7 + a[0]);
}

function upper(k: Kit, a: P2, b: P2, gate?: readonly [number, number]): void {
  const l = axis(a, b);
  if (gate) {
    // Over the gate the arches reach into the first floor
    const [s0, s1] = gate;
    if (s0 > 0.1) row(k, a, l.at(s0), 1);
    if (l.length - s1 > 0.1) row(k, l.at(s1), b, 1);
    k.windows(l.at(s0), l.at(s1), FLOORS[1] + 1.2, FLOORS[2], CREAM, { bay: 4.1, w: 1.35, y0: FLOORS[1] + 1.8, y1: FLOORS[1] + 3.6, glass: GLASS, frame: PALE, lit: 0.6, deep: 0.35 }, 3);
  }
  for (let i = gate ? 2 : 1; i < 5; i++) row(k, a, b, i);
  if (l.length < 6) return;
  // White pilasters between the windows, with a capital each, and the cornice
  const n = Math.max(1, Math.round(l.length / 4.1));
  for (let i = 0; i <= n; i++) {
    const p = l.at((i / n) * (l.length - 0.8) + 0.4, 0.06);
    k.paint(PALE); k.box(p[0], p[1], b[0] - a[0], b[1] - a[1], 0.85, 0.3, FLOORS[1] + (gate ? 1.2 : 0), FLOORS[4] + 2.2);
    k.paint(STONE, 1.05); k.box(p[0], p[1], b[0] - a[0], b[1] - a[1], 1.15, 0.45, FLOORS[4] + 2.2, FLOORS[4] + 2.7);
  }
  const c = l.at(l.length / 2, 0.15);
  k.paint(PALE);
  k.box(c[0], c[1], b[0] - a[0], b[1] - a[1], l.length, 0.7, G + EAVES - 0.5, G + EAVES, true);
  const d = l.at(l.length / 2, 0.05);
  if (!gate) k.box(d[0], d[1], b[0] - a[0], b[1] - a[1], l.length, 0.35, FLOORS[1] - 0.15, FLOORS[1] + 0.15, true);
}

const LIST = [UNI_GATES.carriage, UNI_GATES.foot];
/** Where the axes of the gates cross the wall a-b */
function crossings(a: P2, b: P2): Gate[] {
  const l = axis(a, b);
  const out: Gate[] = [];
  for (const g of LIST) {
    const [ax, az, bx, bz] = g.pts;
    const [p, q] = [l.of([ax, az]), l.of([bx, bz])];
    if (p[1] > 0 === q[1] > 0) continue;
    const t = p[1] / (p[1] - q[1]);
    const s = p[0] + (q[0] - p[0]) * t;
    if (s - g.half > 0 && s + g.half < l.length) out.push({ s, half: g.half, top: g.top });
  }
  return out.sort((p, q) => p.s - q.s);
}
const riverSide = (a: P2, b: P2): boolean => axis(...SPINE).of(mid(a, b))[1] > 0 !== townSide();
const riverGates = (a: P2, b: P2): Gate[] => (riverSide(a, b) ? crossings(a, b) : []);
const townGates = (a: P2, b: P2): Gate[] => (riverSide(a, b) ? [] : crossings(a, b));

/** Walls and ceilings of both passages through the house */
function gates(k: Kit): void {
  for (const g of LIST) {
    const [ax, az, bx, bz] = g.pts;
    const l = axis([ax, az], [bx, bz]);
    const [s0, s1] = [2.4, l.length - 2.4];
    k.paint(CREAM, 0.7);
    for (const side of [-1, 1]) { const [p, q] = [l.at(s0, side * g.half), l.at(s1, side * g.half)]; const m = l.at(s0); k.face([up(p, G - 0.5), up(q, G - 0.5), up(q, G + g.top), up(p, G + g.top)], [m[0] - p[0], 0, m[1] - p[1]]); }
    k.paint(CREAM, 0.6); k.face([l.at(s0, -g.half), l.at(s1, -g.half), l.at(s1, g.half), l.at(s0, g.half)].map((p) => up(p, G + g.top)), [0, -1, 0]);
    // Lanterns under the vault
    for (const s of [l.length * 0.35, l.length * 0.65]) { const p = l.at(s); k.paint({ color: '#ffe2a8', glow: GLOW.amber }); k.column(p[0], p[1], 0.22, 0.22, G + g.top - 0.7, G + g.top - 0.2, 6); }
  }
}

function dormer(k: Kit, l: ReturnType<typeof axis>, s: number, side: number): void {
  const at = (t: number, u = 0): P2 => l.at(s + u, side * t);
  const [y, h] = [G + EAVES + 1, 2.6];
  const [a, b, c, d] = [at(6.9, -0.95), at(6.9, 0.95), at(3.4, 0.95), at(3.4, -0.95)];
  const to: P3 = [a[0] - d[0], 0, a[1] - d[1]];
  k.paint(PALE);
  k.face([up(a, y), up(b, y), up(b, y + h), up(a, y + h)], to);
  k.face([up(a, y), up(d, y), up(d, y + h), up(a, y + h)], [a[0] - b[0], 0, a[1] - b[1]]);
  k.face([up(b, y), up(c, y), up(c, y + h), up(b, y + h)], [b[0] - a[0], 0, b[1] - a[1]]);
  k.face([up(at(6.95, -1.25), y + h), up(at(6.95, 1.25), y + h), up(at(6.95), y + h + 1.5)], to);
  k.paint(SLATE);
  for (const u of [-1.25, 1.25]) k.face([up(at(6.95, u), y + h), up(at(6.95), y + h + 1.5), up(at(1.8), y + h + 1.5), up(at(3, u), y + h)], [0, 1, 0]);
  k.paint(GLASS, 1, 0.3); k.face([up(at(6.97, -0.5), y + 0.5), up(at(6.97, 0.5), y + 0.5), up(at(6.97, 0.5), y + 2.1), up(at(6.97, -0.5), y + 2.1)], to);
}

/** The Mathematical Tower: portal, two floors of windows over the roof, statues, octagon and dome */
function tower(k: Kit, far: boolean): void {
  const [y0, y1] = [G + EAVES - 0.2, G + 31.7];
  for (const [a, b] of edges(TOWER)) {
    if (far) { k.paint(PALE, 0.93); k.wall(a, b, y0, y1); continue; }
    storeys(k, a, b, [y0, y0 + 5.6, y1 - 0.7], CREAM, { bay: 4.4, w: 1.7, sill: 1.4, head: 4.1, glass: GLASS, frame: PALE, bars: [3, 3], lit: 0.8, deep: 0.35 }, 4);
    const l = axis(a, b);
    for (const f of [0.04, 0.33, 0.67, 0.96]) {
      const p = l.at(f * l.length, 0.12);
      k.paint(PALE); k.box(p[0], p[1], b[0] - a[0], b[1] - a[1], 1.2, 0.5, y0, y1 - 1.7);
      k.paint(STONE, 0.9); k.box(p[0], p[1], b[0] - a[0], b[1] - a[1], 1.5, 0.7, y1 - 1.7, y1 - 0.7);
    }
  }
  k.paint(PALE); band(k, TOWER, y1 - 0.7, y1, 1.08);
  k.paint(COPPER); k.slab(scale(TOWER, 1.07), y1 + 0.02);
  if (!far) {
    // Balustrade, and a faculty in stone at every corner
    const r = scale(TOWER, 1.02);
    for (const [a, b] of edges(r)) { k.paint(PALE); k.bar(up(a, y1 + 1), up(b, y1 + 1), 0.22); const l = axis(a, b); for (let i = 1; i < 14; i++) k.bar(up(l.at((i * l.length) / 14), y1), up(l.at((i * l.length) / 14), y1 + 1), 0.16); }
    for (const p of r) {
      k.paint(PALE); k.box(p[0], p[1], 1, 0, 1.2, 1.2, y1, y1 + 1.3);
      k.paint(STONE, 0.95); k.column(p[0], p[1], 0.6, 0.38, y1 + 1.3, y1 + 2.9, 7); k.column(p[0], p[1], 0.42, 0.3, y1 + 2.9, y1 + 3.5, 6); k.column(p[0], p[1], 0.24, 0.18, y1 + 3.5, y1 + 4, 6);
      k.bar([p[0], y1 + 3.2, p[1]], [p[0] + 0.7, y1 + 3.9, p[1] + 0.3], 0.18);
    }
    portal(k);
  }
  const oct = circle(EYE[0], EYE[1], 3.5, 8, 0.5);
  for (const [a, b] of edges(oct)) {
    if (far) { k.paint(PALE, 0.93); k.wall(a, b, y1, y1 + 7); continue; }
    k.windows(a, b, y1, y1 + 7, PALE, { bay: 3, max: 1, w: 1.2, y0: y1 + 1.6, y1: y1 + 5.2, rise: 0.6, glass: GLASS, frame: STONE, bars: [2, 3], lit: 0.9, deep: 0.3 }, 2);
  }
  k.paint(PALE); band(k, oct, y1 + 6.4, y1 + 7, 1.12);
  k.paint(COPPER);
  k.column(EYE[0], EYE[1], 3.7, 3.1, y1 + 7, y1 + 8.6, 8, false); k.column(EYE[0], EYE[1], 3.1, 1.5, y1 + 8.6, y1 + 10.6, 8);
  k.column(EYE[0], EYE[1], 1.3, 1.2, y1 + 10.6, y1 + 13, 8); k.column(EYE[0], EYE[1], 1.7, 0.7, y1 + 13, y1 + 14.4, 8); k.column(EYE[0], EYE[1], 0.5, 0.05, y1 + 14.4, y1 + 16.6, 6);
  if (far) return;
  // Armillary sphere
  k.paint(GOLD);
  for (const tilt of [0, 1.1, 2.1]) for (let i = 0; i < 10; i++) {
    const at = (n: number): P3 => { const w = (n / 10) * 2 * Math.PI; return [EYE[0] + Math.cos(w) * Math.cos(tilt) * 0.9, y1 + 17 + Math.sin(w) * 0.9, EYE[1] + Math.cos(w) * Math.sin(tilt) * 0.9]; };
    k.bar(at(i), at(i + 1), 0.09);
  }
}

/** Blue and gold door between columns under a curved gable, on the side of the square */
function portal(k: Kit): void {
  const l = axis([-9202.8, 3005.2], [-9210.2, 2992]);
  const flip = l.of(EYE)[1] < 0 ? 1 : -1;
  const m = l.length / 2;
  const at = (s: number, t: number): P2 => l.at(m + s, (t + 1) * flip);
  const [u, v] = [at(1, 0), at(0, 0)];
  const [dx, dz] = [u[0] - v[0], u[1] - v[1]];
  const o = at(0, 1);
  const to: P3 = [o[0] - v[0], 0, o[1] - v[1]];
  k.paint(STONE);
  for (const s of [-3.1, 3.1]) { const p = at(s, 0.1); k.box(p[0], p[1], dx, dz, 1.7, 1.6, G - 0.4, G + 1.3); k.paint(PALE); for (const e of [-0.45, 0.45]) { const q = at(s + e, 0.45); k.column(q[0], q[1], 0.33, 0.27, G + 1.3, G + 6.2, 8); } k.paint(STONE); k.box(p[0], p[1], dx, dz, 1.9, 1.7, G + 6.2, G + 7, true); }
  const wallAt = at(0, -0.35);
  k.paint(PALE); k.box(wallAt[0], wallAt[1], dx, dz, 6.6, 0.6, G - 0.4, G + 7.2);
  // Leaves of the door with gilded panels, the grille over them
  const flat = (s0: number, s1: number, y0: number, y1: number, t: number) => { const [p, q] = [at(s0, t), at(s1, t)]; k.face([up(p, G + y0), up(q, G + y0), up(q, G + y1), up(p, G + y1)], to); };
  k.paint(BLUE); flat(-1.6, 1.6, 0, 4.4, 0);
  k.paint(GOLD);
  for (const s of [-0.8, 0.8]) for (const [y0, y1] of [[0.4, 1.2], [1.5, 2.5], [2.8, 3.9]]) { flat(s - 0.55, s + 0.55, y0, y0 + 0.08, 0.03); flat(s - 0.55, s + 0.55, y1 - 0.08, y1, 0.03); flat(s - 0.55, s - 0.47, y0, y1, 0.03); flat(s + 0.47, s + 0.55, y0, y1, 0.03); flat(s - 0.2, s + 0.2, y0 + 0.25, y1 - 0.25, 0.03); }
  k.paint({ color: '#33424c', glow: GLOW.warm });
  k.face([...Array.from({ length: 9 }, (_, i) => { const w = (i / 8) * Math.PI; return up(at(Math.cos(w) * 1.6, 0), G + 4.5 + Math.sin(w) * 1.6); })], to);
  // Curved gable
  k.paint(STONE, 1.05);
  for (let i = 0; i < 8; i++) { const p = (n: number): P3 => { const w = (n / 8) * Math.PI; return up(at(Math.cos(w) * 4.2, 0.3), G + 7.1 + Math.sin(w) * 1.7); }; k.bar(p(i), p(i + 1), 0.5); }
  k.paint(CREAM); k.face(Array.from({ length: 9 }, (_, i) => { const w = (i / 8) * Math.PI; return up(at(Math.cos(w) * 4, 0.05), G + 7 + Math.sin(w) * 1.6); }), to);
  k.paint(GOLD); const c = at(0, 0.2); k.column(c[0], c[1], 0.5, 0.35, G + 7.3, G + 8.4, 6);
  const step = at(0, 0.6); k.paint(STONE, 0.85); k.box(step[0], step[1], dx, dz, 5.4, 1.6, G - 0.4, G + 0.15);
}
