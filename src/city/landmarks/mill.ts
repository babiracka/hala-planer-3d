import { letters } from './facade';
import { Kit, lerp, noise, type P2, type Paint } from './kit';
import { MILL, mill as at } from './millPlan';
import type { Model, Sign } from './model';
import { axis, edges, up } from './parts';
import { GLOW } from '../../utils/palette';

/**
 * Młyn Sułkowice as it stands since the elevator went in 2013: a row of brick mills of different heights with the
 * silo at the street, the chimney and the low houses in the yard. After photos on polska-org.pl and the aerial photo.
 */
const G = MILL.ground;
const BRICKS: readonly Paint[] = ['#7d5b4d', '#765548', '#836152'].map((color) => ({ color, glow: '#140a07' }));
const BRICK = BRICKS[0];
const DARK_BRICK: Paint = { color: '#694b40', glow: '#120907' };
const STONE: Paint = { color: '#a39a8a', glow: '#181613' };
const PLINTH: Paint = { color: '#8d857a' };
const GLASS: Paint = { color: '#39434b', glow: GLOW.amber, gloss: 0.6 };
const FRAME: Paint = { color: '#8f9391' };
const FELT: Paint = { color: '#4b4c4d' };
const TIMBER: Paint = { color: '#35312d' };
const STEEL: Paint = { color: '#7d8388' };
const RUST: Paint = { color: '#6d4238' };
const SHEET: Paint = { color: '#8b949a', gloss: 0.3 };

/** From (s0, d0) to (s1, d1) */
interface Block { s0: number; d0: number; s1: number; d1: number }
const ringOf = ({ s0, d0, s1, d1 }: Block): P2[] => [at(s0, d0), at(s1, d0), at(s1, d1), at(s0, d1)];
const long = (a: P2, b: P2): number => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Flat gable over a block, its ridge along `s` or across it */
function roof(k: Kit, b: Block, y: number, rise: number, along: boolean, wall: Paint, paint: Paint = FELT, eaves = 0.45): void {
  const [ms, md] = [(b.s0 + b.s1) / 2, (b.d0 + b.d1) / 2];
  const o = { s0: b.s0 - eaves, s1: b.s1 + eaves, d0: b.d0 - eaves, d1: b.d1 + eaves };
  const slopes = along
    ? [[at(o.s0, o.d0), at(o.s1, o.d0), at(o.s1, md), at(o.s0, md)], [at(o.s0, o.d1), at(o.s1, o.d1), at(o.s1, md), at(o.s0, md)]]
    : [[at(o.s0, o.d0), at(o.s0, o.d1), at(ms, o.d1), at(ms, o.d0)], [at(o.s1, o.d0), at(o.s1, o.d1), at(ms, o.d1), at(ms, o.d0)]];
  slopes.forEach(([p, q, r, s], i) => { k.paint(paint, i ? 0.92 : 1); k.face([up(p, y), up(q, y), up(r, y + rise), up(s, y + rise)], [0, 1, 0]); });
  // Edge of the roof, seen from below
  k.paint(TIMBER);
  const e = ringOf(o);
  k.slab(e, y - 0.02, false);
  const gables: Array<[P2, P2, P2, P2]> = along
    ? [[at(b.s0, b.d0), at(b.s0, b.d1), at(b.s0, md), at(b.s1, md)], [at(b.s1, b.d0), at(b.s1, b.d1), at(b.s1, md), at(b.s0, md)]]
    : [[at(b.s0, b.d0), at(b.s1, b.d0), at(ms, b.d0), at(ms, b.d1)], [at(b.s0, b.d1), at(b.s1, b.d1), at(ms, b.d1), at(ms, b.d0)]];
  k.paint(wall);
  for (const [p, q, m, n] of gables) k.face([up(p, y), up(q, y), up(m, y + rise)], [m[0] - n[0], 0, m[1] - n[1]]);
}

interface Mill { floors: readonly number[]; bay: number; w: number; sill: number; head: number; lit: number; seed: number }

