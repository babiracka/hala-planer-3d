import { hipped } from './facade';
import { Kit, ring, type P2 } from './kit';
import type { Model } from './model';
import { BRICK, COPPER, corners, GLASS, GOLD, LEAD, lean, long, type Look, masonry, OLD, prop, type Quad, STONE, stages, TILE } from './churches';
import { axis, band, circle, dome, edges, helm, pitched, scale, stepped, up } from './parts';
import { GLOW } from '../../utils/palette';

/**
 * Two more brick churches: St Michael's in Ołbin with its uneven towers, and St Adalbert's of the Dominicans with a
 * needle on an octagon and the baroque chapel of the blessed Czesław. Parts and heights from OpenStreetMap.
 */
const M = -11.2;
const M_TALL: Quad = [[-10036.4, 1842.7], [-10046.5, 1842.9], [-10046.2, 1853.5], [-10036.1, 1853.2]];
const M_LOW: Quad = [[-10057.4, 1843], [-10067.1, 1843.1], [-10066.8, 1853.4], [-10057.1, 1853.6]];

export function michal(far: boolean): Model {
  const k = new Kit(-10053, 1820);
  const g = M;
  const wall = masonry(k, g, far);
  const [EAVES, TOP] = [26.3, 42];
  const line = axis([-10051.8, 1853.6], [-10054.4, 1789]);
  const [n, L, H] = [line.at, line.length, 5.7];
  const HIGH: Look = { bay: 5.4, w: 1.9, y0: 18.6, y1: 24.6, rise: 1.7, bars: [3, 3] };
  const nave: Quad = [n(0, -H), n(0, H), n(L, H), n(L, -H)];
  for (const [a, b] of edges(nave)) wall(a, b, -2, EAVES, long(a, b) > 20 ? HIGH : { bay: 12, max: 1, w: 5, y0: 12, y1: 22.5, rise: 4, bars: [4, 4] });
  pitched(k, scale(nave, 1.01) as unknown as Quad, g + EAVES - 0.1, g + TOP, TILE, BRICK);
  // Transept with a great window at either end
  const arms: Quad = [[-10034.4, 1804.3], [-10034.2, 1815], [-10073, 1815.9], [-10073.3, 1804.4]];
  for (const [a, b] of edges(arms)) wall(a, b, -2, EAVES, long(a, b) > 20 ? { ...HIGH, bay: 13, y0: 8 } : { bay: 12, max: 1, w: 5, y0: 9, y1: 23, rise: 4, bars: [4, 6] });
  pitched(k, arms, g + EAVES - 0.1, g + TOP, TILE, BRICK);
  // Choir: five sides under a cone of a roof
  const apse = [n(L - 0.5, -H), n(L - 0.5, H), n(L + 3.6, H * 0.62), n(L + 5.4, 0), n(L + 3.6, -H * 0.62)];
  for (const [a, b] of edges(apse)) wall(a, b, -2, EAVES, long(a, b) < 8 ? { bay: 4, max: 1, w: 1.7, y0: 7, y1: 23, rise: 1.5, bars: [2, 6] } : undefined);
  k.paint(TILE); hipped(k, scale(apse, 1.03), [n(L - 1), n(L - 0.9)], g + EAVES - 0.1, g + TOP);
  const LOW: Look = { bay: 5.4, w: 2, y0: 4, y1: 10.5, rise: 1.7, bars: [3, 4] };
  for (const e of [-1, 1]) {
    lean(k, g, line, H, [n(10.5, e * H), n(38.4, e * H), n(38.4, e * 12.8), n(10.5, e * 12.8)], 12.2, 17.2, wall, LOW);
    lean(k, g, line, H, [n(49.4, e * H), n(58.6, e * H), n(58.6, e * 18.6), n(49.4, e * 18.6)], 11.6, 17, wall, LOW);
  }

  const T: ReadonlyArray<readonly [number, number, number, number, number, number]> = [[-2, 13, 4.5, 10.5, 1.8, 9], [13, 26.3, 15.5, 24, 1.8, 9], [26.3, 39, 28.5, 37, 1.5, 4.6]];
  stages(k, g, M_LOW, T, wall, far);
  stages(k, g, M_TALL, [...T, [39, 56, 42, 53.5, 1.7, 4.4]], wall, far);
  const mids = [M_LOW, M_TALL].map((t) => [(t[0][0] + t[2][0]) / 2, (t[0][1] + t[2][1]) / 2] as const);
  // The low one ends in a steep hipped roof, the tall one in an octagon with a needle
  k.paint(COPPER); helm(k, scale(M_LOW, 0.96), g + 39, g + 58, 1.06);
  k.paint(STONE); band(k, scale(M_TALL, 0.95), g + 56, g + 57, 1.06);
  k.paint(COPPER); k.column(...mids[1], 4.4, 0.1, g + 57, g + 83, 8);
  if (far) return { near: k.arrays(), ground: g };
  for (const [t, y] of [[M_LOW, 41], [M_TALL, 60]] as const) { corners(k, t, g - 2, g + 27, 1.8); for (const p of scale(t, 0.93)) { k.paint(STONE); k.column(p[0], p[1], 0.9, 0.8, g + y - 2.4, g + y, 6); k.column(p[0], p[1], 1, 0, g + y, g + y + 4, 6); } }
  k.paint(GOLD); k.bar(up(mids[1], g + 82.6), up(mids[1], g + 85.5), 0.16); k.bar(up(mids[0], g + 57.6), up(mids[0], g + 60.5), 0.16);
  for (const e of [-1, 1]) for (let i = 0; i <= 5; i++) { const s = 11.4 + i * 5.35, p = n(s, e * 12.8), q = n(s, e * 13.8); prop(k, p, q[0] - p[0], q[1] - p[1], g - 2, g + 11.4, 1.5, 0.9); }
  for (const p of apse.slice(2)) { const c = n(L - 1); prop(k, p, p[0] - c[0], p[1] - c[1], g - 2, g + 24, 1.7, 1); }
  // Main door between the towers
  const [a, b] = edges(nave).find(([p, q]) => line.of(p)[0] < 1 && line.of(q)[0] < 1)!;
  const f = axis(a, b), c = f.length / 2;
  const porch: Quad = [f.at(c - 3.2, 0), f.at(c + 3.2, 0), f.at(c + 3.2, 1.6), f.at(c - 3.2, 1.6)];
  for (const [u, v] of edges(porch)) wall(u, v, -1, 7, long(u, v) > 4 ? { bay: 7, max: 1, w: 3.2, y0: 0, y1: 5.8, rise: 2.4, deep: 0.8 } : undefined, STONE);
  pitched(k, [porch[0], porch[1], porch[2], porch[3]], g + 7, g + 10.5, TILE, STONE);
  k.paint(LEAD); const s = n(43.6); k.column(s[0], s[1], 0.9, 0.8, g + TOP - 1.5, g + TOP + 3, 6); k.column(s[0], s[1], 1.1, 0, g + TOP + 3, g + TOP + 9, 6);
  return { near: k.arrays(), ground: g };
}

