import { letters } from './facade';
import { Kit, noise, ring, type P2, type Paint } from './kit';
import type { Model } from './model';
import { axis, band, edges, helm, pitched, up } from './parts';
import { GLOW } from '../../utils/palette';

/**
 * The National Museum by the Oder: four wings around two courtyards, curved gables of the Dutch renaissance, and all
 * of its front under ivy.
 */
const G = -9.73;
const BRICK: Paint = { color: '#93594a', glow: '#26120a' };
const STONE: Paint = { color: '#cdbd9d', glow: '#33280f' };
const IVY: Paint = { color: '#4c6b34', glow: '#0c1507' };
const TILE: Paint = { color: '#8f4a38' };
const LEAD: Paint = { color: '#7d8284' };
const COPPER: Paint = { color: '#7fa796', glow: '#0c1a16' };
const GLASS: Paint = { color: '#2a343d', glow: GLOW.warm, gloss: 0.5 };
const OUTER = ring('-8973.9,2005.3 -8968.5,2007.3 -8965.1,2006.5 -8958.9,1990.8 -8960.6,1990.1 -8955.9,1978.1 -8954.1,1978.8 -8947.8,1962.8 -8948.9,1960.2 -8954.4,1958.1 -8950.5,1948 -8946.2,1943.7 -8940.5,1944.1 -8930.4,1948.3 -8918.3,1954.2 -8915,1955.5 -8902.2,1960.7 -8891.1,1965.2 -8895.3,1975.5 -8904.9,1996.1 -8901.1,1997.5 -8908.3,2015.3 -8912,2014 -8920.5,2034.3 -8925,2045 -8934.9,2041.1 -8946.8,2035.1 -8963.1,2028.5 -8973.5,2025.3 -8977.9,2021.7 -8976.5,2012.4');
const YARDS = [ring('-8955.2,2020 -8947.2,2018.2 -8938.3,2021.8 -8934,2028.5 -8928.9,2026.3 -8926.8,2012.2 -8951.7,2002.1 -8957.2,2014.7'), ring('-8913.9,1980.3 -8908.2,1974.7 -8910.7,1969 -8925.5,1968.3 -8930.9,1960.8 -8936.1,1963 -8941.1,1976 -8916.2,1986.3')];
/** `s` along the front, `d` into the building */
const FRONT = axis([-8891.1, 1965.2], [-8925, 2045]);
const at = (s: number, d: number): P2 => FRONT.at(s, -d);
const EAVES = 17;