/** Wall of a mill: arched windows on every floor between piers with a pale stone each, a row of small ones under the eaves */
function millWall(k: Kit, a: P2, b: P2, top: number, m: Mill): void {
  const l = axis(a, b);
  const last = m.floors[m.floors.length - 1];
  k.paint(PLINTH); k.wall(a, b, G - 0.7, G + 0.5);
  for (let i = 0; i + 1 < m.floors.length; i++) {
    const [y0, y1] = [G + m.floors[i], G + m.floors[i + 1]];
    k.windows(a, b, i ? y0 : G + 0.5, y1, BRICKS[(i + m.seed) % 3], { bay: m.bay, w: m.w, y0: y0 + m.sill, y1: y0 + m.head, rise: 0.35, glass: GLASS, frame: FRAME, bars: [3, 4], lit: m.lit, deep: 0.28 }, m.seed + i * 3.1);
  }
  k.windows(a, b, G + last, G + top, BRICK, { bay: m.bay / 2, w: 0.75, y0: G + last + 0.55, y1: G + Math.min(top - 0.35, last + 1.6), glass: GLASS, lit: 0.15, deep: 0.2 }, m.seed);
  // String course, piers
  const n = Math.floor((l.length + 0.3 * m.bay) / m.bay);
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  const mid = l.at(l.length / 2, 0.06);
  k.paint(STONE); k.box(mid[0], mid[1], dx, dz, l.length, 0.2, G + last + 0.05, G + last + 0.27, true);
  if (n < 1) return;
  for (let i = 0; i <= n; i++) {
    const s = Math.max(0.35, Math.min(l.length - 0.35, (i * l.length) / n));
    const p = l.at(s, 0.05);
    k.paint(BRICKS[(i + 1) % 3]); k.box(p[0], p[1], dx, dz, 0.7, 0.26, G + 0.5, G + last);
    k.paint(STONE);
    for (let f = 1; f < m.floors.length - 1; f++) k.box(p[0], p[1], dx, dz, 0.78, 0.34, G + m.floors[f] + m.sill - 0.45, G + m.floors[f] + m.sill + 0.1, true);
    k.box(p[0], p[1], dx, dz, 0.78, 0.34, G + last - 0.5, G + last);
  }
}

function millBlock(k: Kit, b: Block, top: number, rise: number, along: boolean, m: Mill, far: boolean): void {
  for (const [p, q] of edges(ringOf(b))) if (far) { k.paint(BRICK); k.wall(p, q, G, G + top); } else millWall(k, p, q, top, m);
  roof(k, b, G + top, rise, along, BRICK);
}

const levels = (y0: number, h: number, n: number): number[] => Array.from({ length: n + 1 }, (_, i) => y0 + h * i);

export function mill(far: boolean): Model {
  const k = new Kit(MILL.x, MILL.z);
  const signs: Sign[] = [];

  // --- The mills, from west to east ---
  const five = { floors: [0, ...levels(3.9, 3.7, 4)], bay: 4, w: 1.9, sill: 0.95, head: 3.15, lit: 0.1 };
  millBlock(k, { s0: 0, d0: 0, s1: 25.3, d1: 16.2 }, 21, 1.3, true, { ...five, seed: 1 }, far);
  millBlock(k, { s0: 25.3, d0: 0, s1: 34.8, d1: 23.4 }, 21.6, 1.1, false, { ...five, bay: 4.4, seed: 4 }, far);
  const six = { floors: [0, ...levels(3.8, 3.55, 5)], bay: 4.4, w: 1.35, sill: 0.95, head: 2.75, lit: 0.12 };
  millBlock(k, { s0: 34.8, d0: 0, s1: 57, d1: 32 }, 24.6, 1.8, false, { ...six, seed: 7 }, far);
  millBlock(k, { s0: 57, d0: 0, s1: 79.1, d1: 32 }, 24.6, 1.4, false, { ...six, seed: 11 }, far);
  const four = { floors: levels(0.3, 3.9, 4), bay: 4.3, w: 2.5, sill: 0.95, head: 3.3, lit: 0.12 };
  millBlock(k, { s0: 79.1, d0: 0, s1: 103, d1: 13.4 }, 17, 1, true, { ...four, seed: 3 }, far);
  millBlock(k, { s0: 103, d0: 0, s1: 111.6, d1: 13.4 }, 19.4, 0.8, true, { ...four, seed: 5 }, far);
  silo(k, far);
  chimney(k);
  if (far) return { near: k.arrays(), ground: G };

  tower(k);
  // Timber attic of the great mill, the cabin with the aerials
  const attic: Block = { s0: 62, d0: 17, s1: 75.5, d1: 30 };
  for (const [p, q] of edges(ringOf(attic))) k.windows(p, q, G + 24.6, G + 28.6, TIMBER, { bay: 4, w: 1.7, y0: G + 26.5, y1: G + 27.7, glass: GLASS, frame: FRAME, bars: [3, 1], lit: 0.1, deep: 0.12 }, 2);
  roof(k, attic, G + 28.6, 0.9, false, TIMBER, FELT, 0.3);
  const cabin: Block = { s0: 28.2, d0: 15.5, s1: 32, d1: 19.5 };
  k.paint(TIMBER); k.block(ringOf(cabin), G + 21.6, G + 25); roof(k, cabin, G + 25, 0.8, true, TIMBER);
  k.paint(STEEL);
  for (const [s, d, y, h] of [[27, 13, 22, 7], [31, 21, 22, 6], [44, 5, 25, 6], [71, 10, 25, 7], [83, 6, 17.5, 8], [128, 4, 22.5, 4.5]]) {
    const p = at(s, d);
    k.bar(up(p, G + y), up(p, G + y + h), 0.16);
    for (const t of [-1.3, 1.3]) k.bar(up(at(s + t, d + 0.8), G + y), up(p, G + y + h * 0.6), 0.08);
    k.box(p[0] + 0.25, p[1], 1, 0, 0.18, 0.4, G + y + h - 1.9, G + y + h - 0.2, true);
  }
  roofSign(k, signs);
  hall(k);
  boilerHouse(k);
  office(k);
  canopy(k);
  yard(k, signs);
  return { near: k.arrays(), ground: G, signs };
}

