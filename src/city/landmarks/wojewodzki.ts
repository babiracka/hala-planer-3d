import { Kit, resample, ring, type P2, type Paint } from './kit';
import { letters, storeys } from './facade';
import type { Model } from './model';
import { axis, edges, mid, up } from './parts';
import { GLOW } from '../../utils/palette';

/**
 * The regional office on Plac Powstańców Warszawy: a long pale block bent along the river, three courtyards inside
 * and a row of pillars five floors high in the middle of either front.
 */
const G = -9.1;
const WALL: Paint = { color: '#c3b48c', glow: '#4b3a1c' };
const STONE: Paint = { color: '#d8cbab', glow: '#6d5730' };
const FOOT: Paint = { color: '#a39a86', glow: '#30260f' };
const ROOF: Paint = { color: '#64727d' };
const GLASS: Paint = { color: '#2c363f', glow: GLOW.warm, gloss: 0.5 };
const DOOR: Paint = { color: '#3c2a1c', glow: GLOW.amber };
const EAVES = 17;

const OUTER = ring('-8919.8,1883.6 -8907.6,1860.6 -8897,1843.2 -8888.4,1830.6 -8885.1,1833 -8867.6,1810.5 -8870.6,1807.7 -8853.7,1788.7 -8842.6,1777.7 -8831.9,1767.9 -8821.5,1759.1 -8811.1,1751 -8792.6,1774.3 -8774.2,1797.5 -8785.4,1806.4 -8800.4,1819.5 -8815,1834.3 -8825.5,1846.2 -8828,1844.2 -8842.8,1863.2 -8840.3,1865.2 -8842,1867.7 -8851.5,1882.1 -8859.7,1896.1 -8868.6,1913.2 -8874.6,1927 -8901.8,1915 -8929,1903');
const YARDS = [
  ring('-8882,1906.8 -8876,1894.4 -8867.9,1880.2 -8857.4,1863.3 -8880.6,1845.8 -8892.4,1864.4 -8901.1,1879.7 -8908.8,1895.4'),
  ring('-8831.4,1830 -8821.5,1819.2 -8811.3,1809.1 -8795.5,1794.9 -8813.2,1772.3 -8825.5,1782.8 -8837.6,1794.1 -8854.1,1811.7'),
  ring('-8855.3,1852.7 -8841,1834.7 -8861.8,1818.8 -8875.9,1837'),
];
/** Both fronts without the steps in their middles */
const RIVER = resample(ring('-8929,1903 -8919.8,1883.6 -8907.6,1860.6 -8897,1843.2 -8888.4,1830.6 -8870.6,1807.7 -8853.7,1788.7 -8842.6,1777.7 -8831.9,1767.9 -8821.5,1759.1 -8811.1,1751'), 25, false);
const SQUARE = resample(ring('-8874.6,1927 -8868.6,1913.2 -8859.7,1896.1 -8851.5,1882.1 -8842,1867.7 -8825.5,1846.2 -8815,1834.3 -8800.4,1819.5 -8785.4,1806.4 -8774.2,1797.5'), 25, false);

