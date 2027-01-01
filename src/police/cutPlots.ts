import { TILE_SIZE, type CityTile, type Ring, type TileBuilding } from '../city/tileFormat';
import { PLOT, POLICE_STATIONS, type PoliceStation } from './stations';

/**
 * The stations are on the ground floor of the real buildings: the storeys above stay, and the ground floor makes room
 * for the plot. Runs in the tile worker, so nothing here may import three.js.
 */
/** Underside of the storeys above a station, over its floor (m): clears its roof and its sign */
const CEILING = 4.2;
/** Less than this of a building on the plot is only an edge that touches it (m²) */
const TOUCH = 1;

const areaOf = (r: Ring): number => {
  let a = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1];
  return Math.abs(a / 2);
};
const sum = (rings: Ring[]): number => rings.reduce((s, r) => s + areaOf(r), 0);

/** What of a ring lies where a*x + b*z > c: several rings if the line cuts it into pieces */
function clip(ring: Ring, a: number, b: number, c: number): Ring[] {
  const n = ring.length / 2;
  // Never exactly on the line
  const d = Array.from({ length: n }, (_, i) => a * ring[i * 2] + b * ring[i * 2 + 1] - c || 1e-9);
  const from = d.findIndex((v) => v < 0);
  if (from < 0) return [ring];
  // Stretches on the right side, each from where the outline comes in to where it leaves
  const runs: Ring[] = [];
  for (let q = 0; q < n; q++) {
    const [i, k] = [(from + q) % n, (from + q + 1) % n];
    if (d[i] > 0) runs[runs.length - 1].push(ring[i * 2], ring[i * 2 + 1]);
    if (d[i] > 0 === d[k] > 0) continue;
    const t = d[i] / (d[i] - d[k]);
    const at = [ring[i * 2] + (ring[k * 2] - ring[i * 2]) * t, ring[i * 2 + 1] + (ring[k * 2 + 1] - ring[i * 2 + 1]) * t];
    if (d[k] > 0) runs.push(at); else runs[runs.length - 1].push(...at);
  }
  // Along the line every second gap between their ends is inside: there they join
  const ends = runs.flatMap((r, run) => [0, r.length - 2].map((i) => ({ run, out: i > 0, s: b * r[i] - a * r[i + 1] }))).sort((p, q) => p.s - q.s);
  const next: number[] = [];
  for (let i = 0; i < ends.length; i += 2) { const [p, q] = ends[i].out ? [ends[i], ends[i + 1]] : [ends[i + 1], ends[i]]; next[p.run] = q.run; }
  const out: Ring[] = [];
  const done = new Set<number>();
  runs.forEach((_, first) => {
    const r: Ring = [];
    for (let m = first; m !== undefined && !done.has(m); m = next[m]) { done.add(m); r.push(...runs[m]); }
    if (r.length >= 6 && areaOf(r) > 0.05) out.push(r);
  });
  return out;
}

/** A ring without the plot of a station: pieces around it */
export function withoutPlot(ring: Ring, s: Pick<PoliceStation, 'x' | 'z' | 'rotY'>): Ring[] {
  const [c, n] = [Math.cos(s.rotY), Math.sin(s.rotY)];
  const out: Ring[] = [];
  let rest = [ring];
  for (const [a, b, half] of [[c, -n, PLOT.x], [-c, n, PLOT.x], [n, c, PLOT.z], [-n, -c, PLOT.z]]) {
    const at = a * s.x + b * s.z + half;
    out.push(...rest.flatMap((r) => clip(r, a, b, at)));
    rest = rest.flatMap((r) => clip(r, -a, -b, -at));
  }
  return out;
}

export function withPolicePlots(tile: CityTile, ix: number, iz: number): CityTile {
  const [ox, oz] = [(ix + 0.5) * TILE_SIZE, (iz + 0.5) * TILE_SIZE];
  for (const s of POLICE_STATIONS) {
    // Buildings reach far beyond their tile
    if (Math.abs(s.x - ox) > TILE_SIZE * 1.5 || Math.abs(s.z - oz) > TILE_SIZE * 1.5) continue;
    const at = { x: s.x - ox, z: s.z - oz, rotY: s.rotY };
    const [c, n] = [Math.cos(s.rotY), Math.sin(s.rotY)];
    const ceiling = s.y - (tile.base ?? 0) + CEILING;
    tile.buildings = tile.buildings.flatMap((b): TileBuilding[] => {
      if (b.ground + b.minHeight >= ceiling - 0.5) return [b];
      const pieces = withoutPlot(b.rings[0], at);
      if (areaOf(b.rings[0]) - sum(pieces) < TOUCH) return [b];
      const height = ceiling - b.ground;
      const tall = b.height > height + 1;
      return [
        ...pieces.map((r): TileBuilding => ({ ...b, rings: [r], height: Math.min(b.height, height), part: { of: b, upper: false, roof: !tall } })),
        ...(tall ? [{ ...b, minHeight: height, part: { of: b, upper: true, roof: true } }] : []),
      ];
    });
    const corner = (x: number, z: number): number[] => [at.x + x * c + z * n, at.z - x * n + z * c];
    const [X, Z] = [PLOT.x + 1, PLOT.z + 1];
    (tile.taken ??= []).push([...corner(-X, -Z), ...corner(X, -Z), ...corner(X, Z + 10), ...corner(-X, Z + 10)]);
    const trees: Ring = [];
    for (let i = 0; i < tile.trees.length; i += 2) {
      const [dx, dz] = [tile.trees[i] - at.x, tile.trees[i + 1] - at.z];
      if (Math.abs(dx * c - dz * n) > X || Math.abs(dx * n + dz * c) > Z) trees.push(tile.trees[i], tile.trees[i + 1]);
    }
    tile.trees = trees;
  }
  return tile;
}
