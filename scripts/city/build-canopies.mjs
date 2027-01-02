/**
 * Finished tiles -> outlines of the roofs over the pumps (src/fuel/canopies.json, read by src/fuel/canopy.ts).
 * After build-fuel.mjs; needs no inputs from outside.
 *
 *   node scripts/city/build-canopies.mjs
 *
 * For each station under a roof of the map: { id: [underside, top, x0, z0, x1, z1 ...] }, heights above the ground at the
 * station, points in its local axes (see `Station`), counter-clockwise in x, z.
 */
import fs from 'node:fs';
import path from 'node:path';
import { roofOver, root, useRegions } from './street-tiles.mjs';

useRegions('sowie/', 'poznan/', 'gokart/', 'poznan-miasto/', 'trasa/', 'trasa-sowie/', 'krzywa/', 'trasa-krzywa/');
const out = {};
for (const [id, x, z, rot, , own] of JSON.parse(fs.readFileSync(path.join(root, 'src/fuel/stations.json'), 'utf8'))) {
  if (own) continue;
  const roof = roofOver(x, z);
  if (!roof) { console.log('NO ROOF', id); continue; }
  const [c, s] = [Math.cos(rot), Math.sin(rot)], pts = [];
  for (let i = 0; i < roof.ring.length; i += 2) {
    const [dx, dz] = [roof.ring[i] - x, roof.ring[i + 1] - z];
    pts.push([dx * c - dz * s, dx * s + dz * c]);
  }
  const area = pts.reduce((a, p, i) => { const q = pts[(i + 1) % pts.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0);
  if (area < 0) pts.reverse();
  out[id] = [roof.y0, roof.y1, ...pts.flat()].map((v) => Math.round(v * 100) / 100);
}
fs.writeFileSync(path.join(root, 'src/fuel/canopies.json'), `{\n${Object.entries(out).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',\n')}\n}\n`);
console.log({ canopies: Object.keys(out).length });
