import { letters } from './facade';
import { Kit, lerp, ring, type P2, type P3, type Paint } from './kit';
import type { Model } from './model';
import { axis, edges, up } from './parts';

/**
 * Afrykarium in the zoo: a long black block of rippled concrete like a ship run aground, cut open by a low arch of
 * glass along either side, with rows of skylights on its roof.
 */
const G = -11.2;
const BLACK: Paint = { color: '#24272b', glow: '#08090b' };
const EDGE: Paint = { color: '#34393f', glow: '#0c0e10' };
const ROOF: Paint = { color: '#4a4e52' };
const GLASS: Paint = { color: '#31505c', glow: '#58c8d8', gloss: 0.7 };
const SKY: Paint = { color: '#6d828c', glow: '#3f7c86', gloss: 0.6 };
const CONCRETE: Paint = { color: '#8d8f8e', glow: '#26282a' };
const BLOCK: P2[] = [[-8297.6, -55.1], [-8249.1, -31.5], [-8319.1, 112.6], [-8367.6, 88.8]];
const LOW = ring('-8281,33.5 -8268.8,34.6 -8246.9,44 -8220,43.7 -8221.7,55.9 -8245.9,53.2 -8259.4,49.3 -8286.4,45.2');
const TOP = 13.9;

export function afrykarium(): Model {
  const k = new Kit(-8308, 28);
  for (const [a, b] of edges(BLOCK)) {
    const l = axis(a, b), out: P3 = [b[1] - a[1], 0, a[0] - b[0]];
    const wide = l.length > 100, n = wide ? 80 : 26;
    // Height of the glass: an arch that starts and ends in the ground
    const [s0, s1, rise] = wide ? [0.12, 0.88, 8.6] : [0.18, 0.82, 6.4];
    const arch = (f: number) => (f <= s0 || f >= s1 ? 0 : rise * Math.sin(((f - s0) / (s1 - s0)) * Math.PI) ** 0.55);
    for (let i = 0; i < n; i++) {
      const [f0, f1] = [i / n, (i + 1) / n];
      // Every other strip lies deeper, which makes the ripples
      const o = i % 2 ? 0 : 0.28;
      const [p, q] = [l.at(f0 * l.length, o), l.at(f1 * l.length, o)];
      const [y0, y1] = [arch(f0), arch(f1)];
      k.paint(BLACK, i % 2 ? 0.9 : 1.12);
      k.face([up(p, G + (y0 || -1)), up(q, G + (y1 || -1)), up(q, G + TOP), up(p, G + TOP)], out);
      const side = l.at(f1 * l.length, 0.28), back = l.at(f1 * l.length, 0);
      k.paint(EDGE); k.sheet([up(side, G + (y1 || -1)), up(back, G + (y1 || -1)), up(back, G + TOP), up(side, G + TOP)], [b[0] - a[0], 0, b[1] - a[1]]);
      if (!y0 && !y1) continue;
      const [u, v] = [l.at(f0 * l.length, -1.2), l.at(f1 * l.length, -1.2)];
      k.paint(GLASS, 0.9 + 0.2 * (i % 3) / 2, 0.8); k.face([up(u, G - 1), up(v, G - 1), up(v, G + y1), up(u, G + y0)], out);
      k.paint(EDGE); k.face([up(p, G + y0), up(q, G + y1), up(v, G + y1), up(u, G + y0)], [0, -1, 0]);
      if (i % 2) k.bar(up(u, G - 1), up(u, G + y0), 0.14);
    }
  }
  k.paint(ROOF); k.slab(BLOCK, G + TOP - 0.8);
  k.paint(EDGE); for (const [a, b] of edges(BLOCK)) { k.wall(b, a, G + TOP - 0.8, G + TOP); const l = axis(a, b); k.box(...l.at(l.length / 2, -0.1), b[0] - a[0], b[1] - a[1], l.length + 0.6, 0.9, G + TOP - 0.1, G + TOP + 0.15); }
  // Skylights in two rows
  const w = axis([(BLOCK[0][0] + BLOCK[1][0]) / 2, (BLOCK[0][1] + BLOCK[1][1]) / 2], [(BLOCK[2][0] + BLOCK[3][0]) / 2, (BLOCK[2][1] + BLOCK[3][1]) / 2]);
  const u = [w.at(1)[0] - w.at(0)[0], w.at(1)[1] - w.at(0)[1]] as const;
  for (let s = 10; s < w.length - 8; s += 7.2) for (const t of [-13, 13]) { k.paint(SKY, 1, 0.7); k.box(...w.at(s, t), u[1], -u[0], 17, 3.4, G + TOP - 0.8, G + TOP + 0.45); }

  for (const [a, b] of edges(LOW)) k.windows(a, b, G - 1, G + 4.4, CONCRETE, { bay: 3.4, w: 2.6, y0: G + 0.5, y1: G + 3.4, glass: GLASS, frame: EDGE, lit: 0.8 }, a[0]);
  k.paint(ROOF); k.slab(LOW, G + 4.4);
  const [a, b] = edges(BLOCK).find(([p, q]) => p[1] < 0 && q[1] < 0)!;
  const l = axis(a, b);
  return { near: k.arrays(), ground: G, signs: [letters(a, b, lerp(0, l.length, 0.5), G + 11, 'AFRYKARIUM', 2.6, '#e8f4f4', 1, 0.5)] };
}
