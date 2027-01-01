/** Bushes are drawn with the trees (plants/). One drives and walks through them, but a car that stops in one is stuck (qte/traps.ts) */
export interface Bush { x: number; z: number; /** Radius of its leaves (m) */ size: number }

/** Bushes of the loaded tiles, from the centre of each */
const standing = new Set<{ x: number; z: number; bushes: readonly Bush[] }>();
const TILE_REACH = 260;

/** `x`, `z`: centre of the tile the bushes are placed from. Returns how to forget them */
export function plantBushes(x: number, z: number, bushes: readonly Bush[]): () => void {
  const tile = { x, z, bushes };
  standing.add(tile);
  return () => { standing.delete(tile); };
}

/** Is there a bush within `reach` of a point (m, from its leaves) */
export function bushNear(x: number, z: number, reach: number): boolean {
  for (const t of standing) {
    const [lx, lz] = [x - t.x, z - t.z];
    if (Math.abs(lx) > TILE_REACH || Math.abs(lz) > TILE_REACH) continue;
    for (const b of t.bushes) if (Math.abs(b.x - lx) < 3 && Math.hypot(b.x - lx, b.z - lz) < b.size + reach) return true;
  }
  return false;
}
