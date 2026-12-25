/**
 * Moves the tiles of a gap (the regions with `join` in regions.mjs) in among those of Wrocław.
 *
 *   node scripts/city/build-tiles.mjs wroclaw.v8 nmt-folder folder/obwodnica --region obwodnica
 *   node scripts/city/mend-tiles.mjs folder/obwodnica, level-rails.mjs, grade-streets.mjs, clear-streets.mjs, aerial.mjs
 *   node scripts/city/join-tiles.mjs folder/obwodnica
 *   node scripts/city/build-traffic.mjs && node scripts/city/build-gps.mjs
 *
 * Tiles that are there already stay as they are. To build the gap again, take back public/city first (git), or there is
 * no gap. A second run changes nothing but the stamp.
 */
import fs from 'node:fs';
import path from 'node:path';

const from = process.argv[2], city = path.join(import.meta.dirname, '../../public/city');
const read = (dir, f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
const index = read(city, 'index.json'), added = read(from, 'index.json');
const has = (i, j) => ['rows', 'edge'].some((part) => index[part][i]?.includes(j));
let count = 0;
for (const part of ['rows', 'edge']) for (const i in added[part]) for (const j of added[part][i]) {
  if (has(i, j)) continue;
  fs.copyFileSync(path.join(from, `${i}_${j}.bin`), path.join(city, `${i}_${j}.bin`));
  index[part][i] = [...(index[part][i] ?? []), j].sort((a, b) => a - b);
  count++;
}
index.v = Date.now().toString(36);
// The zoomed-out map
const map = read(city, 'overview.json'), more = read(from, 'overview.json');
for (const part of ['roads', 'rails', 'water']) {
  const known = new Set(map[part].map((p) => p.join()));
  map[part].push(...more[part].filter((p) => !known.has(p.join())));
}
fs.writeFileSync(path.join(city, 'index.json'), JSON.stringify(index));
fs.writeFileSync(path.join(city, 'overview.json'), JSON.stringify(map));
console.log(`${count} tiles joined`);
