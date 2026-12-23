/**
 * Barriers made of straight segments (rails, tyre walls, concrete) for places too long for the estate's box
 * lists: Tor Poznań and the mountain roads. Leaf module.
 */

const CELL = 40;
const NONE = new Int32Array(0);

/** Segments sorted into 40 m squares; `pad` = how far from a segment a lookup still finds it */
export class SegmentGrid {
  private cells = new Map<number, Int32Array>();

  constructor(count: number, seg: (i: number) => readonly [number, number, number, number], pad: number) {
    const lists = new Map<number, number[]>();
    for (let i = 0; i < count; i++) {
      const [ax, az, bx, bz] = seg(i);
      for (let gx = Math.floor((Math.min(ax, bx) - pad) / CELL); gx <= Math.floor((Math.max(ax, bx) + pad) / CELL); gx++) {
        for (let gz = Math.floor((Math.min(az, bz) - pad) / CELL); gz <= Math.floor((Math.max(az, bz) + pad) / CELL); gz++) {
          const key = SegmentGrid.key(gx, gz);
          const list = lists.get(key);
          if (list) list.push(i);
          else lists.set(key, [i]);
        }
      }
    }
    lists.forEach((list, key) => this.cells.set(key, Int32Array.from(list)));
  }

  private static key(gx: number, gz: number): number {
    return (gx + 2048) * 4096 + gz + 2048;
  }

  /** Segments near a point (no allocation) */
  at(x: number, z: number): Int32Array {
    return this.cells.get(SegmentGrid.key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? NONE;
  }
}

/** Distance from a polyline, looked up through a grid; Infinity further than `reach` away */
export class LineIndex {
  private grid: SegmentGrid;

  constructor(private pts: ReadonlyArray<readonly [number, number]>, reach = 16) {
    this.grid = new SegmentGrid(pts.length - 1, (i) => [pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]], reach);
  }

  distance(x: number, z: number): number {
    const items = this.grid.at(x, z);
    let best = Infinity;
    for (let n = 0; n < items.length; n++) {
      const a = this.pts[items[n]];
      const b = this.pts[items[n] + 1];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const px = x - a[0];
      const pz = z - a[1];
      const t = Math.max(0, Math.min(1, (px * dx + pz * dz) / (dx * dx + dz * dz)));
      best = Math.min(best, (px - dx * t) ** 2 + (pz - dz * t) ** 2);
    }
    return Math.sqrt(best);
  }
}

export type BarrierKind = 'rail' | 'tire' | 'wall';
export interface SegmentBarrier {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Half thickness (m) */
  r: number;
  kind: BarrierKind;
  /** Which side of the road it stands on, seen along x0,z0 -> x1,z1: 1 = right, -1 = left */
  side?: 1 | -1;
  /** Sample of the line next to it (render chunks) */
  i: number;
}

export interface BarrierSet {
  items: readonly SegmentBarrier[];
  grid: SegmentGrid;
}

export function makeBarrierSet(items: readonly SegmentBarrier[]): BarrierSet {
  return { items, grid: new SegmentGrid(items.length, (i) => [items[i].x0, items[i].z0, items[i].x1, items[i].z1], 8) };
}

/** Push a circle (somebody on foot) out of the barriers; the position in `out` is updated in place */
export function pushOutOfBarriers(set: BarrierSet, radius: number, out: [number, number]): void {
  const items = set.grid.at(out[0], out[1]);
  for (let n = 0; n < items.length; n++) {
    const b = set.items[items[n]];
    const dx = b.x1 - b.x0;
    const dz = b.z1 - b.z0;
    const t = Math.max(0, Math.min(1, ((out[0] - b.x0) * dx + (out[1] - b.z0) * dz) / (dx * dx + dz * dz)));
    const ex = out[0] - b.x0 - dx * t;
    const ez = out[1] - b.z0 - dz * t;
    const d = Math.hypot(ex, ez);
    const min = radius + b.r;
    if (d < min && d > 1e-6) {
      out[0] += (ex / d) * (min - d);
      out[1] += (ez / d) * (min - d);
    }
  }
}

/** Fields of DriftCarState the barrier response touches */
export interface BarrierCar {
  x: number;
  z: number;
  rotY: number;
  vx: number;
  vz: number;
  vFwd: number;
  vLat: number;
  yawRate: number;
  colliding: boolean;
  impactSpeed: number;
  impactDirX: number;
  impactDirZ: number;
  impactOtherId: string | null;
  impactKind: 'metal' | 'concrete' | 'tire' | 'barrel';
}

/**
 * Car against rails, tire walls and the pit wall. The way travelled since the last call is swept, so a
 * fast car cannot jump through a thin rail. Returns true on contact.
 */
