import { letters } from './facade';
import { Kit, lerp, type P2, type Paint } from './kit';
import type { Model } from './model';
import { axis, band, circle, edges, mid, scale, up } from './parts';
import { GLOW } from '../../utils/palette';

/**
 * The market hall on Piaskowa: long brick halls under steep roofs that break half way, arches of glass in their
 * gables, flat aisles between them and the clock tower towards the Sand Bridge.
 */
const G = -10.29;
const BRICK: Paint = { color: '#965743', glow: '#2c130a' };
const DARK: Paint = { color: '#7c4637', glow: '#20100a' };
const STONE: Paint = { color: '#cdbb98', glow: '#35290f' };
const TILE: Paint = { color: '#6a3f35' };
const COPPER: Paint = { color: '#74b398', glow: '#0d1c16' };
const FLAT: Paint = { color: '#7c7c79' };
const GLASS: Paint = { color: '#2d3841', glow: GLOW.warm, gloss: 0.5 };
const DOOR: Paint = { color: '#3d2a1e', glow: GLOW.amber };

type Quad = readonly [P2, P2, P2, P2];
/** Halls: gable a-b, gable c-d */
const HALLS: Quad[] = [
  [[-9107.4, 2554.3], [-9088, 2558.8], [-9068.1, 2475.1], [-9087.2, 2470.6]],
  [[-9047.4, 2492.1], [-9050.2, 2504.7], [-9073.8, 2499.1], [-9070.9, 2486.7]],
  [[-9116.5, 2538.5], [-9113.6, 2526.3], [-9101.3, 2529.2], [-9104.3, 2541.6]],
  [[-9110.8, 2515], [-9107.8, 2502.6], [-9095.6, 2505.6], [-9098.6, 2517.9]],
];
const AISLES: P2[][] = [
  [[-9113.6, 2526.3], [-9110.8, 2515], [-9098.6, 2517.9], [-9101.3, 2529.2]],
  [[-9112, 2553.3], [-9107.4, 2554.3], [-9104.3, 2541.6], [-9116.5, 2538.5], [-9117.7, 2543.4]],
  [[-9107.8, 2502.6], [-9106.7, 2497.8], [-9098.7, 2490.5], [-9095, 2474.8], [-9091.6, 2470.8], [-9087.2, 2470.6], [-9095.6, 2505.6]],
  [[-9088, 2558.8], [-9082.3, 2560.1], [-9077, 2540.7], [-9066.4, 2543.5], [-9063.5, 2531.4], [-9074.1, 2528.9], [-9071.9, 2519.9], [-9065.7, 2521.3], [-9064.2, 2515.3], [-9067, 2514.6], [-9065.1, 2506.8], [-9052.1, 2509.8], [-9050.2, 2504.7], [-9073.8, 2499.1]],
  [[-9070.9, 2486.7], [-9068.1, 2475.1], [-9064.1, 2477.6], [-9063, 2482.6], [-9055.6, 2484.3], [-9056, 2486.4], [-9046.6, 2488.6], [-9047.4, 2492.1]],
];
const TOWER: Quad = [[-9112, 2553.3], [-9110, 2545.2], [-9117.7, 2543.4], [-9119.7, 2551.5]];
const TURRET: Quad = [[-9106.7, 2497.8], [-9099.8, 2499.5], [-9097.9, 2491.9], [-9104.8, 2490.1]];

