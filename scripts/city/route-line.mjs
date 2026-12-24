/**
 * The way a region of regions.mjs runs along -> its *-line.json: the quickest one there and back on the map, in
 * decimetres, with the OSM ways it is made of.
 *
 *   node scripts/city/route-line.mjs map.v8 scripts/city/trasa-sowie-line.json 28,301 37046,34363
 *
 * Both ends (hall coordinates) lie well inside the tiles of the regions it joins. Data © OpenStreetMap contributors, ODbL.
 */
import fs from 'node:fs';
import v8 from 'node:v8';
import { buildGraph, route } from './route.mjs';

const [, , input, out, ...ends] = process.argv;
const [from, to] = ends.map((p) => p.split(',').map(Number));
const graph = buildGraph(v8.deserialize(fs.readFileSync(input)).ways);
const line = (a, b) => {
  const { pts, by, names } = route(graph, a, b), ways = [];
  for (const w of by.slice(1)) if (ways.at(-1)?.[0] === w.id) ways.at(-1)[1]++; else ways.push([w.id, 1]);
  console.log(`${pts.length} points: ${names.join(' > ')}`);
  return { ways, pts: pts.flat().map((v) => Math.round(v * 10)) };
};
fs.writeFileSync(out, JSON.stringify({ there: line(from, to), back: line(to, from) }));