/** Stair tower on the south-western corner: a rounded shaft with a lantern floor under a wide hat */
function tower(k: Kit): void {
  const [x, z] = at(2.8, 17.6);
  k.paint(PLINTH); k.column(x, z, 3.05, 3.05, G - 0.7, G + 0.6, 16);
  for (let i = 0; i < 6; i++) { k.paint(BRICKS[i % 3]); k.column(x, z, 2.9, 2.9, G + 0.6 + i * 4.2, G + 0.6 + (i + 1) * 4.2, 16, i === 5); }
  k.paint(STONE); k.column(x, z, 3, 3, G + 20.6, G + 20.9, 16);
  // Windows up the stairs and the tall ones of the lantern
  for (const [i, turn] of [-0.7, 0.35, 1.4, 2.5].entries()) {
    const [ds, dd] = [Math.cos(turn), Math.sin(turn)];
    const p = at(2.8 + ds * 2.86, 17.6 + dd * 2.86);
    const across = at(-dd, ds), zero = at(0, 0);
    const [dx, dz] = [across[0] - zero[0], across[1] - zero[1]];
    for (const [y, h] of [[2.8, 1.1], [6.6, 1.1], [10.4, 1.1], [14.2, 1.1], [18, 1.1], [21.6, 3.2]]) {
      if (dd < 0 && y < 21) continue;
      k.paint(FRAME); k.box(p[0], p[1], dx, dz, 1.15, 0.2, G + y - 0.1, G + y + h + 0.1);
      k.paint(GLASS, 1, noise(i, y) < 0.3 ? 0.8 : 0.05); k.box(p[0], p[1], dx, dz, 0.95, 0.28, G + y, G + y + h);
    }
  }
  k.paint(TIMBER); k.column(x, z, 2.9, 3.8, G + 25.4, G + 26, 16);
  k.paint(FELT); k.column(x, z, 3.8, 0, G + 26, G + 28, 16);
  k.paint(STEEL); k.bar([x, G + 27.6, z], [x, G + 34, z], 0.12);
}

