import { Kit, noise, ring, type P2, type P3, type Paint } from './kit';
import type { Model } from './model';
import { axis, edges, up } from './parts';
import { GLOW } from '../../utils/palette';

/**
 * The National Forum of Music: a red-brown block of wooden boards cut by level slits, close together at the foot and
 * wide apart above. The front to Plac Wolności folds inwards to a tall glass wall under a slanting soffit.
 */
const G = -9.06;
const WOOD: Paint = { color: '#7a3528', glow: '#220c08' };
const SHADE: Paint = { color: '#4e2019', glow: '#160806' };
const SLIT: Paint = { color: '#28323c', glow: GLOW.warm, gloss: 0.6 };
const GLASS: Paint = { color: '#6f9fb4', glow: GLOW.warm, gloss: 0.9 };
const STEEL: Paint = { color: '#aab6bc' };
const ROOF: Paint = { color: '#7f8182' };

const FRONT: readonly [P2, P2, P2, P2] = [[-8430.8, 3398.5], [-8418.7, 3406.4], [-8405.9, 3412.2], [-8380.4, 3421.8]];
const OUTLINE = ring('-8484.4,3480 -8430.8,3398.5 -8418.7,3406.4 -8405.9,3412.2 -8380.4,3421.8 -8412.4,3474.2 -8418.2,3471.7 -8429.6,3496.9 -8433,3495.4 -8435.3,3497.9 -8432.9,3499 -8443.5,3509.9');
const TOP = 27.5;
/** Middles of the slits */
const SLITS = [0.9, 2, 3.2, 4.6, 6.3, 8.4, 11, 14.4, 18.6];
const HIGH = 0.5;

export function nfm(): Model {
  const k = new Kit(-8432, 3454);
  const same = (p: P2, q: P2) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.1;
  const isGlass = (a: P2, b: P2) => (same(a, FRONT[1]) && same(b, FRONT[2])) || (same(a, FRONT[2]) && same(b, FRONT[1]));
  /** Top of the wall: the soffit comes down over the folded front */
  const head = (p: P2) => (same(p, FRONT[1]) || same(p, FRONT[2]) ? 22 : TOP - 0.6);
  for (const [a, b] of edges(OUTLINE)) {
    if (isGlass(a, b)) { glass(k, a, b); continue; }
    const l = axis(a, b);
    const n = Math.max(1, Math.round(l.length / 3.4));
    const folded = head(a) < 25 || head(b) < 25;
    let y = -3.4;
    [...SLITS, NaN].forEach((s, row) => {
      const last = Number.isNaN(s);
      const top = last ? 21.6 : s - HIGH / 2;
      const rows = Math.max(1, Math.round((top - y) / 1.7));
      for (let i = 0; i < n; i++) for (let r = 0; r < rows; r++) {
        k.paint(WOOD, 0.84 + 0.3 * noise(i + a[0], r + row * 5 + a[1]));
        k.wall(l.at((i * l.length) / n), l.at(((i + 1) * l.length) / n), G + y + ((top - y) * r) / rows, G + y + ((top - y) * (r + 1)) / rows);
      }
      if (last) {
        for (let i = 0; i < n; i++) {
          const [p, q] = [l.at((i * l.length) / n), l.at(((i + 1) * l.length) / n)];
          const at = (t: number) => head(a) + (head(b) - head(a)) * t;
          k.paint(WOOD, 0.88 + 0.24 * noise(i, a[1]));
          k.face([up(p, G + top), up(q, G + top), up(q, G + at((i + 1) / n)), up(p, G + at(i / n))], [q[1] - p[1], 0, p[0] - q[0]]);
        }
        if (!folded) { k.paint(WOOD, 0.95); k.wall(a, b, G + TOP - 0.6, G + TOP); }
        return;
      }
      // Slit: glass set back, dark edges above and below
      const [c, d] = [l.at(0, -0.45), l.at(l.length, -0.45)];
      k.paint(SHADE);
      k.face([up(a, G + top), up(b, G + top), up(d, G + top), up(c, G + top)], [0, 1, 0]);
      k.face([up(a, G + top + HIGH), up(b, G + top + HIGH), up(d, G + top + HIGH), up(c, G + top + HIGH)], [0, -1, 0]);
      const parts = Math.max(1, Math.round(l.length / 6));
      for (let i = 0; i < parts; i++) { k.paint(SLIT, 1, noise(i + row, a[0]) < 0.55 ? 0.8 : 0.05); k.wall(l.at((i * l.length) / parts, -0.45), l.at(((i + 1) * l.length) / parts, -0.45), G + top, G + top + HIGH); }
      y = top + HIGH;
    });
  }
  // Soffit and the straight edge of the roof over the front
  const [p0, p1, p2, p3] = FRONT;
  const f = axis(p3, p0);
  k.paint(SHADE, 1.35);
  for (const t of [[up(p0, G + TOP - 0.6), up(p1, G + 22), up(p2, G + 22)], [up(p0, G + TOP - 0.6), up(p2, G + 22), up(p3, G + TOP - 0.6)]] as P3[][]) k.face(t, [0, -1, 0]);
  k.paint(WOOD, 0.95);
  k.wall(p3, p0, G + TOP - 0.6, G + TOP + 0.6);
  k.wall(f.at(0, -0.6), f.at(f.length, -0.6), G + TOP, G + TOP + 0.6);
  // Roof with its parapet and the house of the machines
  k.paint(ROOF); k.slab([p0, p3, ...OUTLINE.slice(5), OUTLINE[0]], G + 26.4);
  k.paint(WOOD, 0.8);
  for (const [a, b] of edges(OUTLINE)) if (!FRONT.some((p) => same(p, a)) || !FRONT.some((p) => same(p, b))) k.wall(b, a, G + 26.4, G + TOP);
  k.paint({ color: '#6c6e70' }); k.block(ring('-8462,3478 -8444.5,3438.5 -8411.5,3452 -8420.5,3472.5 -8431,3492'), G + 26.4, G + 29.4, { color: '#8b8d8e' });
  return { near: k.arrays(), ground: G };
}

