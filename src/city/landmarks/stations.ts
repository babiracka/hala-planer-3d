import { letters } from './facade';
import { Kit, ring, type Openings, type P2, type Paint } from './kit';
import type { Model } from './model';
import { axis, band, circle, edges, mid, pitched, scale, up } from './parts';
import { GLOW } from '../../utils/palette';

/** Two stations of the old railway companies: the plastered Świebodzki, without trains today, and the brick Nadodrze */
const GLASS: Paint = { color: '#2d3740', glow: GLOW.warm, gloss: 0.5 };
const DOOR: Paint = { color: '#40291a', glow: GLOW.amber };
const FACE: Paint = { color: '#efe9d8', glow: GLOW.bright };
const HAND: Paint = { color: '#1d1a17' };
type Quad = readonly [P2, P2, P2, P2];
type Row = Omit<Openings, 'glass' | 'frame'> & { foot: number; top: number; paint?: Paint };

/** Rows of windows around a ring, a cornice and a flat roof behind a low parapet; heights above `g` */
function house(k: Kit, r: readonly P2[], g: number, rows: readonly Row[], wall: Paint, trim: Paint, roof: Paint, parapet = 0.8): void {
  const top = rows[rows.length - 1].top;
  edges(r).forEach(([a, b], i) => {
    for (const { foot, top: head, paint, ...o } of rows) k.windows(a, b, g + foot, g + head, paint ?? wall, { glass: GLASS, frame: trim, lit: 0.5, deep: 0.35, ...o, y0: g + o.y0, y1: g + o.y1 }, i * 5 + foot);
    const l = axis(a, b), c = l.at(l.length / 2, 0.1);
    k.paint(trim);
    for (const { top: y } of rows) k.box(c[0], c[1], b[0] - a[0], b[1] - a[1], l.length + 0.25, 0.5, g + y - 0.35, g + y, true);
    if (parapet) { k.wall(a, b, g + top, g + top + parapet); k.wall(b, a, g + top, g + top + parapet); }
  });
  k.paint(roof); k.slab(r, g + top);
}

function clock(k: Kit, a: P2, b: P2, s: number, y: number, r: number, trim: Paint): void {
  const l = axis(a, b);
  const out = [b[1] - a[1], 0, a[0] - b[0]] as const;
  const disc = (q: number, o: number) => Array.from({ length: 16 }, (_, i) => { const t = (i / 8) * Math.PI; return up(l.at(s + Math.cos(t) * q, o), y + Math.sin(t) * q); });
  k.paint(trim); k.face(disc(r * 1.2, 0.3), out);
  k.paint(FACE); k.face(disc(r, 0.35), out);
  k.paint(HAND); k.bar(up(l.at(s, 0.4), y), up(l.at(s, 0.4), y + r * 0.8), 0.13); k.bar(up(l.at(s, 0.4), y), up(l.at(s + r * 0.5, 0.4), y + r * 0.2), 0.13);
}

const S = -11.8;
const CREAM: Paint = { color: '#d9c79f', glow: '#5a4620' };
const SAND: Paint = { color: '#c4b087', glow: '#43330f' };
const WHITE: Paint = { color: '#ece4d2', glow: '#6d5c38' };
const TIN: Paint = { color: '#7d8386' };
const S_MIDDLE = ring('-8505.1,3909.3 -8505.3,3907.9 -8507,3898.8 -8508.8,3894.8 -8512.6,3891.3 -8517.9,3889.5 -8522.2,3889.7 -8528.8,3889.3 -8535,3890.5 -8538.8,3893.7 -8542,3896.6 -8543.9,3899.5 -8544.8,3903 -8544.3,3908.3 -8542.7,3916.6 -8537.3,3920.1 -8509.6,3914.6');
const S_ENDS = [ring('-8487.7,3906.1 -8505.1,3909.3 -8509.2,3910.1 -8509.6,3914.6 -8508.9,3917.7 -8504.3,3916.7 -8502.1,3926.9 -8497.5,3926.1 -8486.5,3927.2 -8487,3924.1 -8484.4,3923.6'), ring('-8542.7,3916.6 -8560.2,3920.2 -8556.8,3937.3 -8540.1,3934.3 -8539,3934.2 -8541.1,3923.9')];
const S_LOW = [
  ring('-8497.5,3926.1 -8484.7,3991.8 -8483.6,3997.3 -8481.7,4007.8 -8468,4005.2 -8463.6,4028.2 -8449.9,4025.5 -8453.5,4006.1 -8425.4,4000.6 -8402.5,3996.4 -8405.2,3982.1 -8420.6,3984.4 -8455.9,3992.8 -8456.3,3990.7 -8473.7,3995.3 -8474.8,3989.8 -8471.4,3989.1 -8474.2,3974.9 -8477,3975.4 -8486.3,3927.2'),
  ring('-8540.1,3934.3 -8556.5,3937.9 -8547.8,3981.6 -8531.2,3978.6'),
  ring('-8522.7,4023.6 -8540,4026 -8533.2,4058.4 -8516.5,4054.9'),
];
const S_SHED: Quad = [[-8547.8, 3981.6], [-8531.2, 3978.3], [-8522.7, 4023.6], [-8540, 4026.2]];