export function resolveSegmentBarriers(set: BarrierSet, car: BarrierCar, prevX: number, prevZ: number, width: number, length: number): boolean {
  const items = set.grid.at(car.x, car.z);
  if (items.length === 0) return false;
  const sin = Math.sin(car.rotY);
  const cos = Math.cos(car.rotY);
  const carR = width * 0.46;
  const half = Math.max(0.2, length * 0.5 - carR * 0.9);
  let pen = 0;
  let nx = 0;
  let nz = 0;
  let lever = 0;
  let kind: BarrierKind = 'rail';
  for (let n = 0; n < items.length; n++) {
    const b = set.items[items[n]];
    const dx = b.x1 - b.x0;
    const dz = b.z1 - b.z0;
    const len = Math.hypot(dx, dz);
    // Unit normal on the side the car came from
    let wx = -dz / len;
    let wz = dx / len;
    let before = (prevX - b.x0) * wx + (prevZ - b.z0) * wz;
    if (before < 0) {
      wx = -wx;
      wz = -wz;
      before = -before;
    }
    const after = (car.x - b.x0) * wx + (car.z - b.z0) * wz;
    const crossT = after < 0 ? before / (before - after) : -1;
    const min = carR + b.r;
    if (crossT >= 0) {
      const hx = prevX + (car.x - prevX) * crossT;
      const hz = prevZ + (car.z - prevZ) * crossT;
      const u = ((hx - b.x0) * dx + (hz - b.z0) * dz) / (len * len);
      if (u >= 0 && u <= 1 && min - after > pen) {
        pen = min - after;
        nx = wx;
        nz = wz;
        lever = 0;
        kind = b.kind;
      }
    }
    for (let p = -1; p <= 1; p++) {
      const px = car.x + sin * half * p;
      const pz = car.z + cos * half * p;
      const t = Math.max(0, Math.min(1, ((px - b.x0) * dx + (pz - b.z0) * dz) / (len * len)));
      const ex = px - b.x0 - dx * t;
      const ez = pz - b.z0 - dz * t;
      const d = Math.hypot(ex, ez);
      if (d < 1e-4) continue;
      // The nose may already be through the rail while the middle of the car is not
      const through = t > 0 && t < 1 && ex * wx + ez * wz < 0;
      const depth = through ? min + d : min - d;
      if (depth > pen && depth < min + half + 1) {
        pen = depth;
        nx = through ? wx : ex / d;
        nz = through ? wz : ez / d;
        lever = p;
        kind = b.kind;
      }
    }
  }
  if (pen <= 0) return false;

  car.x += nx * (pen + 0.02);
  car.z += nz * (pen + 0.02);
  car.colliding = true;
  const vn = car.vx * nx + car.vz * nz;
  if (vn >= 0) return true;
  const soft = kind === 'tire';
  const j = -(1 + (soft ? 0.45 : 0.22)) * vn;
  car.vx += nx * j;
  car.vz += nz * j;
  // Scrape along the barrier
  const vt = car.vx * -nz + car.vz * nx;
  car.vx -= -nz * vt * 0.06;
  car.vz -= nx * vt * 0.06;
  car.vFwd = car.vx * sin + car.vz * cos;
  car.vLat = car.vx * cos - car.vz * sin;
  if (lever !== 0) car.yawRate += lever * (sin * nz - cos * nx) * -Math.min(2.5, -vn * 0.2);
  const impact = -vn * (soft ? 0.6 : 0.9);
  if (impact > car.impactSpeed) {
    car.impactSpeed = impact;
    car.impactDirX = -nx;
    car.impactDirZ = -nz;
    car.impactOtherId = null;
    car.impactKind = soft ? 'tire' : kind === 'wall' ? 'concrete' : 'metal';
  }
  return true;
}

/** Barrier along a polyline, `d` metres to its right (negative: left); points for which `skip` is true leave a gap */
export function barrierAlong(
  pts: ReadonlyArray<readonly [number, number]>, d: number, r: number, kind: BarrierKind, i: number,
  skip: (x: number, z: number) => boolean = () => false
): SegmentBarrier[] {
  const off = pts.map(([x, z], n): [number, number] | null => {
    const a = pts[Math.max(0, n - 1)];
    const b = pts[Math.min(pts.length - 1, n + 1)];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const p: [number, number] = [x - ((b[1] - a[1]) / l) * d, z + ((b[0] - a[0]) / l) * d];
    return skip(p[0], p[1]) ? null : p;
  });
  const out: SegmentBarrier[] = [];
  for (let n = 0; n < off.length - 1; n++) {
    const a = off[n];
    const b = off[n + 1];
    if (a && b && Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.05) out.push({ x0: a[0], z0: a[1], x1: b[0], z1: b[1], r, kind, i, side: d < 0 ? -1 : 1 });
  }
  return out;
}

/** Points every `step` metres along a polyline, both ends included */
export function resample(pts: ReadonlyArray<readonly [number, number]>, step: number): [number, number][] {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = cum[cum.length - 1];
  const n = Math.max(1, Math.round(total / step));
  let seg = 0;
  return Array.from({ length: n + 1 }, (_, k) => {
    const s = (total * k) / n;
    while (seg < pts.length - 2 && cum[seg + 1] < s) seg++;
    const t = (s - cum[seg]) / (cum[seg + 1] - cum[seg] || 1);
    return [pts[seg][0] + (pts[seg + 1][0] - pts[seg][0]) * t, pts[seg][1] + (pts[seg + 1][1] - pts[seg][1]) * t];
  });
}
