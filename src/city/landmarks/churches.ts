import { hipped } from './facade';
import { Kit, lerp, ring, type Openings, type P2, type Paint } from './kit';
import type { Model } from './model';
import { axis, band, circle, dome, edges, helm, pitched, scale, up } from './parts';
import { GLOW } from '../../utils/palette';

/**
 * Three brick churches: St Mary Magdalene's with the Penitents' Bridge between its towers, St Mary's on the Sand under
 * one huge roof, and the Holy Cross with its needle of a spire. Outlines from OpenStreetMap.
 */
export const BRICK: Paint = { color: '#8d5a48', glow: '#2b1409' };
export const OLD: Paint = { color: '#744b3f', glow: '#241008' };
export const STONE: Paint = { color: '#c4ad8c', glow: '#33260f' };
export const TILE: Paint = { color: '#b4573a' };
export const COPPER: Paint = { color: '#82ad9f', glow: '#0c1a16' };
export const LEAD: Paint = { color: '#6d6a64' };
const PLASTER: Paint = { color: '#e2dccd', glow: '#33291c' };
export const GLASS: Paint = { color: '#27313c', glow: GLOW.amber, gloss: 0.5 };
export const GOLD: Paint = { color: '#d2ab48', glow: '#4a3510' };

export type Quad = readonly [P2, P2, P2, P2];
export type Look = Omit<Openings, 'glass'>;
export type Wall = (a: P2, b: P2, y0: number, y1: number, o?: Look, paint?: Paint) => void;
export const long = (a: P2, b: P2) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Walls with pointed windows, plain ones from afar; heights count from the ground of the church */
export const masonry = (k: Kit, g: number, far: boolean): Wall => (a, b, y0, y1, o, paint = BRICK) => {
  if (far || !o) { k.paint(paint); k.wall(a, b, g + y0, g + y1); return; }
  k.windows(a, b, g + y0, g + y1, paint, { glass: GLASS, frame: STONE, lit: 0.5, deep: 0.45, pointed: true, ...o, y0: g + o.y0, y1: g + o.y1 }, a[0]);
};

/** Buttress at `p` that stands out towards (dx, dz), with a sloping top */
export function prop(k: Kit, p: P2, dx: number, dz: number, y0: number, y1: number, deep = 1.7, wide = 1): void {
  const l = Math.hypot(dx, dz);
  const [ux, uz] = [dx / l, dz / l];
  k.paint(OLD); k.box(p[0] + ux * deep * 0.5, p[1] + uz * deep * 0.5, ux, uz, deep, wide, y0, y0 + (y1 - y0) * 0.6);
  k.paint(STONE); k.box(p[0] + ux * deep * 0.5, p[1] + uz * deep * 0.5, ux, uz, deep + 0.15, wide + 0.15, y0 + (y1 - y0) * 0.6, y0 + (y1 - y0) * 0.6 + 0.25);
  k.paint(OLD); k.box(p[0] + ux * deep * 0.3, p[1] + uz * deep * 0.3, ux, uz, deep * 0.6, wide, y0 + (y1 - y0) * 0.6, y1);
  k.paint(STONE); k.box(p[0] + ux * deep * 0.3, p[1] + uz * deep * 0.3, ux, uz, deep * 0.6 + 0.15, wide + 0.15, y1, y1 + 0.25);
}

/** Square tower in stages: foot, top, foot and head of the windows, their width and spacing */
export function stages(k: Kit, g: number, r: readonly P2[], list: ReadonlyArray<readonly [number, number, number, number, number, number]>, wall: Wall, far: boolean): void {
  list.forEach(([y0, y1, w0, w1, w, bay], i) => {
    const s = scale(r, 1 - i * 0.015);
    for (const [a, b] of edges(s)) wall(a, b, y0, y1, { bay, max: Math.max(1, Math.round(long(a, b) / bay)), w, y0: w0, y1: w1, rise: w * 0.85, bars: [2, 3], deep: 0.6, lit: 0.25 }, i % 2 ? BRICK : OLD);
    if (!far) { k.paint(STONE); band(k, s, g + y1 - 0.35, g + y1 + 0.1, 1.04); }
  });
}

