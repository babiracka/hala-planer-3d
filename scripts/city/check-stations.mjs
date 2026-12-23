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
const free = (x, z, rotY) => [-2.5, 0, 2.5].every((u) => !game.isCityBuilding(x + Math.sin(rotY) * u, z + Math.cos(rotY) * u));
for (const [, name, x, z] of stations) {
  load(x, z);
  const say = (what) => bad.push(`${name}: ${what}`);
  const why = blockedAt(x, z, groundAt(x, z), 2.9);
  if (why) say(`post: ${why}`);
  if (game.isCityBuilding(x, z)) say('post in a building');
  if (platforms.some((p) => p.distance(x, z) < 2)) say('post on a platform');
  // Four who set off together
  for (let skip = 0; skip < 4; skip++) {
    const spot = game.findStreetSpot({ x, z, skip, clear: game.isOffRails }, free);
    if (!spot) { say(`no place for car ${skip + 1}`); continue; }
    const d = Math.hypot(spot.x - x, spot.z - z);
    if (skip === 0) furthest = Math.max(furthest, d);
    const at = `car ${skip + 1} (${spot.x.toFixed(0)}, ${spot.z.toFixed(0)})`;
    if (skip === 0 && d > 20) say(`${at} lands ${d.toFixed(0)} m from the post`);
    const s = game.getSurfaceAt(spot.x, spot.z);
    if (s !== game.Surface.Asphalt && s !== game.Surface.Setts) say(`${at} is not on a street`);
    // Front, middle and back of a car
    for (const u of [-2.5, 0, 2.5]) {
      const [px, pz] = [spot.x + Math.sin(spot.rotY) * u, spot.z + Math.cos(spot.rotY) * u];
      if (game.isCityBuilding(px, pz)) say(`${at} in a building`);
      if (platforms.some((p) => p.distance(px, pz) === 0)) say(`${at} on a platform`);
      if (rails.near(px - 4, pz - 4, px + 4, pz + 4).some((r) => distanceTo(px, pz, r) < (r.tram ? 1.6 : 3))) say(`${at} on ${'tracks'}`);
    }
  }
}
console.log([...new Set(bad)].join('\n') || 'all good');
console.log(`${stations.length} stations, the first car lands at most ${furthest.toFixed(0)} m from its post`);
process.exitCode = bad.length ? 1 : 0;
