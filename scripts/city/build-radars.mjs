/**
 * Speed cameras -> src/police/radars.json (read by src/police/radars.ts).
 *
 *   node scripts/city/build-radars.mjs        (after build-traffic.mjs and build-stops.mjs)
 *
 * Records of speed belong to a camera's number, so a camera that is in the file already stays as it is: the
 * script only adds new ones at the end. Delete the file by hand to start from nothing (everybody's records go).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { siteDistance } from '../../src/city/bounds.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(root, 'src/police/radars.json');
const APART = 2000;
/** Metres of straight road before and after */
const STRAIGHT = 45;
/** Speed of the traffic (build-traffic.mjs) -> speed limit */
const limitOf = (v) => (v > 20 ? 120 : v > 16 ? 70 : 50);

const file = fs.readFileSync(path.join(root, 'public/traffic-city.bin'));
const d = new DataView(file.buffer, file.byteOffset, file.length);
let o = 4;
const routes = Array.from({ length: d.getUint32(0, true) }, () => {
  const n = d.getUint32(o, true);
  let [x, z] = [d.getInt32(o + 4, true), d.getInt32(o + 8, true)];
  o += 12;
  const pts = Array.from({ length: n }, () => {
    x += d.getInt16(o, true); z += d.getInt16(o + 2, true); o += 8;
    return { x: x / 100, z: z / 100, y: d.getInt16(o - 4, true) / 100, v: d.getUint8(o - 1) / 5 };
  });
  // A long straight stretch has points at its ends only
  return pts.flatMap((p, i) => {
    const q = pts[(i + 1) % n];
    const k = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / 25));
    return Array.from({ length: k }, (_, j) => ({ x: p.x + ((q.x - p.x) * j) / k, z: p.z + ((q.z - p.z) * j) / k, y: p.y + ((q.y - p.y) * j) / k, v: p.v }));
  });
});
const lines = JSON.parse(fs.readFileSync(path.join(root, 'public/signals-city.json'), 'utf8')).lines;
const stops = JSON.parse(fs.readFileSync(path.join(root, 'src/travel/stops.json'), 'utf8'))
  .map(([, name, , posts]) => ({ name, x: posts[0], z: posts[1] }));

const hash = (a) => { let h = Math.imul(a ^ 6707, 0x9e3779b1); h = Math.imul(h ^ (h >>> 15), 0xc2b2ae35); return (h ^ (h >>> 13)) >>> 0; };
const candidates = [];
routes.forEach((r, ri) => {
  const n = r.length;
  for (let i = 0; i < n; i++) {
    const p = r[i];
    if (p.v < 12) continue;
    const heading = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);
    const own = heading(p, r[(i + 1) % n]);
    let ok = true;
    for (const s of [1, -1]) {
      let way = 0;
      for (let j = i; way < STRAIGHT && ok; j += s) {
        const [a, b] = [r[(j + n) % n], r[(j + s + n) % n]];
        way += Math.hypot(b.x - a.x, b.z - a.z);
        const turn = (s === 1 ? heading(a, b) : heading(b, a)) - own;
        if (Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) > 0.12 || b.v !== p.v) ok = false;
      }
    }
    if (ok) candidates.push({ x: p.x, z: p.z, y: p.y, yaw: own, limit: limitOf(p.v), rank: hash(ri * 100003 + i) });
  }
});
candidates.sort((a, b) => a.rank - b.rank);
const free = candidates.filter((c) => !lines.some(([x, z]) => Math.hypot(x - c.x, z - c.z) < 40));

const rows = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : [];
const taken = rows.map(([, x, z]) => ({ x, z }));
const names = new Set(rows.map(([name]) => name));
// One right outside the estate, to be found on the first drive
if (!rows.length) free.unshift(free.filter((c) => siteDistance(c.x, c.z) > 200).reduce((a, b) => (siteDistance(a.x, a.z) < siteDistance(b.x, b.z) ? a : b)));
for (const c of free) {
  if (taken.some((t) => Math.hypot(t.x - c.x, t.z - c.z) < APART)) continue;
  const near = stops.map((s) => ({ s, d: Math.hypot(s.x - c.x, s.z - c.z) })).sort((a, b) => a.d - b.d).find(({ s }) => !names.has(s.name));
  taken.push(c);
  names.add(near.s.name);
  rows.push([near.s.name, Math.round(c.x * 10) / 10, Math.round(c.z * 10) / 10, Math.round(c.y * 10) / 10, Math.round(c.yaw * 1000) / 1000, c.limit]);
}
fs.writeFileSync(OUT, `[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`);
console.log(`${rows.length} cameras`);
