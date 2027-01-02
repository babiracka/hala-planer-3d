/**
 * Roundabouts -> src/traffic/roundabouts.json: rows of x, z, radius of the lane's middle (m). On them one has the right
 * of way (src/traffic/rightOfWay.ts).
 *
 *   node scripts/city/build-roundabouts.mjs        (after build-tiles.mjs; Node 22.18+, reads only public/city)
 *
 * A roundabout is a short ring of one-way streets that is round and driven to the left. Small squares between the
 * carriageways of two wide streets are rings as well, but not round.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LINE } from '../../src/city/tileFormat.ts';
import { key, POZNAN_REGIONS, streetSegments } from './street-segments.mjs';

const MAX_LENGTH = 420;
const out = new Map();
for (const s of [...streetSegments(LINE.residential).values(), ...streetSegments(LINE.residential, undefined, POZNAN_REGIONS, true).values()]) {
  if (!s.one) continue;
  const k = key(...s.a);
  (out.get(k) ?? out.set(k, []).get(k)).push({ ...s, to: key(...s.b), len: Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) });
}
const found = [];
/** Round the ring from `first`, always as far to the left as there is a way */
function ring(first) {
  const pts = [first.a];
  let [e, len] = [first, first.len];
  for (let n = 0; n < 80 && len < MAX_LENGTH; n++) {
    pts.push(e.b);
    if (e.to === key(...first.a)) return pts.slice(0, -1);
    const [ux, uz] = [e.b[0] - e.a[0], e.b[1] - e.a[1]];
    const left = (f) => { const [vx, vz] = [f.b[0] - f.a[0], f.b[1] - f.a[1]]; return -Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz); };
    const next = (out.get(e.to) ?? []).filter((f) => left(f) < 1.3).sort((a, b) => left(b) - left(a))[0];
    if (!next) return null;
    e = next; len += e.len;
  }
  return null;
}
for (const list of out.values()) for (const first of list) {
  const pts = ring(first);
  if (!pts || pts.length < 6) continue;
  let [area, around] = [0, 0];
  pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; area += (p[0] * q[1] - q[0] * p[1]) / 2; around += Math.hypot(q[0] - p[0], q[1] - p[1]); });
  // To the left is below 0 here; 1 = a circle, a square has 0.79
  if (area >= 0 || (-area * 4 * Math.PI) / around ** 2 < 0.9) continue;
  let [x, z] = [0, 0];
  pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]) / around; x += ((p[0] + q[0]) / 2) * l; z += ((p[1] + q[1]) / 2) * l; });
  const r = around / 2 / Math.PI;
  if (!found.some((f) => Math.hypot(f[0] - x, f[1] - z) < 5)) found.push([x, z, r].map((v) => Math.round(v * 10) / 10));
}
found.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../src/traffic/roundabouts.json');
fs.writeFileSync(file, `[\n${found.map((f) => `  ${JSON.stringify(f)}`).join(',\n')}\n]\n`);
console.log({ roundabouts: found.length, radius: [Math.min(...found.map((f) => f[2])), Math.max(...found.map((f) => f[2]))] });