/** Corner piers of a tower */
export function corners(k: Kit, r: readonly P2[], y0: number, y1: number, d: number): void {
  for (const p of r) { k.paint(OLD, 0.95); k.box(p[0], p[1], r[1][0] - r[0][0], r[1][1] - r[0][1], d, d, y0, y1 - d); k.paint(STONE); k.column(p[0], p[1], d * 0.7, 0.1, y1 - d, y1, 4); }
}

/** Roofs of aisles lean on the nave: `half` is where they start, `y0` at their outer edge, `y1` at the nave */
export function lean(k: Kit, g: number, line: ReturnType<typeof axis>, half: number, r: readonly P2[], y0: number, y1: number, wall: Wall, o: Look, foot = -2): void {
  const across = (p: P2) => Math.abs(line.of(p)[1]);
  const reach = Math.max(...r.map(across));
  const top = (x: number, z: number) => g + lerp(y1, y0, Math.min(1, Math.max(0, (across([x, z]) - half) / (reach - half))));
  for (const [a, b] of edges(r)) {
    if (across(a) < half + 0.3 && across(b) < half + 0.3) continue;
    wall(a, b, foot, y0, long(a, b) > o.w + 1.2 ? o : undefined);
    k.paint(BRICK);
    k.face([up(a, g + y0), up(b, g + y0), up(b, top(b[0], b[1])), up(a, top(a[0], a[1]))], [b[1] - a[1], 0, a[0] - b[0]]);
  }
  k.paint(TILE); k.slab(r, top);
}

const M = -7.9;
const M_SOUTH = ring('-8737,2835.9 -8728.2,2837.7 -8727.8,2836 -8725.8,2836.4 -8726.3,2838.7 -8721.6,2839.7 -8715.5,2840.8 -8718.9,2856.6 -8720.4,2863.7 -8726.8,2892.9 -8729.4,2894.3 -8740.1,2893.6');
const M_NORTH = ring('-8737,2835.9 -8743.7,2835.1 -8750.1,2833.8 -8757.4,2832.5 -8758.9,2837.5 -8759.4,2839.8 -8760.4,2844.8 -8760.9,2847.5 -8761.4,2849.7 -8762,2853.1 -8760.6,2855.3 -8756.4,2856.3 -8758.6,2866.3 -8760.1,2872.6 -8760.7,2875.3 -8761.8,2880.6 -8764,2890 -8749.4,2892.9');
const M_TOWERS: Quad[] = [[[-8740.4, 2899.7], [-8739.2, 2893.5], [-8730.6, 2895.2], [-8731.9, 2901.5]], [[-8759.9, 2896.2], [-8758.5, 2889.4], [-8749.6, 2891.2], [-8751, 2898.1]]];

