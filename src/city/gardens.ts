import { AREA, TILE_SIZE, type CityTile } from './tileFormat';

/**
 * Trees in gardens and yards. OpenStreetMap has the trees of woods, parks and avenues, hardly any on private ground,
 * so the estates looked bare. Worked out from the tile alone: everybody in a room sees, and hits, the same ones.
 */
const HALF = TILE_SIZE / 2;
const GRID = 9;
const SHARE = 0.4;
/** Clear of streets, paths and houses all around (m) */
const ROOM = 2.8;
const APART = 5.5;
const MAX_TREES = 350;

const hash = (a: number, b: number, c: number): number => {
  let h = Math.imul(a, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b) ^ Math.imul(c + 1, 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 15), 0xc2b2ae35);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
};

/** `areaAt`: kind of the ground on top, -1 = none; `lawn`: is there nothing but grass at a point */
export function gardenTrees(tile: CityTile, ix: number, iz: number, areaAt: (x: number, z: number) => number, lawn: (x: number, z: number) => boolean): number[] {
  const out: number[] = [];
  if (!tile.areas.some((a) => a.kind === AREA.residential)) return out;
  const n = Math.floor(TILE_SIZE / GRID);
  const near = new Map<number, number[]>();
  const cell = (v: number) => Math.floor((v + HALF) / 10);
  const note = (x: number, z: number) => { const k = cell(x) * 64 + cell(z); const l = near.get(k); if (l) l.push(x, z); else near.set(k, [x, z]); };
  for (let i = 0; i < tile.trees.length; i += 2) note(tile.trees[i], tile.trees[i + 1]);
  const crowded = (x: number, z: number) => {
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const l = near.get((cell(x) + a) * 64 + cell(z) + b);
      if (l) for (let i = 0; i < l.length; i += 2) if (Math.hypot(l[i] - x, l[i + 1] - z) < APART) return true;
    }
    return false;
  };
  const seed = (ix + 512) * 1024 + iz + 512;
  // Cells in a shuffled order, so that the limit thins out the whole tile and not one end of it
  for (let k = 0; k < n * n && out.length < MAX_TREES * 2; k++) {
    const c = (k * 1009 + 17) % (n * n);
    if (hash(seed, c, 0) > SHARE) continue;
    const [x, z] = [((c % n) + 0.1 + hash(seed, c, 1) * 0.8) * GRID - HALF, (Math.floor(c / n) + 0.1 + hash(seed, c, 2) * 0.8) * GRID - HALF];
    if (Math.abs(x) > HALF - ROOM || Math.abs(z) > HALF - ROOM || areaAt(x, z) !== AREA.residential || !lawn(x, z) || crowded(x, z)) continue;
    let room = true;
    for (let a = 0; a < 8 && room; a++) for (const r of [ROOM / 2, ROOM]) room &&= lawn(x + Math.cos(a * 0.785) * r, z + Math.sin(a * 0.785) * r);
    if (!room) continue;
    out.push(x, z);
    note(x, z);
  }
  return out;
}
