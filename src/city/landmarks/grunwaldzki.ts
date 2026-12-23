import { Kit, type P2, type Paint } from './kit';
import type { Model } from './model';
import { ashlar, axis, band, edges, up } from './parts';
import { BRIDGE } from './plans';

/**
 * Grunwaldzki Bridge: two granite gateways with an arch, pale blue bands of riveted steel between them and a truss
 * under the deck. The deck itself, its traffic and what stops cars stay those of the map: only the piers do.
 */
const D = BRIDGE.deck;
const STONE: Paint = { color: '#b3a58c', glow: '#33230d' };
const DARK: Paint = { color: '#2b2a28' };
const BAND: Paint = { color: '#8fbfd8', glow: '#1c3f8c', gloss: 0.15 };
const STEEL: Paint = { color: '#5f8fb4', glow: '#12307c' };

export function grunwaldzki(): Model {
  const line = axis(BRIDGE.from, BRIDGE.to);
  const L = line.length;
  const m = line.at(L / 2);
  const k = new Kit(m[0], m[1]);
  const rect = (s: number, t: number, l: number, w: number): P2[] => [line.at(s - l / 2, t - w / 2), line.at(s + l / 2, t - w / 2), line.at(s + l / 2, t + w / 2), line.at(s - l / 2, t + w / 2)];

  for (const s of [BRIDGE.inset, L - BRIDGE.inset]) {
    for (const t of [-BRIDGE.side, BRIDGE.side]) {
      for (const [l, w, y0, y1] of [[5, 4.4, -7.2, 1.6], [4.8, 4.2, 1.6, 4.2], [4.6, 4, 4.2, 7.6]]) {
        const r = rect(s, t, l, w);
        for (const [a, b] of edges(r)) ashlar(k, a, b, D + y0, D + y1, STONE);
        k.paint(STONE);
        k.slab(r, D + y1);
      }
      // Lodge on top, open towards the river: the bands run through it
      const r = rect(s, t, 4.5, 3.9);
      for (const [a, b] of edges(r)) {
        if (Math.abs(line.of(a)[0] - line.of(b)[0]) < 0.1) k.windows(a, b, D + 7.6, D + 13, STONE, { bay: 3.9, max: 1, w: 2, y0: D + 8.1, y1: D + 11.6, rise: 1, deep: 0.8, glass: DARK, lit: 0, frame: STONE });
        else ashlar(k, a, b, D + 7.6, D + 13, STONE);
      }
      k.paint(STONE, 1.1);
      band(k, r, D + 13, D + 13.7, 1.12);
    }
    // The arch between them
    const [half, y0, rise, top] = [BRIDGE.side - 2, 3.4, 6.7, 12.2];
    const n = 18;
    const arch = (t: number) => D + y0 + rise * Math.sqrt(Math.max(0, 1 - (t / half) ** 2));
    for (let i = 0; i < n; i++) {
      const [t0, t1] = [-half * Math.cos((i / n) * Math.PI), -half * Math.cos(((i + 1) / n) * Math.PI)];
      for (const e of [-1, 1]) {
        const [a, b] = [line.at(s + e * 1.7, t0), line.at(s + e * 1.7, t1)];
        const to = line.at(e), o = line.at(0);
        const ys = (y: number, f: number) => y + (D + top - y) * f;
        for (let j = 0; j < 4; j++) {
          k.paint(STONE, 0.84 + 0.26 * Math.abs(Math.sin(i * 7.3 + j * 2.1 + e)));
          k.face([up(a, ys(arch(t0), j / 4)), up(b, ys(arch(t1), j / 4)), up(b, ys(arch(t1), (j + 1) / 4)), up(a, ys(arch(t0), (j + 1) / 4))], [to[0] - o[0], 0, to[1] - o[1]]);
        }
      }
      k.paint(STONE, 0.7);
      const c = (t: number, e: number) => up(line.at(s + e * 1.7, t), arch(t));
      k.face([c(t0, -1), c(t1, -1), c(t1, 1), c(t0, 1)], [0, -1, 0]);
    }
    k.paint(STONE, 1.08);
    band(k, rect(s, 0, 3.9, half * 2), D + top - 0.5, D + top + 0.25, 1);
    for (let t = -7.5; t <= 7.5; t += 1.5) for (const e of [-1, 1]) {
      const p = line.at(s + e * 1.78, t);
      k.box(p[0], p[1], ...dir(line.at(0), line.at(1)), 0.2, 0.55, arch(t) + 0.7, D + top - 0.5);
    }
  }

  // Bands: a parabola between the gateways, straight down to the anchor blocks behind them
  const [s0, s1] = [BRIDGE.inset, L - BRIDGE.inset];
  const cable = (s: number) => D + 1.9 + 7.9 * ((2 * (s - s0)) / (s1 - s0) - 1) ** 2;
  for (const t of [-1, 1]) {
    const T = t * (BRIDGE.side - 0.3);
    const run = (pts: Array<readonly [number, number]>) => {
      for (const d of [-0.42, 0.42]) for (let i = 1; i < pts.length; i++) {
        k.paint(BAND, i % 2 ? 1 : 0.93);
        k.bar(up(line.at(pts[i - 1][0], T + d), pts[i - 1][1]), up(line.at(pts[i][0], T + d), pts[i][1]), 0.62);
      }
    };
    const N = 28;
    run(Array.from({ length: N + 1 }, (_, i) => { const s = s0 + ((s1 - s0) * i) / N; return [s, cable(s)] as const; }));
    for (const [s, e] of [[s0, -1], [s1, 1]]) {
      run([[s, D + 9.8], [s + e * BRIDGE.anchor, D + 0.6]]);
      for (const [a, b] of edges(rect(s + e * (BRIDGE.anchor + 0.8), t * BRIDGE.side, 4, 2.6))) ashlar(k, a, b, D - 5, D + 1.4, STONE);
      k.paint(STONE);
      k.slab(rect(s + e * (BRIDGE.anchor + 0.8), t * BRIDGE.side, 4, 2.6), D + 1.4);
    }
    // Hangers and the truss
    const bays = 16;
    const [f0, f1] = [s0 + 2.5, s1 - 2.5];
    const at = (i: number, y: number) => up(line.at(f0 + ((f1 - f0) * i) / bays, T), D + y);
    k.paint(STEEL);
    k.bar(at(0, 1.05), at(bays, 1.05), 0.26);
    k.bar(at(0, -2.2), at(bays, -2.2), 0.4);
    k.bar(at(0, -0.4), at(bays, -0.4), 0.3);
    k.bar(at(0, 0.35), at(bays, 0.35), 0.08);
    k.bar(at(0, 0.7), at(bays, 0.7), 0.08);
    for (let i = 0; i <= bays; i++) {
      k.paint(STEEL);
      k.bar(at(i, -2.2), at(i, 1), 0.24);
      if (i > 0 && i < bays) k.bar(at(i, 1), up(line.at(f0 + ((f1 - f0) * i) / bays, T), cable(f0 + ((f1 - f0) * i) / bays)), 0.2);
      if (i < bays) { k.paint(STEEL, 0.9); k.bar(at(i + (i % 2), -2.2), at(i + 1 - (i % 2), -0.4), 0.2); }
    }
  }
  // Beams across, seen from the river
  k.paint(STEEL, 0.6);
  for (let i = 0; i <= 16; i++) { const s = s0 + 2.5 + ((s1 - s0 - 5) * i) / 16; k.bar(up(line.at(s, -BRIDGE.side + 0.3), D - 2.2), up(line.at(s, BRIDGE.side - 0.3), D - 2.2), 0.35); }
  return { near: k.arrays(), ground: D };
}

const dir = (a: P2, b: P2): [number, number] => [b[0] - a[0], b[1] - a[1]];
