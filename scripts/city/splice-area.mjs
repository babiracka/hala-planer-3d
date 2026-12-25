/**
 * Keeps what a build script made in some tiles only, and puts back everything else as it was in git. For new tiles in an
 * old city: a newer map would otherwise move lamps and benches everywhere.
 *
 *   node scripts/city/splice-area.mjs public/lamps-city.bin bielany        (right after the script that wrote the file)
 *
 * Knows: lamps-city, furniture-city and signs-city.bin, signals-city.json, stops.json, stations.json (of src/travel and src/fuel).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { decodeLamps, encodeLamps } from '../../src/city/lampFormat.ts';
import { TILE_SIZE as T } from '../../src/city/tileFormat.ts';
import { BIELANY } from './regions.mjs';

const AREAS = { bielany: BIELANY }, [, , file, name] = process.argv, area = AREAS[name];
if (!area) throw new Error('usage: splice-area.mjs file area');
const root = path.join(import.meta.dirname, '../..');
const inside = (x, z) => { const r = area[Math.floor(z / T)], i = Math.floor(x / T); return !!r && i >= r[0] && i <= r[1]; };
const old = execFileSync('git', ['show', `HEAD:${file}`], { cwd: root, maxBuffer: 1 << 28 }), now = fs.readFileSync(path.join(root, file));
const buffer = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
const join = (a, b, at) => [...a.filter((v) => !inside(...at(v))), ...b.filter((v) => inside(...at(v)))];
let out, count;
if (file.endsWith('.bin')) {
  const mid = ([k]) => k.split('_').map((v) => (+v + 0.5) * T), all = join([...decodeLamps(buffer(old))], [...decodeLamps(buffer(now))], mid);
  out = encodeLamps(new Map(all));
  count = all.filter((v) => inside(...mid(v))).length;
} else {
  const [a, b] = [old, now].map((v) => JSON.parse(v.toString('utf8')));
  if (a.junctions) {
    const lists = { junctions: [], lines: [], heads: [] }, id = { lines: 5, heads: 5 };
    for (const [from, mine] of [[a, false], [b, true]]) {
      const ids = new Map();
      from.junctions.forEach((j, i) => { if (inside(j[0], j[1]) === mine) { ids.set(i, lists.junctions.length); lists.junctions.push(j); } });
      for (const k in id) for (const l of from[k]) if (ids.has(l[id[k]])) lists[k].push(l.with(id[k], ids.get(l[id[k]])));
    }
    out = JSON.stringify(lists);
    count = lists.junctions.filter((j) => inside(j[0], j[1])).length;
  } else {
    const at = (r) => (Array.isArray(r[3]) ? r[3] : typeof r[1] === 'string' ? r.slice(2) : r.slice(1)).slice(0, 2), all = join(a, b, at);
    if (file.includes('/travel/')) all.sort((p, q) => p[1].localeCompare(q[1], 'pl')); else all.sort((p, q) => p[0].localeCompare(q[0], 'en', { numeric: true }));
    // One row to a line, as the scripts write them
    out = `[\n${all.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`;
    count = all.filter((r) => inside(...at(r))).length;
  }
}
fs.writeFileSync(path.join(root, file), out);
console.log(`${file}: ${count} there, the rest as before`);
