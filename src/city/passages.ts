import { B_RAISED, type CityTile, type Ring, type TileBuilding } from './tileFormat';

/**
 * Insides of the ways through buildings: side walls, a ceiling and a floor along every archway, so that one does not
 * drive into a hollow house. Each piece of a way is a rectangle; the walls stand around all of them taken together,
 * which leaves crossings under a house open.
 */
interface Piece {
  /** From a to b, extended so that the corners of bends close; unit direction, length, half of the width */
  ax: number; az: number; ux: number; uz: number; len: number; half: number;
  /** Ends at which no other piece goes on */
  free: [boolean, boolean];
}

export interface Tunnel {
  /** Walls, with the way on their right-hand side: ax, az, bx, bz */
  sides: Array<[number, number, number, number]>;
  /** What of the building is over the way: outline and courtyards, one or more per piece */
  covers: Ring[][];
  /** Points along the middle, to tell how high the way runs */
  middle: Ring;
}

const EPS = 0.04;
const inRing = (x: number, z: number, r: Ring): boolean => {
  let hit = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) hit = !hit;
  return hit;
};
const inBuilding = (x: number, z: number, rings: Ring[]): boolean => inRing(x, z, rings[0]) && !rings.some((r, k) => k > 0 && inRing(x, z, r));
const inPiece = (x: number, z: number, p: Piece, by: number): boolean => {
  const [dx, dz] = [x - p.ax, z - p.az];
  const s = dx * p.ux + dz * p.uz;
  return s > by && s < p.len - by && Math.abs(dz * p.ux - dx * p.uz) < p.half - by;
};
/** Where the line from (ax, az) along (dx, dz) crosses the walls, as shares of its length */
function crossings(ax: number, az: number, dx: number, dz: number, rings: Ring[], out: number[]): void {
  for (const r of rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const [ex, ez] = [r[i] - r[j], r[i + 1] - r[j + 1]];
    const det = dx * ez - dz * ex;
    if (Math.abs(det) < 1e-9) continue;
    const s = ((r[j] - ax) * ez - (r[j + 1] - az) * ex) / det;
    const t = ((r[j] - ax) * dz - (r[j + 1] - az) * dx) / det;
    if (s > 0 && s < 1 && t >= 0 && t <= 1) out.push(s);
  }
}

/** Part of a ring on one side of a line: a * x + b * z + c >= 0 */
function cutRing(r: Ring, a: number, b: number, c: number): Ring {
  const out: Ring = [];
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const [p, q] = [a * r[j] + b * r[j + 1] + c, a * r[i] + b * r[i + 1] + c];
    if (p >= 0 !== q >= 0) { const t = p / (p - q); out.push(r[j] + (r[i] - r[j]) * t, r[j + 1] + (r[i + 1] - r[j + 1]) * t); }
    if (q >= 0) out.push(r[i], r[i + 1]);
  }
  return out;
}
const area = (r: Ring): number => { let a = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; return Math.abs(a / 2); };

/** A ring cut down to the square of the tile */
export const cropRing = (r: Ring, half: number): Ring => cutRing(cutRing(cutRing(cutRing(r, 1, 0, half), -1, 0, half), 0, 1, half), 0, -1, half);

/** All pieces of the ways through buildings in a tile, each once: archways may be listed twice */
function piecesOf(tile: CityTile): Piece[] {
  const key = (x: number, z: number) => `${Math.round(x * 10)},${Math.round(z * 10)}`;
  const found = new Map<string, { a: [number, number]; b: [number, number]; half: number }>();
  for (const { half, pts, model } of tile.passages) {
    if (model) continue;
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const [a, b] = [[pts[i], pts[i + 1]] as [number, number], [pts[i + 2], pts[i + 3]] as [number, number]];
      const [p, q] = [key(...a), key(...b)];
      if (p === q) continue;
      const k = p < q ? `${p} ${q}` : `${q} ${p}`;
      const old = found.get(k);
      if (!old) found.set(k, { a, b, half }); else old.half = Math.max(old.half, half);
    }
  }
  const nodes = new Map<string, Array<{ x: number; z: number; half: number }>>();
  for (const { a, b, half } of found.values()) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [x, z] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    for (const [k, d] of [[key(...a), { x, z, half }], [key(...b), { x: -x, z: -z, half }]] as const) { const list = nodes.get(k); if (list) list.push(d); else nodes.set(k, [d]); }
  }
  return [...found.values()].map(({ a, b, half }) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [ux, uz] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    // At a bend by an angle, the outer sides meet this far beyond the point: half * tan(angle / 2)
    const reach = (k: string, x: number, z: number) => {
      let far = 0;
      for (const d of nodes.get(k)!) {
        const cos = -(d.x * x + d.z * z);
        if (cos < -0.99) continue; // this piece itself, or one straight back
        far = Math.max(far, d.half * Math.min(1, Math.sqrt(Math.max(0, (1 - cos) / (1 + cos)))));
      }
      return far;
    };
    const [ka, kb] = [key(...a), key(...b)];
    const [ea, eb] = [reach(ka, ux, uz), reach(kb, -ux, -uz)];
    return { ax: a[0] - ux * ea, az: a[1] - uz * ea, ux, uz, len: l + ea + eb, half, free: [nodes.get(ka)!.length < 2, nodes.get(kb)!.length < 2] };
  });
}