export function marketHall(): Model {
  const k = new Kit(-9085, 2515);
  const long = (a: P2, b: P2) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  for (const r of AISLES) {
    for (const [a, b] of edges(r)) k.windows(a, b, G - 1.2, G + 10, BRICK, { bay: 4.4, w: 2.9, y0: G + 1.4, y1: G + 7.6, rise: 1.45, deep: 0.5, glass: GLASS, frame: STONE, lit: 0.6, bars: [3, 4] }, a[0]);
    k.paint(FLAT); k.slab(r, G + 9.8);
    k.paint(STONE);
    for (const [a, b] of edges(scale(r, 1.004))) { k.wall(a, b, G + 9.4, G + 10.3); k.wall(b, a, G + 9.8, G + 10.3); }
  }
  for (const [a, b, c, d] of HALLS) {
    const [EAVES, KNEE, TOP] = [11, 17.6, 20.6];
    const p = (g0: P2, g1: P2, f: number): P2 => mid(g0, g1, f);
    for (const [u, v] of [[b, c], [d, a]] as const) for (const [m, n] of edges([a, b, c, d])) if ((m === u && n === v) || (m === v && n === u)) k.windows(m, n, G - 1.2, G + EAVES, BRICK, { bay: 4.9, w: 3, y0: G + 1.4, y1: G + 8.4, rise: 1.5, deep: 0.5, glass: GLASS, frame: STONE, lit: 0.6, bars: [3, 4] }, m[0]);
    // Both slopes of either side
    k.paint(TILE);
    for (const [f0, y0, f1, y1] of [[0, EAVES, 0.2, KNEE], [0.2, KNEE, 0.5, TOP]]) for (const e of [0, 1]) {
      const g = (f: number) => (e ? 1 - f : f);
      const [q0, q1, q2, q3] = [p(a, b, g(f0)), p(d, c, g(f0)), p(d, c, g(f1)), p(a, b, g(f1))];
      k.face([up(q0, G + y0), up(q1, G + y0), up(q2, G + y1), up(q3, G + y1)], [0, 1, 0]);
    }
    // Skylight along the ridge
    const [r0, r1] = [p(a, b, 0.5), p(d, c, 0.5)];
    k.paint(GLASS, 1, 0.8);
    const m = mid(r0, r1);
    k.box(m[0], m[1], r1[0] - r0[0], r1[1] - r0[1], long(r0, r1) * 0.86, 2.2, G + TOP - 1, G + TOP + 0.7);
    for (const [u, v, w] of [[a, b, d], [d, c, a]] as const) {
      const out = [u[0] - w[0], 0, u[1] - w[1]] as const;
      const l = Math.hypot(out[0], out[2]);
      const shift = (q: P2, o: number): P2 => [q[0] + (out[0] / l) * o, q[1] + (out[2] / l) * o];
      k.paint(BRICK);
      k.face([up(u, G - 1.2), up(v, G - 1.2), up(v, G + EAVES), up(p(u, v, 0.8), G + KNEE), up(p(u, v, 0.5), G + TOP), up(p(u, v, 0.2), G + KNEE), up(u, G + EAVES)], out);
      // The great arch of glass, its mullions, the coping and the door below
      const W = long(u, v), R = W * 0.3, y = G + 9.6;
      const arch = (r: number, o: number) => Array.from({ length: 13 }, (_, i) => { const t = (i / 12) * Math.PI; return up(shift(p(u, v, 0.5 + (Math.cos(t) * r) / W), o), y + Math.sin(t) * r); });
      k.paint(STONE); k.face(arch(R + 0.5, 0.06), out);
      k.paint(GLASS, 1, 0.9); k.face(arch(R, 0.12), out);
      k.paint(STONE);
      for (let i = -2; i <= 2; i++) { const q = shift(p(u, v, 0.5 + (i * R) / 3 / W), 0.16); k.bar(up(q, y), up(q, y + Math.sqrt(1 - (i / 3) ** 2) * R), 0.18); }
      for (const [f0, y0, f1, y1] of [[0, EAVES, 0.2, KNEE], [0.2, KNEE, 0.5, TOP], [0.5, TOP, 0.8, KNEE], [0.8, KNEE, 1, EAVES]]) k.bar(up(shift(p(u, v, f0), 0.1), G + y0 + 0.3), up(shift(p(u, v, f1), 0.1), G + y1 + 0.3), 0.6);
      for (const f of [0.28, 0.5, 0.72]) { const q = shift(p(u, v, f), 0.1); k.paint(STONE); k.box(q[0], q[1], v[0] - u[0], v[1] - u[1], 2.7, 0.24, G, G + 4.6); k.paint(f === 0.5 ? DOOR : GLASS, 1, 0.9); k.box(q[0], q[1], v[0] - u[0], v[1] - u[1], 2.1, 0.34, G + (f === 0.5 ? 0 : 1), G + 4); }
    }
  }
  // Clock tower
  for (const [a, b] of edges(TOWER)) {
    k.windows(a, b, G - 1.2, G + 12, BRICK, { bay: 9, max: 1, w: 3, y0: G + 0.3, y1: G + 5.4, rise: 1.5, deep: 0.7, glass: DOOR, frame: STONE, lit: 1 });
    k.windows(a, b, G + 12, G + 17, DARK, { bay: 2.4, w: 1, y0: G + 13, y1: G + 16, rise: 0.5, glass: GLASS, frame: STONE });
    k.paint(BRICK); k.wall(a, b, G + 17, G + 22);
    const l = axis(a, b), c = l.at(l.length / 2, 0.12);
    const face = (r: number, o: number) => Array.from({ length: 16 }, (_, i) => { const t = (i / 16) * 2 * Math.PI; return up(l.at(l.length / 2 + Math.cos(t) * r, o), G + 19.5 + Math.sin(t) * r); });
    const out = [b[1] - a[1], 0, a[0] - b[0]] as const;
    k.paint(STONE); k.face(face(1.9, 0.08), out);
    k.paint({ color: '#efe9d8', glow: GLOW.bright }); k.face(face(1.6, 0.13), out);
    k.paint({ color: '#1d1a17' }); k.bar(up(c, G + 19.5), up(c, G + 20.8), 0.16); k.bar(up(c, G + 19.5), up(l.at(l.length / 2 + 0.9, 0.12), G + 19.9), 0.16);
  }
  k.paint(STONE); band(k, TOWER, G + 11.7, G + 12.2, 1.05); band(k, TOWER, G + 22, G + 22.7, 1.1);
  for (const p of TOWER) { k.paint(BRICK); k.column(p[0], p[1], 0.9, 0.8, G + 18, G + 24.4, 6); k.paint(COPPER); k.column(p[0], p[1], 1.05, 0, G + 24.4, G + 27, 6); }
  hood(k, TOWER, G + 22.7, G + 30.5, G + 34);
  for (const [a, b] of edges(TURRET)) k.windows(a, b, G - 1.2, G + 14, BRICK, { bay: 3.4, w: 1.4, y0: G + 10.6, y1: G + 13, rise: 0.7, glass: GLASS, frame: STONE });
  k.paint(STONE); band(k, TURRET, G + 13.8, G + 14.4, 1.06);
  hood(k, TURRET, G + 14.4, G + 19.4, G + 21.5);

  const [a, b] = edges(HALLS[0]).find(([p, q]) => p[1] > 2550 && q[1] > 2550)!;
  return { near: k.arrays(), ground: G, signs: [letters(a, b, long(a, b) / 2, G + 7.4, 'HALA TARGOWA', 1.3, '#f0e2b8', 0.8, 0.35)] };
}

/** Copper roof that narrows to a lantern */
function hood(k: Kit, r: Quad, y0: number, y1: number, y2: number): void {
  const [lo, hi] = [edges(scale(r, 1.06)), edges(scale(r, 0.3))];
  k.paint(COPPER);
  lo.forEach(([a, b], i) => k.face([up(a, y0), up(b, y0), up(hi[i][1], y1), up(hi[i][0], y1)], [b[1] - a[1], 0.4, a[0] - b[0]]));
  const [x, z] = mid(mid(r[0], r[1]), mid(r[2], r[3]));
  const w = Math.hypot(r[0][0] - r[1][0], r[0][1] - r[1][1]) * 0.17;
  for (const [a, b] of edges(circle(x, z, w, 8))) { k.paint(COPPER, 0.8); k.wall(a, b, y1 - 0.2, lerp(y1, y2, 0.4)); }
  k.paint(COPPER); k.column(x, z, w * 1.3, 0, lerp(y1, y2, 0.4), y2, 8);
}
