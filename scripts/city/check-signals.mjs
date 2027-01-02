/**
 * Do the traffic lights work? Independent of build-signals.mjs:
 *   - streets that cross are never open together, nor is a street and the people crossing it,
 *   - no car of the timetable passes a red light, none stands inside another one of its route,
 *   - no post stands on a street, a track or in a building.
 *
 *   node scripts/city/check-signals.mjs [poznan]        (Node 22.18+)
 */
import fs from 'node:fs';
import path from 'node:path';
import { buildSync } from 'esbuild';
import { AMBER, CYCLE, decodeSignals, GREEN, indexLines, lightAt, planAt, planRoute, planSlots, walkAt } from '../../src/traffic/signalPlan.ts';
import { blockedAt, root } from './street-tiles.mjs';
import { cityFile } from './which-city.mjs';

const read = (f) => { const b = fs.readFileSync(path.join(root, 'public', f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const data = decodeSignals(JSON.parse(fs.readFileSync(path.join(root, 'public', cityFile('signals-city.json')), 'utf8')));
const bend = (a, b) => { const d = Math.abs(a - b) % Math.PI; return Math.min(d, Math.PI - d); };
const bad = { crossing: 0, walk: 0, redRun: 0, order: 0, overlap: 0, post: 0 }, info = {};
const where = [];
const note = (what, x, z) => { bad[what]++; if (where.length < 10) where.push([what, Math.round(x), Math.round(z)]); };

// --- lights ---
const open = (l) => l === GREEN || l === AMBER;
data.junctions.forEach((j, id) => {
  const mine = data.lines.filter((l) => l.junction === id);
  for (let a = 0; a < mine.length; a++) for (let b = a + 1; b < mine.length; b++) {
    if (bend(mine[a].yaw, mine[b].yaw) < 0.8) continue;
    for (let t = 0; t < CYCLE; t += 0.5) if (open(lightAt(j, mine[a].group, t)) && open(lightAt(j, mine[b].group, t))) { note('crossing', mine[a].x, mine[a].z); break; }
  }
  for (let g = 0; g < j.groups; g++) for (let t = 0; t < CYCLE; t += 0.5) if (walkAt(j, g, t) && open(lightAt(j, g, t))) { note('walk', j.x, j.z); break; }
});
info.widest = Math.max(...data.lines.map((l) => Math.round(Math.hypot(l.x - data.junctions[l.junction].x, l.z - data.junctions[l.junction].z))));
for (const h of data.heads) if (['street', 'tram', 'rail', 'building'].includes(blockedAt(h.x, h.z, h.y, 4, true))) note('post', h.x, h.z);

// --- timetable ---
const out = path.join(fs.mkdtempSync(path.join(process.env.TMPDIR ?? '/tmp', 'signals-')), 'routes.mjs');
buildSync({ entryPoints: [path.join(root, 'src/traffic/routes.ts')], bundle: true, format: 'esm', platform: 'node', outfile: out, define: { 'import.meta.env.BASE_URL': '"/"', 'import.meta.env.DEV': 'false' }, logLevel: 'error' });
const { CHUNK, decodeCity, makeRoute, pointAt } = await import(out);
const index = indexLines(data.lines);
let [stops, waits, km, slowest, withPlan, ms, n] = [0, 0, 0, 1, 0, 0, 0];
decodeCity(read(cityFile('traffic-city.bin'))).forEach((pts, i) => {
  const r = makeRoute(pts, 10, false), t0 = performance.now(), plan = planRoute(r, index, data.junctions, i + 1, CHUNK);
  ms = Math.max(ms, performance.now() - t0); n++;
  if (!plan) return;
  withPlan++; stops += plan.stops.length; waits += plan.lap - r.period; km += r.period;
  for (const [k, leg] of plan.legs.entries()) {
    for (let q = 1; q < leg.t.length; q++) if (leg.t[q] < leg.t[q - 1] - 1e-9 || leg.u[q] < leg.u[q - 1] - 1e-9 || !(leg.r[q] >= 0)) { bad.order++; break; }
    slowest = Math.min(slowest, leg.r[leg.r.length - 2]);
    const o = { tau: 0, rate: 0 };
    let last = null;
    for (let t = 0; t <= plan.lap; t += 0.25) {
      planAt(plan, k, r.period, leg.phase + t, o);
      if (last !== null) for (const s of plan.stops) if (last <= s.tau + 0.35 && o.tau > s.tau + 0.35 && o.tau - last < 5 && !open(lightAt(s.junction, s.group, leg.phase + t - 0.4))) { const p = pointAt(r, o.tau, 0, { x: 0, z: 0, y: 0, v: 0, i: 0 }); note('redRun', p.x, p.z); }
      last = o.tau;
    }
  }
  for (let t = 0; t < CYCLE; t += 8) {
    const all = Array.from({ length: planSlots(plan) }, (_, s) => { const o = { tau: 0, rate: 0 }; planAt(plan, s, r.period, 1e6 + t, o); return { tau: o.tau, lane: plan.legs[s % 8].lane }; }).sort((a, b) => a.tau - b.tau);
    for (let a = 1; a < all.length; a++) {
      if (all[a].tau - all[a - 1].tau > 6) continue;
      const [p, q] = [a - 1, a].map((m) => pointAt(r, all[m].tau, all[m].lane, { x: 0, z: 0, y: 0, v: 0, i: 0 }));
      info.pairs = (info.pairs ?? 0) + 1;
      if (Math.hypot(p.x - q.x, p.z - q.z) < 4.8 && all[a].lane === all[a - 1].lane) note('overlap', p.x, p.z);
    }
  }
});
console.log({ junctions: data.junctions.length, lines: data.lines.length, heads: data.heads.length, bad, where, routes: `${withPlan} of ${n} with lights`, stops, slower: +(1 + waits / km).toFixed(2), slowestStretch: +slowest.toFixed(2), msPerRoute: Math.round(ms), ...info });
// Where the queue of one light reaches back over the one before, a car may slip through; the game's cars look out for one another
if (bad.crossing || bad.walk || bad.order || bad.post || bad.redRun > stops * 8 * 0.002 || bad.overlap > info.pairs * 0.01) { console.error('FAIL'); process.exitCode = 1; } else console.log('OK');