function tunnelOf(pieces: Piece[], h: TileBuilding): Tunnel | null {
  const r = h.rings[0];
  let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); z0 = Math.min(z0, r[i + 1]); z1 = Math.max(z1, r[i + 1]); }
  const near = pieces.filter((p) => {
    const [bx, bz] = [p.ax + p.ux * p.len, p.az + p.uz * p.len];
    const pad = p.half * 2;
    return Math.min(p.ax, bx) < x1 + pad && Math.max(p.ax, bx) > x0 - pad && Math.min(p.az, bz) < z1 + pad && Math.max(p.az, bz) > z0 - pad;
  }).map((p) => {
    // A way that stops at the wall, or just before it, leads out: `openings` leaves a gap there as well
    const q = { ...p, free: [...p.free] as [boolean, boolean] };
    for (const end of [0, 1] as const) {
      if (!q.free[end]) continue;
      const s = end ? 1 : -1;
      const [x, z] = end ? [p.ax + p.ux * p.len, p.az + p.uz * p.len] : [p.ax, p.az];
      const cuts: number[] = [];
      // From a little further back: the end may lie right on the wall
      crossings(x - p.ux * s * 0.3, z - p.uz * s * 0.3, p.ux * s * (p.half + 0.3), p.uz * s * (p.half + 0.3), h.rings, cuts);
      if (inBuilding(x, z, h.rings) && !cuts.length) continue;
      q.free[end] = false;
      q.len += p.half;
      if (!end) { q.ax -= p.ux * p.half; q.az -= p.uz * p.half; }
    }
    return q;
  });
  const covers: Ring[][] = [];
  const middle: Ring = [];
  const inside: Piece[] = [];
  for (const p of near) {
    const c = p.ax * p.ux + p.az * p.uz;
    const d = p.az * p.ux - p.ax * p.uz;
    const part = (ring: Ring) => cutRing(cutRing(cutRing(cutRing(ring, p.ux, p.uz, -c), -p.ux, -p.uz, c + p.len), -p.uz, p.ux, p.half - d), p.uz, -p.ux, p.half + d);
    const outer = part(r);
    if (outer.length < 6 || area(outer) < 0.05) continue;
    covers.push([outer, ...h.rings.slice(1).map(part).filter((q) => q.length >= 6 && area(q) > 0.05)]);
    inside.push(p);
    for (let s = 0, n = Math.ceil(p.len / 2); s <= n; s++) {
      const [x, z] = [p.ax + p.ux * p.len * (s / n), p.az + p.uz * p.len * (s / n)];
      if (inBuilding(x, z, h.rings)) middle.push(x, z);
    }
  }
  if (!middle.length) return null;
  const sides: Tunnel['sides'] = [];
  for (const p of inside) {
    const at = (s: number, o: number): [number, number] => [p.ax + p.ux * s - p.uz * o, p.az + p.uz * s + p.ux * o];
    const lines = [[at(p.len, p.half), at(0, p.half)], [at(0, -p.half), at(p.len, -p.half)]];
    if (p.free[0]) lines.push([at(0, p.half), at(0, -p.half)]);
    if (p.free[1]) lines.push([at(p.len, -p.half), at(p.len, p.half)]);
    for (const [[bx, bz], [ax, az]] of lines) {
      const [dx, dz] = [bx - ax, bz - az];
      const len = Math.hypot(dx, dz);
      const cuts = [0, 1];
      crossings(ax, az, dx, dz, h.rings, cuts);
      for (const q of inside) if (q !== p) {
        const [qx, qz] = [q.ux * q.len, q.uz * q.len];
        const [ox, oz] = [-q.uz * q.half, q.ux * q.half];
        crossings(ax, az, dx, dz, [[q.ax + ox, q.az + oz, q.ax + ox + qx, q.az + oz + qz, q.ax - ox + qx, q.az - oz + qz, q.ax - ox, q.az - oz]], cuts);
      }
      cuts.sort((a, b) => a - b);
      let from = -1;
      for (let i = 1; i <= cuts.length; i++) {
        const m = i < cuts.length ? (cuts[i - 1] + cuts[i]) / 2 : 0;
        const [x, z] = [ax + dx * m, az + dz * m];
        const tiny = i < cuts.length && (cuts[i] - cuts[i - 1]) * len < 0.02;
        const stands = i < cuts.length && (tiny ? from >= 0 : inBuilding(x, z, h.rings) && !inside.some((q) => q !== p && inPiece(x, z, q, EPS)));
        if (stands && from < 0) from = cuts[i - 1];
        if (!stands && from >= 0) {
          const to = cuts[i - 1];
          if ((to - from) * len > 0.05) sides.push([ax + dx * from, az + dz * from, ax + dx * to, az + dz * to]);
          from = -1;
        }
      }
    }
  }
  return { sides, covers, middle };
}

/** The ways through each building of a tile that has any. Landmarks with a model of their own are left out */
export function tunnelsOf(tile: CityTile): Map<TileBuilding, Tunnel> {
  const out = new Map<TileBuilding, Tunnel>();
  const pieces = piecesOf(tile);
  if (!pieces.length) return out;
  for (const h of tile.buildings) {
    if (h.flags & B_RAISED || h.model || h.minHeight > 2.5) continue;
    const t = tunnelOf(pieces, h);
    if (t) out.set(h, t);
  }
  return out;
}