export function wojewodzki(): Model {
  const k = new Kit(-8852, 1838);
  const floors = [G + 5, G + 9, G + 13, G + EAVES];
  const front = (a: P2, b: P2, seed: number) => {
    k.windows(a, b, G - 1.5, G + 5, FOOT, { bay: 3.6, w: 1.5, y0: G + 1.5, y1: G + 4, glass: GLASS, frame: STONE, lit: 0.4, bars: [2, 2], deep: 0.4 }, seed);
    storeys(k, a, b, floors, WALL, { bay: 3.6, w: 1.5, sill: 0.9, head: 3.1, glass: GLASS, frame: STONE, lit: 0.45, bars: [2, 2], deep: 0.35 }, seed);
  };
  const outer = edges(OUTER);
  outer.forEach(([a, b], i) => front(a, b, i * 7));
  YARDS.forEach((r, i) => edges(r).forEach(([a, b], j) => front(b, a, 200 + i * 50 + j * 7)));
  for (const [a, b] of outer) {
    const l = axis(a, b), c = l.at(l.length / 2, 0.15);
    k.paint(STONE);
    k.box(c[0], c[1], b[0] - a[0], b[1] - a[1], l.length + 0.5, 0.8, G + EAVES - 0.6, G + EAVES + 0.2, true);
    k.box(c[0], c[1], b[0] - a[0], b[1] - a[1], l.length + 0.3, 0.45, G + 4.8, G + 5.2, true);
  }
  k.paint(ROOF, 0.85); k.slab(OUTER, G + EAVES, true, YARDS);

  // Roofs: along both fronts, and over the wings across
  const at = (i: number, f: number): P2 => mid(RIVER[i], SQUARE[i], f);
  k.paint(ROOF);
  const N = RIVER.length - 1;
  for (const [f0, f1] of [[0.01, 0.255], [0.745, 0.99]]) {
    const m = (f0 + f1) / 2;
    for (let i = 0; i < N; i++) for (const f of [f0, f1]) k.face([up(at(i, f), G + EAVES + 0.1), up(at(i + 1, f), G + EAVES + 0.1), up(at(i + 1, m), G + EAVES + 5.3), up(at(i, m), G + EAVES + 5.3)], [0, 1, 0]);
    for (const [i, j] of [[0, 1], [N, N - 1]]) k.face([up(at(i, f0), G + EAVES), up(at(i, f1), G + EAVES), up(at(i, m), G + EAVES + 5.3)], [at(i, m)[0] - at(j, m)[0], 0, at(i, m)[1] - at(j, m)[1]]);
  }
  for (const [i0, i1] of [[0, 2], [9, 11], [13, 15], [N - 2, N]]) {
    const c = (f: number): P2 => mid(at(i0, f), at(i1, f));
    for (const i of [i0, i1]) k.face([up(at(i, 0.13), G + EAVES + 0.1), up(at(i, 0.87), G + EAVES + 0.1), up(c(0.87), G + EAVES + 4.4), up(c(0.13), G + EAVES + 4.4)], [0, 1, 0]);
  }

  // Pillars before the recessed middles, on steps and under a heavy beam
  const signs = [];
  for (const [p, q, text] of [[[-8842, 1867.2], [-8825.8, 1846.4], 'URZĄD WOJEWÓDZKI'], [[-8888.2, 1831], [-8870.8, 1808.2], '']] as Array<[P2, P2, string]>) {
    const flip = axis(p, q).of([-8852, 1838])[1] > 0;
    const l = flip ? axis(q, p) : axis(p, q);
    const [a, b] = flip ? [q, p] : [p, q];
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const n = 9;
    for (let i = 0; i <= n; i++) { k.paint(STONE); k.box(...l.at(0.7 + (i * (l.length - 1.4)) / n, -0.7), dx, dz, 1.15, 1.3, G - 1, G + 14.6); }
    k.paint(STONE); k.box(...l.at(l.length / 2, -1.4), dx, dz, l.length + 0.6, 3.6, G + 14.6, G + EAVES + 1, true);
    for (let s = 0; s < 4; s++) k.box(...l.at(l.length / 2, 0.2 + s * 0.45), dx, dz, l.length - 1, 0.5, G - 1.5, G + 0.75 - s * 0.2);
    k.paint(FOOT); k.box(...l.at(l.length / 2, -1.6), dx, dz, l.length - 0.5, 3.4, G - 1.5, G + 0.8);
    for (const s of [0.3, 0.5, 0.7]) { k.paint(DOOR, 1, 0.9); k.box(...l.at(l.length * s, -2.9), dx, dz, 2, 0.5, G + 0.8, G + 4.4); }
    if (text) signs.push(letters(a, b, l.length / 2, G + 16.2, text, 1.1, '#5b4a28', 0.5, 0.5));
  }
  return { near: k.arrays(), ground: G, signs };
}
