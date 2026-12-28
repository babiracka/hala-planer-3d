import { letters } from './facade';
import { Kit, type P2, type Paint } from './kit';
import type { Model } from './model';
import { axis, band, edges, pitched, scale, up } from './parts';
import { GLOW } from '../../utils/palette';

/**
 * The opera on Świdnicka: a long classical block in pale yellow with tall arched windows, a portico of columns over an
 * arcade towards the street, statues along the attic and the stage tower behind it.
 */
const G = -9.5;
const PLASTER: Paint = { color: '#e3cf98', glow: '#6b5220' };
const TRIM: Paint = { color: '#efe6cf', glow: '#7a6538' };
const FOOT: Paint = { color: '#c9b78c', glow: '#4d3b18' };
const ROOF: Paint = { color: '#7b7e80' };
const COPPER: Paint = { color: '#86a99b' };
const STATUE: Paint = { color: '#b9b09a', glow: '#40361f' };
const GLASS: Paint = { color: '#303a44', glow: GLOW.amber, gloss: 0.5 };
const DOOR: Paint = { color: '#4a2f1f', glow: GLOW.amber };

/** `s` metres along the street front to the south, `d` metres into the block */
const FRONT = axis([-8313.4, 3115.6], [-8274.6, 3125.5]);
const at = (s: number, d: number): P2 => FRONT.at(s, -d);
type Quad = readonly [P2, P2, P2, P2];
const rect = (s0: number, s1: number, d0: number, d1: number): Quad => [at(s0, d0), at(s1, d0), at(s1, d1), at(s0, d1)];