export function magdalena(far: boolean): Model {
  const k = new Kit(-8740, 2867);
  const g = M;
  const wall = masonry(k, g, far);
  const line = axis([-8745.8, 2899.3], [-8732.6, 2836.8]);
  const [n, L, H] = [line.at, line.length, 4.9];
  const nave: Quad = [n(0, -H), n(0, H), n(L, H), n(L, -H)];
  for (const [a, b] of edges(nave)) wall(a, b, -2, 21.5, long(a, b) > 20 ? { bay: 6.2, w: 2, y0: 16.6, y1: 20.6, rise: 1.6, bars: [3, 2] } : { bay: 9, max: 1, w: 3.8, y0: 8, y1: 19, rise: 3, bars: [4, 5] });
  pitched(k, scale(nave, 1.02) as unknown as Quad, g + 21.4, g + 32.5, TILE, BRICK);
  const LOW: Look = { bay: 5.6, w: 1.8, y0: 3.4, y1: 10, rise: 1.6, bars: [3, 4] };
  for (const r of [M_SOUTH, M_NORTH]) lean(k, g, line, H, r, 11.7, 16.2, wall, LOW);

  M_TOWERS.forEach((t, i) => {
    stages(k, g, t, [[-2, 12, 5, 10, 1.6, 9], [12, 22, 14.5, 20, 1.4, 4], [22, 32, 24.5, 30, 1.4, 4], [32, 43, 34, 41, 1.8, 4.2]], wall, far);
    const crown = scale(t, 0.98);
    k.paint(STONE); band(k, crown, g + 43, g + 43.8, 1.08);
    k.paint(i ? TILE : COPPER); helm(k, crown, g + 43.8, g + 47.4, 0.96);
    if (far) return;
    corners(k, t, g - 2, g + 33, 1.7);
    for (const p of crown) { k.paint(STONE); k.column(p[0], p[1], 0.5, 0, g + 43.8, g + 46, 4); }
  });
  // Penitents' Bridge: a footway with railings from tower to tower
  const bridge = axis([-8739.6, 2896], [-8751, 2893.7]);
  const m = bridge.at(bridge.length / 2);
  k.paint({ color: '#602f27' });
  k.box(m[0], m[1], bridge.at(1)[0] - bridge.at(0)[0], bridge.at(1)[1] - bridge.at(0)[1], bridge.length + 1, 2.6, g + 34.2, g + 34.9, true);
  if (!far) {
    k.paint(LEAD);
    for (const t of [-1.2, 1.2]) {
      for (const y of [35.5, 36.1]) k.bar(up(bridge.at(0, t), g + y), up(bridge.at(bridge.length, t), g + y), 0.08);
      for (let s = 0.5; s < bridge.length; s += 1.2) k.bar(up(bridge.at(s, t), g + 34.9), up(bridge.at(s, t), g + 36.1), 0.08);
      // Shallow arch underneath
      for (let i = 0; i < 6; i++) { const at = (j: number) => up(bridge.at((bridge.length * j) / 6, t), g + 33 + 1.2 * Math.sin((Math.PI * j) / 6)); k.bar(at(i), at(i + 1), 0.3); }
    }
    // West front between the towers
    const [p, q] = [n(-0.1, -4.6), n(-0.1, 4.6)];
    const [a, b] = edges([p, q, n(8)]).find(([u, v]) => u !== n(8) && line.of(u)[0] < 1 && line.of(v)[0] < 1)!;
    k.windows(a, b, g, g + 21, BRICK, { bay: 9, max: 1, w: 4.2, y0: g + 8, y1: g + 19, rise: 3.4, pointed: true, deep: 0.5, glass: GLASS, frame: STONE, bars: [4, 5], lit: 1 });
    // The Romanesque portal from Ołbin on the south side
    const s = axis([-8720.4, 2863.7], [-8726.8, 2892.9]);
    const out = Math.sign(s.of(n(8))[1]) * -1.4;
    const porch: Quad = [s.at(9.5), s.at(16.5), s.at(16.5, out), s.at(9.5, out)];
    for (const [u, v] of edges(porch)) k.windows(u, v, g - 1, g + 7, STONE, { bay: 7, max: 1, w: 3, y0: g, y1: g + 5.4, rise: 1.5, deep: 0.9, glass: { color: '#3a2416', glow: GLOW.amber }, lit: 1 });
    pitched(k, [porch[3], porch[2], porch[1], porch[0]], g + 7, g + 9, TILE, STONE);
    // Turret over the choir
    const w = n(L - 14);
    k.paint(COPPER); k.column(w[0], w[1], 0.9, 0.8, g + 31, g + 35, 6); k.column(w[0], w[1], 1.1, 0, g + 35, g + 40, 6);
  }
  return { near: k.arrays(), ground: g };
}