/** Grain silo: blind arches full of anchor plates over a heavy foot, a floor of small windows on top */
function silo(k: Kit, far: boolean): void {
  const b: Block = { s0: 111.6, d0: 0, s1: 132, d1: 27 };
  for (const [p, q] of edges(ringOf(b))) {
    if (far) { k.paint(BRICK); k.wall(p, q, G, G + 23); continue; }
    const l = axis(p, q);
    const [dx, dz] = [q[0] - p[0], q[1] - p[1]];
    k.paint(PLINTH); k.wall(p, q, G - 0.7, G + 0.5);
    k.paint(DARK_BRICK); k.wall(p, q, G + 0.5, G + 4.6);
    k.windows(p, q, G + 4.6, G + 19.8, BRICKS[2], { bay: 4.1, w: 3.1, y0: G + 4.9, y1: G + 19.1, rise: 0.8, deep: 0.22, glass: BRICKS[0], lit: 1 }, 1);
    k.windows(p, q, G + 19.8, G + 23, BRICK, { bay: 4.1, w: 1.2, y0: G + 20.7, y1: G + 21.8, glass: GLASS, frame: FRAME, bars: [2, 2], lit: 0.1, deep: 0.25 }, 5);
    for (const [y, h] of [[4.5, 0.25], [19.7, 0.3]]) { const c = l.at(l.length / 2, 0.06); k.paint(STONE); k.box(c[0], c[1], dx, dz, l.length, 0.24, G + y, G + y + h, true); }
    const n = Math.floor((l.length + 1.2) / 4.1);
    const bay = l.length / n;
    for (let i = 0; i < n; i++) {
      // Stones on the piers, plates of the tie rods in the fields and in the foot
      k.paint(STONE);
      for (const y of [8.4, 13, 17.6]) { const c = l.at(Math.max(0.6, i * bay), 0.02); k.box(c[0], c[1], dx, dz, 1, 0.12, G + y, G + y + 0.6); }
      k.paint({ color: '#2f2624' });
      for (let r = 0; r < 10; r++) for (const t of [0.32, 0.68]) {
        const foot = r < 2;
        const c = l.at((i + t) * bay, foot ? 0.04 : -0.18);
        k.box(c[0], c[1], dx, dz, 0.28, 0.14, G + (foot ? 1.7 + r * 1.5 : 3.4 + r * 1.55), G + (foot ? 1.98 + r * 1.5 : 3.68 + r * 1.55));
      }
    }
  }
  roof(k, b, G + 23, 1.2, false, BRICK);
  // House of the lift on the roof
  const h: Block = { s0: 117.5, d0: 9, s1: 124, d1: 15.5 };
  k.paint(BRICK); k.block(ringOf(h), G + 23, G + 26);
  roof(k, h, G + 26, 1.4, true, BRICK, { color: '#7a4a3c' });
}

function chimney(k: Kit): void {
  const { s, d, r, height } = MILL.chimney;
  const [x, z] = at(s, d);
  // Foot, shaft and the painted rings at the top
  k.paint(DARK_BRICK); k.column(x, z, r + 0.35, r + 0.25, G - 0.7, G + 3, 16);
  const rings: Array<[number, string]> = [[3, '#6f5246'], [12, '#77594c'], [22, '#6f5246'], [27.5, '#7d6a3f'], [29.3, '#a85f38'], [31, '#d9d6ce'], [32.4, '#a85f38'], [33.8, '#2c2725'], [height, '']];
  for (let i = 0; i + 1 < rings.length; i++) {
    const at0 = (y: number) => lerp(r, 1.05, y / height);
    k.paint({ color: rings[i][1], glow: '#0e0807' });
    k.column(x, z, at0(rings[i][0]), at0(rings[i + 1][0]), G + rings[i][0], G + rings[i + 1][0], 16, i === rings.length - 2);
  }
}

/** Yellow lettering on a frame over the great mill */
function roofSign(k: Kit, signs: Sign[]): void {
  const [a, b] = [at(54.5, 30.5), at(37.5, 30.5)];
  const l = axis(a, b);
  k.paint(STEEL);
  for (let i = 0; i <= 5; i++) {
    const s = (i * l.length) / 5;
    k.bar(up(l.at(s), G + 24.6), up(l.at(s), G + 32), 0.1);
    k.bar(up(l.at(s), G + 30.4), up(l.at(s, -2.5), G + 25), 0.08);
  }
  for (const y of [28, 29.8, 32]) k.bar(up(a, G + y), up(b, G + y), 0.08);
  signs.push(letters(a, b, l.length - 4, G + 30.9, 'MŁYN', 1.7, '#e8d21f', 0.9), letters(a, b, l.length / 2, G + 28.8, 'SUŁKOWICE', 2, '#e8d21f', 0.9));
}

