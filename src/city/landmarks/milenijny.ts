import { Kit, lerp, type P2, type P3, type Paint } from './kit';
import type { Model } from './model';
import { MILENIJNY as M, milenijnyAt } from './plans';
import { GLOW } from '../../utils/palette';

/**
 * Millennium Bridge: four slim pylons of pinkish concrete, 50 m high, with dark stays that fan out along the edges of
 * the deck. Roadways and paths are those of the map.
 */
const PALE: Paint = { color: '#d3b4a2', glow: '#7a5f4e' };
const CONCRETE: Paint = { color: '#b9ada2', glow: '#12100d' };
const STAY: Paint = { color: '#2c2f33' };
const STEEL: Paint = { color: '#7f8a90', gloss: 0.15 };
const RED: Paint = { color: '#7a1712', glow: GLOW.red };
const G = M.ground;

export function milenijny(far: boolean): Model {
  const k = new Kit(M.x, M.z);
  const p3 = (s: number, t: number, y: number): P3 => { const [x, z] = milenijnyAt(s, t); return [x, y, z]; };
  const along: P2 = [M.ux, M.uz];
  const road = (e: number) => (e > 0 ? -8.85 : -9.6);
  for (const s of M.pylons) {
    for (const e of [-1, 1]) {
      // Wider at the foot, then straight up
      const y = [G - 2, road(e) - 2.6, road(e) + 1, G + M.height], deep = [4.6, 3.8, 3.2, 2.5], wide = [2.2, 2, 1.7, 1.5];
      for (let i = 1; i < y.length; i++) {
        const c = (u: number, v: number, top: boolean): P3 => { const j = top ? i : i - 1; return p3(s + (u * deep[j]) / 2, e * M.side + (v * wide[j]) / 2, y[j]); };
        k.paint(PALE, 1, i === 3 ? 1 : 0.5);
        for (const [a, b, n] of [[[-1, -1], [1, -1], [0, -1]], [[1, 1], [-1, 1], [0, 1]], [[1, -1], [1, 1], [1, 0]], [[-1, 1], [-1, -1], [-1, 0]]]) {
          const to: P3 = [M.ux * n[0] + M.uz * n[1], 0, M.uz * n[0] - M.ux * n[1]];
          k.face([c(a[0], a[1], false), c(b[0], b[1], false), c(b[0], b[1], true), c(a[0], a[1], true)], to);
        }
        if (i === 3) k.face([c(-1, -1, true), c(1, -1, true), c(1, 1, true), c(-1, 1, true)], [0, 1, 0]);
      }
      k.paint(RED); k.box(...milenijnyAt(s, e * M.side), ...along, 0.6, 0.6, G + M.height, G + M.height + 0.7);
      // Stays, the longest from the top
      for (const d of [-1, 1]) for (let i = 0; i < 7; i += far ? 2 : 1) {
        const foot = p3(s + d * (14 + i * 9.6), e * (M.side - 0.1), road(e) + 0.1), head = p3(s + d * 0.9, e * M.side, G + M.height - 14.5 + i * 2.1);
        k.paint(STAY); k.bar(foot, head, far ? 0.4 : 0.24);
        if (far) continue;
        const on = (f: number): P3 => [lerp(foot[0], head[0], f), lerp(foot[1], head[1], f), lerp(foot[2], head[2], f)];
        k.paint(STEEL); k.bar(foot, on(0.05), 0.42);
        // Block under the edge of the deck that holds it
        k.paint(CONCRETE); k.box(...milenijnyAt(s + d * (14 + i * 9.6), e * (M.side - 0.1)), ...along, 1.6, 1.3, road(e) - 1.9, road(e) - 0.3, true);
      }
    }
    // Beam across, under both roadways
    k.paint(CONCRETE); k.box(...milenijnyAt(s, 0), M.uz, -M.ux, M.side * 2, 2.6, road(-1) - 3, road(-1) - 0.9, true);
  }
  if (far) return { near: k.arrays(), ground: G };
  // Edge girders of the cable-stayed part
  const [S0, S1] = [M.pylons[0] - 74, M.pylons[1] + 74];
  for (const e of [-1, 1]) for (let s = S0; s < S1; s += 10) {
    const m = Math.min(S1, s + 10);
    const y = road(e);
    k.paint(CONCRETE, 0.95);
    k.box(...milenijnyAt((s + m) / 2, e * (M.side - 0.55)), ...along, m - s, 0.5, y - 1.5, y - 0.15, true);
    k.paint(CONCRETE, 0.8); k.box(...milenijnyAt(s, e * M.side * 0.5), M.uz, -M.ux, M.side - 0.6, 0.6, y - 1.5, y - 0.7, true);
  }
  return { near: k.arrays(), ground: G };
}