const S = -9.9;
const SAND = ring('-9355.7,2484.7 -9328.9,2425.2 -9325.3,2423.6 -9322.7,2424.6 -9317.3,2422 -9311.8,2423.5 -9309.3,2428.4 -9306.6,2431.6 -9305.2,2435.5 -9332.7,2495');
const SAND_TOWER: Quad = [[-9343.6, 2498.9], [-9340, 2489.2], [-9330.5, 2493.4], [-9334.9, 2503.1]];
const SAND_STUMP: Quad = [[-9349, 2496.5], [-9362.4, 2490.2], [-9357.6, 2479.4], [-9344.2, 2485.5]];

export function piasek(far: boolean): Model {
  const k = new Kit(-9330, 2461);
  const g = S;
  const wall = masonry(k, g, far);
  const line = axis([-9344.2, 2489.9], [-9316.8, 2430.6]);
  const [n, L] = [line.at, line.length];
  const [EAVES, TOP] = [25, 40];
  for (const [a, b] of edges(SAND)) {
    const l = long(a, b);
    wall(a, b, -4, EAVES, l > 30 ? { bay: 5.4, w: 2.3, y0: 7, y1: 22, rise: 2, bars: [3, 8] } : l > 3.2 && l < 12 ? { bay: 7, max: 1, w: 1.9, y0: 7, y1: 22, rise: 1.6, bars: [2, 8] } : undefined);
  }
  const ridge: readonly [P2, P2] = [n(0), n(L - 11)];
  const west = (a: P2, b: P2) => line.of(a)[0] < 2 && line.of(b)[0] < 2;
  k.paint(TILE); hipped(k, scale(SAND, 1.02), ridge, g + EAVES - 0.2, g + TOP, west);
  const [w0, w1] = [SAND[0], SAND[SAND.length - 1]];
  const back = [n(0)[0] - n(1)[0], n(0)[1] - n(1)[1]];
  k.paint(BRICK); k.face([up(w0, g + EAVES), up(w1, g + EAVES), up(ridge[0], g + TOP)], [back[0], 0, back[1]]);

  stages(k, g, SAND_TOWER, [[-2, 14, 5, 11, 1.8, 9], [14, 27, 17, 24, 1.6, 9], [27, 36, 29, 34, 1.5, 9], [36, 45.5, 38, 43.5, 2.2, 9]], wall, far);
  k.paint(TILE); helm(k, scale(SAND_TOWER, 0.955), g + 45.5, g + 50.5, 1.12);
  for (const [a, b] of edges(SAND_STUMP)) wall(a, b, -4, 27.5, { bay: 12, max: 1, w: 1.5, y0: 12, y1: 18, rise: 1.2, bars: [2, 3] }, OLD);
  k.paint(TILE); helm(k, SAND_STUMP, g + 27.5, g + 34, 1.06);
  if (far) return { near: k.arrays(), ground: g };

  k.paint(GOLD); const t = SAND_TOWER.reduce((s, p) => [s[0] + p[0] / 4, s[1] + p[1] / 4], [0, 0]); k.bar([t[0], g + 50, t[1]], [t[0], g + 53, t[1]], 0.14);
  corners(k, SAND_TOWER, g - 2, g + 30, 1.8);
  // Buttresses between the windows and small dormers above them
  const u = n(1), v = n(0);
  for (const e of [-1, 1]) for (let i = 0; i < 11; i++) {
    const s = 3.6 + i * 5.45;
    const p = n(s, e * 12.5), q = n(s, e * 13.5);
    prop(k, p, q[0] - p[0], q[1] - p[1], g - 4, g + 23.6, 1.6, 0.95);
    if (i % 3 === 1) { const d = n(s, e * 9.6); k.paint(PLASTER); k.box(d[0], d[1], u[0] - v[0], u[1] - v[1], 1.1, 1.6, g + 27, g + 29.6); k.paint(LEAD); k.box(d[0], d[1], u[0] - v[0], u[1] - v[1], 1.5, 2, g + 29.6, g + 29.9); }
  }
  // White chapels under dark roofs along the northern side
  for (const [s, r] of [[15, 2.9], [25.5, 3.1], [35.5, 2.8], [46.5, 2.9]]) {
    const c = n(s, (line.of([-9349, 2464])[1] > 0 ? 1 : -1) * 13.6);
    const o = circle(c[0], c[1], r, 8, 0.5);
    for (const [a, b] of edges(o)) wall(a, b, -4, 6.6, { bay: 3, max: 1, w: 1.1, y0: 1.6, y1: 5, rise: 0.9 }, PLASTER);
    k.paint(LEAD); helm(k, o, g + 6.6, g + 9.6, 1.08);
  }
  return { near: k.arrays(), ground: g };
}

