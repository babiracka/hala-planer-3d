/**
 * A small area straight from the Overpass API, in the same form as `osm-extract.mjs` makes from a whole province.
 *
 *   node scripts/city/osm-overpass.mjs 52.386,16.755,52.448,16.855 poznan.v8     (south, west, north, east)
 *
 * One request of some 40 MB: for a few kilometres only. Data © OpenStreetMap contributors, ODbL. The output does not
 * belong in the repository.
 */
import fs from 'node:fs';
import v8 from 'node:v8';

const [, , bbox, outFile] = process.argv;
if (!/^[\d.]+(,[\d.]+){3}$/.test(bbox ?? '') || !outFile) throw new Error('usage: osm-overpass.mjs south,west,north,east out.v8');
// The ways of a relation are asked for without the box: rings that reach out of it have to close
const query = `[out:json][timeout:180];
way(${bbox})->.w; rel["type"~"^(multipolygon|building)$"](${bbox})->.r; way(r.r)->.m;
(.w;.m;); out body geom qt; .r out body qt;
(node["natural"="tree"](${bbox});node["traffic_calming"](${bbox});); out body qt;`;
const res = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: new URLSearchParams({ data: query }), headers: { 'User-Agent': 'city-tile-builder/1.0' } });
if (!res.ok) throw new Error(`HTTP ${res.status}`);
const { elements, remark, osm3s } = await res.json();
if (remark) throw new Error(remark); // out of time or memory: the answer is not complete

const ways = [], rels = [], trees = [], calming = [];
for (const e of elements) {
  const tags = e.tags ?? {};
  if (e.type === 'way') {
    if (e.geometry.length < 2) continue;
    const ll = new Float64Array(e.geometry.length * 2);
    e.geometry.forEach((p, i) => { ll[i * 2] = p.lon; ll[i * 2 + 1] = p.lat; });
    ways.push({ id: e.id, tags, ll, closed: e.nodes.length > 3 && e.nodes[0] === e.nodes.at(-1) });
  } else if (e.type === 'relation') rels.push({ id: e.id, tags, members: e.members.filter((m) => m.type === 'way').map((m) => [m.ref, m.role]) });
  else {
    if (tags.natural === 'tree') trees.push(e.lon, e.lat);
    if (tags.traffic_calming) calming.push([e.lon, e.lat, tags.traffic_calming]);
  }
}
ways.sort((a, b) => a.id - b.id);
rels.sort((a, b) => a.id - b.id);
fs.writeFileSync(outFile, v8.serialize({ ways, rels, trees: Float64Array.from(trees), calming }));
console.log(`${ways.length} ways, ${rels.length} relations, ${trees.length / 2} trees, ${calming.length} speed bumps, as of ${osm3s.timestamp_osm_base}`);
