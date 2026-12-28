import { area, Kit, lerp, noise, ring, type Openings, type P2, type P3, type Paint } from './kit';
import type { Model } from './model';
import { axis, band, circle, dome, edges, helm, pitched, scale, up } from './parts';
import { CATHEDRAL_PORCH, TUMSKI } from './plans';
import { GLOW } from '../../utils/palette';

/**
 * The cathedral on Ostrów Tumski: two brick towers of 98 m with dark copper spires, the long green roof with its
 * buttresses, the twin eastern towers and the domed chapels. With it goes the old iron bridge to the island.
 */
const G = -8.8;
const BRICK: Paint = { color: '#8f5d4d', glow: '#2b1409' };
const OLD: Paint = { color: '#7e574a', glow: '#241008' };
const STONE: Paint = { color: '#c9b28c', glow: '#35260f' };
const COPPER: Paint = { color: '#82ad9f', glow: '#0c1a16' };
const SPIRE: Paint = { color: '#5a7c72', glow: '#0c1613' };
const TILE: Paint = { color: '#a0604c' };
const LEAD: Paint = { color: '#6d6a64' };
const GLASS: Paint = { color: '#27313c', glow: GLOW.amber, gloss: 0.5 };
const PLASTER: Paint = { color: '#c99a74', glow: '#33200f' };

/** Along the nave from the west front to the choir; `t` metres to the north of it */
const NAVE = axis([-9286.8, 2122], [-9305.7, 2057.9]);
const n = NAVE.at;
const HALF = 6.2;
const TOWERS: P2[] = [[-9295.6, 2122.7], [-9279.2, 2119.2]];
const SOUTH_AISLE = ring('-9291.7,2068.8 -9299.7,2056.2 -9282.6,2114.7 -9275.3,2112.7 -9277.4,2111 -9278,2108.9 -9275.9,2108.4 -9276.3,2106.8 -9278.3,2107.3 -9279,2104.4 -9277.1,2103.8 -9277.5,2102.3 -9279.6,2102.9 -9280.5,2100.1 -9278.5,2099.4 -9277.4,2097.3 -9277.9,2094.5 -9279.9,2093.5 -9281.6,2093.9 -9283.1,2091.2 -9280.7,2090.8 -9279.6,2090.1 -9285.9,2067.4');
const NORTH_AISLE = [ring('-9311.5,2096.7 -9320.5,2066.2 -9321.5,2062.1 -9311.6,2059.6 -9301.6,2093.7'), ring('-9301.6,2093.7 -9298.7,2103.8 -9308.6,2106.8 -9305.1,2105 -9307.1,2097.8 -9310.9,2098.9 -9311.5,2096.7'), ring('-9308.6,2106.8 -9298.7,2103.8 -9294.7,2117.2 -9304.7,2120.4')];
const TRANSEPT = ring('-9281.7,2065.5 -9291.5,2068.7 -9295.9,2055.4 -9286,2052.4');
const EAST = {
  south: ring('-9296.1,2055.1 -9299.7,2056.2 -9300.9,2056.5 -9302.7,2050.2 -9304.9,2042 -9304.1,2041.8 -9303.9,2036.8 -9295.6,2035 -9294.7,2038.3 -9291.9,2039.3 -9288.3,2039 -9287.7,2039.9 -9286.5,2043.6 -9285.5,2045.8 -9283.8,2051.6'),
  north: ring('-9328.5,2048.1 -9327.8,2046.7 -9327.1,2045.3 -9320.1,2044.3 -9317.8,2043.5 -9314.8,2044.6 -9310.6,2059.2 -9321.5,2062.1 -9324.1,2058.7 -9326.2,2056.2'),
  apse: ring('-9326.2,2056.2 -9330,2057.1 -9331.3,2053.2 -9332.2,2049 -9328.5,2048.1'),
  choir: ring('-9302.7,2050.2 -9300.9,2056.5 -9310.6,2059.2 -9312.4,2052.9'),
  lady: ring('-9307,2042.5 -9304.9,2042 -9302.7,2050.2 -9312.4,2052.9 -9314.8,2044.6 -9313.7,2044.2'),
  end: ring('-9306,2046 -9312.7,2047.8 -9315.9,2036.6 -9309.1,2034.8'),
};
const TWINS: Array<readonly [P2, P2, P2, P2]> = [[[-9293.3, 2054.5], [-9295.3, 2047.4], [-9303.4, 2049.7], [-9301.3, 2057.1]], [[-9310.1, 2059.5], [-9312.2, 2052.1], [-9320.2, 2054.4], [-9318.1, 2061.8]]];
const PORCH: P2[] = Array.from({ length: CATHEDRAL_PORCH.length / 2 }, (_, i) => [CATHEDRAL_PORCH[i * 2], CATHEDRAL_PORCH[i * 2 + 1]]);

