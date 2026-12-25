import type { BodyKitMount } from './bodyKit';
import type { Mesher, P2, PathPoint } from './kitMesher';

/** Pieces shared by the universal kit (bodyKitGeometry.ts) and the copies of real parts (shopKitGeometry.ts) */

export function hoodY(m: BodyKitMount, x: number, z: number): number {
  const [a, b, c, d, e] = m.hood.fit;
  const q = z - m.hood.z0;
  return a + b * q + c * q * q + d * x * x + e * x * x * q;
}

/** Upside-down aerofoil, leading edge forward, trailing edge up. n = backwards */
export function aerofoil(chord: number, tilt: number): P2[] {
  const raw: P2[] = [[-0.5, 0.0], [-0.42, 0.045], [-0.2, 0.05], [0.15, 0.03], [0.5, 0.012], [0.5, -0.004], [0.2, -0.045], [-0.15, -0.075], [-0.42, -0.045]];
  const [c, s] = [Math.cos(tilt), Math.sin(tilt)];
  return raw.map(([n, y]) => [(n * c - y * s) * chord, (n * s + y * c) * chord] as P2);
}

/** Short blades climbing backwards along each corner of the front bumper, at these heights above its edge */
export function canards(k: Mesher, m: BodyKitMount, path: PathPoint[], levels: readonly number[]): void {
  const corner = m.front.line[m.front.line.length - 1][0] * 0.9;
  for (const side of [1, -1] as const) {
    const xIn = corner * 0.8;
    const run = path.filter((q) => q.p[0] * side >= xIn);
    if (run.length < 3) continue;
    const s0 = run[0].s;
    const len = run[run.length - 1].s - s0;
    for (const level of levels) {
      const blade = run.map((q): PathPoint => {
        const t = side > 0 ? (q.s - s0) / len : 1 - (q.s - s0) / len;
        return { ...q, p: [q.p[0], q.p[1] + level + t * 0.055, q.p[2]] };
      });
      k.sweep(blade, (s) => {
        const t = side > 0 ? (s - s0) / len : 1 - (s - s0) / len;
        const reach = 0.02 + 0.055 * Math.sin(Math.PI * Math.min(1, 0.15 + t * 0.75));
        return [[-0.05, 0.004], [reach, 0.008], [reach, 0.002], [-0.05, -0.004]];
      });
    }
  }
}
