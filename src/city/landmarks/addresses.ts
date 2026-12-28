import { Kit, noise, ring, type P2, type Paint } from './kit';
import { letters, loggias, pieces, storeys } from './facade';
import type { Model } from './model';
import { axis, edges } from './parts';
import { GLOW } from '../../utils/palette';

/** Three ordinary houses, each as it stands: Krucza 2a, Inżynierska 40 and Karmelkowa 66 */
const GLASS: Paint = { color: '#36424d', glow: GLOW.amber, gloss: 0.6 };
const DARK: Paint = { color: '#2b2d30' };

/** From y0 up in equal floors */
const floors = (y0: number, h: number, n: number): number[] => Array.from({ length: n + 1 }, (_, i) => y0 + h * i);

/** Parapet around a flat roof that lies a little lower */
function flatRoof(k: Kit, r: readonly P2[], y: number, edge: Paint, roof: Paint, drop = 0.5): void {
  k.paint(roof); k.slab(r, y - drop);
  k.paint(edge, 0.85);
  for (const [a, b] of edges(r)) k.wall(b, a, y - drop, y);
}

/** Krucza 2a: a taupe tower of eleven floors on a black shop floor with a planted deck behind */
export function krucza(): Model {
  const G = -8.89;
  const k = new Kit(-6950, 4208);
  const PANEL: Paint = { color: '#a59d94', glow: '#17140f' };
  const PALE: Paint = { color: '#d6d2ca', glow: '#1c1a16' };
  const BLACK: Paint = { color: '#34363a', glow: '#0a0a0b' };
  const RAIL: Paint = { color: '#55595e', gloss: 0.5 };
  const base = ring('-6956.2,4232.7 -6965.2,4187.4 -6944,4183.2 -6934.9,4228.4');
  const tower = ring('-6956.2,4232.7 -6964.6,4190.3 -6947.1,4187 -6938.6,4229.2');
  const signs = [];
  for (const [a, b] of edges(base)) {
    const street = a[0] < -6950 && b[0] < -6950;
    k.paint(BLACK); k.wall(a, b, G - 0.6, G);
    // Shops below, offices above, a pale band over both
    k.windows(a, b, G, G + 3.7, BLACK, { bay: 4.2, w: 3.5, y0: G + 0.25, y1: G + 3.1, glass: GLASS, frame: DARK, bars: [2, 1], lit: 0.8, deep: 0.35 }, 3);
    k.windows(a, b, G + 3.7, G + 6.4, BLACK, { bay: 2.8, w: 1.7, y0: G + 4.4, y1: G + 6, glass: GLASS, frame: DARK, lit: 0.5 }, 5);
    k.paint(PALE); k.wall(a, b, G + 6.4, G + 7);
    if (!street) continue;
    const l = axis(a, b);
    const [c, d] = [l.at(l.length * 0.5, 0.6), l.at(l.length * 0.5, 0.06)];
    k.paint(PALE); k.box(c[0], c[1], b[0] - a[0], b[1] - a[1], 4, 1.4, G + 3.2, G + 3.45, true);
    k.paint(GLASS, 1.2, 1); k.box(d[0], d[1], b[0] - a[0], b[1] - a[1], 2.4, 0.1, G, G + 2.9);
    signs.push(letters(a, b, l.length * 0.5, G + 3.95, '2a', 0.7, '#f2f2ee', 0.8, 0.12));
  }
  // Planted deck of the lower part
  k.paint({ color: '#5a7a44' }); k.slab(base, G + 7);
  const up = floors(G + 7, 3.1, 9);
  const slim = { bay: 2.5, w: 0.95, sill: 0.35, head: 2.6, glass: GLASS, frame: DARK, lit: 0.45, deep: 0.3 };
  const flat = (seed: number) => (p: P2, q: P2) => storeys(k, p, q, up, PANEL, slim, seed);
  const strip = (p: P2, q: P2) => storeys(k, p, q, up, DARK, { bay: 1.5, w: 1.3, sill: 0.25, head: 2.95, glass: GLASS, frame: DARK, lit: 0.5, deep: 0.15 }, p[1]);
  const deep = (p: P2, q: P2) => loggias(k, p, q, up, 1.5, { wall: PANEL, rail: RAIL, glass: GLASS }, p[1]);
  for (const [a, b] of edges(tower)) {
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]) > 30;
    const street = long && a[0] < -6950;
    // Towards the street two upright strips of glass, balconies at the corners
    const west = a[1] > b[1];
    if (street) {
      const row: Array<[number, (p: P2, q: P2) => void]> = [[4.2, deep], [7.5, flat(1)], [3, strip], [10, flat(2)], [3, strip], [11, flat(3)], [4.2, deep]];
      pieces(a, b, west ? row : row.reverse());
    } else if (long) pieces(a, b, [[4.2, deep], [9, flat(4)], [4.2, deep], [8, flat(5)], [4.2, deep], [9, flat(6)], [4.2, deep]]);
    else pieces(a, b, [[4, flat(7)], [4, deep], [9, flat(8)]]);
  }
  const top = up[9];
  flatRoof(k, tower, top, PANEL, { color: '#4a4c4e' }, 0.02);
  const m = axis([-6960.4, 4211.5], [-6951.7, 4230.9]);
  k.paint({ color: '#7c7f82' });
  for (const [x, z, l, w, h] of [[-6952, 4201, 9, 5, 2.6], [-6949, 4217, 6, 4, 2.2], [-6955, 4212, 3, 2, 1.2]]) k.box(x, z, m.at(1)[0] - m.at(0)[0], m.at(1)[1] - m.at(0)[1], l, w, top, top + h);
  return { near: k.arrays(), ground: G, signs };
}

