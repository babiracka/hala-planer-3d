/**
 * OpenStreetMap -> bus and tram stops for fast travel (src/travel/stops.json, read by src/travel/stops.ts).
 *
 *   node scripts/city/osm-extract.mjs dolnoslaskie.osm.pbf wroclaw.v8
 *   node scripts/city/build-stops.mjs wroclaw.v8
 *
 * The game itself leaves out those on the hand-made maps. Posts of one name standing close together are one stop: [id, name, 1 bus | 2 tram | 3 both, [x, z, shelter, …]].
 * Data © OpenStreetMap contributors, ODbL.
 */
import fs from 'node:fs';
import v8 from 'node:v8';
import { lonLatToHall } from '../../src/city/geo.ts';
import { TILE_SIZE } from '../../src/city/tileFormat.ts';

const { stops } = v8.deserialize(fs.readFileSync(process.argv[2]));
const read = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), 'utf8'));
const { rows } = read('../../public/city/index.json');
const areas = read('../../src/discovery/areas.json');
/** Posts of one name further apart than this are different stops (every village has its "Szkoła") */
const JOIN = 260;

const inside = (rings, x, z) => {
  let c = false;
  for (const r of rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c;
  }
  return c;
};
const inArea = (x, z) => areas.some((a) => a.parts.some((p) => inside(p, x, z)));

const all = stops.flatMap(([lon, lat, t]) => {
  const [x, z] = lonLatToHall(lon, lat);
  if (!rows[Math.floor(x / TILE_SIZE)]?.includes(Math.floor(z / TILE_SIZE)) || !inArea(x, z)) return [];
  const tram = t.tram === 'yes' || t.railway === 'tram_stop';
  const bus = t.bus === 'yes' || t.highway === 'bus_stop';
  if (!tram && !bus && t.train === 'yes') return [];
  // "Galeria Dominikańska 03" is just a bay of the stop. Where the vehicle stops is on the road or the track: it only tells the name and the kind
  return [{ x, z, name: t.name?.trim().replace(/ (0\d|1[01])$/, ''), kind: (bus ? 1 : 0) | (tram ? 2 : 0), shelter: t.shelter === 'yes', onRoad: t.public_transport === 'stop_position' }];
});

const named = all.filter((s) => s.name).sort((a, b) => a.name.localeCompare(b.name, 'pl') || a.x - b.x || a.z - b.z);
/** Mapped twice, once with a hyphen and once with a dash: still one stop */
const same = (a, b) => a.replace(/–/g, '-') === b.replace(/–/g, '-');
const groups = [];
for (const s of named) {
  const near = groups.filter((g) => same(g.name, s.name) && g.posts.some((p) => Math.hypot(p.x - s.x, p.z - s.z) < JOIN));
  const g = near[0] ?? { name: s.name, posts: [] };
  if (!near.length) groups.push(g);
  for (const other of near.slice(1)) { g.posts.push(...other.posts); groups.splice(groups.indexOf(other), 1); }
  g.posts.push(s);
}

const ids = new Set();
const out = groups.map((g) => {
  const real = g.posts.filter((p) => !p.onRoad);
  const kind = g.posts.reduce((k, p) => k | p.kind, 0) || 1;
  const posts = [];
  for (const p of real.length ? real : g.posts) if (!posts.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < 8)) posts.push(p);
  // The id comes from the place, so it survives a rebuild
  const [a] = posts;
  let id = `${Math.round(a.x / 100)}_${Math.round(a.z / 100)}`;
  while (ids.has(id)) id += 'b';
  ids.add(id);
  return [id, g.name, kind, posts.flatMap((p) => [Math.round(p.x), Math.round(p.z), p.shelter ? 1 : 0])];
});
fs.writeFileSync(new URL('../../src/travel/stops.json', import.meta.url), `[\n${out.map((s) => JSON.stringify(s)).join(',\n')}\n]\n`);
console.log(`${out.length} stops, ${out.reduce((n, s) => n + s[3].length / 3, 0)} posts, ${out.filter((s) => s[2] & 2).length} with trams, ${out.filter((s) => s[3].filter((_, i) => i % 3 === 2).some(Boolean)).length} with a shelter`);