/** Two-storey warehouse in the west, with a loading ramp to the tracks */
function hall(k: Kit): void {
  const b: Block = { s0: -32, d0: 0, s1: 0, d1: 20.4 };
  const top = 9;
  for (const [p, q] of edges(ringOf(b))) {
    const l = axis(p, q);
    const [dx, dz] = [q[0] - p[0], q[1] - p[1]];
    k.paint(PLINTH); k.wall(p, q, G - 0.7, G + 1);
    if (l.length > 25) {
      k.windows(p, q, G + 1, G + 4.8, BRICKS[1], { bay: 4.6, w: 2, y0: G + 1.7, y1: G + 3.9, rise: 0.4, glass: GLASS, frame: FRAME, bars: [4, 4], lit: 0.2, deep: 0.3 }, 2);
      k.windows(p, q, G + 4.8, G + top, BRICKS[0], { bay: 4.6, w: 2.5, y0: G + 5.3, y1: G + 8, rise: 0.5, glass: GLASS, frame: FRAME, bars: [5, 4], lit: 0.2, deep: 0.3 }, 3);
    } else { k.paint(BRICKS[2]); k.wall(p, q, G + 1, G + 4.8); k.paint(BRICKS[0]); k.wall(p, q, G + 4.8, G + top); }
    const n = Math.round(l.length / 4.6);
    k.paint(DARK_BRICK);
    for (let i = 0; i <= n; i++) { const c = l.at(Math.max(0.3, Math.min(l.length - 0.3, (i * l.length) / n)), 0.05); k.box(c[0], c[1], dx, dz, 0.6, 0.26, G + 1, G + top); }
    const c = l.at(l.length / 2, 0.06);
    k.paint(STONE); k.box(c[0], c[1], dx, dz, l.length, 0.2, G + 4.7, G + 4.9, true);
  }
  roof(k, b, G + top, 1.3, true, BRICK);
}