export function swiebodzki(): Model {
  const k = new Kit(-8500, 3960);
  const g = S;
  const LOW: Row = { foot: -1, top: 7.3, bay: 3.8, w: 1.7, y0: 1.2, y1: 5, rise: 0.85, bars: [2, 3] };
  for (const r of S_LOW) house(k, r, g, [LOW], CREAM, WHITE, TIN, 0.5);
  for (const r of S_ENDS) house(k, r, g, [{ ...LOW, top: 5.6, y1: 4.4, paint: SAND }, { foot: 5.6, top: 10, bay: 3.8, w: 1.5, y0: 6.6, y1: 9, bars: [2, 2] }], CREAM, WHITE, TIN);
  house(k, [...S_SHED], g, [{ ...LOW, top: 12.4, y0: 3, y1: 10, w: 2.4, rise: 1.2, bay: 4.6, bars: [3, 5] }], CREAM, WHITE, TIN, 0);
  pitched(k, S_SHED, g + 12.4, g + 15.4, TIN, CREAM);
  // The rounded middle: an arcade, tall windows above it, a cornice with statues and a clock
  house(k, S_MIDDLE, g, [
    { foot: -1, top: 6, bay: 3.2, w: 2, y0: 0.2, y1: 4.9, rise: 1, deep: 0.8, lit: 0.9, paint: SAND },
    { foot: 6, top: 12.4, bay: 3.2, w: 1.7, y0: 7, y1: 11, rise: 0.85, bars: [2, 3] },
  ], CREAM, WHITE, TIN, 1.1);
  const [a, b] = edges([[-8521, 3889], [-8536, 3889.4], [-8536, 3893], [-8521, 3893]]).find(([p, q]) => p[1] < 3890 && q[1] < 3890)!;
  const f = axis(a, b);
  k.paint(WHITE); k.box(...f.at(f.length / 2, -1), b[0] - a[0], b[1] - a[1], 11, 1.6, g + 12.4, g + 15.2);
  pitched(k, [f.at(1.6, 0), f.at(1.6, -2), f.at(13.4, -2), f.at(13.4, 0)], g + 15.2, g + 15.3, WHITE);
  k.face([up(f.at(1.4, -0.2), g + 15.2), up(f.at(13.6, -0.2), g + 15.2), up(f.at(7.5, -0.2), g + 17.8)], [f.at(0, 1)[0] - a[0], 0, f.at(0, 1)[1] - a[1]]);
  k.face([up(f.at(1.4, -1.8), g + 15.2), up(f.at(13.6, -1.8), g + 15.2), up(f.at(7.5, -1.8), g + 17.8)], [a[0] - f.at(0, 1)[0], 0, a[1] - f.at(0, 1)[1]]);
  k.paint(TIN); for (const s of [1.4, 13.6]) k.face([up(f.at(s, -0.2), g + 15.2), up(f.at(s, -1.8), g + 15.2), up(f.at(7.5, -1.8), g + 17.8), up(f.at(7.5, -0.2), g + 17.8)], [0, 1, 0]);
  clock(k, a, b, f.length / 2, g + 14.1, 1.05, SAND);
  for (const p of [S_MIDDLE[2], S_MIDDLE[4], S_MIDDLE[9], S_MIDDLE[11], S_MIDDLE[13]]) {
    const q = mid(p, [-8525, 3904], 0.05);
    k.paint(WHITE); k.box(q[0], q[1], 1, 0, 1.1, 1.1, g + 12.4, g + 14.2);
    k.paint(SAND); k.column(q[0], q[1], 0.45, 0.3, g + 14.2, g + 16.1, 6); k.column(q[0], q[1], 0.24, 0.2, g + 16.1, g + 16.7, 6);
  }
  return { near: k.arrays(), ground: g, signs: [letters(a, b, f.length / 2, g + 6.05, 'DWORZEC ŚWIEBODZKI', 0.85, '#4b3a22', 0.6, 0.45)] };
}

