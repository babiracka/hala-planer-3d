import { letters } from './facade';
import { BAY, BAY_DEPTH, GATE, garageBays, garageFrame, garageGate, garagePillars, garageWidth, LANE, laneAt, RAILING, RAMP, STOREY, TEST_GARAGE, type GarageSpec } from './garage';
import { Kit, type P2, type Paint } from './kit';
import type { Model, Sign } from './model';
import { edges, up } from './parts';

const CONCRETE: Paint = { color: '#b9b7b1', glow: '#1c1912' };
const FLOOR: Paint = { color: '#8f9192', glow: '#2a251a' };
const RAMP_TOP: Paint = { color: '#66696b', glow: '#2a251a' };
const UNDER: Paint = { color: '#d2d1cc', glow: '#3a3323' };
const LINE: Paint = { color: '#e9e9e4', glow: '#3a3323' };
const LAMP: Paint = { color: '#fbf6e6', glow: '#fff0cc' };
const FIN: Paint = { color: '#d5d6d3', glow: '#1c1912' };
const SLAB = 0.3;

/** The car park as one sees it; what cars feel is `garageSite` */
export function garageModel(g: GarageSpec): Model {
  const at = garageFrame(g);
  const k = new Kit(g.x, g.z);
  const [L, W, T] = [g.length / 2, garageWidth(g) / 2, laneAt(g)];
  const R = RAMP / 2;
  const G = g.ground;
  const top = G + g.decks * STOREY;
  const [d0, d1] = [at(0, 0), at(1, 0)];
  const [dx, dz] = [d1[0] - d0[0], d1[1] - d0[1]];
  const rect = (s0: number, t0: number, s1: number, t1: number): P2[] => [at(s0, t0), at(s1, t0), at(s1, t1), at(s0, t1)];
  const quad = (s0: number, t0: number, s1: number, t1: number, y: number) => k.face(rect(s0, t0, s1, t1).map((p) => up(p, y)), [0, 1, 0]);
  const block = (s0: number, t0: number, s1: number, t1: number, y0: number, y1: number) => { const c = at((s0 + s1) / 2, (t0 + t1) / 2); k.box(c[0], c[1], dx, dz, s1 - s0, t1 - t0, y0, y1, true); };
  const accent: Paint = { color: g.accent, glow: '#1c1012' };
  const whole = rect(-L, -W, L, W);
  const hole = rect(-R, T, R, W - 0.25);
  const bays = garageBays(g);
  const m = garageGate(g);

  k.paint(FLOOR); k.slab(whole, G + 0.02);
  for (let n = 0; n <= g.decks; n++) {
    const y = G + n * STOREY;
    if (n) {
      k.paint(FLOOR, n === g.decks ? 1.1 : 1); k.slab(whole, y, true, [hole]);
      k.paint(UNDER); k.slab(whole, y - SLAB, false, [hole]);
      k.paint(CONCRETE); for (const [a, b] of edges(whole)) k.wall(a, b, y - SLAB - 0.15, y + 0.12);
      for (const [a, b] of edges(hole)) k.wall(b, a, y - SLAB, y);
    }
    // Lines of the bays, and an arrow in each aisle
    k.paint(LINE);
    const h = y + (n ? 0.015 : 0.035);
    for (const b of bays) quad(b.s - BAY / 2 - 0.05, b.t - BAY_DEPTH / 2 + 0.3, b.s - BAY / 2 + 0.05, b.t + BAY_DEPTH / 2, h);
    for (let a = 0; a < g.aisles; a++) {
      const t = m + a * (W * 2 - LANE) / g.aisles;
      for (const s of [-10, 10]) {
        quad(s - 1.6, t - 0.09, s + 0.6, t + 0.09, h);
        k.face([up(at(s + 0.6, t - 0.45), h), up(at(s + 0.6, t + 0.45), h), up(at(s + 1.8, t), h)], [0, 1, 0]);
      }
      if (n < g.decks) { k.paint(LAMP); for (let s = -L + 6; s < L; s += 10) block(s - 0.9, t - 0.12, s + 0.9, t + 0.12, y + STOREY - SLAB - 0.12, y + STOREY - SLAB - 0.03); k.paint(LINE); }
    }
    // Railing all around, open where cars drive in
    k.paint(CONCRETE);
    if (n) block(-L, -W, -L + 0.2, W, y, y + RAILING);
    else { block(-L, -W, -L + 0.2, m - GATE.half, y, y + RAILING); block(-L, m + GATE.half, -L + 0.2, W, y, y + RAILING); }
    block(L - 0.2, -W, L, W, y, y + RAILING);
    block(-L, -W, L, -W + 0.2, y, y + RAILING);
    block(-L, W - 0.2, L, W, y, y + RAILING);
    if (n) { k.paint(accent); block(-R, T - 0.1, R, T + 0.1, y, y + RAILING); }
    if (n < g.decks) {
      const y1 = y + STOREY;
      const face = (t0: number, t1: number, o: number, to: 1 | -1) => k.face([up(at(-R, t0), y + o + 0.02), up(at(R, t0), y1 + o), up(at(R, t1), y1 + o), up(at(-R, t1), y + o + 0.02)], [0, to, 0]);
      k.paint(RAMP_TOP); face(T, W - 0.2, 0, 1);
      if (n) { k.paint(UNDER); face(T, W - 0.2, -SLAB, -1); }
      const [p, q] = [at(0, 1), at(0, 0)];
      // Side of the ramp towards the bays
      k.paint(CONCRETE); k.face([up(at(-R, T), y - SLAB), up(at(R, T), y1 - SLAB), up(at(R, T), y1), up(at(-R, T), y)], [q[0] - p[0], 0, q[1] - p[1]]);
      k.paint(LINE);
      for (const s of [-R + 5, 0, R - 5]) { const e = y + ((s + R) / RAMP) * STOREY; k.face([up(at(s - 0.6, W - LANE / 2 - 0.6), e + 0.03 - (0.6 / RAMP) * STOREY), up(at(s - 0.6, W - LANE / 2 + 0.6), e + 0.03 - (0.6 / RAMP) * STOREY), up(at(s + 0.9, W - LANE / 2), e + 0.03 + (0.9 / RAMP) * STOREY)], [0, 1, 0]); }
      k.paint(CONCRETE, 0.95);
      for (const [s, t] of garagePillars(g)) block(s - 0.22, t - 0.22, s + 0.22, t + 0.22, y, y1 - SLAB);
    }
  }
  // Under the lowest ramp, and around the hole in the roof
  k.paint(CONCRETE); block(R - 0.1, T, R + 0.1, W, G, G + 2.2); block(-R, T - 0.1, R, T + 0.1, G, G + 2.2);
  k.paint(accent); block(-R - 0.1, T, -R + 0.1, W, top, top + RAILING);
  // Upright fins in front of the open floors
  for (let s = -L + 0.6; s < L; s += 1.8) for (const t of [-W - 0.12, W + 0.12]) { k.paint(Math.round(s / 1.8) % 7 === 0 ? accent : FIN); block(s - 0.06, t - 0.12, s + 0.06, t + 0.12, G + STOREY - 0.4, top + 0.6); }
  // Portal of the way in
  k.paint(accent);
  for (const t of [m - GATE.half - 0.25, m + GATE.half + 0.25]) block(-L - 0.5, t - 0.25, -L + 0.3, t + 0.25, G, G + STOREY);
  block(-L - 0.5, m - GATE.half - 0.5, -L + 0.3, m + GATE.half + 0.5, G + GATE.top, G + STOREY + 0.5);
  const front = edges(whole).find(([a, b]) => { const c = at(-L, 0); return Math.hypot((a[0] + b[0]) / 2 - c[0], (a[1] + b[1]) / 2 - c[1]) < 0.1; })!;
  const s = Math.hypot(front[0][0] - at(-L, m)[0], front[0][1] - at(-L, m)[1]);
  const signs: Sign[] = [letters(front[0], front[1], s, G + GATE.top + 0.5, 'PARKING', 0.7, '#ffffff', 1, 0.55), letters(front[0], front[1], W * 1.5, top - 1.2, 'P', 3.2, '#4f9bff', 1, 0.35)];
  return { near: k.arrays(), ground: G, signs };
}

export const garageTest = (): Model => garageModel(TEST_GARAGE);
