/**
 * The way a region of regions.mjs runs along -> its *-line.json: the quickest one there and back on the map, in
 * decimetres, with the OSM ways it is made of.
 *
 *   node scripts/city/route-line.mjs map.v8 scripts/city/trasa-sowie-line.json 28,301 37046,34363
 *
 *   node scripts/city/route-line.mjs wroclaw.v8 scripts/city/obwodnica-line.json -648,-746 -12512,-8391 -16322,-4928
 *
 * Points between the two ends are passed on the way, where the quickest one would run elsewhere. Both ends (hall coordinates) lie well inside the tiles of the regions it joins. Data © OpenStreetMap contributors, ODbL.
 */
import fs from 'node:fs';
import v8 from 'node:v8';
import { buildGraph, route } from './route.mjs';

const [, , input, out, ...ends] = process.argv;
const stops = ends.map((p) => p.split(',').map(Number));
const graph = buildGraph(v8.deserialize(fs.readFileSync(input)).ways);
const line = (via) => {
  const pts = [], by = [], names = [];
  for (let i = 1; i < via.length; i++) {
    const r = route(graph, via[i - 1], via[i]);
    if (r.pts.length < 2) throw new Error(`no way from ${via[i - 1]} to ${via[i]}`);
    pts.push(...r.pts.slice(i > 1 ? 1 : 0));
    by.push(...r.by.slice(1));
    names.push(...r.names);
  }
  const ways = [];
  for (const w of by) if (ways.at(-1)?.[0] === w.id) ways.at(-1)[1]++; else ways.push([w.id, 1]);
  console.log(`${pts.length} points: ${names.join(' > ')}`);
  return { ways, pts: pts.flat().map((v) => Math.round(v * 10)) };
};
fs.writeFileSync(out, JSON.stringify({ there: line(stops), back: line([...stops].reverse()) }));