/** Inżynierska 40: the eastern stair of a plastered block of five floors; the other three stairs go with it */
export function inzynierska(): Model {
  const G = -6.37;
  const k = new Kit(-6961, 6005);
  const PLASTER: Paint = { color: '#cbc7cc', glow: '#1b191a' };
  const PLINTH: Paint = { color: '#8d8b87' };
  const WHITE: Paint = { color: '#eceae5', glow: '#1c1b19' };
  const FELT: Paint = { color: '#6a6c6e' };
  // Street side from east to west, garden side likewise; a stair between each two
  const street = axis([-6961.3, 5977.4], [-6972.3, 6030.3]);
  const garden = axis([-6949.5, 5979.9], [-6960.5, 6032.8]);
  const at = [0, 14.05, 27.1, 40.25, 54.03];
  const base = G + 1.2;
  const fl = floors(base, 2.75, 5);
  const top = fl[5] + 0.6;
  const win = { bay: 3.1, w: 1.5, sill: 0.85, head: 2.25, glass: GLASS, frame: WHITE, bars: [2, 1] as const, lit: 0.45, deep: 0.2 };
  const signs = [];
  const plinth = (p: P2, q: P2) => { k.paint(PLINTH); k.wall(p, q, G - 0.6, G); k.windows(p, q, G, base, PLINTH, { bay: 3.1, w: 0.8, y0: G + 0.45, y1: G + 0.9, glass: GLASS, lit: 0.1, deep: 0.2 }); };
  const wall = (p: P2, q: P2, seed: number) => { plinth(p, q); storeys(k, p, q, fl, PLASTER, win, seed); k.paint(PLASTER); k.wall(p, q, fl[5], top); };
  for (let i = 0; i < 4; i++) {
    const [s, e] = [at[i], at[i + 1]];
    const c = (s + e) / 2;
    const shade: Paint = PLASTER;
    // Outside is on the right of the walk from west to east here
    const [a, b, d, f] = [street.at(e), street.at(c + 1.5), street.at(c - 1.5), street.at(s)];
    wall(a, b, i * 11 + 1); wall(d, f, i * 11 + 5);
    // The stair: a dark recessed door with a canopy, small windows between the floors
    k.windows(b, d, G - 0.6, G + 3, shade, { bay: 3, max: 1, w: 1.7, y0: G, y1: G + 2.3, glass: { color: '#3d3029', glow: GLOW.warm }, frame: PLINTH, deep: 0.9, lit: 1 }, i);
    const half = [G + 3, ...floors(G + 5.3, 2.75, 3), top];
    storeys(k, b, d, half, shade, { bay: 3, max: 1, w: 1.3, sill: 0.6, head: 1.8, glass: GLASS, frame: WHITE, bars: [2, 1], lit: 0.7, deep: 0.2 }, i * 5);
    const roof = street.at(c, -0.6), path = street.at(c, -2.6);
    const [dx, dz] = [d[0] - b[0], d[1] - b[1]];
    k.paint(PLINTH, 1.1); k.box(roof[0], roof[1], dx, dz, 2.6, 1.3, G + 2.5, G + 2.68, true);
    k.paint({ color: '#a7a39b' }); k.box(path[0], path[1], dx, dz, 1.8, 5.2, G - 0.1, G + 0.06);
    if (!i) signs.push(letters(b, d, 0.45, G + 1.9, '40', 0.32, '#2a4f9e', 0.3, 0.04));
    // Garden side with two stacks of balconies
    wall(garden.at(s), garden.at(e), i * 11 + 8);
    for (const u of [s + 3.4, e - 3.4]) for (let j = 1; j < 5; j++) {
      const g = garden.at(u, 0.6);
      k.paint(WHITE, 0.95 + 0.08 * noise(i, j)); k.box(g[0], g[1], dx, dz, 3, 1.2, fl[j] - 0.15, fl[j] + 0.95, true);
    }
  }
  wall(street.at(0), garden.at(0), 70); wall(garden.at(at[4]), street.at(at[4]), 75);
  const all: P2[] = [street.at(0), garden.at(0), garden.at(at[4]), street.at(at[4])];
  flatRoof(k, all, top, PLASTER, FELT, 0.25);
  const across = [garden.at(0)[0] - street.at(0)[0], garden.at(0)[1] - street.at(0)[1]];
  for (let i = 0; i < 9; i++) {
    // Chimneys and the low ridges between the flats
    const s = 4 + i * 5.8;
    const p = street.at(s, i % 2 ? 3.4 : 8.4);
    k.paint(WHITE, 0.8); k.box(p[0], p[1], across[0], across[1], 5, 0.4, top - 0.25, top + 0.25);
    k.paint({ color: '#a79c92' }); const c = street.at(s, i % 2 ? 5.6 : 6.4); k.box(c[0], c[1], across[1], -across[0], 1.8, 0.6, top - 0.25, top + 1.1);
  }
  return { near: k.arrays(), ground: G, signs };
}

