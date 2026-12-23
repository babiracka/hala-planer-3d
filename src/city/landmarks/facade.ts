import { Kit, type Openings, type P2, type P3, type Paint } from './kit';
import type { Sign } from './model';
import { axis, edges, up } from './parts';

/** Pieces for houses with floors: rows of windows, loggias, hipped roofs, gateways and lettering */

/** Windows on every floor; `floors` are the heights of the floors with the top of the wall last, `sill` and `head` count from each */
export function storeys(k: Kit, a: P2, b: P2, floors: readonly number[], wall: Paint, o: Omit<Openings, 'y0' | 'y1'> & { sill: number; head: number }, seed = 0): void {
  for (let i = 0; i + 1 < floors.length; i++) k.windows(a, b, floors[i], floors[i + 1], wall, { ...o, y0: floors[i] + o.sill, y1: floors[i] + o.head }, seed + i * 3.7);
}

/** Cuts a wall into pieces: shares of its length and what to draw there */
export function pieces(a: P2, b: P2, list: ReadonlyArray<readonly [number, (p: P2, q: P2) => void]>): void {
  const line = axis(a, b);
  const sum = list.reduce((s, [w]) => s + w, 0);
  let s = 0;
  for (const [w, draw] of list) { const e = s + (w / sum) * line.length; draw(line.at(s), line.at(e)); s = e; }
}

/** Stack of recessed balconies in the wall a-b */
export function loggias(k: Kit, a: P2, b: P2, floors: readonly number[], deep: number, p: { wall: Paint; rail: Paint; glass: Paint }, seed = 0): void {
  const l = axis(a, b);
  const [c, d] = [l.at(0, -deep), l.at(l.length, -deep)];
  const [y0, y1] = [floors[0], floors[floors.length - 1]];
  k.paint(p.wall, 0.8);
  const side: P3 = [b[0] - a[0], 0, b[1] - a[1]];
  k.face([up(a, y0), up(c, y0), up(c, y1), up(a, y1)], side);
  k.face([up(b, y0), up(d, y0), up(d, y1), up(b, y1)], [-side[0], 0, -side[2]]);
  for (let i = 0; i + 1 < floors.length; i++) {
    const [f, t] = [floors[i], floors[i + 1]];
    k.paint(p.wall, 0.75);
    k.wall(c, d, t - 0.5, t);
    k.paint(p.glass, 1, (seed * 7 + i * 5) % 3 < 1.4 ? 0.8 : 0.04);
    k.wall(c, d, f, t - 0.5);
    k.paint(p.wall, 0.6);
    k.face([up(a, f), up(b, f), up(d, f), up(c, f)], [0, 1, 0]);
    k.face([up(a, t - 0.2), up(b, t - 0.2), up(d, t - 0.2), up(c, t - 0.2)], [0, -1, 0]);
    k.paint(p.wall); k.wall(a, b, t - 0.2, t);
    k.paint(p.rail); k.sheet([up(a, f), up(b, f), up(b, f + 1.05), up(a, f + 1.05)], [l.at(0, 1)[0] - a[0], 0, l.at(0, 1)[1] - a[1]]);
  }
}

/** Roof from the walls of a ring up to a ridge: slopes along it, hips around its ends */
export function hipped(k: Kit, r: readonly P2[], ridge: readonly [P2, P2], y0: number, y1: number, skip?: (a: P2, b: P2) => boolean): void {
  const l = axis(...ridge);
  const to = (p: P2): P2 => l.at(Math.max(0, Math.min(l.length, l.of(p)[0])));
  for (const [a, b] of edges(r)) if (!skip?.(a, b)) k.face([up(a, y0), up(b, y0), up(to(b), y1), up(to(a), y1)], [0, 1, 0]);
}

export interface Gate { s: number; half: number; top: number }
const ARC = 6;
/** Heights of a round arch, from its left to its right foot */
const arch = (g: Gate, y: number): Array<[number, number]> => Array.from({ length: ARC + 1 }, (_, i) => { const w = Math.PI * (1 - i / ARC); return [g.s + Math.cos(w) * g.half, y + g.top - g.half + Math.sin(w) * g.half]; });

/** Wall with round-arched gateways, open to the other side */
export function gateWall(k: Kit, a: P2, b: P2, y0: number, y1: number, wall: Paint, gates: readonly Gate[]): void {
  const l = axis(a, b);
  const out: P3 = [l.at(0, 1)[0] - a[0], 0, l.at(0, 1)[1] - a[1]];
  k.paint(wall);
  let s = 0;
  for (const g of gates) {
    k.wall(l.at(s), l.at(g.s - g.half), y0, y1);
    const c = arch(g, y0);
    for (let i = 0; i < ARC; i++) k.face([up(l.at(c[i][0]), c[i][1]), up(l.at(c[i + 1][0]), c[i + 1][1]), up(l.at(c[i + 1][0]), y1), up(l.at(c[i][0]), y1)], out);
    s = g.s + g.half;
  }
  k.wall(l.at(s), b, y0, y1);
}

/** The vault behind such a gateway, from the wall a-b `deep` metres into the house */
export function vault(k: Kit, a: P2, b: P2, y0: number, g: Gate, deep: number, p: Paint): void {
  const l = axis(a, b);
  const c: Array<[number, number]> = [[g.s - g.half, y0], ...arch(g, y0), [g.s + g.half, y0]];
  k.paint(p);
  for (let i = 0; i + 1 < c.length; i++) {
    const [u, v] = [c[i], c[i + 1]];
    const [m, n] = [l.at(g.s), l.at((u[0] + v[0]) / 2)];
    k.face([up(l.at(u[0]), u[1]), up(l.at(v[0]), v[1]), up(l.at(v[0], -deep), v[1]), up(l.at(u[0], -deep), u[1])], [m[0] - n[0], y0 + 1.5 - (u[1] + v[1]) / 2, m[1] - n[1]]);
  }
}

/** Lettering on the wall a-b (outside on the right), its middle `s` metres along it */
export function letters(a: P2, b: P2, s: number, y: number, text: string, height: number, color: string, glow: number, off = 0.1): Sign {
  const l = axis(a, b);
  const c = l.at(s, off);
  return { text, at: [c[0], y, c[1]], along: [(a[0] - b[0]) / l.length, (a[1] - b[1]) / l.length], height, color, glow };
}