export function cathedral(far: boolean): Model {
  const k = new Kit(-9295, 2100);
  const wall = (a: P2, b: P2, y0: number, y1: number, o?: Omit<Openings, 'glass'>, paint = BRICK, seed = 0) => {
    if (far || !o) { k.paint(paint); k.wall(a, b, G + y0, G + y1); return; }
    k.windows(a, b, G + y0, G + y1, paint, { glass: GLASS, frame: STONE, lit: 0.5, deep: 0.4, ...o, y0: G + o.y0, y1: G + o.y1 }, seed + a[0]);
  };
  TOWERS.forEach((c, i) => westTower(k, c, i, wall, far));

  // Nave with its clerestory
  const [w0, w1] = [2, NAVE.length + 0.4];
  const nave = [n(w0, -HALF), n(w0, HALF), n(w1, HALF), n(w1, -HALF)] as const;
  const HIGH = { bay: 6.6, w: 2, y0: 18.2, y1: 23, rise: 1.7, pointed: true, bars: [2, 3] as const };
  for (const [a, b] of edges(nave)) wall(a, b, 0, 24.3, Math.hypot(b[0] - a[0], b[1] - a[1]) > 20 ? HIGH : undefined);
  pitched(k, scale(nave, 1.03) as unknown as readonly [P2, P2, P2, P2], G + 24.2, G + 35.2, COPPER, BRICK);
  if (!far) { k.paint(COPPER, 0.8); k.bar(up(n(w0), G + 35.2), up(n(w1), G + 35.2), 0.35); }

  // Aisles with roofs that lean on it
  const lean = (r: readonly P2[], y0: number, y1: number, roof: Paint, o?: Omit<Openings, 'glass'>) => {
    const t = (p: P2) => Math.abs(NAVE.of(p)[1]);
    const reach = Math.max(...r.map(t));
    const top = (x: number, z: number) => G + lerp(y1, y0, Math.min(1, Math.max(0, (t([x, z]) - HALF) / (reach - HALF))));
    for (const [a, b] of edges(r)) {
      wall(a, b, 0, y0, Math.hypot(b[0] - a[0], b[1] - a[1]) > 3.4 ? o : undefined);
      k.paint(BRICK);
      k.face([up(a, G + y0), up(b, G + y0), up(b, top(b[0], b[1])), up(a, top(a[0], a[1]))], [b[1] - a[1], 0, a[0] - b[0]]);
    }
    k.paint(roof);
    k.slab(r, top);
  };
  const LOW = { bay: 5.4, w: 1.9, y0: 4, y1: 10, rise: 1.6, pointed: true, bars: [2, 4] as const };
  for (const r of [SOUTH_AISLE, ...NORTH_AISLE]) lean(r, 12.6, 17, TILE, LOW);
  if (!far) for (let s = 12; s < 62; s += 6.6) for (const e of [-1, 1]) {
    // Buttress, flying arch and a stone pinnacle
    const reach = e > 0 ? 12.5 : 10.6;
    const [p, q] = [n(s, e * reach), n(s + 1, e * reach)];
    k.paint(OLD); k.box(p[0], p[1], q[0] - p[0], q[1] - p[1], 1.1, 1.8, G + 8, G + 19);
    k.paint(STONE); k.column(p[0], p[1], 0.75, 0, G + 19, G + 22.4, 4);
    k.paint(BRICK);
    for (let j = 0; j < 4; j++) { const at = (u: number): P3 => up(n(s, e * lerp(reach, HALF, u)), G + 17.6 + 4.6 * Math.sin((u * Math.PI) / 2)); k.bar(at(j / 4), at((j + 1) / 4), 0.8); }
  }

  // Southern chapel under a red roof, the choir and the chapels behind it
  for (const [a, b] of edges(TRANSEPT)) wall(a, b, 0, 19.6, { bay: 5.4, w: 1.7, y0: 6, y1: 15, rise: 1.6, pointed: true, bars: [2, 5] });
  pitched(k, [TRANSEPT[0], TRANSEPT[1], TRANSEPT[2], TRANSEPT[3]] as const, G + 19.6, G + 27.4, TILE, BRICK);
  for (const t of TWINS) {
    for (const [a, b] of edges(t)) {
      wall(a, b, 0, 21, { bay: 8, max: 1, w: 1.8, y0: 8, y1: 17, rise: 1.6, pointed: true, bars: [2, 4] });
      wall(a, b, 21, 34, { bay: 3.6, w: 1.3, y0: 25, y1: 31, rise: 1.1, pointed: true });
    }
    if (!far) { k.paint(STONE); band(k, t, G + 20.8, G + 21.2, 1.05); band(k, t, G + 33.7, G + 34.1, 1.05); }
    pitched(k, t, G + 34, G + 43, COPPER, BRICK);
  }
  const block = (r: readonly P2[], h: number, roof: Paint, paint = BRICK) => {
    for (const [a, b] of edges(r)) wall(a, b, 0, h, { bay: 4.6, w: 1.5, y0: 3.2, y1: h - 2.2, rise: 1.2, pointed: true, bars: [2, 4] }, paint);
    k.paint(roof); k.slab(r, G + h);
  };
  block(EAST.south, 11, COPPER); block(EAST.north, 11, COPPER); block(EAST.apse, 10, COPPER, PLASTER);
  block(EAST.choir, 24, COPPER); block(EAST.lady, 11.2, COPPER); block(EAST.end, 11.2, COPPER);
  k.paint(COPPER); helm(k, EAST.lady, G + 11.2, G + 19.7, 1.04); helm(k, EAST.end, G + 11.2, G + 17.7, 1.04);
  if (!far) {
    // Baroque chapels at both eastern corners and the round one on the north side
    for (const [x, z, r, y, h] of [[-9293.5, 2043.2, 4.6, 11, 4], [-9321, 2051.5, 4.8, 11, 4], [-9307, 2113.9, 4.4, 6.5, 4.2]]) {
      const c = circle(x, z, r, 12);
      for (const [a, b] of edges(c)) wall(a, b, y - 6.5, y + h, { bay: 2.3, max: 1, w: 1, y0: y + 0.6, y1: y + 3, rise: 0.5 }, PLASTER);
      k.paint(STONE); band(k, c, G + y + h - 0.4, G + y + h, 1.06);
      dome(k, x, z, r, G + y + h, 3.6, COPPER, STONE);
    }
    westFront(k);
    tumski(k);
  }
  return { near: k.arrays(), ground: G };
}

