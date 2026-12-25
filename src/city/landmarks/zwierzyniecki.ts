import { Kit, type P2, type P3, type Paint } from './kit';
import type { Model } from './model';
import { axis, band, edges, scale, up } from './parts';
import { ZWIERZYNIECKI as Z } from './plans';

/**
 * Zwierzyniecki Bridge by the zoo: two riveted trusses with a bent upper chord between the roadway and the footways,
 * tied together high above the trams, and four obelisks of red sandstone. The deck is that of the map.
 */
const STEEL: Paint = { color: '#5f7f77', glow: '#13241f' };
const SANDSTONE: Paint = { color: '#a5604a', glow: '#3c1d10' };
const PALE: Paint = { color: '#c79a7c', glow: '#4a2d1a' };
const GOLD: Paint = { color: '#d2ab48', glow: '#4a3510' };
const D = Z.deck;
const BAYS = 14;

export function zwierzyniecki(): Model {
  const line = axis(Z.from, Z.to), L = line.length;
  const m = line.at(L / 2);
  const k = new Kit(m[0], m[1]);
  const chord = (i: number) => D + 1.5 + 7.7 * (1 - ((2 * i) / BAYS - 1) ** 2);
  const s = (i: number) => (L * i) / BAYS;
  for (const e of [-1, 1]) {
    const at = (i: number, y: number, o = 0): P3 => up(line.at(s(i), e * Z.side + o), y);
    for (let i = 0; i <= BAYS; i++) {
      k.paint(STEEL);
      k.bar(at(i, D - 1.2), at(i, chord(i)), i % BAYS ? 0.34 : 0.6);
      if (i === BAYS) break;
      k.bar(at(i, chord(i)), at(i + 1, chord(i + 1)), 0.55);
      k.paint(STEEL, 0.92);
      k.bar(at(i, D - 0.2, 0.1), at(i + 1, chord(i + 1), 0.1), 0.2);
      k.bar(at(i + 1, D - 0.2, -0.1), at(i, chord(i), -0.1), 0.2);
      k.bar(at(i, D + 1.05, e * 0.2), at(i + 1, D + 1.05, e * 0.2), 0.09);
    }
    k.paint(STEEL); k.bar(at(0, D - 0.9), at(BAYS, D - 0.9), 0.7); k.bar(at(0, D + 0.15), at(BAYS, D + 0.15), 0.35);
    // Railing of the footway
    const rail = (y: number) => { k.bar(up(line.at(0, e * 10), y), up(line.at(L, e * 10), y), 0.08); };
    k.paint(STEEL, 0.8); rail(D + 0.5); rail(D + 1.05);
    for (let i = 0; i <= BAYS * 2; i++) k.bar(up(line.at(s(i / 2), e * 10), D - 0.6), up(line.at(s(i / 2), e * 10), D + 1.05), 0.09);
  }
  // Beams under the deck, and the bracing where trams and lorries fit below it
  for (let i = 0; i <= BAYS; i++) {
    k.paint(STEEL, 0.6); k.bar(up(line.at(s(i), -9.8), D - 1.3), up(line.at(s(i), 9.8), D - 1.3), 0.5);
    if (chord(i) < D + 6.8) continue;
    const c = (j: number, e: number) => up(line.at(s(j), e * Z.side), chord(j));
    k.paint(STEEL); k.bar(c(i, -1), c(i, 1), 0.4);
    k.bar(up(line.at(s(i), -Z.side), chord(i) - 1), up(line.at(s(i), Z.side), chord(i) - 1), 0.2);
    if (chord(i + 1) >= D + 6.8) { k.paint(STEEL, 0.9); k.bar(c(i, -1), c(i + 1, 1), 0.18); k.bar(c(i, 1), c(i + 1, -1), 0.18); }
  }
  // Obelisks
  const u = [line.at(1)[0] - line.at(0)[0], line.at(1)[1] - line.at(0)[1]] as const;
  for (const [x, z] of [-2.2, L + 2.2].flatMap((q) => [-1, 1].map((e) => line.at(q, e * Z.obelisk)))) {
    k.paint(PALE); k.box(x, z, ...u, 2.6, 2.6, D - 4, D + 0.8);
    k.paint(SANDSTONE); k.box(x, z, ...u, 2.1, 2.1, D + 0.8, D + 3.6); k.paint(PALE); k.box(x, z, ...u, 2.5, 2.5, D + 3.6, D + 4, true);
    const foot = square(x, z, u, 0.85), head = square(x, z, u, 0.52);
    const [a, b] = [edges(foot), edges(head)];
    k.paint(SANDSTONE); a.forEach(([p, q], i) => k.face([up(p, D + 4), up(q, D + 4), up(b[i][1], D + 10.4), up(b[i][0], D + 10.4)], [q[1] - p[1], 0.1, p[0] - q[0]]));
    k.paint(PALE); band(k, scale(foot, 0.86), D + 6.2, D + 6.5, 1.12);
    k.paint(SANDSTONE, 1.1); for (const [p, q] of b) k.face([up(p, D + 10.4), up(q, D + 10.4), up([x, z], D + 11.5)], [q[1] - p[1], 0.3, p[0] - q[0]]);
    k.paint(GOLD); k.column(x, z, 0.22, 0.22, D + 11.4, D + 11.9, 6);
  }
  return { near: k.arrays(), ground: D };
}

const square = (x: number, z: number, [ux, uz]: readonly [number, number], h: number): P2[] => ([[-h, -h], [h, -h], [h, h], [-h, h]] as const).map(([s, t]) => [x + ux * s + uz * t, z + uz * s - ux * t]);
