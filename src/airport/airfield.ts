import { Kit, type P2, type P3, type Paint } from '../city/landmarks/kit';
import type { Model } from '../city/landmarks/model';
import { ALONG, FIELD_Y, GATES, RUNWAY, STANDS, TAXI, toWorld, WINDSOCK, type SQ } from './plan';
import { FIELDS } from './fields';
import { guideLines } from './route';

/** Everything painted on the runway, the taxiways and the apron, and the small things beside them, in four stretches */
const G = FIELD_Y;
const WHITE: Paint = { color: '#e8e8e4' };
const YELLOW: Paint = { color: '#e2b01c' };
const RED: Paint = { color: '#c33a2c' };
const RUBBER: Paint = { color: '#454648' };
const STEEL: Paint = { color: '#b9bfc3' };
const ORANGE: Paint = { color: '#ef6a1a' };

/** Digits of a runway out of bars, in a field 3 m wide and 9 m high: x0, y0, x1, y1 */
const DIGITS: Record<string, ReadonlyArray<readonly [number, number, number, number]>> = {
  1: [[1.1, 0, 1.9, 9]],
  2: [[0, 0, 3, 0.9], [0, 0.9, 0.8, 4.05], [0, 4.05, 3, 4.95], [2.2, 4.95, 3, 8.1], [0, 8.1, 3, 9]],
  9: [[0, 0, 3, 0.9], [2.2, 0.9, 3, 8.1], [0, 4.05, 2.2, 4.95], [0, 4.95, 0.8, 8.1], [0, 8.1, 3, 9]],
};
/** Where the landing stretch begins at either end, and which way is ahead there */
const THRESHOLDS = [{ s: 75, e: 1, text: '11' }, { s: RUNWAY.to - 60, e: -1, text: '29' }] as const;

