/**
 * Are the station posts of src/travel/stations.json right? Loads the tiles the way the game does and asks the
 * game's own teleport where a car lands: never on tracks, a platform or in a building, and near enough to the
 * post to travel back.
 *
 *   node scripts/city/check-stations.mjs wroclaw.v8        (Node 22.18+)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import v8 from 'node:v8';
import { buildSync } from 'esbuild';
import { lonLatToHall } from '../../src/city/geo.ts';
import { distanceTo, railGeometry } from './station-geometry.mjs';
import { blockedAt, groundAt, root } from './street-tiles.mjs';

const { rails, platforms } = railGeometry(v8.deserialize(fs.readFileSync(process.argv[2])), lonLatToHall);
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'stations-')), 'game.mjs');
buildSync({
  stdin: {
    contents: `export * from './src/city/cityWorld'; export { buildTile } from './src/city/tileMesh'; export { decodeTile, TILE_SIZE } from './src/city/tileFormat';
      export { withLandmarks } from './src/city/landmarks/sites'; export { findStreetSpot } from './src/travel/teleport'; export { getSurfaceAt, Surface } from './src/utils/surfaces'; export { areaAt } from './src/city/bounds'; export { isOffRails } from './src/travel/offRails'; export { hasRails, loadTransit } from './src/traffic/transitSim';`,
    resolveDir: root, loader: 'ts',
  },
  bundle: true, format: 'esm', platform: 'node', outfile: out, define: { 'import.meta.env.BASE_URL': '"/"', 'import.meta.env.DEV': 'false' }, logLevel: 'error',
});
globalThis.window = globalThis;
const game = await import(out);
globalThis.fetch = async () => { const b = fs.readFileSync(path.join(root, 'public/transit-city.bin')); return new Response(b); };
game.loadTransit();
while (!game.hasRails()) await new Promise((ok) => setTimeout(ok, 20));

const T = game.TILE_SIZE;
const { rows } = JSON.parse(fs.readFileSync(path.join(root, 'public/city/index.json'), 'utf8'));
const keys = new Set(Object.entries(rows).flatMap(([i, list]) => list.map((j) => game.tileKey(Number(i), j))));
const loaded = new Set();
const load = (x, z) => {
  game.setCityIndex(game.areaAt(x, z).id, keys);
  for (let i = Math.floor((x - 140) / T); i <= Math.floor((x + 140) / T); i++) {
    for (let j = Math.floor((z - 140) / T); j <= Math.floor((z + 140) / T); j++) {
      const file = path.join(root, `public/city/${i}_${j}.bin`);
      const key = game.tileKey(i, j);
      if (loaded.has(key) || !fs.existsSync(file)) continue;
      loaded.add(key);
      const b = fs.readFileSync(file);
      game.addCityGround(key, game.buildTile(game.withLandmarks(game.decodeTile(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), i, j)));
    }
  }
};

const stations = JSON.parse(fs.readFileSync(path.join(root, 'src/travel/stations.json'), 'utf8'));
const others = JSON.parse(fs.readFileSync(path.join(root, 'src/travel/stops.json'), 'utf8')).map((s) => s[0]);
const ids = [...others, 'hall', 'tor-krzywa', 'tor-poznan', ...stations.map((s) => s[0])];
const bad = ids.length === new Set(ids).size ? [] : ['ids are not unique'];
let furthest = 0;
/** As much of the game's own collision as matters here: walls */
const SOLO = [-2.5, 0, 2.5];
/** With a trailer behind */
const TOWING = [...SOLO, -6, -9, -11];
const at_ = (x, z, rotY, u, v = 0) => [x + Math.sin(rotY) * u + Math.cos(rotY) * v, z + Math.cos(rotY) * u - Math.sin(rotY) * v];
const walls = (along) => (x, z, rotY) => along.every((u) => !game.isCityBuilding(...at_(x, z, rotY, u)));
/** Inside an outlined platform, or right beside one mapped as a line */
const onPlatform = (x, z) => platforms.some((p) => (p.closed ? p.distance(x, z) === 0 : p.distance(x, z) < 1.5));
for (const [, name, x, z] of stations) {
  load(x, z);
  const say = (what) => bad.push(`${name}: ${what}`);
  const why = blockedAt(x, z, groundAt(x, z), 2.9);
  if (why) say(`post: ${why}`);
  if (game.isCityBuilding(x, z)) say('post in a building');
  if (onPlatform(x, z)) say('post on a platform');
  // Four who set off together, and one towing a trailer
  for (const [skip, gap, along] of [[0, 9, SOLO], [1, 9, SOLO], [2, 9, SOLO], [3, 9, SOLO], [0, 16, TOWING]]) {
    const who = along === TOWING ? 'car with a trailer' : `car ${skip + 1}`;
    const spot = game.findStreetSpot({ x, z, skip, clear: game.isOffRails }, walls(along), gap);
    if (!spot) { say(`no place for ${who}`); continue; }
    const d = Math.hypot(spot.x - x, spot.z - z);
    if (skip === 0 && along === SOLO) furthest = Math.max(furthest, d);
    const at = `${who} (${spot.x.toFixed(0)}, ${spot.z.toFixed(0)})`;
    // Further than REACH_KEPT of TravelHud one cannot travel back
    if (skip === 0 && d > 22) say(`${at} lands ${d.toFixed(0)} m from the post`);
    const s = game.getSurfaceAt(spot.x, spot.z);
    if (s !== game.Surface.Asphalt && s !== game.Surface.Setts) say(`${at} is not on a street`);
    for (const u of along) {
      for (const v of [-0.9, 0, 0.9]) if (onPlatform(...at_(spot.x, spot.z, spot.rotY, u, v))) say(`${at} on a platform`);
      const [px, pz] = at_(spot.x, spot.z, spot.rotY, u);
      if (game.isCityBuilding(px, pz)) say(`${at} in a building`);
      if (rails.near(px - 4, pz - 4, px + 4, pz + 4).some((r) => distanceTo(px, pz, r) < (r.tram ? 1.6 : 3))) say(`${at} on tracks`);
    }
  }
}
console.log([...new Set(bad)].join('\n') || 'all good');
console.log(`${stations.length} stations, the first car lands at most ${furthest.toFixed(0)} m from its post`);
process.exitCode = bad.length ? 1 : 0;