const C = -10.4;
const CROSS_CHOIR = ring('-9368.6,2256 -9368.6,2234.1 -9372.3,2230.3 -9377,2230.1 -9380.9,2233.9 -9381.3,2256');
const CROSS_ARMS = ring('-9359.7,2255.9 -9392.4,2254.9 -9395.1,2260.5 -9392.7,2266.2 -9360,2267.2 -9356.3,2264.8 -9356.1,2259.8');
const CROSS_HALL = ring('-9363.6,2267 -9363.9,2292.6 -9388.4,2291.3 -9387.9,2266.3');
const CROSS_TOWER: Quad = [[-9364.9, 2266.1], [-9358.8, 2266.7], [-9358.9, 2272.9], [-9365.2, 2272.8]];
const CROSS_TWIN: Quad = [[-9387.9, 2267.2], [-9392.6, 2267], [-9392.9, 2272.6], [-9388, 2272.8]];

export function holyCross(far: boolean): Model {
  const k = new Kit(-9375, 2261);
  const g = C;
  const wall = masonry(k, g, far);
  const [EAVES, TOP] = [25.5, 38.5];
  const TALL: Look = { bay: 5.3, w: 2, y0: 9, y1: 23, rise: 1.8, bars: [3, 8] };
  const NARROW: Look = { bay: 6, max: 1, w: 1.7, y0: 9, y1: 23, rise: 1.5, bars: [2, 8] };
  const part = (r: readonly P2[], ridge: readonly [P2, P2]) => {
    for (const [a, b] of edges(r)) wall(a, b, -3, EAVES, long(a, b) > 7 ? TALL : NARROW);
    k.paint(TILE); hipped(k, scale(r, 1.02), ridge, g + EAVES - 0.2, g + TOP);
  };
  part(CROSS_CHOIR, [[-9375.2, 2266], [-9374.7, 2235]]);
  part(CROSS_ARMS, [[-9361, 2261.5], [-9390.5, 2260.7]]);
  // The hall of three naves: the middle one as high as the choir, the others under roofs that lean on it
  const line = axis([-9376, 2293], [-9375.3, 2262]);
  const n = line.at;
  const mid: Quad = [n(0.6, -6.2), n(0.6, 6.2), n(30, 6.2), n(30, -6.2)];
  for (const [a, b] of edges(mid)) wall(a, b, 20, EAVES);
  pitched(k, mid, g + EAVES - 0.1, g + TOP, TILE, BRICK);
  for (const [a, b] of edges(CROSS_HALL)) wall(a, b, -3, 20.5, { bay: 5.2, w: 1.9, y0: 8, y1: 18.6, rise: 1.7, bars: [3, 6] });
  k.paint(TILE);
  const top = (x: number, z: number) => g + lerp(25.6, 20.4, Math.min(1, Math.max(0, (Math.abs(line.of([x, z])[1]) - 6.2) / 6)));
  for (const e of [-1, 1]) k.slab([n(0.6, e * 6.2), n(26, e * 6.2), n(26, e * 12.4), n(0.6, e * 12.4)], top);
  for (const e of [-1, 1]) for (const s of [0.6, 26]) { k.paint(BRICK); k.sheet([up(n(s, e * 6.2), g + 20), up(n(s, e * 12.4), g + 20), up(n(s, e * 12.4), g + 20.4), up(n(s, e * 6.2), g + 25.6)], [0, 0, 1]); }

  // Southern tower with its copper needle, the northern one stayed low under a steep grey roof
  stages(k, g, CROSS_TOWER, [[-3, 14, 5, 11, 1.2, 8], [14, 28, 17, 25, 1.3, 8], [28, 38, 30, 36, 1.3, 3.2], [38, 47, 39.5, 45.5, 1.3, 3.2]], wall, far);
  const c: P2 = [-9362, 2269.6];
  k.paint(STONE); band(k, scale(CROSS_TOWER, 0.96), g + 47, g + 48, 1.1);
  k.paint(COPPER); k.column(c[0], c[1], 2.9, 2.5, g + 48, g + 51.5, 8);
  k.paint(COPPER, 0.85); k.column(c[0], c[1], 2.2, 2.1, g + 51.5, g + 55, 8);
  k.paint(COPPER); k.column(c[0], c[1], 2.5, 0.12, g + 55, g + 77.5, 8);
  k.paint(GOLD); k.column(c[0], c[1], 0.35, 0.35, g + 77.4, g + 78.1, 6); k.bar([c[0], g + 78, c[1]], [c[0], g + 80, c[1]], 0.12);
  stages(k, g, CROSS_TWIN, [[-3, 14, 5, 11, 1, 8], [14, 28, 17, 25, 1.1, 8], [28, 36, 30, 34.5, 1.1, 8]], wall, far);
  k.paint(LEAD); helm(k, CROSS_TWIN, g + 36, g + 46, 1.06);
  if (far) return { near: k.arrays(), ground: g };
  for (let i = 0; i < 4; i++) {
    const z = 2238.4 + i * 5.6;
    if (z < 2253) { prop(k, [-9368.7, z], 1, 0, g - 3, g + 24, 2.6, 1.3); prop(k, [-9381, z], -1, 0, g - 3, g + 24, 2.6, 1.3); }
    for (const e of [-1, 1]) if (i) { const p = n(1 + i * 5.2, e * 12.2), q = n(1 + i * 5.2, e * 13.2); prop(k, p, q[0] - p[0], q[1] - p[1], g - 3, g + 18.8, 2.4, 1.3); }
  }
  for (const [r, m] of [[CROSS_CHOIR.slice(1, 5), [-9374.7, 2236]], [[...CROSS_ARMS.slice(1, 4)], [-9389, 2260.7]], [[CROSS_ARMS[0], CROSS_ARMS[6], CROSS_ARMS[5]], [-9362, 2261.5]]] as Array<[P2[], P2]>) for (const p of r) prop(k, p, p[0] - m[0], p[1] - m[1], g - 3, g + 24, 2.2, 1.2);
  // Steps up to the western door of the upper church
  const [a, b] = edges(CROSS_HALL).find(([p, q]) => p[1] > 2289 && q[1] > 2289)!;
  const f = axis(a, b);
  const door = [f.at(f.length / 2 - 2.6, 1.4), f.at(f.length / 2 + 2.6, 1.4)] as const;
  k.windows(door[0], door[1], g - 2, g + 9.5, STONE, { bay: 6, max: 1, w: 2.8, y0: g + 2.4, y1: g + 7.8, rise: 2, pointed: true, deep: 0.8, glass: { color: '#3a2416', glow: GLOW.amber }, lit: 1 });
  k.paint(STONE); k.box(...f.at(f.length / 2, 0.68), b[0] - a[0], b[1] - a[1], 5.2, 1.3, g - 2, g + 9.5);
  for (let i = 0; i < 6; i++) k.box(...f.at(f.length / 2, 1.8 + i * 0.4), b[0] - a[0], b[1] - a[1], 5.2 + i * 0.3, 0.5, g - 2, g + 2.3 - i * 0.45);
  const w = CROSS_CHOIR[3];
  dome(k, w[0] + 2.4, 2262, 1.1, g + TOP - 0.6, 1.4, COPPER, COPPER);
  return { near: k.arrays(), ground: g };
}