const N = -12.6;
const BRICK: Paint = { color: '#9c5a41', glow: '#34170c' };
const BAND: Paint = { color: '#d8c39b', glow: '#4a3816' };
const SLATE: Paint = { color: '#5d6266' };
const TRACKS = axis([-10489.7, 3087.4], [-10507.2, 3175]);
/** `s` along the station to the west, `t` towards the street */
const n = (s: number, t: number): P2 => TRACKS.at(s, t);
const rect = (s0: number, s1: number, t0: number, t1: number): Quad => [n(s0, t0), n(s1, t0), n(s1, t1), n(s0, t1)];

export function nadodrze(): Model {
  const k = new Kit(-10505, 3131);
  const g = N;
  const lower: Row = { foot: -2, top: 5.6, bay: 3.4, w: 1.7, y0: 1, y1: 4.6, rise: 0.85, bars: [2, 3] };
  const upper: Row = { foot: 5.6, top: 10, bay: 3.4, w: 1.5, y0: 6.5, y1: 9, rise: 0.75, bars: [2, 2] };
  const block = (s0: number, s1: number, t0: number, t1: number, rows: readonly Row[], roof: number, across: boolean) => {
    const r = rect(s0, s1, t0, t1), top = rows[rows.length - 1].top;
    house(k, r, g, rows, BRICK, BAND, SLATE, 0);
    const o = scale(r, 1.02) as unknown as Quad;
    pitched(k, across ? [o[0], o[1], o[2], o[3]] : [o[1], o[2], o[3], o[0]], g + top, g + top + roof, SLATE, BRICK);
  };
  block(10, 29.5, -15.5, -3.6, [lower, upper], 3, false);
  block(57, 75, -15.5, -3.6, [lower, upper], 3, false);
  for (const [s0, s1] of [[-3, 10.5], [74.5, 90]]) block(s0, s1, -15.8, 0.4, [lower, { ...upper, top: 11.5, y1: 9.8 }], 5, true);
  block(29, 58, -16.5, 3, [{ ...lower, top: 6, y1: 5 }, { ...upper, foot: 6, top: 12.6, y0: 7.2, y1: 11.4 }], 4.5, false);
  // Tall middle with three great windows, a clock in its gable and turrets at the corners
  const c = rect(38, 50, -17, 6);
  house(k, c, g, [{ ...lower, top: 6, y0: 0, y1: 4.8, w: 2.2, bay: 3.8, rise: 1.1, lit: 0.9, deep: 0.6 }, { foot: 6, top: 15, bay: 3.8, w: 2.4, y0: 7.2, y1: 13.6, rise: 1.2, bars: [3, 4], deep: 0.5 }], BRICK, BAND, SLATE, 0);
  pitched(k, [c[0], c[1], c[2], c[3]], g + 15, g + 20.5, SLATE, BRICK);
  const [a, b] = edges(c).find(([p, q]) => TRACKS.of(p)[1] > 5 && TRACKS.of(q)[1] > 5)!;
  const l = axis(a, b);
  clock(k, a, b, l.length / 2, g + 17, 1.15, BAND);
  k.paint(BAND); for (const s of [0, l.length]) k.bar(up(l.at(s, 0.1), g + 15.1), up(l.at(l.length / 2, 0.1), g + 20.8), 0.45);
  for (const p of c) {
    for (const [u, v] of edges(circle(p[0], p[1], 1.05, 8, 0.5))) { k.paint(BRICK); k.wall(u, v, g - 2, g + 18); }
    k.paint(BAND); band(k, circle(p[0], p[1], 1.05, 8, 0.5), g + 17.6, g + 18.1, 1.15);
    k.paint(SLATE); k.column(p[0], p[1], 1.2, 0, g + 18.1, g + 21.5, 8);
  }
  // Canopy and doors towards the street
  k.paint(SLATE); k.box(...l.at(l.length / 2, 1.5), b[0] - a[0], b[1] - a[1], 11.4, 3, g + 5.1, g + 5.4, true);
  for (const s of [1, l.length - 1]) k.column(...l.at(s, 2.7), 0.16, 0.16, g - 2, g + 5.1, 8);
  k.paint(DOOR, 1, 0.9); for (const s of [2, 6, 10]) k.box(...l.at(s, -0.5), b[0] - a[0], b[1] - a[1], 1.8, 0.3, g - 1, g + 2.6);
  return { near: k.arrays(), ground: g, signs: [letters(a, b, l.length / 2, g + 6.1, 'WROCŁAW NADODRZE', 0.75, '#f3e7c6', 0.8, 0.45)] };
}
