import { Kit, lerp, noise, type P3, type Paint } from './kit';
import type { Model } from './model';
import { LEG, REDZIN as R, redzinAt as at, redzinRoad as road } from './redzinPlan';
import { GLOW } from '../../utils/palette';

/**
 * Rędzin Bridge: the pylon, the stays and all of the decks but the roadways, which are those of the map (as are the
 * viaducts that follow). Heights `h` in here count from the foundation of the pylon.
 */
const PALE: Paint = { color: '#d8d6cd', glow: '#2e2b24' };
const LIT: Paint = { color: '#dedcd4', glow: '#a39a84' };
const DECK: Paint = { color: '#bdbbb3', glow: '#0b0a08' };
const WALK: Paint = { color: '#8f9088' };
const STAY: Paint = { color: '#e9eae6', glow: '#4a473d', gloss: 0.1 };
const STEEL: Paint = { color: '#8d9497', gloss: 0.15 };
const RED: Paint = { color: '#7a1712', glow: GLOW.red };
const G = R.ground;

/** Outer and inner edge and depth of a leg at a height */
function leg(h: number): [number, number, number] {
  let i = 1;
  while (i < LEG.length - 1 && LEG[i][0] < h) i++;
  const [a, b] = [LEG[i - 1], LEG[i]];
  const t = (h - a[0]) / (b[0] - a[0]);
  return [lerp(a[1], b[1], t), lerp(a[2], b[2], t), lerp(a[3], b[3], t)];
}
const p3 = (s: number, t: number, y: number): P3 => { const [x, z] = at(s, t); return [x, y, z]; };
const way = (s: number, t: number, y = 0): P3 => [R.ux * s - R.uz * t, y, R.uz * s + R.ux * t];

