import type { Kit, P3, Paint } from '../city/landmarks/kit';
import { GLOW } from '../utils/palette';
import type { Vehicle } from './plan';

/**
 * A twin-jet airliner, 38 m long, and the vehicles around it. In their own axes: z ahead, x to the left, y = 0 the
 * ground; `at` puts a point of them where the model stands.
 */
export type Place = (x: number, y: number, z: number) => P3;
export const own: Place = (x, y, z) => [x, y, z];
/** `dx`, `dz`: where the nose points in the world */
export const placed = (x: number, y: number, z: number, dx: number, dz: number): Place => (a, b, c) => [x + dz * a + dx * c, y + b, z - dx * a + dz * c];

interface Livery { body: string; belly: string; tail: string; stripe: string; engine: string }
/** Airlines that do not exist */
export const LIVERIES: readonly Livery[] = [
  { body: '#eef1f4', belly: '#b9c0c7', tail: '#14366f', stripe: '#14366f', engine: '#14366f' },
  { body: '#f3f0ea', belly: '#c7c2b8', tail: '#c4202b', stripe: '#c4202b', engine: '#e9e6e0' },
  { body: '#f6f6f2', belly: '#0f8f8a', tail: '#0f8f8a', stripe: '#f2b21b', engine: '#0f8f8a' },
  { body: '#f2c21a', belly: '#d6a90f', tail: '#1d2230', stripe: '#1d2230', engine: '#1d2230' },
];
const GLASS: Paint = { color: '#1c252e', glow: GLOW.warm, gloss: 0.6 };
const COCKPIT: Paint = { color: '#151c24', glow: '#3a3120', gloss: 0.8 };
const METAL: Paint = { color: '#b4bac0', gloss: 0.5 };
const GREY: Paint = { color: '#c3c9ce', gloss: 0.3 };
const DARK: Paint = { color: '#25282c' };
const RUBBER: Paint = { color: '#1a1b1d' };

const mean = (r: readonly P3[]): P3 => [0, 1, 2].map((i) => r.reduce((n, p) => n + p[i], 0) / r.length) as unknown as P3;
const away = (p: readonly P3[], from: P3): P3 => { const m = mean(p); return [m[0] - from[0], m[1] - from[1], m[2] - from[2]]; };

/** Skin over cross-sections with the same number of points, closed at both ends */
function skin(k: Kit, rings: ReadonlyArray<readonly P3[]>, paint?: (i: number, n: number) => Paint): void {
  for (let n = 1; n < rings.length; n++) {
    const [a, b] = [rings[n - 1], rings[n]];
    const c = mean([...a, ...b]);
    for (let i = 0; i < a.length; i++) {
      const j = (i + 1) % a.length;
      if (paint) k.paint(paint(i, n));
      const f = [a[i], a[j], b[j], b[i]];
      k.face(f, away(f, c));
    }
  }
  const c = mean([mean(rings[0]), mean(rings[rings.length - 1])]);
  for (const n of [0, rings.length - 1]) { if (paint) k.paint(paint(0, n)); k.face(rings[n], away(rings[n], c)); }
}

const SIDES = 16;
/** Tube around the z axis: z, radius, height of its middle. A facet of it is upright on either side, for the windows */
const tube = (at: Place, x: number, z: number, r: number, y: number, n = SIDES): P3[] =>
  Array.from({ length: n }, (_, i) => { const a = ((i + 0.5) / n) * 2 * Math.PI; return at(x + Math.cos(a) * r, y + Math.sin(a) * r, z); });

const BODY: ReadonlyArray<readonly [z: number, r: number, y: number]> = [
  [19, 0.12, 3], [18.6, 0.6, 3.02], [17.9, 1.02, 3.12], [16.8, 1.42, 3.26], [15.2, 1.78, 3.42], [13, 1.95, 3.5], [-7, 1.95, 3.5], [-11, 1.75, 3.7], [-14.5, 1.25, 4.1], [-17.5, 0.68, 4.55], [-19, 0.28, 4.75],
];