/** Low houses in front of the middle wing, once the boilers' */
function boilerHouse(k: Kit): void {
  for (const [b, h, rise] of [[{ s0: 92.2, d0: 13.4, s1: 111.2, d1: 28 }, 6.6, 1.2], [{ s0: 92.2, d0: 28, s1: 111.2, d1: 42.6 }, 4.9, 1.7]] as Array<[Block, number, number]>) {
    for (const [p, q] of edges(ringOf(b))) {
      k.paint(PLINTH); k.wall(p, q, G - 0.7, G + 0.5);
      k.windows(p, q, G + 0.5, G + h, BRICKS[1], { bay: 4.4, w: 1.8, y0: G + 1.2, y1: G + 3.6, rise: 0.45, glass: GLASS, frame: FRAME, bars: [3, 4], lit: 0.4, deep: 0.3 }, 8);
      const l = axis(p, q), c = l.at(l.length / 2, 0.08);
      k.paint(DARK_BRICK); k.box(c[0], c[1], q[0] - p[0], q[1] - p[1], l.length, 0.3, G + h - 0.45, G + h, true);
    }
    roof(k, b, G + h, rise, false, BRICK, FELT, 0.5);
  }
  // Skylight
  const [a, b] = [at(98, 21), at(105, 21)];
  k.paint(GLASS, 1.3, 0.3); k.box((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, b[0] - a[0], b[1] - a[1], 7, 2.6, G + 7, G + 8.5);
}

/** Three floors of offices at the street */
function office(k: Kit): void {
  const r: P2[] = [at(132, 0), at(144.8, 0), at(144.8, 12.9), at(137.8, 12.9), at(136.4, 13.8), at(132, 13.8)];
  const white: Paint = { color: '#d8d6cf' };
  for (const [p, q] of edges(r)) {
    k.paint(PLINTH); k.wall(p, q, G - 0.7, G + 0.8);
    for (let i = 0; i < 3; i++) k.windows(p, q, G + (i ? 0.8 + i * 3.3 : 0.8), G + 4.1 + i * 3.3, BRICKS[i], { bay: 3, w: 1.5, y0: G + 1.7 + i * 3.3, y1: G + 3.5 + i * 3.3, glass: GLASS, frame: white, bars: [3, 2], lit: 0.4, deep: 0.2 }, i + 20);
    if (long(p, q) > 2) { const l = axis(p, q), c = l.at(l.length / 2, 0.08); k.paint(STONE); k.box(c[0], c[1], q[0] - p[0], q[1] - p[1], l.length, 0.26, G + 10.4, G + 10.75, true); }
  }
  k.paint(FELT); k.slab(r, G + 10.7);
}

/** Loading ramp of the great mill under its canopy: sheet metal in the west, rusty in the east */
function canopy(k: Kit): void {
  const [s0, d0, s1, d1] = MILL.ramp;
  k.paint(PLINTH); k.block(ringOf({ s0, d0, s1, d1 }), G - 0.7, G + 1.1);
  for (const [a, b, d, y, p] of [[s0, 57, 37.2, 5, SHEET], [57, s1, 40.4, 5.6, RUST]] as Array<[number, number, number, number, Paint]>) {
    k.paint(p); k.sheet([up(at(a, d0), G + y), up(at(b, d0), G + y), up(at(b, d), G + y - 1.3), up(at(a, d), G + y - 1.3)], [0, 1, 0]);
    k.paint(TIMBER); k.bar(up(at(a, d - 0.2), G + y - 1.45), up(at(b, d - 0.2), G + y - 1.45), 0.22);
    // On brackets, clear of the cars
    for (let s = a + 1; s < b; s += 5) { k.bar(up(at(s, d0), G + y - 2.6), up(at(s, d - 0.4), G + y - 1.45), 0.16); k.bar(up(at(s, d0), G + y - 0.2), up(at(s, d - 0.2), G + y - 1.4), 0.14); }
  }
  // Doors to the ramp
  for (let s = 40; s < 78; s += 8.8) { const p = at(s, d0 + 0.06), q = at(s + 1, d0 + 0.06); k.paint(TIMBER, 1.3); k.box(p[0], p[1], q[0] - p[0], q[1] - p[1], 2.6, 0.16, G + 1.1, G + 3.6); }
}

/** Fence and gate, the pond's railing, and what belongs to a meeting: banner, lights, tents */
function yard(k: Kit, signs: Sign[]): void {
  const YELLOW: Paint = { color: '#c9b777' };
  const GREEN: Paint = { color: '#37463b' };
  const BLACK: Paint = { color: '#141416', glow: '#0b0b0c' };
  for (const f of MILL.fences) for (let i = 0; i + 1 < f.length; i++) {
    const l = axis(f[i], f[i + 1]);
    const [dx, dz] = [f[i + 1][0] - f[i][0], f[i + 1][1] - f[i][1]];
    const n = Math.max(1, Math.round(l.length / 3.6));
    const m = l.at(l.length / 2);
    k.paint(YELLOW, 0.92); k.box(m[0], m[1], dx, dz, l.length, 0.26, G - 0.7, G + 0.75);
    k.paint(GREEN);
    for (const y of [1, 1.75]) k.bar(up(l.at(0), G + y), up(l.at(l.length), G + y), 0.06);
    for (let s = 0.3; s < l.length; s += 0.3) { const p = l.at(s); k.box(p[0], p[1], dx, dz, 0.07, 0.03, G + 0.75, G + 1.9); }
    for (let j = 0; j <= n; j++) {
      const p = l.at((j * l.length) / n);
      k.paint(YELLOW); k.box(p[0], p[1], dx, dz, 0.55, 0.5, G - 0.7, G + 2.05);
      k.paint(STONE); k.box(p[0], p[1], dx, dz, 0.68, 0.62, G + 2.05, G + 2.17, true);
    }
  }
  k.paint(STEEL);
  MILL.pond.forEach((p, i) => {
    const [a, b] = [at(...p), at(...MILL.pond[(i + 1) % MILL.pond.length])];
    const l = axis(a, b);
    const n = Math.max(1, Math.round(l.length / 2.5));
    for (const y of [0.6, 1.1]) k.bar(up(a, G + y), up(b, G + y), 0.05);
    for (let j = 0; j < n; j++) k.bar(up(l.at((j * l.length) / n), G - 0.8), up(l.at((j * l.length) / n), G + 1.1), 0.07);
  });

  // Arch over the main gate
  const [a, b] = MILL.gate;
  const g = axis(a, b);
  k.paint(STEEL);
  for (const p of [a, b]) k.box(p[0], p[1], 1, 0, 0.35, 0.35, G - 0.7, G + 6.3);
  const c = g.at(g.length / 2);
  k.paint(BLACK); k.box(c[0], c[1], b[0] - a[0], b[1] - a[1], g.length, 0.3, G + 5, G + 6.3, true);
  signs.push(letters(a, b, g.length / 2, G + 5.65, 'ZLOT KSW', 0.85, '#ffffff', 1, 0.2), letters(b, a, g.length / 2, G + 5.65, 'ZLOT KSW', 0.85, '#ffffff', 1, 0.2));

  // Banner on the blank wall of the silo
  const [e, w] = [at(132, 27), at(111.6, 27)];
  const s = axis(e, w);
  const m = s.at(s.length / 2, 0.22);
  k.paint(BLACK); k.box(m[0], m[1], w[0] - e[0], w[1] - e[1], 11, 0.16, G + 9.4, G + 16.4, true);
  k.paint({ color: '#c4201f', glow: '#7a1010' });
  for (const y of [9.4, 16.15]) k.box(m[0], m[1], w[0] - e[0], w[1] - e[1], 11.1, 0.2, G + y, G + y + 0.25, true);
  signs.push(letters(e, w, s.length / 2, G + 13.4, 'KSW', 3.6, '#ffffff', 1, 0.36), letters(e, w, s.length / 2, G + 10.7, 'ZLOTY NA MŁYNIE', 0.95, '#ffffff', 0.9, 0.36));

  // Light masts, bulbs on a rope between them
  const lamp: Paint = { color: '#f4f1e4', glow: GLOW.bright };
  const tops = MILL.masts.map((p) => at(...p));
  const middle = at(100, 62);
  for (const p of tops) {
    k.paint(STEEL); k.column(p[0], p[1], 0.16, 0.1, G - 0.7, G + 9, 6);
    const [dx, dz] = [middle[0] - p[0], middle[1] - p[1]];
    k.box(p[0], p[1], -dz, dx, 1.9, 0.1, G + 8.8, G + 8.9, true);
    k.paint(lamp);
    for (const t of [-0.6, 0.6]) { const q = Math.hypot(dx, dz); k.box(p[0] - (dz / q) * t + (dx / q) * 0.15, p[1] + (dx / q) * t + (dz / q) * 0.15, -dz, dx, 0.7, 0.25, G + 8.9, G + 9.35, true); }
  }
  tops.forEach((p, i) => {
    const l = axis(p, tops[(i + 1) % tops.length]);
    const n = Math.round(l.length / 2);
    const y = (t: number) => G + 8.4 - 6 * t * (1 - t);
    for (let j = 0; j < n; j++) {
      const [t, u] = [j / n, (j + 1) / n];
      const [q, r] = [l.at(t * l.length), l.at(u * l.length)];
      k.paint(TIMBER); k.bar(up(q, y(t)), up(r, y(u)), 0.03);
      if (j) { k.paint({ color: '#f2dfae', glow: GLOW.warm }); k.column(q[0], q[1], 0.11, 0.05, y(t) - 0.28, y(t) - 0.02, 5); }
    }
  });

  // Market tents, striped as on every Sunday
  const zero = at(0, 0), one = at(0.35, 1);
  MILL.tents.forEach((t, i) => {
    const o = axis(at(...t), [at(...t)[0] + one[0] - zero[0], at(...t)[1] + one[1] - zero[1]]);
    const h = 1.9;
    const q: P2[] = [o.at(-h, -h), o.at(h, -h), o.at(h, h), o.at(-h, h)];
    k.paint(STEEL); for (const p of q) k.bar(up(p, G - 0.5), up(p, G + 2.4), 0.06);
    const colors = i === 1 ? ['#d9782d', '#d9782d'] : ['#e9e9e6', '#2f55a4'];
    const mid = o.at(0);
    q.forEach((p, j) => {
      const l = axis(p, q[(j + 1) % 4]);
      const out = l.at(l.length / 2);
      const to: [number, number, number] = [out[0] - mid[0], 1, out[1] - mid[1]];
      for (let v = 0; v < 8; v++) {
        const [u0, u1] = [l.at((v * l.length) / 8), l.at(((v + 1) * l.length) / 8)];
        k.paint({ color: colors[v % 2], glow: '#2a241a' });
        k.sheet([up(u0, G + 2.4), up(u1, G + 2.4), up(mid, G + 3.6)], to);
        k.sheet([up(u0, G + 2.1), up(u1, G + 2.1), up(u1, G + 2.4), up(u0, G + 2.4)], [to[0], 0, to[2]]);
      }
    });
  });
}