const W = -10.1;
const W_CHOIR = ring('-8733.9,2531.7 -8740.1,2557 -8743,2568.9 -8749.5,2596.3 -8736.4,2598.9 -8732,2585.4 -8725.5,2555.3 -8720.4,2534.6 -8723.4,2528.3 -8727.9,2527.7 -8733.2,2529.8');
const W_ARMS: Quad = [[-8749.9, 2554.7], [-8753.3, 2566.4], [-8719.6, 2574.1], [-8716.8, 2562.3]];
const W_AISLE = ring('-8749.6,2597.2 -8759.6,2596 -8754.4,2570 -8753.3,2566.4 -8743,2568.9');
const W_TOWER: Quad = [[-8728.4, 2561.6], [-8722.1, 2563], [-8720.6, 2556.4], [-8726.9, 2555]];
const PALE = { color: '#dcc1a4', glow: '#3a2a18' };

export function wojciech(far: boolean): Model {
  const k = new Kit(-8735, 2564);
  const g = W;
  const wall = masonry(k, g, far);
  const [EAVES, TOP] = [20.1, 33.5];
  const line = axis([-8743, 2597.6], [-8727, 2531]);
  const n = line.at, L = line.length;
  for (const [a, b] of edges(W_CHOIR)) {
    const l = long(a, b);
    wall(a, b, -2, EAVES, l > 24 ? { bay: 5.6, w: 1.9, y0: 6, y1: 18, rise: 1.7, bars: [3, 7] } : l > 8 ? { bay: 5.6, w: 1.8, y0: 6, y1: 18, rise: 1.6, bars: [3, 7] } : { bay: 6, max: 1, w: 1.6, y0: 6, y1: 18, rise: 1.4, bars: [2, 7] });
  }
  const west = (a: P2, b: P2) => line.of(a)[0] < 3 && line.of(b)[0] < 3;
  k.paint(TILE); hipped(k, scale(W_CHOIR, 1.015), [n(0), n(L - 4)], g + EAVES - 0.1, g + TOP, west);
  for (const [a, b] of edges(W_ARMS)) wall(a, b, -2, EAVES, long(a, b) < 14 ? { bay: 11, max: 1, w: 3.6, y0: 6, y1: 18.5, rise: 3, bars: [4, 7] } : undefined);
  pitched(k, W_ARMS, g + EAVES - 0.1, g + TOP, TILE, BRICK);
  lean(k, g, line, 6.6, W_AISLE, 9.4, 13.6, wall, { bay: 5.4, w: 1.7, y0: 3, y1: 8.2, rise: 1.5, bars: [2, 4] });

  stages(k, g, W_TOWER, [[-2, 12, 4, 9, 1.1, 8], [12, 21, 14, 19, 1.1, 8], [21, 28.2, 22.5, 27, 1.1, 8]], wall, far);
  const c: P2 = [-8724.5, 2559];
  const eight = circle(c[0], c[1], 3.3, 8, 0.5);
  for (const [a, b] of edges(eight)) wall(a, b, 28.2, 37.7, { bay: 3, max: 1, w: 1.1, y0: 30.2, y1: 36, rise: 0.9, bars: [2, 4] });
  k.paint(STONE); band(k, eight, g + 37.4, g + 38, 1.1);
  k.paint(COPPER); k.column(c[0], c[1], 3.4, 0.08, g + 38, g + 59, 8);

  const [a, b] = edges(W_CHOIR).find(([p, q]) => west(p, q))!;
  if (far) { k.paint(BRICK); k.face([up(a, g + EAVES), up(b, g + EAVES), up(n(0), g + TOP)], [n(0)[0] - n(1)[0], 0, n(0)[1] - n(1)[1]]); return { near: k.arrays(), ground: g }; }
  // Western gable with its piers, the great window and the door below it
  stepped(k, a, b, g + EAVES, g + TOP + 2, 7, BRICK, PALE);
  const f = axis(a, b), m = f.length / 2;
  k.windows(f.at(m - 3.4, 0.25), f.at(m + 3.4, 0.25), g - 1, g + 6.4, STONE, { bay: 7, max: 1, w: 2.6, y0: g, y1: g + 5, rise: 2, pointed: true, deep: 0.6, glass: { color: '#3a2416', glow: GLOW.amber }, lit: 1 });
  k.windows(f.at(m - 3.4, 0.25), f.at(m + 3.4, 0.25), g + 6.4, g + 19.4, BRICK, { bay: 7, max: 1, w: 3.8, y0: g + 7.6, y1: g + 18.4, rise: 3, pointed: true, deep: 0.5, glass: GLASS, frame: STONE, lit: 1, bars: [4, 6] });
  for (const p of eight) { k.paint(OLD); k.column(p[0], p[1], 0.3, 0.3, g + 28.2, g + 38.4, 4); k.paint(STONE); k.column(p[0], p[1], 0.42, 0, g + 38.4, g + 40.8, 4); }
  k.paint(GOLD); k.column(c[0], c[1], 0.35, 0.35, g + 58.8, g + 59.5, 6); k.bar(up(c, g + 59.4), up(c, g + 61.6), 0.12);
  // Buttresses of the choir, at the edges between its sides and along both walls
  for (const p of W_CHOIR.slice(6)) if (p[1] < 2536) { const o = n(L - 5); prop(k, p, p[0] - o[0], p[1] - o[1], g - 2, g + 18.4, 1.9, 1); }
  for (const e of [-1, 1]) for (const s of [46.5, 51.6, 56.8]) { const p = n(s, e * 6.6), q = n(s, e * 7.6); prop(k, p, q[0] - p[0], q[1] - p[1], g - 2, g + 18.4, 2.6, 1); }
  // Chapel of the blessed Czesław
  const chapel = ring('-8728.7,2570 -8715.3,2572.6 -8714.2,2574.2 -8715.6,2581.3 -8717.4,2582.3 -8730.6,2579.8');
  for (const [u, v] of edges(chapel)) wall(u, v, -1, 10.7, long(u, v) > 4 ? { bay: 5, w: 1.9, y0: 4, y1: 8.6, rise: 0.95, pointed: false, bars: [2, 3] } : undefined, PALE);
  k.paint(STONE); band(k, chapel, g + 10.4, g + 11, 1.03);
  k.paint(COPPER, 0.95); helm(k, chapel.map((p) => p), g + 11, g + 13.4, 1);
  for (const [u, v] of edges(circle(-8720.9, 2576.1, 3.9, 12))) wall(u, v, 11, 13, undefined, PALE);
  dome(k, -8720.9, 2576.1, 4.1, g + 13, 3.6, COPPER, PALE);
  // Little domed chapel beside the choir
  const small = circle(-8715.8, 2533.2, 3.2, 8, 0.5);
  for (const [u, v] of edges(small)) wall(u, v, -1, 4.6, { bay: 3, max: 1, w: 0.9, y0: 1.6, y1: 3.6, rise: 0.45, pointed: false }, PALE);
  dome(k, -8715.8, 2533.2, 3.4, g + 4.6, 2.8, COPPER, PALE);
  return { near: k.arrays(), ground: g };
}