/** Karmelkowa 66: the front building of the yard, two floors of raw concrete over shop windows */
export function karmelkowa(): Model {
  const G = -5.59;
  const k = new Kit(-4105, 7230);
  const CONCRETE: Paint = { color: '#8f877b', glow: '#14120f' };
  const GREY: Paint = { color: '#a3a19b', glow: '#151412' };
  const BRICK: Paint = { color: '#8a4b3a', glow: '#1a0b07' };
  const BOARD: Paint = { color: '#2f3134', glow: '#0c0c0c' };
  const YELLOW: Paint = { color: '#e0b32c', glow: '#6b5110' };
  const FRAME: Paint = { color: '#d8d8d4' };
  const all = ring('-4117.7,7236 -4099.7,7211.4 -4088.9,7219.4 -4110.6,7249.3 -4121.4,7241.4');
  const top = G + 7;
  const signs = [];
  for (const [a, b] of edges(all)) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const front = len > 33;
    k.paint(front ? CONCRETE : BRICK); k.wall(a, b, G - 0.9, G);
    if (front) {
      k.windows(a, b, G, G + 3, CONCRETE, { bay: 3.7, w: 3.1, y0: G + 0.35, y1: G + 2.75, glass: GLASS, frame: FRAME, bars: [2, 1], lit: 0.7, deep: 0.3 }, 2);
      // Signboards of the shops: plain colours, no names
      const l = axis(a, b);
      const n = 6;
      for (let i = 0; i < n; i++) { k.paint(i === 1 || i === 4 ? YELLOW : BOARD, 1, 0.8); k.wall(l.at((i * len) / n), l.at(((i + 1) * len) / n), G + 3, G + 3.9); }
      k.windows(a, b, G + 3.9, G + 5.9, CONCRETE, { bay: 1.85, w: 1.7, y0: G + 4.2, y1: G + 5.7, glass: GLASS, frame: FRAME, lit: 0.4, deep: 0.2 }, 4);
      for (let i = 0; i < 12; i++) { k.paint(CONCRETE, 0.86 + 0.24 * noise(i, 3)); k.wall(l.at((i * len) / 12), l.at(((i + 1) * len) / 12), G + 5.9, top); }
      const door = l.at(len * 0.5, 0.05);
      k.paint({ color: '#4a5560', glow: GLOW.warm, gloss: 0.5 }); k.box(door[0], door[1], b[0] - a[0], b[1] - a[1], 1.9, 0.14, G, G + 2.6);
      signs.push(letters(a, b, len * 0.5, G + 3.45, '66', 0.6, '#f0f0ea', 0.8));
    } else if (len > 25) {
      k.paint(BRICK); k.wall(a, b, G, G + 0.8);
      k.windows(a, b, G + 0.8, G + 3.6, GREY, { bay: 4.6, w: 2, y0: G + 1.5, y1: G + 3, glass: GLASS, frame: FRAME, bars: [2, 1], lit: 0.3 }, 6);
      k.windows(a, b, G + 3.6, top, GREY, { bay: 4.6, w: 2, y0: G + 4.4, y1: G + 5.8, glass: GLASS, frame: FRAME, bars: [2, 1], lit: 0.3 }, 7);
    } else {
      // Gable walls: brick at the foot, three small windows high up
      k.paint(BRICK); k.wall(a, b, G, G + 0.8);
      k.windows(a, b, G + 0.8, top, GREY, { bay: Math.max(3, len / 3), w: 1.1, y0: G + 4.5, y1: G + 5.5, glass: GLASS, frame: FRAME, lit: 0.3 }, 8);
    }
  }
  flatRoof(k, all, top, CONCRETE, { color: '#47484a' }, 0.3);
  const l = axis([-4096, 7217], [-4115, 7243]);
  k.paint(BRICK);
  for (const [s, t] of [[5, 2], [13, -2.5], [21, 2.2], [28, -1]]) { const c = l.at(s, t); k.box(c[0], c[1], 1, 0.3, 0.9, 0.7, top - 0.3, top + 0.9); }
  return { near: k.arrays(), ground: G, signs };
}