export function nationalMuseum(): Model {
  const k = new Kit(-8934, 1994);
  const facade = (a: P2, b: P2, ivy: boolean, seed: number) => {
    const l = axis(a, b), n = Math.max(1, Math.floor((l.length + 1.2) / 4));
    for (let i = 0; i < n; i++) {
      const [p, q] = [l.at((i * l.length) / n), l.at(((i + 1) * l.length) / n)];
      const leaf = (f: number): Paint => (ivy && noise(seed + i, f) < 1.1 - f * 0.17 ? { ...IVY, color: ['#4c6b34', '#507037', '#486732'][Math.floor(noise(i, seed + f) * 3)] } : BRICK);
      const o = { bay: 4, max: 1, w: 1.8, glass: GLASS, frame: STONE, lit: 0.45, bars: [2, 3] as const, deep: 0.35 };
      k.windows(p, q, G - 1.5, G + 5.4, leaf(0), { ...o, y0: G + 1.4, y1: G + 4.3 }, seed + i);
      k.windows(p, q, G + 5.4, G + 11.2, leaf(1), { ...o, y0: G + 6.4, y1: G + 10.2, rise: 0.9 }, seed + i + 9);
      k.windows(p, q, G + 11.2, G + EAVES, leaf(2), { ...o, y0: G + 12.2, y1: G + 15.4 }, seed + i + 17);
    }
  };
  edges(OUTER).forEach(([a, b], i) => facade(a, b, FRONT.of([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])[1] > -24, i * 13));
  // The walls of the courtyards look inwards
  YARDS.forEach((r, i) => edges(r).forEach(([a, b], j) => facade(b, a, false, 300 + i * 90 + j * 13)));
  k.paint(LEAD); k.slab(OUTER, G + EAVES, true, YARDS);
  k.paint(STONE);
  for (const [a, b] of edges(OUTER)) { const l = axis(a, b); k.box(...l.at(l.length / 2, 0.1), b[0] - a[0], b[1] - a[1], l.length + 0.3, 0.9, G + EAVES - 0.7, G + EAVES + 0.15, true); }

  // Roofs over the wings and the glass one over the great hall
  const wing = (s0: number, s1: number, d0: number, d1: number, across: boolean, h: number) => pitched(k, across ? [at(s0, d0), at(s1, d0), at(s1, d1), at(s0, d1)] : [at(s0, d0), at(s0, d1), at(s1, d1), at(s1, d0)], G + EAVES, G + EAVES + h, TILE, BRICK);
  wing(8, 79, 2, 14, false, 7.5);
  wing(10, 79, 49, 61, false, 7.5);
  wing(1.5, 12.5, 1.5, 56, true, 8);
  wing(74.5, 85, 1.5, 56, true, 8);
  const c = [at(43, 14.5), at(43, 48.5)];
  k.paint(GLASS, 1.2, 0.7); k.box((c[0][0] + c[1][0]) / 2, (c[0][1] + c[1][1]) / 2, c[1][0] - c[0][0], c[1][1] - c[0][1], 30, 16, G + EAVES, G + EAVES + 1.2);
  pitched(k, [at(35, 16.5), at(51, 16.5), at(51, 46.5), at(35, 46.5)], G + EAVES + 1.2, G + EAVES + 4.6, { ...GLASS, color: '#5c6d78' }, STONE);

  // Gables: `w` wide around `s`, standing `d` into the building; `e` = the side they look to
  const gable = (s: number, d: number, w: number, h: number, ivy: boolean) => {
    const u = [at(1, 0)[0] - at(0, 0)[0], at(1, 0)[1] - at(0, 0)[1]] as const;
    const p = at(s, d);
    let y = G + EAVES;
    [[1, 0.26], [0.74, 0.27], [0.48, 0.25], [0.26, 0.22]].forEach(([f, part], i) => {
      const y1 = y + h * part;
      k.paint(ivy && i < 2 ? IVY : BRICK); k.box(p[0], p[1], ...u, w * f, 0.9, y, y1);
      k.paint(STONE); k.box(p[0], p[1], ...u, w * f + 0.4, 1.2, y1, y1 + 0.3, true);
      for (const e of [-1, 1]) {
        // Scrolls at the steps and obelisks on them
        const q = at(s + e * w * f * 0.47, d);
        if (i < 3) { k.paint(STONE); k.column(q[0], q[1], 0.42, 0.06, y1 + 0.3, y1 + 2.2, 4); }
        const r = at(s + e * w * f * 0.5, d);
        k.paint(STONE); k.box(r[0], r[1], ...u, 0.9, 1.1, y, y + h * part * 0.45);
      }
      if (i < 3) { k.paint(STONE); k.box(p[0], p[1], ...u, w * f * 0.34, 1.05, y + 0.5, y1 - 0.4, true); k.paint(GLASS, 1, 0.7); k.box(p[0], p[1], ...u, w * f * 0.27, 1.15, y + 0.75, y1 - 0.65); }
      y = y1 + 0.3;
    });
    k.paint(STONE); k.column(p[0], p[1], 0.5, 0, y, y + 2.4, 6);
  };
  gable(7, 0.6, 12, 11, true); gable(79.6, 0.6, 12, 11, true); gable(42.8, -1.6, 17, 13, true);
  gable(14, 60.5, 11, 10, false); gable(80, 58, 10, 10, false);
  wing(35, 50.6, -1.4, 13, true, 9);
  // Ridge turret
  const t = at(43, 8), r = [at(41.6, 6.6), at(44.4, 6.6), at(44.4, 9.4), at(41.6, 9.4)];
  for (const [a, b] of edges(r)) k.windows(a, b, G + EAVES + 5, G + EAVES + 11, COPPER, { bay: 3, max: 1, w: 1.2, y0: G + EAVES + 7.8, y1: G + EAVES + 10.2, rise: 0.6, glass: GLASS, lit: 1 });
  k.paint(COPPER); helm(k, r, G + EAVES + 11, G + EAVES + 17, 1.3); k.bar(up(t, G + EAVES + 16.5), up(t, G + EAVES + 19), 0.12);

  // The main door with steps
  const [a, b] = edges([at(38, -3.6), at(47.6, -3.6), at(47.6, 0), at(38, 0)]).find(([p, q]) => FRONT.of(p)[1] > 3 && FRONT.of(q)[1] > 3)!;
  const porch = [at(38, -3.6), at(47.6, -3.6), at(47.6, 0), at(38, 0)];
  for (const [p, q] of edges(porch)) k.windows(p, q, G - 1, G + 6.4, STONE, { bay: 3.1, w: 1.9, y0: G + 0.6, y1: G + 4.6, rise: 0.95, deep: 0.6, glass: { color: '#3a2518', glow: GLOW.amber }, lit: 1 });
  k.paint(STONE); k.slab(porch, G + 6.4); band(k, porch, G + 6.2, G + 6.9, 1.05);
  return { near: k.arrays(), ground: G, signs: [letters(a, b, 4.8, G + 5.6, 'MUZEUM NARODOWE', 0.6, '#4b3a22', 0.5, 0.3)] };
}
