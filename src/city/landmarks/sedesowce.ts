import { Kit, noise, type P2, type P3, type Paint } from './kit';
import type { Model } from './model';
import { axis, circle, edges, up } from './parts';
import { SEDESOWCE } from './plans';
import { GLOW } from '../../utils/palette';

/**
 * Six towers on Plac Grunwaldzki, called after toilet seats: white concrete balconies with round-ended openings,
 * shifted from floor to floor, fins between them, narrow slits in the end walls and portholes in the house on the roof.
 */
const WHITE: Paint = { color: '#e3e3df', glow: '#26251f' };
const GREY: Paint = { color: '#9b9fa2', glow: '#121314' };
const GLASS: Paint = { color: '#37424c', glow: GLOW.amber, gloss: 0.5 };
const FAR: Paint = { color: '#7d858b', glow: '#3a2f1e' };
const G = SEDESOWCE.ground;
const FLOORS = 16;
const [FOOT, TOP] = [4, 47];
const FLOOR = (TOP - 1.6 - FOOT) / FLOORS;

export function sedesowce(far: boolean): Model {
  const k = new Kit(SEDESOWCE.x, SEDESOWCE.z);
  SEDESOWCE.towers.forEach((t, i) => tower(k, t, i, far));
  return { near: k.arrays(), ground: G };
}

type Tower = (typeof SEDESOWCE.towers)[number];
const points = (r: readonly number[]): P2[] => Array.from({ length: r.length / 2 }, (_, i) => [r[i * 2], r[i * 2 + 1]]);

function tower(k: Kit, t: Tower, which: number, far: boolean): void {
  const [y0, y1] = [t.ground + FOOT, t.ground + TOP];
  const all = points(t.outline);
  const core = points(t.core);
  // Recessed foot with the entrance
  for (const [a, b] of edges(core)) {
    if (far) { k.paint(GREY, 0.8); k.wall(a, b, t.ground - 1, y0); continue; }
    k.paint(GREY); k.wall(a, b, t.ground - 1, t.ground);
    k.windows(a, b, t.ground, y0, GREY, { bay: 3.3, w: 2, y0: t.ground + 0.9, y1: t.ground + 3, glass: GLASS, frame: WHITE, lit: 0.6 }, which);
  }
  k.paint(WHITE, 0.7); k.slab(all, y0, false);
  for (const [a, b] of edges(all)) {
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]) > 20;
    if (far) farWall(k, a, b, y0, y1, long);
    else if (long) front(k, a, b, y0, y1, which);
    else side(k, a, b, y0, y1, which);
  }
  k.paint(GREY, 0.9); k.slab(all, y1 - 0.4);
  // House on the roof with its row of portholes
  const c = axis(core[0], core[1]);
  const box = [c.at(3.4, -3.1), c.at(c.length - 3.4, -3.1), c.at(c.length - 3.4, -10), c.at(3.4, -10)];
  const inward = c.of(core[2])[1] < 0 ? 1 : -1;
  const house = box.map((p) => { const [s, d] = c.of(p); return c.at(s, d * inward); });
  k.paint(WHITE, 0.95);
  for (const [a, b] of edges(house)) {
    k.wall(a, b, y1 - 0.4, y1 + 2.4);
    const l = axis(a, b);
    const [p, q] = [l.at(-0.45, 0.45), l.at(l.length + 0.45, 0.45)];
    k.paint(WHITE, 0.6); k.face([up(a, y1 + 2.4), up(b, y1 + 2.4), up(q, y1 + 2.4), up(p, y1 + 2.4)], [0, -1, 0]);
    k.paint(WHITE); k.wall(p, q, y1 + 2.4, y1 + 4.6);
    k.face([up(a, y1 + 4.6), up(b, y1 + 4.6), up(q, y1 + 4.6), up(p, y1 + 4.6)], [0, 1, 0]);
    k.wall(a, b, y1 + 4.6, y1 + 7);
    if (far || l.length < 10) continue;
    for (const s of [0.2, 0.32, 0.44, 0.56, 0.68, 0.8]) {
      const eye = circle(0, 0, 0.8, 12).map(([u, v]): P3 => up(l.at(s * l.length + u, 0.5), y1 + 3.5 + v));
      const rim = circle(0, 0, 0.98, 12).map(([u, v]): P3 => up(l.at(s * l.length + u, 0.48), y1 + 3.5 + v));
      const o = l.at(0, 1), z = l.at(0);
      k.paint(WHITE, 0.72); k.face(rim, [o[0] - z[0], 0, o[1] - z[1]]);
      k.paint(GLASS, 1, 0.3); k.face(eye, [o[0] - z[0], 0, o[1] - z[1]]);
    }
  }
  k.paint(GREY, 0.8); k.slab(house, y1 + 7);
  if (!far) for (const s of [0.3, 0.5, 0.65]) { const h = axis(house[0], house[2]).at(s * 14); k.paint(GREY); k.bar(up(h, y1 + 7), up(h, y1 + 10.5), 0.1); k.bar([h[0] - 1, y1 + 9.8, h[1]], [h[0] + 1, y1 + 9.8, h[1]], 0.08); }
}

