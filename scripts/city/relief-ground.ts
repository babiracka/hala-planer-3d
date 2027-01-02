/**
 * What build-relief.py has to know about the finished tiles, as the game stands on them (landmarks level their grounds):
 * one line of JSON per tile. First of the two steps, in four parts at once:
 *   npx esbuild scripts/city/relief-ground.ts --bundle --platform=node --format=esm --define:import.meta.env='{}' --outfile=/tmp/relief-ground.mjs &&
 *   for i in 0 1 2 3; do node /tmp/relief-ground.mjs /tmp/ground-$i.jsonl $i 4 & done; wait; cat /tmp/ground-?.jsonl > /tmp/ground.jsonl
 */
import fs from 'node:fs';
import { GOKART_AREA, isLevel, KEPT_RECTS, WORLD_AREAS } from '../../src/city/bounds.ts';
import { decodeDitches } from '../../src/city/ditches.ts';
import { inside } from '../../src/city/landmarks/footprints.ts';
import { isLandmarkGround, LANDMARKS, setRentableSites, withLandmarks } from '../../src/city/landmarks/sites.ts';
import { AREA, B_RAISED, decodeTile, HEIGHT_N, HEIGHT_STEP, LINE, shapeLines, TILE_SIZE, type CityTile, type TileLine } from '../../src/city/tileFormat.ts';
import { underpassesOf } from '../../src/city/underpass.ts';
import { POZNAN_PLATE } from '../../src/city/poznanSite.ts';
import { ALL_PROPERTIES } from '../../src/haliniarstwo/properties.ts';
import { trailsOnTile } from '../../src/offroad/trailGround.ts';
import { TRAIL_HALF } from '../../src/offroad/trails.ts';
import { isOnPolicePlot, POLICE_STATIONS } from '../../src/police/stations.ts';

/** The hand-made maps are level, and the ground around them was levelled towards them (siteWeight in heights.mjs) */
const KART = GOKART_AREA.start!;
const MAPS = [...KEPT_RECTS, POZNAN_PLATE, [KART.x - 90, KART.z - 90, KART.x + 90, KART.z + 90]];
const isNearMap = (x: number, z: number): boolean => MAPS.some(([x0, z0, x1, z1]) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)) < 185);
/** Nodes of the grid of 5 m that stay as they are, for what is not a line */
const GRID = 5;
const N = TILE_SIZE / GRID + 1;
const HALF = TILE_SIZE / 2;
const [part, parts] = [+(process.argv[3] ?? 0), +(process.argv[4] ?? 1)];
const out = fs.openSync(process.argv[2], 'w');
const buffer = (f: string): ArrayBuffer => { const b = fs.readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer; };
const ditches = decodeDitches(buffer('public/ditches-city.bin'));
// With the halls for rent and without them: what moves in either stays
const load = (data: ArrayBuffer, ix: number, iz: number, rent: boolean): CityTile => { setRentableSites(rent); return withLandmarks(shapeLines(decodeTile(data)), ix, iz); };
const widest = (l: TileLine): number => Math.max(l.width, ...(l.widths ?? []));
const places: Array<{ x: number; z: number }> = [...LANDMARKS, ...ALL_PROPERTIES, ...POLICE_STATIONS];
/** Landmarks that only stand there: no floors, ramps or gateways of their own that the ground outside has to meet */
const SOLID = LANDMARKS.map((l) => l.site).filter((s) => !s.park && !s.plates && !s.passages && !s.level && !s.plain && !s.flat);
const isSolid = (x: number, z: number): boolean => SOLID.some((s) => inside(x, z, s.within) || (s.clear !== undefined && inside(x, z, s.clear)));
const isTaken = (x: number, z: number): boolean => (isLandmarkGround(x, z) && !isSolid(x, z)) || isOnPolicePlot(x, z);
const cm = (v: number): number => Math.round(v * 100) / 100;
const seen = new Set<string>();
for (const area of WORLD_AREAS) {
  const dir = `public/city/${area.dir}`;
  for (const f of fs.readdirSync(dir)) {
    const m = /^(-?\d+)_(-?\d+)\.bin$/.exec(f);
    if (!m || seen.has(f)) continue;
    seen.add(f);
    if (seen.size % parts !== part) continue;
    const [ix, iz] = [+m[1], +m[2]];
    const [ox, oz] = [ix * TILE_SIZE + HALF, iz * TILE_SIZE + HALF];
    const data = buffer(dir + f);
    const [map, tile, rented] = [decodeTile(data), load(data, ix, iz, false), load(data, ix, iz, true)];
    if (tile.uneven || tile.heights.length !== HEIGHT_N * HEIGHT_N) continue; // shaped by hand, or finer already
    const keep: number[] = [];
    // The whole grid only where there is something: a large one shows at the coarse nodes
    const near = places.some((p) => Math.hypot(p.x - ox, p.z - oz) < 600) || Array.from({ length: HEIGHT_N * HEIGHT_N }, (_, k) => k).some((k) => isTaken(ox - HALF + Math.floor(k / HEIGHT_N) * HEIGHT_STEP, oz - HALF + (k % HEIGHT_N) * HEIGHT_STEP));
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const [x, z] = [ox - HALF + i * GRID, oz - HALF + j * GRID];
      if (isNearMap(x, z) || isLevel(x, z) || (near && isTaken(x, z))) keep.push(x, z, GRID);
    }
    for (let i = 0; i < HEIGHT_N; i++) for (let j = 0; j < HEIGHT_N; j++) {
      const k = i * HEIGHT_N + j;
      if (Math.abs(tile.heights[k] - map.heights[k]) > 0.01 || Math.abs(rented.heights[k] - map.heights[k]) > 0.01) keep.push(ox - HALF + i * HEIGHT_STEP, oz - HALF + j * HEIGHT_STEP, HEIGHT_STEP * 2);
    }
    for (const u of underpassesOf(ix, iz)) keep.push(u.ax + ox, u.az + oz, 50);
    const world = (p: ArrayLike<number>): number[] => Array.from(p, (v, i) => cm(v + (i % 2 ? oz : ox)));
    // Each tile of the mountains has a zero of its own
    const up = (v: number): number => cm(v + (tile.base ?? 0));
    const dug = ditches.get(`${ix}_${iz}`) ?? [];
    fs.writeSync(out, `${JSON.stringify({
      ix, iz, heights: Array.from(tile.heights, up), keep,
      water: tile.areas.filter((a) => a.kind === AREA.water).map((a) => a.rings.map(world)),
      lines: [
        ...tile.lines.filter((l) => l.kind !== LINE.stream).map((l) => [l.kind, widest(l), world(l.pts)]),
        // Ditches and trails stay too: kind 99
        ...Array.from({ length: dug.length / 10 }, (_, i) => [99, 2.4, world(dug.slice(i * 10, i * 10 + 4))]),
        ...(trailsOnTile(ix, iz)?.lines ?? []).map((l) => [99, TRAIL_HALF * 2, world(l)]),
      ],
      decks: tile.decks.map((d) => [d.kind, d.flags, widest(d), world(d.pts), d.y.map(up)]),
      houses: tile.buildings.filter((b) => !(b.flags & B_RAISED) && b.minHeight < 2).map((b) => [up(b.ground), cm(b.drop), world(b.rings[0])]),
    })}\n`);
  }
}
fs.closeSync(out);
