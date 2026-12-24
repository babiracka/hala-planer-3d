import type { Builder, RGB } from './tileMesh';
import { boxAt } from './roofs';
import { LINE, TILE_SIZE, type CityTile } from './tileFormat';

/**
 * Overhead wires of the trams: a contact wire over every track, held every 35 m or so by a wire from a mast beside
 * the street. Masts stand where the tile has room for them; two tracks side by side share one.
 */
/** The pantographs reach this high (transitModels.ts) */
const WIRE = 5.2;
const MAST = 7;
const SPAN = 35;
const REACH = 13;
const HALF = TILE_SIZE / 2;
const STEEL: RGB = [84, 92, 88];
const CABLE: RGB = [40, 40, 42];

interface Ground {
  /** Height of the ground, or of the bridge the track lies on */
  at: (x: number, z: number) => number;
  /** Is there room for a mast? */
  free: (x: number, z: number) => boolean;
  /** Underside of what passes over a point standing at height y, or Infinity */
  above: (x: number, z: number, y: number) => number;
  wall: (ax: number, az: number, bx: number, bz: number, lo: number, hi: number) => void;
}

function cable(b: Builder, ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
  const len = Math.hypot(bx - ax, bz - az);
  if (len < 0.1) return;
  const [nx, nz] = [-(bz - az) / len, (bx - ax) / len];
  const w = 0.02;
  // Two crossed ribbons, each seen from both sides
  for (const [ox, oy, oz] of [[0, w, 0], [nx * w, 0, nz * w]]) {
    const i = b.vert(ax - ox, ay - oy, az - oz, 0, 1, 0, CABLE, 1);
    b.vert(ax + ox, ay + oy, az + oz, 0, 1, 0, CABLE, 1);
    b.vert(bx + ox, by + oy, bz + oz, 0, 1, 0, CABLE, 1);
    b.vert(bx - ox, by - oy, bz - oz, 0, 1, 0, CABLE, 1);
    b.quad(i, i + 1, i + 2, i + 3);
    b.quad(i + 3, i + 2, i + 1, i);
  }
}

export function drawCatenary(b: Builder, tile: CityTile, g: Ground): void {
  const masts: Array<[x: number, y: number, z: number]> = [];
  const inside = (x: number, z: number) => x >= -HALF && x < HALF && z >= -HALF && z < HALF;
  const tracks = [
    ...tile.lines.filter((l) => l.kind === LINE.tram).map((l) => ({ pts: l.pts, y: null as number[] | null })),
    ...tile.decks.filter((d) => d.kind === LINE.tram).map((d) => ({ pts: d.pts, y: d.y as number[] | null })),
  ];
  for (const { pts, y } of tracks) {
    let left = SPAN / 2;
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const [ax, az, bx, bz] = [pts[i], pts[i + 1], pts[i + 2], pts[i + 3]];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.05) continue;
      const [dx, dz] = [(bx - ax) / len, (bz - az) / len];
      const height = (s: number) => {
        const [x, z] = [ax + dx * s, az + dz * s];
        const ground = y ? y[i / 2] + ((y[i / 2 + 1] - y[i / 2]) * s) / len : g.at(x, z);
        return Math.min(ground + WIRE, g.above(x, z, ground) - 0.25);
      };
      const n = Math.max(1, Math.ceil(len / 12));
      for (let k = 0; k < n; k++) {
        const [s0, s1] = [(len * k) / n, (len * (k + 1)) / n];
        if (!inside(ax + dx * (s0 + s1) / 2, az + dz * (s0 + s1) / 2)) continue; // the neighbour's
        cable(b, ax + dx * s0, height(s0), az + dz * s0, ax + dx * s1, height(s1), az + dz * s1);
      }
      for (; left < len; left += SPAN) {
        const [x, z, top] = [ax + dx * left, az + dz * left, height(left)];
        if (!inside(x, z)) continue;
        let mast = masts.find(([mx, , mz]) => Math.hypot(mx - x, mz - z) < REACH + 1 && Math.abs((mx - x) * dx + (mz - z) * dz) < 7);
        for (let o = 2.3; !mast && !y && o <= REACH; o += 0.5) for (const side of [1, -1]) {
          const [mx, mz] = [x - dz * o * side, z + dx * o * side];
          if (mast || !inside(mx, mz) || !g.free(mx, mz) || masts.some(([px, , pz]) => Math.hypot(px - mx, pz - mz) < 12)) continue;
          const foot = g.at(mx, mz);
          if (g.above(mx, mz, foot) < foot + MAST + 0.5 || Math.abs(foot + WIRE - top) > 1.2) continue;
          mast = [mx, foot, mz];
          masts.push(mast);
          boxAt(b, mx, mz, dx, dz, 0.09, 0.09, foot - 0.3, foot + MAST, STEEL);
          g.wall(mx - 0.12, mz, mx + 0.12, mz, foot - 1, foot + MAST);
          g.wall(mx, mz - 0.12, mx, mz + 0.12, foot - 1, foot + MAST);
        }
        if (mast) cable(b, mast[0], mast[1] + MAST - 0.4, mast[2], x, top + 0.05, z);
      }
      left -= len;
    }
  }
}