/** From afar: dark stripes of windows, as wide as in the near model */
function farWall(k: Kit, a: P2, b: P2, y0: number, y1: number, long: boolean): void {
  if (!long) { k.paint(WHITE, 0.94); k.wall(a, b, y0, y1); return; }
  for (let f = 0; f < FLOORS; f++) {
    const y = y0 + f * FLOOR;
    k.paint(WHITE); k.wall(a, b, y, y + 1.25);
    k.paint(FAR, 1.3); k.wall(a, b, y + 1.25, y + FLOOR);
  }
  k.paint(WHITE); k.wall(a, b, y0 + FLOORS * FLOOR, y1);
}

/** Balcony side: three bays, each with a wide seat-shaped opening and a narrow recess for the French window */
function front(k: Kit, a: P2, b: P2, y0: number, y1: number, which: number): void {
  const l = axis(a, b);
  const w = l.length / 3;
  const IN = -1.1;
  const out: P3 = [l.at(0, 1)[0] - a[0], 0, l.at(0, 1)[1] - a[1]];
  const along: P3 = [b[0] - a[0], 0, b[1] - a[1]];
  const flat = (s0: number, s1: number, h0: number, h1: number, d = 0) => k.wall(l.at(s0, d), l.at(s1, d), h0, h1);
  const top = y0 + FLOORS * FLOOR;
  k.paint(WHITE); flat(0, l.length, top, y1);
  for (let i = 0; i < 3; i++) {
    // The middle bay is the mirror image of its neighbours
    const flip = i === 1;
    const S = (s: number) => (flip ? (i + 1) * w - s : i * w + s);
    const span = (s0: number, s1: number, h0: number, h1: number, d = 0) => flat(Math.min(S(s0), S(s1)), Math.max(S(s0), S(s1)), h0, h1, d);
    // Fin at the edge of the bay, wall and glass at the back
    k.paint(WHITE, 1.02);
    const fin = l.at(S(0.18), -0.3);
    k.box(fin[0], fin[1], along[0], along[2], 0.36, 1.7, y0, y1);
    k.paint(GREY); span(0.3, w, y0, top, IN);
    for (let f = 0; f < FLOORS; f++) {
      const y = y0 + f * FLOOR;
      const wide = (f + i) % 2 === 0;
      const end = wide ? w - 0.2 : 5.4;
      const lit = (n: number) => (noise(f * 3 + n + which * 17, i + a[0]) < 0.45 ? 0.85 : 0.04);
      // Parapet, its free end bent back
      k.paint(WHITE, 0.95 + 0.07 * noise(f, i));
      span(0.36, end - 0.9, y, y + 1.2);
      const bend: P2[] = [[end - 0.9, 0], [end - 0.25, -0.3], [end, -1.05]];
      for (let j = 0; j < 2; j++) {
        const [p, q] = [bend[j], bend[j + 1]];
        const [u, v] = [l.at(S(p[0]), p[1]), l.at(S(q[0]), q[1])];
        k.face([up(u, y), up(v, y), up(v, y + 1.2), up(u, y + 1.2)], [out[0] + (flip ? -1 : 1) * along[0] * 0.05 * j, 0, out[2] + (flip ? -1 : 1) * along[2] * 0.05 * j]);
      }
      const deck = [[0.36, 0], ...bend, [0.36, IN]].map(([s, d]) => l.at(S(s), d));
      k.paint(WHITE, 0.62); k.face(deck.map((p) => up(p, y)), [0, -1, 0]);
      k.paint(WHITE, 1.02); k.face(deck.map((p) => up(p, y + 1.2)), [0, 1, 0]);
      // Seat: the opening above the parapet, its ends filled in round
      const [h0, h1] = [y + 1.2, y + FLOOR];
      const [c, r] = [(h0 + h1) / 2, (h1 - h0) / 2];
      const [s0, s1] = [1, 4.6];
      k.paint(WHITE);
      span(0.36, s0, h0, h1);
      span(s1, 5, h0, h1);
      for (const [s, sign] of [[s0, 1], [s1, -1]]) for (const v of [-1, 1]) for (let j = 0; j < 3; j++) {
        const at = (n: number): P3 => { const t = (n / 3) * (Math.PI / 2); return up(l.at(S(s + sign * r * (1 - Math.cos(t)))), c + v * r * Math.sin(t)); };
        k.face([up(l.at(S(s)), c + v * r), at(j), at(j + 1)], out);
      }
      // Inner edge towards the recess
      k.paint(WHITE, 0.8);
      { const [p, q] = [l.at(S(5)), l.at(S(5), IN)]; k.face([up(p, h0), up(q, h0), up(q, h1), up(p, h1)], [along[0] * (flip ? -1 : 1), 0, along[2] * (flip ? -1 : 1)]); }
      k.paint(GLASS, 0.9 + 0.2 * noise(f, 1), lit(1)); span(s0, 2.75, h0 - 0.1, h1 - 0.1, IN + 0.45);
      k.paint(GLASS, 0.9 + 0.2 * noise(f, 2), lit(2)); span(2.85, s1, h0 - 0.1, h1 - 0.1, IN + 0.45);
      k.paint(WHITE); span(2.75, 2.85, h0 - 0.1, h1 - 0.1, IN + 0.45);
      k.paint(GLASS, 1, lit(3)); span(5.5, 6.5, y + 0.2, h1 - 0.35, IN + 0.05);
      if (!wide) { k.paint(GREY, 0.7); span(5.2, 6.8, y + 0.95, y + 1.05, -0.75); for (const s of [5.6, 6, 6.4]) span(s, s + 0.06, y, y + 0.95, -0.75); }
    }
  }
  const last = l.at(l.length - 0.18, -0.3);
  k.paint(WHITE, 1.02); k.box(last[0], last[1], along[0], along[2], 0.36, 1.7, y0, y1);
  // Closes the recesses at the top and at both ends
  k.paint(WHITE, 0.62); k.face([up(a, top), up(b, top), up(l.at(l.length, IN), top), up(l.at(0, IN), top)], [0, -1, 0]);
  k.paint(WHITE, 0.9);
  for (const [p, q, s] of [[a, l.at(0, IN), -1], [b, l.at(l.length, IN), 1]] as const) k.face([up(p, y0), up(q, y0), up(q, y1), up(p, y1)], [along[0] * s, 0, along[2] * s]);
}

/** End wall: panels with one slanting slit on each floor */
function side(k: Kit, a: P2, b: P2, y0: number, y1: number, which: number): void {
  const l = axis(a, b);
  for (let f = 0; f < FLOORS; f++) {
    const y = y0 + f * FLOOR;
    k.windows(a, b, y, y + FLOOR - 0.06, { ...WHITE, color: f % 2 ? '#e3e3df' : '#dededa' }, { bay: l.length, max: 1, w: 3, y0: y + 1.2, y1: y + 2.1, rise: 0.4, glass: GLASS, lit: 0.4, deep: 0.35 }, f + which * 5);
    k.paint(GREY); k.wall(a, b, y + FLOOR - 0.06, y + FLOOR);
  }
  k.paint(WHITE); k.wall(a, b, y0 + FLOORS * FLOOR, y1);
}