/** Glass wall of the foyer with its doors, seven panes wide */
function glass(k: Kit, a: P2, b: P2): void {
  const l = axis(a, b);
  const deep = -1.1;
  const [c, d] = [l.at(0, deep), l.at(l.length, deep)];
  k.paint(SHADE, 1.2);
  k.face([up(a, G - 0.5), up(c, G - 0.5), up(c, G + 22), up(a, G + 22)], [b[0] - a[0], 0, b[1] - a[1]]);
  k.face([up(b, G - 0.5), up(d, G - 0.5), up(d, G + 22), up(b, G + 22)], [a[0] - b[0], 0, a[1] - b[1]]);
  k.face([up(a, G + 22), up(b, G + 22), up(d, G + 22), up(c, G + 22)], [0, -1, 0]);
  const [n, m] = [7, 9];
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
    k.paint(j ? GLASS : { ...SLIT, glow: GLOW.bright }, 0.85 + 0.25 * noise(i, j), 0.7 + 0.3 * noise(j, i));
    k.wall(l.at((i * l.length) / n, deep), l.at(((i + 1) * l.length) / n, deep), G - 0.5 + (22.5 * j) / m, G - 0.5 + (22.5 * (j + 1)) / m);
  }
  k.paint(STEEL);
  for (let i = 1; i < n; i++) { const p = l.at((i * l.length) / n, deep + 0.08); k.bar(up(p, G), up(p, G + 22), 0.14); }
  for (let j = 1; j < m; j++) { const y = G - 0.5 + (22.5 * j) / m; k.bar(up(l.at(0, deep + 0.05), y), up(l.at(l.length, deep + 0.05), y), 0.09); }
}
