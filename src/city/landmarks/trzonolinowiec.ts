import { storeys } from './facade';
import { centre, Kit, type P2, type Paint } from './kit';
import type { Model } from './model';
import { band, edges, mid, scale, up } from './parts';
import { TRZON, pairs } from './plans';
import { GLOW } from '../../utils/palette';

/**
 * Trzonolinowiec, the house that hangs: its floors were built from the top down on twelve steel ropes, which run over
 * the head of a concrete core, down the walls and back into the core above the ground.
 */
const G = TRZON.ground;
const WALL: Paint = { color: '#d5dde2', glow: '#14181c' };
const PANEL: Paint = { color: '#8fb0c9' };
const CORE: Paint = { color: '#a9a9a4', glow: '#1d1b17' };
const ROPE: Paint = { color: '#2f62a8', glow: '#0c1a30' };
const ROOF: Paint = { color: '#74777a' };
const GLASS: Paint = { color: '#36434f', glow: GLOW.warm, gloss: 0.6 };
const [CORE_RING, BODY] = [pairs(TRZON.core), pairs(TRZON.body)];
const [LOW, HIGH, HEAD] = [5.8, 35.8, 41];
const FLOORS = Array.from({ length: 12 }, (_, i) => G + LOW + (i * (HIGH - LOW)) / 11);

export function trzonolinowiec(): Model {
  const k = new Kit(TRZON.x, TRZON.z);
  k.paint(CORE); k.block(CORE_RING, G - 1, G + HEAD, ROOF);
  k.paint(CORE, 1.1); band(k, CORE_RING, G + HEAD - 1.2, G + HEAD, 1.12);
  // Doors in the foot
  for (const [a, b] of edges(scale(CORE_RING, 1.01))) k.windows(a, b, G - 1, G + 3.4, CORE, { bay: 6, max: 1, w: 2.4, y0: G, y1: G + 2.5, glass: GLASS, lit: 1, bars: [2, 1] });

  k.paint(WALL, 0.7); k.slab(BODY, G + LOW, false);
  k.paint(ROOF); k.slab(BODY, G + HIGH);
  edges(BODY).forEach(([a, b], i) => {
    storeys(k, a, b, FLOORS, i % 2 ? WALL : { ...WALL, color: '#cbd5dc' }, { bay: 2.45, w: 1.85, sill: 0.85, head: 2.3, glass: GLASS, frame: WALL, lit: 0.45, bars: [2, 1], deep: 0.15 }, i * 11);
    // Blue strips between the floors
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(dx, dz), m = mid(a, b);
    k.paint(PANEL);
    for (const y of FLOORS.slice(0, -1)) k.box(m[0] + (dz / l) * 0.04, m[1] - (dx / l) * 0.04, dx, dz, l, 0.1, y, y + 0.55);
  });
  k.paint(WALL); band(k, BODY, G + HIGH - 0.1, G + HIGH + 0.7, 1.012);

  // Ropes: two at every corner and one or two between them on each side
  const c = centre(BODY), h = centre(CORE_RING);
  const at = (p: P2, f: number, from: P2): P2 => mid(from, p, f);
  k.paint(ROPE);
  for (const [a, b] of edges(BODY)) for (const t of [0.035, 0.35, 0.65, 0.965]) {
    const p = at(mid(a, b, t), 1.022, c);
    const near = edges(CORE_RING).map(([u, v]) => mid(u, v, Math.max(0.05, Math.min(0.95, t)))).reduce((s, q) => (Math.hypot(q[0] - p[0], q[1] - p[1]) < Math.hypot(s[0] - p[0], s[1] - p[1]) ? q : s), h);
    k.bar(up(near, G + HEAD - 0.4), up(p, G + HIGH + 0.8), 0.24);
    k.bar(up(p, G + HIGH + 0.8), up(p, G + LOW - 0.1), 0.24);
    k.bar(up(p, G + LOW - 0.1), up(near, G + 1.5), 0.24);
  }
  // Mast on the roof
  k.paint({ color: '#c04030', glow: GLOW.red }); k.column(h[0], h[1], 0.12, 0.08, G + HEAD, G + HEAD + 6, 5);
  return { near: k.arrays(), ground: G };
}
