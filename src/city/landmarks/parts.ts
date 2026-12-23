import { centre, Kit, lerp, noise, outward, type P2, type P3, type Paint } from './kit';

/** Pieces shared by the old buildings: ashlar, spires, roofs and stepped gables */

/** A line with points `s` metres along it and `t` metres to its right */
export function axis(a: P2, b: P2): { length: number; at: (s: number, t?: number) => P2; of: (p: P2) => P2 } {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [ux, uz] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  return {
    length,
    at: (s, t = 0) => [a[0] + ux * s + uz * t, a[1] + uz * s - ux * t],
    of: (p) => [(p[0] - a[0]) * ux + (p[1] - a[1]) * uz, (p[0] - a[0]) * uz - (p[1] - a[1]) * ux],
  };
}

export const mid = (a: P2, b: P2, t = 0.5): P2 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
/** The ring drawn in towards its middle by a factor */
export const scale = (r: readonly P2[], f: number, c: P2 = centre(r)): P2[] => r.map((p) => mid(c, p, f));
export const circle = (x: number, z: number, r: number, n: number, turn = 0): P2[] => Array.from({ length: n }, (_, i) => { const w = ((i + turn) / n) * 2 * Math.PI; return [x + Math.cos(w) * r, z + Math.sin(w) * r] as const; });
export const edges = (r: readonly P2[]): Array<readonly [P2, P2]> => { const o = outward(r); return o.map((p, i) => [p, o[(i + 1) % o.length]] as const); };

/** Wall of rough blocks: every stone has a shade of its own */
export function ashlar(k: Kit, a: P2, b: P2, y0: number, y1: number, p: Paint, course = 0.9, block = 1.7): void {
  const line = axis(a, b);
  const rows = Math.max(1, Math.round((y1 - y0) / course));
  const n = Math.max(1, Math.round(line.length / block));
  for (let r = 0; r < rows; r++) for (let i = 0; i < n; i++) {
    k.paint(p, 0.82 + 0.3 * noise(i + a[0], r + a[1]));
    k.wall(line.at((i * line.length) / n), line.at(((i + 1) * line.length) / n), lerp(y0, y1, r / rows), lerp(y0, y1, (r + 1) / rows));
  }
}

/** Pyramid on any ring, with eaves that stand out a little */
export function helm(k: Kit, r: readonly P2[], y0: number, y1: number, eaves = 1.08): void {
  const c = centre(r);
  for (const [a, b] of edges(scale(r, eaves, c))) k.face([[a[0], y0, a[1]], [b[0], y0, b[1]], [c[0], y1, c[1]]], [b[1] - a[1], 0.1, a[0] - b[0]]);
}

/** Moulding around a ring */
export function band(k: Kit, r: readonly P2[], y0: number, y1: number, f = 1.05): void {
  const o = scale(r, f);
  for (const [a, b] of edges(o)) k.wall(a, b, y0, y1);
  k.slab(o, y1);
  k.slab(o, y0, false);
}

/** Pitched roof over a, b, c, d with gables on a-b and c-d */
export function pitched(k: Kit, [a, b, c, d]: readonly [P2, P2, P2, P2], y0: number, y1: number, roof: Paint, gable?: Paint): void {
  const [m, n] = [mid(a, b), mid(c, d)];
  k.paint(roof);
  for (const [p, q, u, v] of [[b, c, n, m], [d, a, m, n]]) k.face([[p[0], y0, p[1]], [q[0], y0, q[1]], [u[0], y1, u[1]], [v[0], y1, v[1]]], [0, 1, 0]);
  if (!gable) return;
  k.paint(gable);
  for (const [p, q, u, w] of [[a, b, m, n], [c, d, n, m]]) k.face([[p[0], y0, p[1]], [q[0], y0, q[1]], [u[0], y1, u[1]]], [u[0] - w[0], 0, u[1] - w[1]]);
}

/** Stepped gable on top of the wall a-b (outside on the right): piers with a pale niche each */
export function stepped(k: Kit, a: P2, b: P2, y0: number, y1: number, n: number, wall: Paint, niche: Paint): void {
  const line = axis(a, b);
  const w = line.length / n;
  const half = (n - 1) / 2;
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  for (let i = 0; i < n; i++) {
    const top = lerp(y1, y0 + (y1 - y0) * 0.22, Math.abs(i - half) / half);
    const c = line.at((i + 0.5) * w, -0.3);
    k.paint(wall, 0.94 + 0.12 * noise(i, y0));
    k.box(c[0], c[1], dx, dz, w, 0.7, y0, top);
    const q = line.at((i + 0.5) * w, 0.06);
    k.paint(niche);
    for (let y = y0 + 0.5; y + 1.6 < top; y += 2.3) k.box(q[0], q[1], dx, dz, w * 0.5, 0.06, y, y + 1.7);
    k.paint(wall, 1.1);
    k.column(c[0], c[1], 0.32, 0, top, top + 1.3, 4);
  }
}

/** Half a ball on a ring wall, with a lantern on top */
export function dome(k: Kit, x: number, z: number, r: number, y0: number, h: number, roof: Paint, stone: Paint): void {
  k.paint(roof);
  for (let i = 0; i < 4; i++) {
    const [u, v] = [(i / 4) * 1.4, ((i + 1) / 4) * 1.4];
    k.column(x, z, r * Math.cos(u), r * Math.cos(v), y0 + h * Math.sin(u), y0 + h * Math.sin(v), 14, i === 3);
  }
  k.paint(stone);
  k.column(x, z, r * 0.2, r * 0.2, y0 + h * 0.97, y0 + h * 1.3, 8);
  k.paint(roof);
  k.column(x, z, r * 0.28, 0, y0 + h * 1.3, y0 + h * 1.8, 8);
}

export const up = (p: P2, y: number): P3 => [p[0], y, p[1]];