/** `gear` is left out of an aircraft that flies: it is a model of its own (`gearModel`) */
export function aircraft(k: Kit, livery: number, at: Place = own): void {
  const l = LIVERIES[livery];
  const body: Paint = { color: l.body, gloss: 0.35 };
  const belly: Paint = { color: l.belly, gloss: 0.2 };
  const stripe: Paint = { color: l.stripe, gloss: 0.35 };
  const tail: Paint = { color: l.tail, glow: l.tail, gloss: 0.35 };
  skin(k, BODY.map(([z, r, y]) => tube(at, 0, z, r, y)), (i, n) => {
    // Facet i looks towards the angle (i + 1) / SIDES of a turn, counted from the left side up
    const up = Math.sin(((i + 1) / SIDES) * 2 * Math.PI);
    return up < -0.6 ? belly : n > 6 && n < 9 && up > -0.6 ? (n === 8 ? stripe : body) : up < -0.3 && n > 4 ? stripe : n > 8 ? stripe : body;
  });
  for (const e of [-1, 1]) {
    // Cabin windows and doors on the upright facet
    const side = (y0: number, y1: number, z0: number, z1: number, x = 1.93) => k.face([at(e * x, y0, z0), at(e * x, y0, z1), at(e * x, y1, z1), at(e * x, y1, z0)], away([at(e, 0, 0)], at(0, 0, 0)));
    k.paint(GLASS);
    for (let i = 0; i < 34; i++) if (i !== 15 && i !== 16) side(3.5, 3.83, 11 - i * 0.54, 11.26 - i * 0.54);
    k.paint({ color: '#9aa2aa' });
    for (const z of [12.2, -7.6]) { const x = z > 0 ? 1.935 : 1.925; side(3.15, 3.86, z, z + 0.06, x); side(3.15, 3.86, z + 0.8, z + 0.86, x); }
    // Cockpit: two panes on each side of the nose
    k.paint(COCKPIT);
    const on = (z: number, a: number): P3 => {
      const i = BODY.findIndex((b) => b[0] <= z);
      const [p, q] = [BODY[i - 1], BODY[i]];
      const u = (z - p[0]) / (q[0] - p[0]);
      const r = p[1] + (q[1] - p[1]) * u + 0.06;
      return at(e * Math.sin(a) * r, p[2] + (q[2] - p[2]) * u + Math.cos(a) * r, z);
    };
    for (const [a0, a1] of [[0.05, 0.62], [0.7, 1.2]]) k.face([on(17.6, a0), on(17.45, a1), on(16.75, a1), on(16.75, a0)], away([at(e * 0.6, 0.8, 1)], at(0, 0, 0)));
  }

  /** Flat section of a wing: leading and trailing edge, thickness */
  const rib = (x: number, y: number, z0: number, z1: number, t: number): P3[] =>
    [[z0, 0], [z0 - (z0 - z1) * 0.3, t / 2], [z1, 0], [z0 - (z0 - z1) * 0.35, -t / 2]].map(([z, d]) => at(x, y + d, z));
  for (const e of [-1, 1]) {
    k.paint(GREY);
    skin(k, [rib(e * 1.4, 2.35, 5.2, -3.2, 0.9), rib(e * 6, 2.75, 1.9, -3.3, 0.55), rib(e * 16.4, 3.6, -4, -5.7, 0.22)]);
    k.paint(stripe);
    skin(k, [rib(e * 16.4, 3.6, -4, -5.7, 0.2), rib(e * 17, 4.3, -4.7, -6.1, 0.18), rib(e * 17.35, 5.9, -6, -6.9, 0.1)]);
    k.paint({ color: e > 0 ? '#c01818' : '#12a04a', day: 0.6, glow: e > 0 ? '#ff2a18' : '#20ff70' });
    skin(k, [rib(e * 16.6, 3.72, -3.85, -4.2, 0.2), rib(e * 17, 4.1, -4.3, -4.6, 0.2)]);
    k.paint(GREY);
    skin(k, [rib(e * 0.5, 4.75, -14.6, -17.6, 0.4), rib(e * 6.6, 5.15, -17.3, -18.9, 0.16)]);
    // Engine: nacelle, dark mouth, fan, exhaust, pylon
    const eng = (z: number, r: number, y = 1.82) => tube(at, e * 5.5, z, r, y, 12);
    k.paint({ color: l.engine, gloss: 0.4 });
    skin(k, [eng(5.9, 0.98), eng(5.2, 1.12), eng(3.2, 1.12), eng(1.6, 0.86)]);
    k.paint(METAL); skin(k, [eng(6.05, 0.92), eng(5.88, 1.02)]);
    k.paint(DARK); k.face(eng(6.07, 0.82), away([at(0, 0, 1)], at(0, 0, 0)));
    k.paint(METAL); k.face(eng(6.09, 0.26), away([at(0, 0, 1)], at(0, 0, 0)));
    skin(k, [eng(1.6, 0.6), eng(0.5, 0.34)]);
    k.paint(GREY);
    skin(k, [[at(e * 5.35, 2.7, 4.6), at(e * 5.65, 2.7, 4.6), at(e * 5.65, 2.7, 0.8), at(e * 5.35, 2.7, 0.8)], [at(e * 5.4, 3.0, 2.6), at(e * 5.6, 3.0, 2.6), at(e * 5.6, 3.0, -1), at(e * 5.4, 3.0, -1)]]);
  }
  // Fin
  const fin = (y: number, z0: number, z1: number, t: number): P3[] => [at(0, y, z0), at(t, y, z0 - (z0 - z1) * 0.35), at(0, y, z1), at(-t, y, z0 - (z0 - z1) * 0.35)];
  k.paint(tail, 1, 0.35);
  skin(k, [fin(4.9, -11.2, -17.9, 0.24), fin(6.2, -13.4, -18.2, 0.2), fin(11.8, -17.6, -19.9, 0.1)]);
  k.paint({ color: l.stripe === l.tail ? '#ffffff' : l.stripe, glow: '#8a8a8a' });
  for (const e of [-1, 1]) k.face([at(e * 0.24, 7.6, -15.6), at(e * 0.24, 7.6, -17.6), at(e * 0.2, 9.4, -18.3), at(e * 0.2, 9.4, -16.9)], away([at(e, 0, 0)], at(0, 0, 0)));
}

