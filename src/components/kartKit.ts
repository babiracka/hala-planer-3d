import type { KartLine, KartRoad } from '../utils/kartLine';
import type { MergedGeometryBuilder } from '../utils/meshMerge';
import type { SegmentBarrier } from '../utils/segmentBarriers';
import type { GroundBuilder, P2 } from './roadKit';

/** Drawing shared by both kart tracks (kartLine.ts) */

const RED = '#c5211f';
const WHITE = '#e9ebe9';

/** Asphalt, edge lines and kerbs; no paint where `paintAt` says no */
export function addKartTrack(
  road: GroundBuilder, paint: GroundBuilder, { line, half, kerb, kerbs }: KartRoad, y: number, yPaint: number, color: string,
  paintAt: (x: number, z: number) => boolean = () => true
): void {
  for (let i = 0; i < line.n - 1; i++) {
    const s = i * line.step;
    const at = (n: number, d: number) => line.offset(n, d);
    road.quad(at(i, -half), at(i, half), at(i + 1, half), at(i + 1, -half), y, color, [s, s + line.step]);
    for (const [bit, side] of [[1, 1], [2, -1]] as const) {
      const [x, z] = at(i, side * half);
      if (!paintAt(x, z)) continue;
      const [e0, e1] = [side * (half - 0.22), side * (half - 0.1)];
      paint.quad(at(i, e0), at(i, e1), at(i + 1, e1), at(i + 1, e0), yPaint, '#eef0ee');
      if (!(kerbs[i] & bit)) continue;
      const [a, b] = [side * (half - 0.04), side * (half + kerb)];
      const red = Math.floor(s / 1.5) % 2 === 0;
      paint.quad(at(i, a), at(i, b), at(i + 1, b), at(i + 1, a), [yPaint, yPaint + 0.05, yPaint + 0.05, yPaint], red ? RED : WHITE);
    }
  }
}

/** Chequered line across the track, `s` metres along the lap */
export function addKartStart(paint: GroundBuilder, line: KartLine, s: number, half: number, y: number): void {
  const i = line.index(Math.round(s / line.step));
  const [ox, oz] = line.offset(i, 0);
  const at = (along: number, d: number): P2 => [ox + line.tx[i] * along - line.tz[i] * d, oz + line.tz[i] * along + line.tx[i] * d];
  const n = Math.round((half * 2) / 0.5);
  const w = (half * 2) / n;
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < n; c++) {
      const d = c * w - half;
      paint.quad(at(r * 0.5, d), at(r * 0.5, d + w), at(r * 0.5 + 0.5, d + w), at(r * 0.5 + 0.5, d), y, (r + c) % 2 ? '#f2f3f1' : '#17181b');
    }
  }
}

/** Tyre walls with a red and white belt */
export function addKartTyres(out: MergedGeometryBuilder, items: readonly SegmentBarrier[], ox: number, oz: number, height: number): void {
  for (const b of items) {
    const [dx, dz] = [b.x1 - b.x0, b.z1 - b.z0];
    const len = Math.hypot(dx, dz) + 0.08;
    const rot = Math.atan2(dx, dz);
    const [x, z] = [(b.x0 + b.x1) / 2 - ox, (b.z0 + b.z1) / 2 - oz];
    out.addBox(b.r * 2 - 0.08, height + 0.1, len, x, height / 2 - 0.05, z, '#1b1d21', 0, rot, 0);
    out.addBox(b.r * 2, height * 0.36, len, x, height * 0.6, z, Math.floor(b.i / 4) % 2 ? '#e3e5e4' : RED, 0, rot, 0);
  }
}