type Wall = (a: P2, b: P2, y0: number, y1: number, o?: Omit<Openings, 'glass'>, paint?: Paint, seed?: number) => void;

function westTower(k: Kit, c: P2, which: number, wall: Wall, far: boolean): void {
  const [cs, ct] = NAVE.of(c);
  const sq = (h: number, up2 = h): P2[] => [n(cs - h, ct - up2), n(cs + h, ct - up2), n(cs + h, ct + up2), n(cs - h, ct + up2)];
  // Foot, top, half the side; one tall window or a pair of them on each side
  const stages = [[0, 17, 5, 5, 13, 2, 8], [17, 33, 4.85, 20, 29, 2.2, 8], [33, 46, 4.7, 36, 43, 1.3, 3.6], [46, 58, 4.55, 48.5, 55.5, 1.3, 3.6], [58, 70, 4.4, 60.5, 67.5, 1.5, 3.6]];
  stages.forEach(([y0, y1, h, w0, w1, w, bay], i) => {
    const paint: Paint = which ? BRICK : OLD;
    for (const [a, b] of edges(sq(h))) wall(a, b, y0, y1, { bay, w, y0: w0, y1: w1, rise: w * 0.85, pointed: true, bars: [2, 3], deep: 0.6 }, paint, i);
    if (far) return;
    k.paint(STONE); band(k, sq(h), G + y1 - 0.35, G + y1 + 0.15, 1.07);
    // Buttresses at the corners, thinner from stage to stage
    if (i < 4) for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const d = 1.3 - i * 0.1;
      const p = n(cs + u * (h + d * 0.2), ct + v * (h + d * 0.2)), q = n(cs + u * (h + d * 0.2) + 1, ct + v * (h + d * 0.2));
      k.paint(i % 2 ? paint : STONE, 0.94 + 0.1 * noise(i, u + v));
      k.box(p[0], p[1], q[0] - p[0], q[1] - p[1], d * 1.5, d * 1.5, G + y0, G + y1 - 2.4);
      k.paint(STONE); k.column(p[0], p[1], d * 0.9, 0, G + y1 - 2.4, G + y1 + 0.8, 4);
    }
  });
  k.paint(STONE); band(k, sq(4.4), G + 70, G + 71.2, 1.12);
  if (!far) for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const p = n(cs + u * 4.3, ct + v * 4.3); k.paint(STONE); k.column(p[0], p[1], 0.5, 0, G + 71.2, G + 74.6, 4); }
  k.paint(LEAD); k.column(c[0], c[1], 3.7, 2.1, G + 71.2, G + 76, 8);
  k.paint(SPIRE); k.column(c[0], c[1], 1.75, 1.3, G + 76, G + 79, 8);
  k.column(c[0], c[1], 1.5, 0.08, G + 79, G + 97, 8);
  k.paint({ color: '#d2ab48' }); k.column(c[0], c[1], 0.3, 0.3, G + 95.8, G + 96.5, 6);
}