export function gear(k: Kit, at: Place = own): void {
  const wheel = (x: number, z: number, r: number, w: number) => {
    k.paint(RUBBER);
    const disc = (e: number) => Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * 2 * Math.PI; return at(x + e * w, r + Math.sin(a) * r, z + Math.cos(a) * r); });
    skin(k, [disc(-1), disc(1)]);
  };
  for (const e of [-1, 1]) {
    wheel(e * 2.55, -1.6, 0.56, 0.18); wheel(e * 3.2, -1.6, 0.56, 0.18); wheel(e * 0.25, 14.2, 0.36, 0.11);
    k.paint(METAL); k.bar(at(e * 2.87, 0.5, -1.6), at(e * 2.5, 2.7, -1.6), 0.22);
  }
  k.paint(METAL); k.bar(at(0, 0.4, 14.2), at(0, 2.2, 14.3), 0.16);
}

const WHITE: Paint = { color: '#e9ebec' };
const YELLOW: Paint = { color: '#e5b21a' };
const BEACON: Paint = { color: '#ff8a1e', day: 0.5, glow: '#ff8a1e' };

export function vehicle(k: Kit, kind: Vehicle, at: Place): void {
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, p?: Paint, lean = 0) => {
    if (p) k.paint(p);
    skin(k, [[at(x0, y0, z0), at(x1, y0, z0), at(x1, y0, z1), at(x0, y0, z1)], [at(x0, y1, z0), at(x1, y1, z0), at(x1, y1, z1 - lean), at(x0, y1, z1 - lean)]]);
  };
  const wheels = (w: number, zs: readonly number[], r = 0.45) => { for (const z of zs) for (const e of [-1, 1]) box(e * w - 0.15, e * w + 0.15, 0, r * 2, z - r, z + r, RUBBER); };
  switch (kind) {
    case 'tug':
      wheels(1.05, [-1.6, 1.6]);
      box(-1.2, 1.2, 0.35, 1.15, -2.5, 2.5, YELLOW); box(-0.95, 0.95, 1.15, 1.95, -0.3, 1.5, GLASS, 0.4); box(-1, 1, 1.95, 2.05, -0.4, 1.2, YELLOW); box(-0.15, 0.15, 2.05, 2.25, 0.2, 0.5, BEACON);
      break;
    case 'fuel':
      wheels(1.05, [-3.4, -2.2, 3.2], 0.5);
      box(-1.1, 1.1, 0.6, 0.95, -4.7, 4.7, DARK); box(-1.2, 1.2, 0.9, 2.7, 2.7, 4.7, WHITE, 0.3); box(-1.1, 1.1, 1.7, 2.45, 4.45, 4.68, GLASS, 0.1);
      k.paint({ color: '#d8dcdf', gloss: 0.4 }); skin(k, [tube(at, 0, -4.5, 0.95, 2), tube(at, 0, -4.3, 1.1, 2), tube(at, 0, 2.2, 1.1, 2), tube(at, 0, 2.4, 0.95, 2)]);
      box(-1.13, 1.13, 1.9, 2.15, -3.8, 1.6, { color: '#c4202b' }); box(-0.15, 0.15, 2.7, 2.9, 3.4, 3.7, BEACON);
      break;
    case 'stairs':
      wheels(0.95, [-2.8, 2.6], 0.4);
      box(-1.1, 1.1, 0.5, 0.9, -4, 4, WHITE); box(-1, 1, 0.9, 2, -3.9, -2.6, GLASS, 0.1);
      for (let i = 0; i < 9; i++) box(-0.8, 0.8, 0.9 + i * 0.24, 1.1 + i * 0.24, -2.4 + i * 0.55, -1.8 + i * 0.55, METAL);
      box(-0.9, 0.9, 2.85, 3, 2.5, 4, METAL);
      k.paint(YELLOW); for (const e of [-1, 1]) { k.bar(at(e * 0.9, 1.9, -2.3), at(e * 0.9, 4, 2.6), 0.08); k.bar(at(e * 0.9, 4, 2.6), at(e * 0.9, 4, 4), 0.08); k.bar(at(e * 0.9, 2.9, 4), at(e * 0.9, 4, 4), 0.08); }
      break;
    case 'carts':
      wheels(0.6, [4.2, 5.4], 0.35); box(-0.75, 0.75, 0.35, 1.1, 3.6, 5.9, { color: '#1f5fa8' }); box(-0.7, 0.7, 1.1, 1.9, 3.8, 4.8, GLASS, 0.2);
      for (let i = 0; i < 3; i++) {
        const z = 2 - i * 3;
        wheels(0.6, [z - 0.8, z + 0.8], 0.25); box(-0.75, 0.75, 0.45, 0.6, z - 1.2, z + 1.2, METAL);
        ['#8a3a2a', '#2c3e5c', '#4a5a3c', '#caa23a'].forEach((color, n) => box(-0.65 + (n % 2) * 0.68, -0.05 + (n % 2) * 0.68, 0.6, 1.05 + ((n + i) % 3) * 0.25, z - 1.1 + (n >> 1) * 1.1, z - 0.1 + (n >> 1) * 1.1, { color }));
        box(-0.75, 0.75, 1.95, 2.02, z - 1.2, z + 1.2, WHITE); k.paint(METAL); for (const e of [-1, 1]) for (const d of [-1.15, 1.15]) k.bar(at(e * 0.7, 0.6, z + d), at(e * 0.7, 1.95, z + d), 0.06);
      }
      break;
    case 'bus':
      wheels(1.3, [-4, 4], 0.45);
      box(-1.5, 1.5, 0.35, 1.2, -6.5, 6.5, { color: '#14366f' }); box(-1.48, 1.48, 1.2, 2.5, -6.45, 6.45, GLASS); box(-1.5, 1.5, 2.5, 2.95, -6.5, 6.5, WHITE);
      for (let z = -6; z <= 6; z += 2) for (const e of [-1, 1]) box(e * 1.5 - 0.02, e * 1.5 + 0.02, 1.2, 2.5, z - 0.07, z + 0.07, WHITE);
      break;
    case 'fire':
      wheels(1.25, [-3.6, -2.2, 3.4], 0.6);
      box(-1.45, 1.45, 0.7, 1.2, -5.2, 5.2, DARK); box(-1.5, 1.5, 1.2, 3.1, -5.2, 2.6, { color: '#d0281c' }); box(-1.5, 1.5, 1.2, 2, 2.7, 5.2, { color: '#d0281c' }); box(-1.4, 1.4, 2, 3, 2.7, 5.1, GLASS, 0.5); box(-1.45, 1.45, 3, 3.15, 2.7, 4.6, WHITE);
      box(-1.52, 1.52, 1.75, 2, -5.1, 2.5, YELLOW); box(-1.1, 1.1, 3.15, 3.35, 3.4, 3.8, { color: '#2a6cff', day: 0.5, glow: '#2a6cff' }); k.paint(METAL); k.bar(at(0, 3.3, 1.8), at(0, 3.7, 4.2), 0.25);
  }
}