export function redzinski(far: boolean): Model {
  const k = new Kit(R.x, R.z);
  /** Four-sided stretch between two cross-sections, each from (s, t, y) to (s, t, y) ... */
  const quad = (a: P3, b: P3, c: P3, d: P3, to: P3) => k.face([a, b, c, d], to);

  // --- pylon: poured in lifts of some four metres, a groove up the middle of every face above the deck ---
  const LIFTS = far ? 14 : 30;
  for (const e of [-1, 1]) {
    for (let i = -1; i < LIFTS; i++) {
      const [h0, h1] = i < 0 ? [-3, 0] : [(i * 122) / LIFTS, ((i + 1) * 122) / LIFTS];
      const [[o0, i0, d0], [o1, i1, d1]] = [leg(Math.max(0, h0)), leg(h1)];
      // The top is cut at a slant, down to the inside
      const cut = i === LIFTS - 1 ? 2.4 : 0;
      const shade = 0.96 + 0.06 * noise(i, e);
      const up = Math.max(0, (h0 - 12) / 110);
      k.paint(h0 < 12 ? PALE : LIT, shade, 1.25 - 0.55 * up);
      const c = (s: number, outer: boolean, top: boolean): P3 => p3(s * (top ? d1 : d0) / 2, e * (top ? (outer ? o1 : i1) : (outer ? o0 : i0)), G + (top ? h1 - (outer ? 0 : cut) : h0));
      quad(c(-1, true, false), c(1, true, false), c(1, true, true), c(-1, true, true), way(0, e));
      quad(c(-1, false, false), c(1, false, false), c(1, false, true), c(-1, false, true), way(0, -e));
      for (const s of [-1, 1]) {
        if (far || h0 < 12) { quad(c(s, true, false), c(s, false, false), c(s, false, true), c(s, true, true), way(s, 0)); continue; }
        // Edges, and the groove the stays come out of
        const g = (f: number, top: boolean, deep: number): P3 => { const [a, b] = [c(s, true, top), c(s, false, top)]; const [dx, , dz] = way(-s * deep, 0); return [lerp(a[0], b[0], f) + dx, lerp(a[1], b[1], f), lerp(a[2], b[2], f) + dz]; };
        const [u, v] = [0.3, 0.7];
        quad(g(0, false, 0), g(u, false, 0), g(u, true, 0), g(0, true, 0), way(s, 0));
        quad(g(v, false, 0), g(1, false, 0), g(1, true, 0), g(v, true, 0), way(s, 0));
        k.paint(LIT, shade * 0.86, 0.9 - 0.4 * up);
        quad(g(u, false, 0.35), g(v, false, 0.35), g(v, true, 0.35), g(u, true, 0.35), way(s, 0));
        quad(g(u, false, 0), g(u, false, 0.35), g(u, true, 0.35), g(u, true, 0), way(0, -e));
        quad(g(v, false, 0), g(v, false, 0.35), g(v, true, 0.35), g(v, true, 0), way(0, e));
        k.paint(LIT, shade, 1.25 - 0.55 * up);
      }
      if (i === LIFTS - 1) quad(c(-1, true, true), c(1, true, true), c(1, false, true), c(-1, false, true), [0, 1, 0]);
    }
    // Obstacle lights
    k.paint(RED);
    for (const [h, t] of [[122, leg(122)[0] - 0.5], [73, leg(73)[0] + 0.25]]) { const [x, z] = at(0, e * t); k.box(x, z, R.ux, R.uz, 0.7, 0.7, G + h, G + h + 0.8); }
    if (!far) {
      // Collar of the foundation
      k.paint(PALE, 0.8);
      const [x, z] = at(0, e * 17.1);
      k.box(x, z, R.ux, R.uz, 9.4, 9.8, G - 4, G + 0.25);
    }
  }
  /** Beam between the legs: half depth along the road, then t, foot and head at its corners from the middle out */
  const beam = (deep: number, pts: ReadonlyArray<readonly [number, number, number]>, paint: Paint) => {
    k.paint(paint, 1, 0.9);
    const row = [...[...pts].reverse().map(([t, a, b]) => [-t, a, b] as const), ...pts];
    for (let i = 1; i < row.length; i++) {
      const [[t0, a0, b0], [t1, a1, b1]] = [row[i - 1], row[i]];
      for (const s of [-1, 1]) quad(p3(s * deep, t0, G + a0), p3(s * deep, t1, G + a1), p3(s * deep, t1, G + b1), p3(s * deep, t0, G + b0), way(s, 0));
      quad(p3(-deep, t0, G + b0), p3(-deep, t1, G + b1), p3(deep, t1, G + b1), p3(deep, t0, G + b0), [0, 1, 0]);
      quad(p3(-deep, t0, G + a0), p3(-deep, t1, G + a1), p3(deep, t1, G + a1), p3(deep, t0, G + a0), [0, -1, 0]);
    }
  };
  beam(2.9, [[0.01, 9, 11.45], [17, 9, 11.45], [21.6, 8, 11.45]], PALE);
  beam(1.8, [[0.01, 70.6, 74.4], [4.6, 70.6, 74.4], [7.6, 68.8, 76]], LIT);

  // --- stays: twenty to either side of the pylon from each edge of each deck, every 12 m along it, 1.8 m up the leg ---
  const INNER = 0.85, OUTER = 18.45;
  for (const e of [-1, 1]) for (const s of [-1, 1]) for (const [t, plane] of [[INNER, -0.55], [OUTER, 0.55]]) for (let i = 0; i < 20; i += far ? 2 : 1) {
    const S = s * (16 + 12 * i), h = 81.5 + 1.8 * i;
    const [o, n, d] = leg(h);
    const a = p3(S, e * t, road(S) + 0.1), b = p3(s * (d / 2 - 0.3), e * ((o + n) / 2 + plane), G + h);
    k.paint(STAY, 1, 1 - i * 0.02);
    k.bar(a, b, far ? 0.45 : 0.2);
    if (far) continue;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const on = (m: number): P3 => [lerp(a[0], b[0], m / l), lerp(a[1], b[1], m / l), lerp(a[2], b[2], m / l)];
    k.paint(STEEL);
    k.bar(a, on(3.4), 0.36); // the tube around its foot
    k.bar(on(l - 2.2), b, 0.42);
  }
  if (far) return { near: k.arrays(), ground: G };

  // --- decks: a box in the middle, slanted slabs on ribs out to the edges ---
  const [S0, S1] = [R.piers[0], R.piers[3]];
  const N = 102; // 6 m
  const L = R.lane;
  /** Cross-section under a roadway: t, depth below it */
  const UNDER = [[0.12, 1], [L - 3.1, 2.7], [L + 3.1, 2.7], [19.2, 1.35]] as const;
  for (let i = 0; i < N; i++) {
    const [s0, s1] = [lerp(S0, S1, i / N), lerp(S0, S1, (i + 1) / N)];
    const [y0, y1] = [road(s0), road(s1)];
    for (const e of [-1, 1]) {
      const strip = (ta: number, ya: number, tb: number, yb: number, to: P3) => quad(p3(s0, e * ta, y0 + ya), p3(s0, e * tb, y0 + yb), p3(s1, e * tb, y1 + yb), p3(s1, e * ta, y1 + ya), to);
      for (let j = 1; j < UNDER.length; j++) { k.paint(DECK, j === 2 ? 0.8 : 0.68 + 0.05 * (i % 2)); strip(UNDER[j - 1][0], -UNDER[j - 1][1], UNDER[j][0], -UNDER[j][1], [0, -1, 0]); }
      // Cornice, walkway and median, all a step above the roadway
      k.paint(PALE, 1, 0.5);
      strip(19.2, -1.35, 19.29, 0.35, way(0, e));
      strip(19.29, 0.35, 18.9, 0.35, [0, 1, 0]);
      strip(18.9, 0.35, 18.9, 0.15, way(0, -e));
      strip(0.12, -1, 0.12, 0.2, way(0, -e));
      k.paint(WALK);
      strip(L + 6.9, 0.15, 18.9, 0.15, [0, 1, 0]);
      strip(0.12, 0.2, L - 6.9, 0.2, [0, 1, 0]);
      k.paint(PALE, 0.9);
      strip(L + 6.92, 0.02, L + 6.92, 0.15, way(0, -e));
      strip(L - 6.92, 0.02, L - 6.92, 0.2, way(0, e));
      // Ribs under the slanted slabs
      k.paint(DECK, 0.86);
      for (const [a, b] of [[UNDER[0], UNDER[1]], [UNDER[2], UNDER[3]]]) k.bar(p3(s0, e * a[0], y0 - a[1] - 0.08), p3(s0, e * b[0], y0 - b[1] - 0.08), 0.32);
      // Screen along the edge, against birds
      k.paint(STEEL);
      for (const h of [0.75, 1.3, 1.85, 2.35]) k.bar(p3(s0, e * 19.15, y0 + h), p3(s1, e * 19.15, y1 + h), 0.07);
      for (const f of [0, 0.5]) { const [s, y] = [lerp(s0, s1, f), lerp(y0, y1, f)]; k.bar(p3(s, e * 19.15, y + 0.3), p3(s, e * 19.15, y + 2.4), 0.11); }
    }
  }
  for (const e of [-1, 1]) for (const s of [-1, 1]) for (let i = 0; i < 20; i++) for (const t of [INNER, OUTER]) {
    const S = s * (16 + 12 * i), y = road(S);
    k.paint(PALE, 0.95, 0.6);
    k.box(...at(S, e * t), R.ux, R.uz, 1.5, 0.8, y, y + 0.55);
    if (t === OUTER) { k.paint(DECK, 0.95); k.box(...at(S, e * t), R.ux, R.uz, 1.5, 1.1, y - 2, y - 1.2, true); }
  }
  // --- piers at either end of the main bridge: two columns under every box ---
  for (const s of R.piers) for (const e of [-1, 1]) {
    const y = road(s) - 2.7;
    k.paint(PALE, 0.92, 0.5);
    for (const t of [L - 2.1, L + 2.1]) k.box(...at(s, e * t), R.ux, R.uz, 1.9, 1.7, G - 7, y - 0.35);
    k.box(...at(s, e * L), R.ux, R.uz, 2.4, 6.6, y - 1.5, y - 0.25, true);
    k.paint(STEEL, 0.6);
    for (const t of [L - 2.1, L + 2.1]) k.box(...at(s, e * t), R.ux, R.uz, 1, 1, y - 0.25, y);
  }
  return { near: k.arrays(), ground: G };
}
