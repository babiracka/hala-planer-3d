import { CHUNK, routes, type Route } from '../traffic/routes';

/** A lane of the traffic close to a point */
export interface Lane {
  route: number;
  /** Point before it, and how far on to the next one (0-1) */
  i: number; f: number;
  /** Nearest point of its middle, and how far that is */
  x: number; z: number; y: number; d: number;
  /** Direction of travel */
  ux: number; uz: number;
  limit: number;
}

export function lanesNear(x: number, z: number, y: number, reach: number): Lane[] {
  const out: Lane[] = [];
  routes.forEach((r, route) => {
    for (let b = 0; b < r.boxes.length; b += 4) {
      if (x < r.boxes[b] - reach || z < r.boxes[b + 1] - reach || x > r.boxes[b + 2] + reach || z > r.boxes[b + 3] + reach) continue;
      const first = (b / 4) * CHUNK;
      for (let i = first; i < Math.min(r.n - 1, first + CHUNK); i++) {
        const [ax, az] = [r.x[i], r.z[i]];
        const [dx, dz] = [r.x[i + 1] - ax, r.z[i + 1] - az];
        const l2 = dx * dx + dz * dz;
        if (l2 < 1e-4) continue;
        const f = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
        const [px, pz] = [ax + dx * f, az + dz * f];
        const d = Math.hypot(x - px, z - pz);
        const py = r.y[i] + (r.y[i + 1] - r.y[i]) * f;
        if (d > reach || Math.abs(py - y) > 4) continue;
        const l = Math.sqrt(l2);
        out.push({ route, i, f, x: px, z: pz, y: py, d, ux: dx / l, uz: dz / l, limit: r.limit[i] });
      }
    }
  });
  return out.sort((a, b) => a.d - b.d);
}

/** Time on the route at a place found by `lanesNear` */
export const tauAt = (r: Route, i: number, f: number): number => r.t[i] + (r.t[i + 1] - r.t[i]) * f;
