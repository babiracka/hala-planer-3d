/**
 * Writes src/chameleon/areas.json: where a round of "Kameleon" may be played. Parts of the city about a kilometre
 * across with the densest traffic, places on their streets to start from, and stops to drive past.
 *
 *   node scripts/city/build-chameleon.mjs        (Node 22.18+; after a change of the traffic, the lights or the stops)
 *
 * Data © OpenStreetMap contributors, ODbL.
 */
import fs from 'node:fs';
import path from 'node:path';
import { buildSync } from 'esbuild';
import { decodeSignals } from '../../src/traffic/signalPlan.ts';
import { blockedAt, root } from './street-tiles.mjs';

const RADIUS = 500;
const AREAS = 8;
/** Between the middles of two areas (m) */
const APART = 1100;
const SPOTS = 24;
const read = (f) => { const b = fs.readFileSync(path.join(root, 'public', f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const out = path.join(fs.mkdtempSync(path.join(process.env.TMPDIR ?? '/tmp', 'chameleon-')), 'routes.mjs');
buildSync({ entryPoints: [path.join(root, 'src/traffic/routes.ts')], bundle: true, format: 'esm', platform: 'node', outfile: out, define: { 'import.meta.env.BASE_URL': '"/"', 'import.meta.env.DEV': 'false' }, logLevel: 'error' });
const { decodeCity, makeRoute } = await import(out);
const { lines } = decodeSignals(JSON.parse(fs.readFileSync(path.join(root, 'public/signals-city.json'), 'utf8')));
const stops = JSON.parse(fs.readFileSync(path.join(root, 'src/travel/stops.json'), 'utf8'))
  .map(([, name, , p]) => ({ name, posts: Array.from({ length: p.length / 3 }, (_, i) => [p[i * 3], p[i * 3 + 1]]) }));

/** Points of the lanes, each with the seconds a car spends there */
const points = decodeCity(read('traffic-city.bin')).flatMap((pts) => {
  const r = makeRoute(pts, 10);
  return Array.from({ length: r.n - 1 }, (_, i) => ({
    x: r.x[i], z: r.z[i], y: r.y[i], v: r.v[i], dt: r.t[i + 1] - r.t[i], yaw: Math.atan2(r.x[i + 1] - r.x[i], r.z[i + 1] - r.z[i]),
    last: Math.atan2(r.x[i] - r.x[i ? i - 1 : r.n - 2], r.z[i] - r.z[i ? i - 1 : r.n - 2]),
  }));
});
const GRID = 100;
const cells = new Map();
for (const p of points) {
  const key = `${Math.floor(p.x / GRID)},${Math.floor(p.z / GRID)}`;
  cells.set(key, [...(cells.get(key) ?? []), p]);
}
const within = (x, z, r) => {
  const found = [];
  for (let i = Math.floor((x - r) / GRID); i <= (x + r) / GRID; i++) for (let j = Math.floor((z - r) / GRID); j <= (z + r) / GRID; j++) {
    for (const p of cells.get(`${i},${j}`) ?? []) if (Math.hypot(p.x - x, p.z - z) < r) found.push(p);
  }
  return found;
};
/** Next to the lane, or the stop is on some other street */
const stopsIn = (x, z) => stops.flatMap(({ name, posts }) => {
  const near = posts.filter((p) => Math.hypot(p[0] - x, p[1] - z) < RADIUS * 0.95)
    .map((p) => { const l = within(p[0], p[1], 14).sort((a, b) => Math.hypot(a.x - p[0], a.z - p[1]) - Math.hypot(b.x - p[0], b.z - p[1]))[0]; return l && [Math.round(l.x), Math.round(l.z)]; })
    .filter(Boolean);
  return near.length ? [{ name, at: near[0] }] : [];
});

const middles = [...cells.keys()].map((key) => { const [i, j] = key.split(',').map(Number); return [(i + 0.5) * GRID, (j + 0.5) * GRID]; })
  .map(([x, z]) => ({ x, z, cars: within(x, z, RADIUS).reduce((s, p) => s + p.dt, 0) / 10 }))
  .sort((a, b) => b.cars - a.cars);
const areas = [];
for (const m of middles) {
  if (areas.length >= AREAS) break;
  if (areas.some((a) => Math.hypot(a.x - m.x, a.z - m.z) < APART)) continue;
  const goals = stopsIn(m.x, m.z);
  if (goals.length < 6) continue;
  // Straight, away from the lights, neither on a bridge nor under one
  const good = within(m.x, m.z, RADIUS).filter((p) => p.v > 9 && Math.cos(p.yaw - p.last) > 0.998 && blockedAt(p.x, p.z, p.y, 4) === 'street'
    && !lines.some((l) => Math.hypot(l.x - p.x, l.z - p.z) < 35));
  const spots = [];
  // The one furthest from those there are, so that they cover the area
  while (spots.length < SPOTS && good.length) {
    const away = (p) => Math.min(...spots.map((s) => Math.hypot(s.x - p.x, s.z - p.z)), 9999);
    const next = good.reduce((a, b) => (away(b) > away(a) ? b : a));
    if (away(next) < 45) break;
    spots.push(next);
  }
  if (spots.length < 18) continue;
  const name = goals.reduce((a, b) => (Math.hypot(a.at[0] - m.x, a.at[1] - m.z) < Math.hypot(b.at[0] - m.x, b.at[1] - m.z) ? a : b)).name;
  areas.push({ name, x: m.x, z: m.z, cars: m.cars, spots: spots.map((s) => [+s.x.toFixed(1), +s.z.toFixed(1), +s.yaw.toFixed(3), +s.y.toFixed(1)]), goals: goals.map((g) => [g.name, ...g.at]) });
}
for (const a of areas) console.log(a.name, a.x, a.z, `${Math.round(a.cars)} cars`, `${a.spots.length} spots`, a.goals.map((g) => g[0]).join(', '));
fs.writeFileSync(path.join(root, 'src/chameleon/areas.json'), `[\n${areas.map(({ cars: _, ...a }) => JSON.stringify(a)).join(',\n')}\n]\n`);
