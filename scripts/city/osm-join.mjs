/**
 * Puts maps of neighbouring areas (osm-extract.mjs, osm-overpass.mjs) together into one.
 *
 *   node scripts/city/osm-join.mjs out.v8 a.v8 b.v8 ...
 *
 * What is in several of them is taken once, a way from where more of it is.
 */
import fs from 'node:fs';
import v8 from 'node:v8';

const [, , outFile, ...files] = process.argv;
const maps = files.map((f) => v8.deserialize(fs.readFileSync(f)));
const ways = new Map(), rels = new Map(), lists = { calming: new Map(), stops: new Map(), points: new Map(), furniture: new Map() }, trees = new Map();
for (const m of maps) {
  for (const w of m.ways) if (!(ways.get(w.id)?.ll.length >= w.ll.length)) ways.set(w.id, w);
  for (const r of m.rels) if (!(rels.get(r.id)?.members.length >= r.members.length)) rels.set(r.id, r);
  for (const k in lists) for (const p of m[k] ?? []) lists[k].set(`${p[0]},${p[1]}`, p);
  for (let i = 0; i < m.trees.length; i += 2) trees.set(`${m.trees[i]},${m.trees[i + 1]}`, [m.trees[i], m.trees[i + 1]]);
}
const out = { trees: Float64Array.from([...trees.values()].flat()), ways: [...ways.values()], rels: [...rels.values()] };
for (const k in lists) out[k] = [...lists[k].values()];
fs.writeFileSync(outFile, v8.serialize(out));
console.log(`${out.ways.length} ways, ${out.rels.length} relations`);
