/**
 * OpenStreetMap -> railway stations and halts for fast travel (src/travel/stations.json, read by src/travel/stops.ts).
 *
 *   node scripts/city/osm-extract.mjs dolnoslaskie.osm.pbf wroclaw.v8
 *   curl -o stations.osm.json https://overpass-api.de/api/interpreter --data-urlencode \
 *     'data=[out:json];nwr["railway"~"^(station|halt)$"](50.99,16.76,51.24,17.24);out center tags;'
 *   node scripts/city/build-stations.mjs wroclaw.v8 stations.osm.json        (or: poznan.v8 stations.osm.json poznan)
 *   node scripts/city/check-stations.mjs wroclaw.v8
 *
 * One post per station, [id, name, x, z]: beside the public street nearest to the station building (or, where
 * there is none, to the platforms), clear of the road, the tracks, the platforms and the walls.
 * Data © OpenStreetMap contributors, ODbL.
 */
import fs from 'node:fs';
import v8 from 'node:v8';
import { lonLatToHall } from '../../src/city/geo.ts';
import { LINE, PAVE } from '../../src/city/tileFormat.ts';
import { distanceTo, inRing, railGeometry } from './station-geometry.mjs';
import { blockedAt, groundAt, linesAt, root } from './street-tiles.mjs';
import { isOpen, withOthers } from './which-city.mjs';

const [, , extract, nodes] = process.argv;
const osm = v8.deserialize(fs.readFileSync(extract));
const read = (p) => JSON.parse(fs.readFileSync(`${root}/${p}`, 'utf8'));
const areas = read('src/discovery/areas.json');

/**
 * Where the entrance is, when the map alone would pick the wrong side. Główny: its building faces the square to the
 * -X (FRONT in landmarks/station.ts), and the OSM node lies on the tracks behind it
 */
const ENTRANCE = {
  'Wrocław Główny': [[-7606, 2701]],
  // Else one of four cars lands on a freight line the game has no trains on, or on a tram platform
  'Wrocław Wojszyce': [[-4260, 2851]],
  'Wrocław Szczepin': [[-9985, 4520]],
};

const inArea = (x, z) => areas.some((a) => a.parts.some((rings) => rings.reduce((c, r) => c !== inRing(x, z, r), false)));
const { streets, rails, platforms, buildings } = railGeometry(osm, lonLatToHall);

/** Metres from the middle of a track: a car that lands here is nowhere near the rails. Trams run in the street itself */
const RAIL_CLEAR = 14;
const TRAM_CLEAR = 4;
const PLATFORM_CLEAR = 3;

const slug = (s) => s.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const crossings = (ax, az, bx, bz) => {
  const side = (px, pz, qx, qz, rx, rz) => Math.sign((qx - px) * (rz - pz) - (qz - pz) * (rx - px));
  return rails.near(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz))
    .filter((r) => !r.tram && side(ax, az, bx, bz, r.ax, r.az) !== side(ax, az, bx, bz, r.bx, r.bz) && side(r.ax, r.az, r.bx, r.bz, ax, az) !== side(r.ax, r.az, r.bx, r.bz, bx, bz)).length;
};

function place(anchors) {
  let best = null;
  for (const [ax, az] of anchors) {
    for (const s of streets.near(ax - 350, az - 350, ax + 350, az + 350)) {
      const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
      const [ux, uz] = [(s.bx - s.ax) / len, (s.bz - s.az) / len];
      for (let t = 0; t <= len; t += 3) {
        const [cx, cz] = [s.ax + ux * t, s.az + uz * t];
        const far = Math.hypot(cx - ax, cz - az);
        if (best && far - 12 > best.cost) continue;
        for (const side of [1, -1]) for (const out of [0.9, 1.6, 2.6, 4]) {
          const x = Math.round((cx - uz * side * (s.half + out)) * 10) / 10;
          const z = Math.round((cz + ux * side * (s.half + out)) * 10) / 10;
          const d = Math.hypot(x - ax, z - az);
          // Each track between the entrance and the post costs a long walk round
          const cost = d + crossings(ax, az, x, z) * 80;
          if (best && cost >= best.cost) continue;
          const y = groundAt(x, z);
          if ([[0, 0], [0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]].some(([dx, dz]) => blockedAt(x + dx, z + dz, y, 2.9))) continue;
          if (Math.abs(groundAt(cx, cz) - y) > 0.6) continue;
          // As the game draws it: a car looks for asphalt or setts near the post
          if (!linesAt(cx, cz, 0).some((l) => l.s.kind >= LINE.service && !l.s.deck && (l.s.pave === PAVE.asphalt || l.s.pave === PAVE.setts) && l.d < l.s.w / 2)) continue;
          if (rails.near(x - 20, z - 20, x + 20, z + 20).some((r) => distanceTo(x, z, r) < (r.tram ? TRAM_CLEAR : RAIL_CLEAR))) continue;
          if (platforms.some((p) => p.distance(x, z) < PLATFORM_CLEAR)) continue;
          // No other street between the post and the one it belongs to
          if (streets.near(x - 8, z - 8, x + 8, z + 8).some((o) => distanceTo(x, z, o) < o.half + 0.5)) continue;
          best = { x, z, cost, street: s.name, off: d, kind: s.kind, over: crossings(ax, az, x, z) };
        }
      }
    }
  }
  return best;
}

const seen = new Set();
const out = [];
for (const e of JSON.parse(fs.readFileSync(nodes, 'utf8')).elements) {
  const name = e.tags.name?.trim();
  const c = e.center ?? e;
  const [x, z] = lonLatToHall(c.lon, c.lat);
  if (!name || seen.has(name) || !isOpen(x, z) || !inArea(x, z)) continue;
  seen.add(name);
  const near = (points, reach) => points.filter(([px, pz]) => Math.hypot(px - x, pz - z) < reach);
  const off = (b) => Math.min(...b.map(([px, pz]) => Math.hypot(px - x, pz - z)));
  const hall = buildings.map((b) => near(b, 200)).filter((b) => b.length).sort((a, b) => off(a) - off(b))[0];
  const platform = platforms.flatMap((p) => near(p.points, 250));
  const from = ENTRANCE[name] ? 'hand' : hall ? 'building' : platform.length ? 'platform' : 'node';
  const post = place(ENTRANCE[name] ?? hall ?? (platform.length ? platform : [[x, z]]));
  if (!post) { console.log(`LEFT OUT ${name}: no clear place beside a street`); continue; }
  console.log(`${name}: ${post.off.toFixed(0)} m from the ${from}, at ${post.street ?? 'an unnamed street'} [${post.kind}], ${post.over} tracks between (${post.x}, ${post.z})`);
  out.push([`pkp-${slug(name)}`, name, post.x, post.z]);
}
out.sort((a, b) => a[1].localeCompare(b[1], 'pl'));
fs.writeFileSync(`${root}/src/travel/stations.json`, `[\n${withOthers('src/travel/stations.json', out, (s) => s[2]).map((s) => JSON.stringify(s)).join(',\n')}\n]\n`);
console.log(`${out.length} stations`);