export function opera(): Model {
  const k = new Kit(-8302, 3157);
  const W = FRONT.length;
  const storey = (a: P2, b: P2, top: number) => {
    k.windows(a, b, G - 1.2, G + 5, FOOT, { bay: 3.6, w: 1.5, y0: G + 1.2, y1: G + 4, rise: 0.75, glass: GLASS, frame: TRIM, lit: 0.6, bars: [2, 2], deep: 0.35 }, a[0]);
    k.windows(a, b, G + 5, G + 13.2, PLASTER, { bay: 3.6, w: 1.8, y0: G + 6.4, y1: G + 11.6, rise: 0.9, glass: GLASS, frame: TRIM, lit: 0.7, bars: [2, 4], deep: 0.4 }, a[1]);
    k.windows(a, b, G + 13.2, G + top, PLASTER, { bay: 3.6, w: 1.4, y0: G + 14, y1: G + 15.7, glass: GLASS, frame: TRIM, lit: 0.4, bars: [2, 1] }, a[0] + 3);
  };
  for (const [r, top] of [[rect(0, W, 0, 58.6), 18], [rect(2.4, W - 4, 58.5, 78.8), 17.4]] as const) {
    for (const [a, b] of edges(r)) {
      storey(a, b, top);
      // Pilasters between the windows
      const l = axis(a, b), n = Math.floor((l.length + 1.08) / 3.6);
      k.paint(TRIM);
      for (let i = 0; i <= n; i++) k.box(...l.at((i * l.length) / n, 0.08), b[0] - a[0], b[1] - a[1], 0.7, 0.4, G + 5.2, G + 13);
    }
    k.paint(TRIM); band(k, r, G + 4.8, G + 5.2, 1.008); band(k, r, G + 12.9, G + 13.6, 1.016); band(k, r, G + top - 1.2, G + top - 0.5, 1.022);
    k.paint(ROOF); k.slab(r, G + top);
    k.paint(TRIM);
    for (const [a, b] of edges(scale(r, 1.004))) { k.wall(a, b, G + top - 0.5, G + top + 0.9); k.wall(b, a, G + top, G + top + 0.9); }
  }
  // Auditorium and the stage tower
  const house = rect(8, 32.5, 12, 33), stage = rect(8, 32.5, 33, 49.5);
  for (const [a, b] of edges(house)) k.windows(a, b, G + 18, G + 23, PLASTER, { bay: 3.4, w: 1.6, y0: G + 19.2, y1: G + 21.8, glass: GLASS, frame: TRIM, bars: [2, 2] }, a[0]);
  for (const [a, b] of edges(stage)) k.windows(a, b, G + 18, G + 27, PLASTER, { bay: 4, w: 1.6, y0: G + 22.4, y1: G + 25.2, rise: 0.8, glass: GLASS, frame: TRIM, lit: 0.3 }, a[0]);
  k.paint(TRIM); band(k, house, G + 22.8, G + 23.4, 1.02); band(k, stage, G + 26.6, G + 27.4, 1.03);
  pitched(k, [at(8, 12), at(32.5, 12), at(32.5, 33), at(8, 33)], G + 23.4, G + 26, COPPER, PLASTER);
  pitched(k, [at(8, 33), at(32.5, 33), at(32.5, 49.5), at(8, 49.5)], G + 27.4, G + 31, COPPER, PLASTER);

  // Portico: arcade below, columns with an entablature and a pediment above
  const [S0, S1, D] = [9.6, 29.4, -5];
  const porch = rect(S0, S1, D, 0.2);
  for (const [a, b] of edges(porch)) k.windows(a, b, G - 1, G + 5.2, FOOT, { bay: 3.3, w: 2.1, y0: G, y1: G + 4.2, rise: 1.05, deep: 1.1, glass: DOOR, frame: TRIM, lit: 1 });
  k.paint(TRIM); band(k, porch, G + 5, G + 5.6, 1.04);
  for (let i = 0; i < 7; i++) {
    const [x, z] = at(S0 + 0.8 + (i * (S1 - S0 - 1.6)) / 6, D + 0.9);
    k.paint(TRIM); k.column(x, z, 0.62, 0.5, G + 5.6, G + 12.8, 12, false);
    const dir = [at(1, 0)[0] - at(0, 0)[0], at(1, 0)[1] - at(0, 0)[1]] as const;
    k.box(x, z, ...dir, 1.4, 1.4, G + 5.4, G + 6); k.box(x, z, ...dir, 1.3, 1.3, G + 12.4, G + 13, true);
  }
  const beam = rect(S0, S1, D, 0.2);
  for (const [a, b] of edges(beam)) { k.paint(TRIM); k.wall(a, b, G + 13, G + 14.6); }
  k.paint(TRIM, 0.8); k.slab(beam, G + 13, false);
  k.paint(TRIM); band(k, beam, G + 14.5, G + 15, 1.05);
  pitched(k, [at(S0 - 0.4, D - 0.3), at(S1 + 0.4, D - 0.3), at(S1 + 0.4, 0.2), at(S0 - 0.4, 0.2)], G + 15, G + 18.6, COPPER, TRIM);
  k.paint(TRIM);
  const tip = up(at((S0 + S1) / 2, D - 0.45), G + 18.7);
  for (const s of [S0 - 0.6, S1 + 0.6]) k.bar(up(at(s, D - 0.45), G + 15.1), tip, 0.5);

  const statue = (p: P2, y: number, h: number) => {
    k.paint(TRIM); k.box(p[0], p[1], 1, 0, 1, 1, y, y + 0.9);
    k.paint(STATUE); k.column(p[0], p[1], 0.42, 0.3, y + 0.9, y + 0.9 + h * 0.8, 6); k.column(p[0], p[1], 0.24, 0.2, y + 0.9 + h * 0.8, y + 0.9 + h, 6);
  };
  statue([tip[0], tip[2]], G + 18.5, 2.8);
  for (const s of [1, 5.4, W - 5.4, W - 1]) statue(at(s, 0.7), G + 18.5, 2.4);
  for (const d of [14, 28, 42, 56]) for (const s of [0.8, W - 0.8]) statue(at(s, d), G + 18.5, 2.2);

  const [a, b] = edges(rect(S0, S1, D - 0.3, 0)).find(([p, q]) => FRONT.of(p)[1] > 5 && FRONT.of(q)[1] > 5)!;
  return { near: k.arrays(), ground: G, signs: [letters(a, b, (S1 - S0) / 2, G + 13.8, 'OPERA', 1, '#6b5426', 0.5, 0.4)] };
}
