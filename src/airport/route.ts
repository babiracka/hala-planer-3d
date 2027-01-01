import { STANDS, TAXI, type SQ } from './plan';

/** Ways of the aircraft over the ground. The yellow lines are painted along them (airfield.ts), the aircraft follow them (flights.ts) */
const R = 32;

/** The line with its corners rounded off */
function rounded(p: readonly SQ[]): SQ[] {
  const out: SQ[] = [p[0]];
  for (let i = 1; i < p.length - 1; i++) {
    const [a, b, c] = [p[i - 1], p[i], p[i + 1]];
    const toward = (t: SQ): SQ => { const l = Math.hypot(t[0] - b[0], t[1] - b[1]); const r = Math.min(R, l * 0.49); return [b[0] + ((t[0] - b[0]) / l) * r, b[1] + ((t[1] - b[1]) / l) * r]; };
    const [u, v] = [toward(a), toward(c)];
    for (let k = 0; k <= 8; k++) { const t = k / 8; const [f, g, h] = [(1 - t) ** 2, 2 * t * (1 - t), t * t]; out.push([f * u[0] + g * b[0] + h * v[0], f * u[1] + g * b[1] + h * v[1]]); }
  }
  out.push(p[p.length - 1]);
  return out;
}

export class Way {
  readonly length: number;
  private readonly at: number[] = [0];
  readonly pts: SQ[];
  constructor(corners: readonly SQ[]) {
    this.pts = rounded(corners);
    for (let i = 1; i < this.pts.length; i++) this.at.push(this.at[i - 1] + Math.hypot(this.pts[i][0] - this.pts[i - 1][0], this.pts[i][1] - this.pts[i - 1][1]));
    this.length = this.at[this.at.length - 1];
  }
  point(d: number): SQ {
    let i = 1;
    while (i < this.pts.length - 1 && this.at[i] < d) i++;
    const t = (d - this.at[i - 1]) / (this.at[i] - this.at[i - 1] || 1); // runs on straight past either end
    const [a, b] = [this.pts[i - 1], this.pts[i]];
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }
  /** Direction on the airfield (rad), averaged over the length of an aircraft's wheelbase */
  turn(d: number): number {
    const [a, b] = [this.point(d - 8), this.point(d + 8)];
    return Math.atan2(b[1] - a[1], b[0] - a[0]);
  }
}

/** Where the approach begins, along the runway */
export const FINAL = -4300;
const EXIT: readonly SQ[] = [[1850, 0], [2060, -140], [TAXI.off, -190], [TAXI.off, TAXI.lane]];
const LEAVE: readonly SQ[] = [[TAXI.out, TAXI.lane], [TAXI.out, TAXI.main], [TAXI.west, TAXI.main], [TAXI.west, 0]];
/** How far behind its stand an aircraft is pushed before it rolls on its own */
const PUSH = 62;

export const arrivalWay = (stand: number): Way => new Way([[FINAL, 0], ...EXIT, [STANDS[stand][0], TAXI.lane], STANDS[stand]]);
export const pushWay = (stand: number): Way => new Way([STANDS[stand], [STANDS[stand][0], TAXI.lane], [STANDS[stand][0] + PUSH, TAXI.lane]]);
export const departureWay = (stand: number): Way => new Way([[STANDS[stand][0] + PUSH, TAXI.lane], ...LEAVE, [9000, 0]]);

export const guideLines = (): SQ[][] => [
  new Way([[1700, 0], ...EXIT, ...LEAVE, [200, 0]]).pts,
  ...STANDS.map(([s, q]) => new Way([[s + PUSH, TAXI.lane], [s, TAXI.lane], [s, q - 14]]).pts),
];
