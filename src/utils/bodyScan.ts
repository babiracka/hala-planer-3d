import * as THREE from 'three';
import type { WheelZone } from './wheelRig';

/**
 * The shape of a car body as horizontal slices, so parts can be laid exactly on its skin whatever the model.
 * Built once per car kind, only when a part that needs it is fitted. Car space: +Z front, +X left, y = 0 on
 * the ground. Only the left half is kept: parts are mirrored.
 */

export interface ScanSource {
  geometry: THREE.BufferGeometry;
  /** Window glass (decals stick to it) */
  window: boolean;
}

export interface ScanHit {
  /** Distance along the ray */
  t: number;
  window: boolean;
}

const STEP = 0.01;
/** Reaches over the centre line, so rays at x = 0 always find a surface */
const X_MIN = -0.06;

export class BodyScan {
  /** Per level: x0, z0, x1, z1, window flag */
  private readonly levels: Float32Array[];

  constructor(sources: ScanSource[], readonly wheels: WheelZone[], private readonly height: number) {
    const count = Math.ceil(height / STEP) + 1;
    const raw: number[][] = Array.from({ length: count }, () => []);
    const p = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (const { geometry, window } of sources) {
      const pos = geometry.getAttribute('position');
      const index = geometry.index;
      const corners = index ? index.count : pos.count;
      for (let i = 0; i + 2 < corners; i += 3) {
        for (let k = 0; k < 3; k++) {
          const v = index ? index.getX(i + k) : i + k;
          p[k * 3] = pos.getX(v);
          p[k * 3 + 1] = pos.getY(v);
          p[k * 3 + 2] = pos.getZ(v);
        }
        if (p[0] < X_MIN && p[3] < X_MIN && p[6] < X_MIN) continue;
        const lo = Math.max(0, Math.ceil(Math.min(p[1], p[4], p[7]) / STEP));
        const hi = Math.min(count - 1, Math.floor(Math.max(p[1], p[4], p[7]) / STEP));
        for (let l = lo; l <= hi; l++) {
          const y = l * STEP;
          const out = raw[l];
          let found = 0;
          for (let k = 0; k < 3 && found < 2; k++) {
            const a = k * 3;
            const b = ((k + 1) % 3) * 3;
            if (p[a + 1] >= y === p[b + 1] >= y) continue;
            const f = (y - p[a + 1]) / (p[b + 1] - p[a + 1]);
            out.push(p[a] + (p[b] - p[a]) * f, p[a + 2] + (p[b + 2] - p[a + 2]) * f);
            found++;
          }
          if (found === 2) out.push(window ? 1 : 0);
          else if (found === 1) out.length -= 2;
        }
      }
    }
    this.levels = raw.map((l) => new Float32Array(l));
  }

  private castLevel(level: number, ox: number, oz: number, dx: number, dz: number, max: number): ScanHit | null {
    const s = this.levels[level];
    if (!s) return null;
    let best = max;
    let window = false;
    let hit = false;
    for (let i = 0; i < s.length; i += 5) {
      const ax = s[i] - ox;
      const az = s[i + 1] - oz;
      const ex = s[i + 2] - s[i];
      const ez = s[i + 3] - s[i + 1];
      const det = ex * dz - ez * dx;
      if (Math.abs(det) < 1e-12) continue;
      const t = (ex * az - ez * ax) / det;
      if (t < 0 || t >= best) continue;
      const u = (dx * az - dz * ax) / det;
      if (u < -0.001 || u > 1.001) continue;
      best = t;
      window = s[i + 4] > 0;
      hit = true;
    }
    return hit ? { t: best, window } : null;
  }

  /** First surface along a horizontal ray (direction of unit length); null when it meets nothing within `max` */
  cast(y: number, ox: number, oz: number, dx: number, dz: number, max: number): ScanHit | null {
    if (y < 0 || y > this.height) return null;
    const l = Math.floor(y / STEP);
    const a = this.castLevel(l, ox, oz, dx, dz, max);
    const b = this.castLevel(l + 1, ox, oz, dx, dz, max);
    if (!a || !b) return a ?? b;
    const f = y / STEP - l;
    if (Math.abs(a.t - b.t) > 0.03) return f < 0.5 ? a : b;
    return { t: a.t + (b.t - a.t) * f, window: f < 0.5 ? a.window : b.window };
  }

  /** x of the outermost skin on the left side, or null */
  side(y: number, z: number, xMin = 0.3): number | null {
    const hit = this.cast(y, 1.4, z, -1, 0, 1.4 - xMin);
    return hit ? 1.4 - hit.t : null;
  }

  /** Radius of a wheel arch's edge at an angle (0 = towards +Z, 90 deg = up) */
  archRadius(wheel: WheelZone, angle: number): number {
    const r0 = Math.max(wheel.ry, wheel.rz);
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const xEdge = wheel.xMax - 0.14;
    for (let r = r0 + 0.012; r < r0 * 1.4; r += 0.008) {
      const x = this.side(wheel.cy + s * r, wheel.cz + c * r);
      if (x !== null && x > xEdge) return r;
    }
    return r0 * 1.12;
  }
}