/** Between the towers: great window, gable and the stone porch */
function westFront(k: Kit): void {
  const [a, b] = [n(-1.5, -3.8), n(-1.5, 3.8)];
  const [p, q] = area([a, b, n(5)]) > 0 ? [a, b] : [b, a];
  k.windows(p, q, G, G + 24, BRICK, { bay: 8, max: 1, w: 4, y0: G + 11.5, y1: G + 21.5, rise: 3.2, pointed: true, deep: 0.7, glass: GLASS, frame: STONE, bars: [4, 5], lit: 1 });
  const front = n(-2), back = n(-1);
  const to: P3 = [front[0] - back[0], 0, front[1] - back[1]];
  k.paint(BRICK); k.face([up(p, G + 24), up(q, G + 24), up(n(-1.5), G + 33)], to);
  k.paint(STONE);
  for (let i = -3; i <= 3; i++) { const c = n(-1.6, i * 1.15); k.column(c[0], c[1], 0.2, 0.2, G + 24.2, G + 31.4 - Math.abs(i) * 2.3, 4); }
  for (const [u, v] of edges(PORCH)) k.windows(u, v, G, G + 9.6, STONE, { bay: 6, max: 1, w: 4, y0: G, y1: G + 6.8, rise: 2.7, pointed: true, deep: 1.6, glass: { color: '#3a2416', glow: GLOW.amber }, frame: STONE, lit: 1 });
  k.paint(STONE, 1.05); band(k, PORCH, G + 9.6, G + 10.6, 1.04);
  const door = [n(-7.3, -3.2), n(-7.3, 3.2)];
  k.paint(STONE, 1.08); k.sheet([up(door[0], G + 7.2), up(door[1], G + 7.2), up(n(-7.3), G + 13.4)], to);
  for (const t of [-4.6, -3.2, 3.2, 4.6]) { const c = n(-7.4, t); k.paint(STONE); k.column(c[0], c[1], 0.5, 0.4, G, G + 10.6, 6); k.column(c[0], c[1], 0.5, 0, G + 10.6, G + 14, 6); }
}

/** Tumski Bridge: riveted trusses of two spans and the iron gate towards the island */
function tumski(k: Kit): void {
  const IRON: Paint = { color: '#4c7268', glow: '#101c1a' };
  const line = axis(TUMSKI.from, TUMSKI.to);
  const D = TUMSKI.deck;
  const bays = 16;
  const at = (i: number, t: number, y: number) => up(line.at((line.length * i) / bays, t), D + y);
  const top = (i: number) => 2.3 + 1.5 * Math.sin((((i % 8) || (i ? 8 : 0)) / 8) * Math.PI);
  for (const t of [-TUMSKI.side, TUMSKI.side]) for (let i = 0; i <= bays; i++) {
    k.paint(IRON);
    k.bar(at(i, t, -0.7), at(i, t, top(i)), i % 8 ? 0.2 : 0.4);
    if (i === bays) continue;
    k.bar(at(i, t, top(i)), at(i + 1, t, top(i + 1)), 0.32);
    k.bar(at(i, t, -0.6), at(i + 1, t, -0.6), 0.45);
    k.paint(IRON, 0.88);
    k.bar(at(i, t, 0), at(i + 1, t, top(i + 1)), 0.12);
    k.bar(at(i, t, top(i)), at(i + 1, t, 0), 0.12);
    // Padlocks
    for (let j = 0; j < 5; j++) { k.paint({ color: ['#d0a040', '#c04a3a', '#9aa4ad', '#5478b0'][Math.floor(noise(i, j) * 4)] }); const u = i + 0.1 + noise(j, i) * 0.8; k.bar(at(u, t * 1.05, 0.5 + noise(i * 3, j)), at(u, t * 1.05, 0.65 + noise(i * 3, j)), 0.14); }
  }
  for (const i of [0, bays]) {
    for (const t of [-TUMSKI.side, TUMSKI.side]) { k.paint(IRON); k.bar(at(i, t, 0), at(i, t, 5.6), 0.45); k.paint({ color: '#cfc4ad' }); const c = line.at((line.length * i) / bays, t); k.column(c[0], c[1], 0.3, 0.12, D + 5.8, D + 7.6, 6); }
    k.paint(IRON); k.bar(at(i, -TUMSKI.side, 5.4), at(i, TUMSKI.side, 5.4), 0.4);
    k.bar(at(i, -TUMSKI.side, 4.8), at(i, TUMSKI.side, 4.8), 0.16);
  }
}