function field(id: (typeof FIELDS)[number]['id']): Model {
  const { from, to } = FIELDS.find((f) => f.id === id)!;
  const [x, z] = toWorld((from + to) / 2, -60);
  const [k, paint] = [new Kit(x, z), new Kit(x, z)];
  const mine = (s: number): boolean => s >= from && s < to;
  const V = (s: number, q: number, y: number): P3 => { const [a, b] = toWorld(s, q); return [a, G + y, b]; };
  /** A painted rectangle, cut to the stretch */
  const rect = (s0: number, s1: number, q0: number, q1: number, p: Paint) => {
    const [a, b] = [Math.max(from, Math.min(s0, s1)), Math.min(to, Math.max(s0, s1))];
    if (b <= a) return;
    paint.paint(p);
    paint.face([V(a, q0, 0.02), V(b, q0, 0.02), V(b, q1, 0.02), V(a, q1, 0.02)], [0, 1, 0]);
  };
  const line = (a: SQ, b: SQ, w: number, p: Paint) => {
    if (!mine((a[0] + b[0]) / 2)) return;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [n, m] = [(-(b[1] - a[1]) / l) * (w / 2), ((b[0] - a[0]) / l) * (w / 2)];
    paint.paint(p);
    paint.face([V(a[0] + n, a[1] + m, 0.02), V(b[0] + n, b[1] + m, 0.02), V(b[0] - n, b[1] - m, 0.02), V(a[0] - n, a[1] - m, 0.02)], [0, 1, 0]);
  };
  const box = (s: number, q: number, l: number, w: number, y0: number, y1: number, p: Paint) => { const [a, b] = toWorld(s, q); k.paint(p); k.box(a, b, ALONG[0], ALONG[1], l, w, G + y0, G + y1); };
  const post = (s: number, q: number, r: number, y0: number, y1: number, p: Paint, n = 5) => { const [a, b]: P2 = toWorld(s, q); k.paint(p); k.column(a, b, r, r * 0.85, G + y0, G + y1, n); };

  // --- runway: black of the tyres, edges, centre line, thresholds with their numbers, touchdown zones
  for (const { s, e } of THRESHOLDS) for (const q of [-5, -3.2, 3.2, 5]) rect(s + e * 190, s + e * 620, q - 0.7, q + 0.7, RUBBER);
  for (const q of [-RUNWAY.half, RUNWAY.half]) rect(THRESHOLDS[0].s, THRESHOLDS[1].s, q - 0.45, q + 0.45, WHITE);
  for (let s = THRESHOLDS[0].s + 75; s < THRESHOLDS[1].s - 75; s += 50) rect(s, s + 30, -0.45, 0.45, WHITE);
  for (const { s, e, text } of THRESHOLDS) {
    rect(s - e * 1.8, s, -RUNWAY.half, RUNWAY.half, WHITE);
    for (let i = 0; i < 6; i++) for (const d of [-1, 1]) { const q = d * (3.2 + i * 3.4); rect(s + e * 6, s + e * 36, q - 0.9, q + 0.9, WHITE); }
    for (const [i, c] of [...text].entries()) for (const [x0, y0, x1, y1] of DIGITS[c]) rect(s + e * (46 + y0 * 1.4), s + e * (46 + y1 * 1.4), e * (-5 + i * 5.6 + x0 * 1.4), e * (-5 + i * 5.6 + x1 * 1.4), WHITE);
    for (const d of [-1, 1]) {
      rect(s + e * 300, s + e * 345, d * 7.5, d * 14, WHITE);
      for (const [at, n] of [[150, 3], [450, 2], [600, 1]]) for (let i = 0; i < n; i++) rect(s + e * at, s + e * (at + 22.5), d * (9 + i * 3.4), d * (11.2 + i * 3.4), WHITE);
    }
    // Arrows in front of the threshold
    for (let i = 0; i < 2; i++) for (const d of [-1, 1]) line([s - e * (14 + i * 22), 0], [s - e * (24 + i * 22), d * 5], 0.9, YELLOW);
  }

  // --- yellow lines one taxis along, double edges, stop lines before the runway
  for (const way of guideLines()) for (let i = 1; i < way.length; i++) {
    const [a, b] = [way[i - 1], way[i]];
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 60);
    const at = (t: number): SQ => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    for (let j = 0; j < n; j++) line(at(j / n), at((j + 1) / n), 0.3, YELLOW);
  }
  for (const q of [TAXI.main - 11.5, TAXI.main - 12.1, TAXI.main + 11.5, TAXI.main + 12.1]) for (const [a, b] of [[100, 505], [550, 2000], [2150, 2490]]) rect(a, b, q - 0.1, q + 0.1, YELLOW);
  for (const [s0, s1] of [[14, 76], [513, 540], [2505, 2537]]) {
    for (const d of [0, 0.7]) rect(s0, s1, -75 - d, -74.7 - d, YELLOW);
    for (let s = s0; s < s1; s += 2) for (const d of [1.5, 2.2]) rect(s, s + 1, -75 - d, -74.7 - d, YELLOW);
  }
  // --- stands: where the nose wheel stops, red lines nobody parks behind
  STANDS.forEach(([s, q]) => {
    rect(s - 3, s + 3, q - 14.5, q - 14.1, YELLOW);
    for (const e of [-1, 1]) { line([s + e * 20, q - 21], [s + e * 20, q + 18], 0.2, RED); line([s + e * 20, q + 18], [s + e * 8, q + 24], 0.2, RED); }
    for (let i = 0; i < 6; i++) line([s + 19 + i * 0.9, q - 21], [s + 20.5 + i * 0.9, q - 12], 0.15, WHITE);
  });
  for (const q of [-390.5, -382.5]) for (let s = 530; s < 1190; s += 6) rect(s, s + 3, q - 0.1, q + 0.1, WHITE);

  // --- lamps beside the runway and the taxiways
  const lamp = (s: number, q: number, color: string, h = 0.4) => { if (mine(s)) { post(s, q, 0.05, 0, h, STEEL, 4); post(s, q, 0.13, h, h + 0.22, { color, day: 0.4, glow: color }); } };
  for (let s = 75; s <= 2500; s += 60) for (const q of [-24.5, 24.5]) lamp(s, q, '#fff2cf');
  for (let q = -22; q <= 22; q += 4) { lamp(71, q, '#30ff70'); lamp(2504, q, '#ff3020'); }
  for (let s = 110; s < 2490; s += 60) for (const q of [TAXI.main - 26, TAXI.main + 24]) lamp(s, q, '#3a6cff');
  // Approach lights: bars on poles at both ends, with a wide one
  for (let i = 1; i <= 13; i++) for (const [s, wide] of [[-i * 30, 10], [RUNWAY.to + i * 20, 11]]) for (let q = i === wide ? -12 : -2; q <= (i === wide ? 12 : 2); q += 1) lamp(s, q * 1.1, '#fff6e0', 0.9 + i * 0.05);

  // --- lights that show the glide path: two white, two red
  for (const [s, e] of [[385, 1], [2190, -1]]) if (mine(s)) for (let i = 0; i < 4; i++) {
    const q = -e * (38 + i * 7);
    box(s, q, 1, 1.5, 0.3, 0.75, ORANGE);
    box(s - e * 0.52, q, 0.06, 1.2, 0.36, 0.68, { color: i < 2 ? '#ff3a28' : '#ffffff', day: 0.9, glow: i < 2 ? '#ff2a18' : '#ffffff' });
  }
  // --- signs: black on yellow for the way, white on red before the runway
  for (const [s, q, c] of [[78, -80, '#c4202b'], [12, -80, '#c4202b'], [503, -80, '#c4202b'], [549, -80, '#c4202b'], [2497, -80, '#c4202b'], [560, -150, '#e2b01c'], [1300, -150, '#e2b01c'], [1960, -150, '#e2b01c'], [640, -214, '#e2b01c'], [1830, -45, '#e2b01c']] as const) if (mine(s)) {
    for (const d of [-1, 1]) post(s + d * 1.1, q, 0.06, 0, 0.4, STEEL, 4);
    box(s, q, 3, 0.25, 0.4, 1.4, { color: '#1c1d1f' });
    box(s, q, 2.7, 0.29, 0.5, 1.3, { color: c, day: 0.35, glow: c });
    for (let i = 0; i < 3; i++) box(s - 0.75 + i * 0.75, q, 0.16 + (i % 2) * 0.25, 0.32, 0.65, 1.15, { color: c === '#c4202b' ? '#ffffff' : '#1c1d1f' });
  }

  // --- wind sock (the bag itself turns: Airport.tsx), aerials of the landing system
  if (mine(WINDSOCK[0])) { post(...WINDSOCK, 0.12, 0, 7, WHITE, 6); for (let i = 0; i < 12; i++) { const a = (i / 12) * 2 * Math.PI; post(WINDSOCK[0] + Math.cos(a) * 6, WINDSOCK[1] + Math.sin(a) * 6, 0.35, 0, 0.15, i % 2 ? RED : WHITE, 6); } }
  if (mine(2740)) {
    for (let i = -8; i <= 8; i++) { const q = i * 2.4; post(2740, q, 0.06, 0, 2.6, i % 2 ? ORANGE : WHITE, 4); k.paint(ORANGE); k.bar(V(2741.5, q, 2.5), V(2738, q, 2.5), 0.08); for (let j = 0; j < 4; j++) k.bar(V(2738.5 + j, q - 0.6, 2.5), V(2738.5 + j, q + 0.6, 2.5), 0.05); }
    box(2746, 28, 3.2, 2.4, 0, 2.5, ORANGE); box(2746, 28, 3.25, 2.45, 0.9, 1.5, WHITE);
  }
  if (mine(360)) {
    box(360, 118, 3.2, 2.4, 0, 2.5, ORANGE); box(360, 118, 3.25, 2.45, 0.9, 1.5, WHITE);
    for (let i = 0; i < 6; i++) post(356, 118, 0.22, i * 2.4, i * 2.4 + 2.4, i % 2 ? WHITE : RED, 4);
    for (const y of [5, 9, 13]) box(355.6, 118, 0.3, 2.6, y, y + 0.5, STEEL);
  }
  // --- huts of the guards at the gates
  GATES.forEach(([[as, aq], [bs, bq]], i) => {
    if (i > 1 || !mine(as)) return;
    const l = Math.hypot(bs - as, bq - aq);
    const [s, q] = [as - ((bs - as) / l) * 3 + ((bq - aq) / l) * (i ? 3 : -3), aq - ((bq - aq) / l) * 3 + (i ? 3 : 0)];
    box(s, q, 2.4, 2.4, 0, 1, WHITE); box(s, q, 2.3, 2.3, 1, 2.1, { color: '#31424c', glow: '#ffd08a', gloss: 0.5 }); box(s, q, 2.9, 2.9, 2.1, 2.35, { color: '#14366f' });
  });
  return { near: k.arrays(), ground: G, flat: paint.arrays() };
}

export const airfieldA = (): Model => field('airfieldA');
export const airfieldB = (): Model => field('airfieldB');
export const airfieldC = (): Model => field('airfieldC');
export const airfieldD = (): Model => field('airfieldD');
