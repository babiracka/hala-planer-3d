/** A recorded drive: where a car was and when. World coordinates, times in ms from the start of the run */
export interface GhostPath {
  t: number[];
  x: number[];
  z: number[];
  rotY: number[];
}

export interface GhostPose { x: number; z: number; rotY: number; vx: number; vz: number }
export const makePose = (): GhostPose => ({ x: 0, z: 0, rotY: 0, vx: 0, vz: 0 });

export const turn = (from: number, to: number): number => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Index of the last sample not later than `t` */
function indexAt({ t: times }: GhostPath, t: number): number {
  let lo = 0;
  let hi = times.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (times[mid] <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Speed at a sample (m/ms), out of its neighbours */
function speedAt(v: number[], t: number[], i: number): number {
  const a = Math.max(0, i - 1);
  const b = Math.min(t.length - 1, i + 1);
  return t[b] > t[a] ? (v[b] - v[a]) / (t[b] - t[a]) : 0;
}

/** Where the car was at `t`: a cubic through the samples, so that bends stay round at a few samples a second */
export function poseAt(path: GhostPath, t: number, out: GhostPose): GhostPose {
  const { t: times, x, z, rotY } = path;
  const i = indexAt(path, t);
  const j = i + 1;
  if (j >= times.length || t <= times[i]) {
    out.x = x[i];
    out.z = z[i];
    out.rotY = rotY[i];
    out.vx = out.vz = 0;
    return out;
  }
  const span = times[j] - times[i];
  const u = (t - times[i]) / span;
  const cubic = (v: number[]): number => {
    const u2 = u * u;
    const u3 = u2 * u;
    const h01 = 3 * u2 - 2 * u3;
    return (1 - h01) * v[i] + h01 * v[j] + ((u3 - 2 * u2 + u) * speedAt(v, times, i) + (u3 - u2) * speedAt(v, times, j)) * span;
  };
  out.x = cubic(x);
  out.z = cubic(z);
  out.rotY = rotY[i] + turn(rotY[i], rotY[j]) * u;
  out.vx = ((x[j] - x[i]) / span) * 1000;
  out.vz = ((z[j] - z[i]) / span) * 1000;
  return out;
}

/** The same drive with a sample every `step` ms and one at the very end */
export function resample(path: GhostPath, step: number, length: number): GhostPath {
  const out: GhostPath = { t: [], x: [], z: [], rotY: [] };
  const pose = makePose();
  const n = Math.ceil(length / step);
  for (let i = 0; i <= n; i++) {
    const t = Math.min(length, i * step);
    poseAt(path, t, pose);
    out.t.push(t);
    out.x.push(pose.x);
    out.z.push(pose.z);
    out.rotY.push(pose.rotY);
  }
  return out;
}

/** Off the ghost's line by more than this one is not compared with it (m) */
const LOST = 45;
/** How far ahead of the last place the search goes (ms): the road may come near itself again later */
const AHEAD_MS = 10_000;

/** Finds the moment the ghost was where we are now. Remembers the place, so it only looks around it */
export class GhostGap {
  private at = 0;

  public reset(): void { this.at = 0; }

  /** Ghost's time (ms) at the point of its drive nearest to us, or null */
  public timeAt(path: GhostPath, x: number, z: number): number | null {
    const { t, x: px, z: pz } = path;
    let best = LOST;
    let time: number | null = null;
    const until = t[this.at] + AHEAD_MS;
    for (let i = Math.max(0, this.at - 3); i < t.length - 1 && t[i] <= until; i++) {
      const [dx, dz] = [px[i + 1] - px[i], pz[i + 1] - pz[i]];
      const u = Math.max(0, Math.min(1, ((x - px[i]) * dx + (z - pz[i]) * dz) / (dx * dx + dz * dz || 1)));
      const d = Math.hypot(px[i] + dx * u - x, pz[i] + dz * u - z);
      if (d < best) {
        best = d;
        time = t[i] + (t[i + 1] - t[i]) * u;
        this.at = i;
      }
    }
    return time;
  }
}
