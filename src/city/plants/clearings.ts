import { PLACES as BARNS } from '../../barn/places';
import chameleon from '../../chameleon/areas.json';
import scrapyards from '../../economy/scrapyards.json';
import fuel from '../../fuel/stations.json';
import { LAP, railAt } from '../../horses/track';
import hospitals from '../../kukirin/hospitals.json';
import { YARD } from '../../licence/yard';
import radars from '../../police/radars.json';
import police from '../../police/stations.json';
import { JUMPS } from '../../stunts/jumps';
import { POZNAN_ENTRANCE } from '../poznanSite';
import { TILE_SIZE } from '../tileFormat';

/**
 * Where the game has put something of its own on ground that has trees in reality. Read by the tile worker, so only
 * modules without three.js or React here. x, z, radius (m).
 */
type Circle = readonly [x: number, z: number, r: number];

const at = (list: unknown, x: number, z: number, r: number): Circle[] => (list as Array<Array<number>>).map((p) => [p[x], p[z], r]);
const ahead = (x: number, z: number, yaw: number, by: number, r: number): Circle => [x + Math.sin(yaw) * by, z + Math.cos(yaw) * by, r];

const CIRCLES: readonly Circle[] = [
  ...BARNS.flatMap((b) => [[b.x, b.z, 14] as const, ahead(b.x, b.z, b.rotY, 14, 9), ahead(b.x, b.z, b.rotY, 24, 6)]),
  ...at(scrapyards, 1, 2, 22), ...at(fuel, 1, 2, 28), ...at(police, 2, 3, 26), ...at(hospitals, 2, 3, 12), ...at(radars, 1, 2, 3),
  ...(chameleon as unknown as Array<{ spots: number[][] }>).flatMap((a) => at(a.spots, 0, 1, 2)),
  [YARD.x, YARD.z, 24],
  ...[0, 10, 20, 30].map((d) => [POZNAN_ENTRANCE.x, POZNAN_ENTRANCE.z + d, 7] as const), // the board at the way into Tor Poznań
  [-8421, 7447, 24], // the used cars of src/dealer/lot.ts
  // The race course at Partynice, and the run-up and landing of the stunt jumps
  ...Array.from({ length: Math.ceil(LAP / 9) }, (_, i) => { const p = railAt(i * 9, 7); return [p.x, p.z, 11] as const; }),
  ...JUMPS.flatMap((j) => Array.from({ length: Math.ceil((j.stars[2] + 90) / 6) }, (_, i) => ahead(j.x, j.z, j.yaw, i * 6 - 50, 6))),
];

/** Those that reach into a tile, seen from its centre */
export function clearingsOf(ix: number, iz: number): Circle[] {
  const [cx, cz] = [(ix + 0.5) * TILE_SIZE, (iz + 0.5) * TILE_SIZE];
  return CIRCLES.filter(([x, z, r]) => Math.abs(x - cx) < TILE_SIZE / 2 + r && Math.abs(z - cz) < TILE_SIZE / 2 + r).map(([x, z, r]) => [x - cx, z - cz, r]);
}
