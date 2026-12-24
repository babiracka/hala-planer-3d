/**
 * OpenStreetMap -> the way of the driving test (src/licence/route.json, read by src/licence/route.ts): from the test
 * centre (WORD, ul. Łagiewnicka in Wrocław) round Tarnogaj and Gaj and back, as one may drive it.
 *
 *   curl -A osm-game-build -o exam.json 'https://router.project-osrm.org/route/v1/driving/17.05884,51.08189;17.04880,51.08010;17.05884,51.08189?overview=full&geometries=geojson&continue_straight=true'
 *   node scripts/city/build-exam.mjs exam.json
 *
 * [x, z] of every point (m, hall). Data © OpenStreetMap contributors, ODbL.
 */
import fs from 'node:fs';
import path from 'node:path';
import { lonLatToHall } from '../../src/city/geo.ts';
import { linesAt, root } from './street-tiles.mjs';

/** Points further apart are filled in: progress along the way is measured from point to point (m) */
const STEP = 12;
const { routes: [found] } = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const corners = found.geometry.coordinates.map(([lon, lat]) => lonLatToHall(lon, lat));
const way = [corners[0]];
for (const [x, z] of corners.slice(1)) {
  const [px, pz] = way[way.length - 1];
  const d = Math.hypot(x - px, z - pz);
  if (d < 1) continue;
  const n = Math.ceil(d / STEP);
  for (let i = 1; i <= n; i++) way.push([px + ((x - px) * i) / n, pz + ((z - pz) * i) / n]);
}
let length = 0;
way.forEach(([x, z], i) => {
  if (i) length += Math.hypot(x - way[i - 1][0], z - way[i - 1][1]);
  if (!linesAt(x, z, 4).length) console.warn(`off the streets of the tiles at ${Math.round(length)} m`, x.toFixed(1), z.toFixed(1));
});
fs.writeFileSync(path.join(root, 'src/licence/route.json'), `[\n${way.map((p) => JSON.stringify(p.map((v) => Math.round(v * 10) / 10))).join(',\n')}\n]\n`);
console.log(`${way.length} points, ${Math.round(length)} m`);
