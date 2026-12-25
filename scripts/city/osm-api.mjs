/**
 * A small area straight from the API of OpenStreetMap, in the same form as `osm-overpass.mjs` makes: for when no
 * Overpass server can be reached.
 *
 *   node scripts/city/osm-api.mjs 52.361,16.957,52.389,17.006 gokart.v8     (south, west, north, east)
 *
 * The box is cut up until every piece is small enough for the server, one request at a time: a few kilometres only.
 * Data © OpenStreetMap contributors, ODbL. The output does not belong in the repository.
 */
import fs from 'node:fs';
import v8 from 'node:v8';

const [, , bbox, outFile] = process.argv;
if (!/^[\d.]+(,[\d.]+){3}$/.test(bbox ?? '') || !outFile) throw new Error('usage: osm-api.mjs south,west,north,east out.v8');
const API = 'https://api.openstreetmap.org/api/0.6/';
const nodes = new Map(), ways = new Map(), rels = new Map();

/** false = too many nodes for one answer */
async function load(what) {
  const res = await fetch(API + what, { headers: { 'User-Agent': 'city-tile-builder/1.0' } });
  if (res.status === 400) return false;
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${what}`);
  for (const e of (await res.json()).elements) ({ node: nodes, way: ways, relation: rels })[e.type].set(e.id, e);
  return true;
}
async function box(s, w, n, e, depth = 0) {
  if (depth && await load(`map.json?bbox=${[w, s, e, n].map((v) => v.toFixed(7)).join(',')}`)) return;
  if (depth > 5) throw new Error('the box cannot be loaded');
  const [y, x] = [(s + n) / 2, (w + e) / 2];
  for (const q of [[s, w, y, x], [s, x, y, e], [y, w, n, x], [y, x, n, e]]) await box(...q, depth + 1);
}
await box(...bbox.split(',').map(Number));
// Rings that reach out of the box have to close
const wanted = [...rels.values()].filter((r) => ['multipolygon', 'building'].includes(r.tags?.type));
const missing = [...new Set(wanted.flatMap((r) => r.members.filter((m) => m.type === 'way' && !ways.has(m.ref)).map((m) => m.ref)))];
for (const id of missing) await load(`way/${id}/full.json`);

const trees = [], calming = [];
for (const { tags = {}, lon, lat } of [...nodes.values()].sort((a, b) => a.id - b.id)) {
  if (tags.natural === 'tree') trees.push(lon, lat);
  if (tags.traffic_calming) calming.push([lon, lat, tags.traffic_calming]);
}
const byId = (a, b) => a.id - b.id;
fs.writeFileSync(outFile, v8.serialize({
  ways: [...ways.values()].filter((w) => w.nodes.length > 1).sort(byId).map((w) => ({
    id: w.id, tags: w.tags ?? {}, ll: Float64Array.from(w.nodes.flatMap((n) => [nodes.get(n).lon, nodes.get(n).lat])),
    closed: w.nodes.length > 3 && w.nodes[0] === w.nodes.at(-1),
  })),
  rels: wanted.sort(byId).map((r) => ({ id: r.id, tags: r.tags, members: r.members.filter((m) => m.type === 'way').map((m) => [m.ref, m.role]) })),
  trees: Float64Array.from(trees), calming,
}));
console.log(`${ways.size} ways, ${wanted.length} relations (${missing.length} ways from outside the box), ${trees.length / 2} trees, ${calming.length} speed bumps`);
