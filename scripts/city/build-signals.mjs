/**
 * Traffic lights -> public/signals-city.json (read by src/traffic/signals.ts).
 *
 *   node scripts/city/osm-extract.mjs dolnoslaskie.osm.pbf wroclaw.v8
 *   node scripts/city/build-signals.mjs wroclaw.v8 (or: poznan.v8 poznan)        (after build-tiles, build-transit and build-lamps; needs Node 22.18+)
 *
 * Only where OpenStreetMap has them: `highway=traffic_signals` lies on the way at the stop line, crossings with lights
 * on the street they cross.
 *   1. every light is followed along its street to the junction it belongs to; junctions close by share one controller,
 *   2. the streets of a junction fall into groups by direction: what crosses is never green together,
 *   3. of all delays of the cycle each junction gets the one that lets most trams through on green (they pass every
 *      240 s, three cycles, so always at the same second),
 *   4. posts stand to the right of the stop line and at both ends of the crossings, checked against the finished tiles.
 * Data © OpenStreetMap contributors, ODbL.
 */
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import { lonLatToHall } from '../../src/city/geo.ts';
import { decodeLamps, LAMP_N } from '../../src/city/lampFormat.ts';
import { L_ONEWAY, LINE } from '../../src/city/tileFormat.ts';
import { CYCLE, GREEN, lightAt } from '../../src/traffic/signalPlan.ts';
import { decodeTransit, timetableOf, trackOf } from '../../src/traffic/transitRoute.ts';
import { blockedAt, deckAt, groundAt, linesAt, root, tileOf } from './street-tiles.mjs';
import { cityFile } from './which-city.mjs';

const { ways, points } = v8.deserialize(fs.readFileSync(process.argv[2]));
const read = (f) => { const b = fs.readFileSync(path.join(root, 'public', f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const RANK = { motorway: 6, trunk: 5, primary: 4, secondary: 3, tertiary: 2, residential: 1, unclassified: 1, road: 1, living_street: 1, busway: 1 };

// --- streets as a graph --------------------------------------------------------
const nodes = new Map(); // key -> { x, z, arms: [{ to, rank, go }] }
const key = (lon, lat) => `${lon.toFixed(7)},${lat.toFixed(7)}`;
for (const w of ways) {
  const t = w.tags, rank = RANK[(t.highway ?? '').replace('_link', '')];
  if (!rank || t.area === 'yes' || (t.tunnel === 'yes' && Number(t.layer) < 0)) continue;
  const one = t.oneway === 'yes' || t.junction === 'roundabout' ? 1 : t.oneway === '-1' ? -1 : 0;
  const at = (i) => { const k = key(w.ll[i], w.ll[i + 1]); let n = nodes.get(k); if (!n) { const [x, z] = lonLatToHall(w.ll[i], w.ll[i + 1]); nodes.set(k, (n = { x, z, arms: [] })); } return n; };
  // `go`: +1 = in the direction of the way
  for (let i = 0; i + 3 < w.ll.length; i += 2) { const [a, b] = [at(i), at(i + 2)]; if (a === b) continue; a.arms.push({ to: b, rank, open: one >= 0, along: 1 }); b.arms.push({ to: a, rank, open: one <= 0, along: -1 }); }
}
const opens = (a, b) => a.arms.some((e) => e.to === b && e.open);
const isJunction = (n) => new Set(n.arms.map((e) => e.to)).size > 2;
const dirOf = (a, b) => { const l = Math.hypot(b.x - a.x, b.z - a.z) || 1; return [(b.x - a.x) / l, (b.z - a.z) / l]; };
/** On from `a` over `b` along the street: calls fn(node, metres, previous) until it returns true, a junction or the limit is reached */
function follow(a, b, limit, fn) {
  let m = Math.hypot(b.x - a.x, b.z - a.z);
  for (let i = 0; i < 60 && m <= limit; i++) {
    if (fn(b, m, a) || isJunction(b)) return;
    const next = b.arms.map((e) => e.to).find((n) => n !== a);
    if (!next) return;
    m += Math.hypot(next.x - b.x, next.z - b.z);
    [a, b] = [b, next];
  }
}

// --- lights ----------------------------------------------------------------------
const boss = new Map(); // union-find
const find = (n) => { let r = n; while (boss.has(r) && boss.get(r) !== r) r = boss.get(r); return r; };
const join = (a, b) => { const [p, q] = [find(a), find(b)]; boss.set(p, boss.get(p) ?? p); boss.set(q, boss.get(q) ?? q); if (p !== q) boss.set(q, p); };
const crossings = new Set(), lights = new Map(), missing = { signals: 0, crossings: 0 };
for (const [lon, lat, t] of points) {
  const n = nodes.get(key(lon, lat)), signal = t.highway === 'traffic_signals', walk = t.crossing === 'traffic_signals' || t['crossing:signals'] === 'yes';
  if (!signal && !walk) continue;
  if (!n || !tileOf(n.x, n.z)) { missing[signal ? 'signals' : 'crossings']++; continue; }
  if (walk) crossings.add(n);
  if (signal) lights.set(n, t['traffic_signals:direction'] ?? 'both');
}
/** { node, from: where one comes from, to } */
const stops = [];
const stopAt = new Map();
const addStop = (node, from, to, at) => { const [ux, uz] = dirOf(from, node === from ? to : node), s = { node, from, x: at?.[0] ?? node.x, z: at?.[1] ?? node.z, ux, uz, rank: Math.max(...node.arms.map((e) => e.rank)) }; stops.push(s); (stopAt.get(node) ?? stopAt.set(node, []).get(node)).push(s); return s; };
for (const [n, way] of lights) {
  boss.set(n, n);
  for (const e of n.arms) { // those who come from e.to
    if (!opens(e.to, n)) continue;
    if (!isJunction(n) && way !== 'both' && (way === 'forward' ? -1 : 1) !== e.along) continue;
    addStop(n, e.to, n, isJunction(n) ? (() => { const [ux, uz] = dirOf(n, e.to); return [n.x + ux * 9, n.z + uz * 9]; })() : null);
  }
}
const middles = new Set(); // junctions with lights
for (const s of stops) {
  if (isJunction(s.node)) { middles.add(s.node); continue; }
  const next = s.node.arms.map((e) => e.to).find((n) => n !== s.from);
  if (!next) continue;
  let zebra = null;
  follow(s.node, next, 70, (n, m) => {
    if (crossings.has(n)) { join(s.node, n); if (zebra === null && m < 14) zebra = m; }
    if (isJunction(n)) { join(s.node, n); middles.add(n); }
    return false;
  });
  // The painted line lies 3.5 m before the zebra (tileMesh.ts)
  if (zebra !== null) { s.x += s.ux * (zebra - 3.5); s.z += s.uz * (zebra - 3.5); }
}
for (const c of crossings) {
  boss.set(c, boss.get(c) ?? c);
  if (isJunction(c)) { if (middles.has(c)) join(c, c); continue; }
  for (const e of c.arms) { // those who come from e.to
    let known = lights.has(c);
    const [ux, uz] = dirOf(e.to, c);
    follow(c, e.to, 45, (n) => {
      if (stopAt.get(n)?.some((s) => s.ux * ux + s.uz * uz > 0.5)) { known = true; join(n, c); return true; }
      if (isJunction(n)) { known = true; if (middles.has(n)) join(n, c); return true; }
      if (crossings.has(n)) { known = true; join(n, c); return true; }
      return false;
    });
    if (!known && opens(e.to, c)) addStop(c, e.to, c, [c.x - ux * 3.5, c.z - uz * 3.5]);
  }
}
// Junctions of a dual carriageway, and its two crossings, work as one
{
  const all = [...middles];
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) if (Math.hypot(all[i].x - all[j].x, all[i].z - all[j].z) < 38) join(all[i], all[j]);
  const loose = [...crossings];
  for (let i = 0; i < loose.length; i++) for (let j = i + 1; j < loose.length; j++) if (Math.hypot(loose[i].x - loose[j].x, loose[i].z - loose[j].z) < 24) join(loose[i], loose[j]);
}

// --- groups by direction --------------------------------------------------------------
const bend = (a, b) => { const d = Math.abs(a - b) % Math.PI; return Math.min(d, Math.PI - d); };
const controllers = new Map();
const member = (n) => { const r = find(n); return controllers.get(r) ?? controllers.set(r, { stops: [], walks: [] }).get(r); };
for (const s of stops) member(s.node).stops.push(s);
for (const c of crossings) { const [ux, uz] = dirOf(c, (c.arms.find((e) => e.open) ?? c.arms[0]).to); member(c).walks.push({ node: c, ux, uz }); }
const junctions = [], lines = [], heads = [], stats = { groups: [0, 0, 0], noPost: 0, arms: 0, lonely: 0, offLine: 0 };
const r2 = (v) => Math.round(v * 100) / 100;
const lamps = decodeLamps(read(cityFile('lamps-city.bin'))), nearLamp = (x, z) => { const l = lamps.get(`${Math.floor(x / 500)}_${Math.floor(z / 500)}`) ?? []; for (let i = 0; i < l.length; i += LAMP_N) if (Math.hypot(l[i] - x, l[i + 1] - z) < 0.6) return true; return false; };

// Trams: where they are at which second of the cycle
const trams = new Map(), tramKey = (x, z) => `${Math.floor(x / 25)},${Math.floor(z / 25)}`;
{
  const f = decodeTransit(read(cityFile('transit-city.bin')));
  for (const l of f.lines) {
    if (l.kind !== 'tram') continue;
    if (l.headway % CYCLE) console.warn(`trams every ${l.headway} s do not fit the cycle`);
    const track = trackOf(f.chains, l), tt = timetableOf(track, l.kind, l.stops, l.rounds * l.headway);
    for (let i = 0, k = 0; i < track.n - 1; i++) {
      while (k < tt.s.length - 2 && tt.s[k + 1] <= track.s[i]) k++;
      const a = Math.atan2(track.x[i + 1] - track.x[i], track.z[i + 1] - track.z[i]), q = tramKey(track.x[i], track.z[i]);
      (trams.get(q) ?? trams.set(q, []).get(q)).push({ x: track.x[i], z: track.z[i], a, t: (tt.t[k] + l.phase) % CYCLE, line: l });
    }
  }
}

function post(x, z, out, along, ux, uz, side, width, road) {
  // Next to the street, as close to the line as there is room
  for (const o of [0.7, 0.45, 1.1, 1.7, 2.5, 3.4]) for (const s of along) {
    const [px, pz] = [x - uz * side * (width + o) + ux * s, z + ux * side * (width + o) + uz * s].map(r2);
    let y = groundAt(px, pz), bridge = false;
    if (road?.s.deck) { const d = deckAt(px, pz, road.y); if (d !== null) y = d; else if (road.y - y > 1) { y = road.y; bridge = true; } }
    if (blockedAt(px, pz, y, 4, bridge) || nearLamp(px, pz) || out.some((h) => Math.hypot(h[0] - px, h[1] - pz) < 0.5)) continue;
    return [px, pz, y];
  }
  return null;
}
const roadAt = (x, z, ux, uz) => linesAt(x, z, 1.5).filter((l) => l.s.kind >= LINE.service && Math.abs(l.ux * ux + l.uz * uz) > 0.8).sort((a, b) => a.d - b.d)[0];
let tramGreen = 0, tramAll = 0;
for (const c of controllers.values()) {
  if (!c.stops.length) { stats.lonely++; continue; }
  const axes = [];
  for (const s of [...c.stops].sort((a, b) => b.rank - a.rank)) {
    const a = Math.atan2(s.ux, s.uz);
    let g = axes.findIndex((q) => bend(q, a) < 0.62);
    if (g < 0 && axes.length < 3) { g = axes.length; axes.push(a); }
    s.group = g >= 0 ? g : axes.map((q, i) => [bend(q, a), i]).sort((p, q) => p[0] - q[0])[0][1];
  }
  // Still together though they cross (bends, stars): one of them goes to another group that it does not cross, or gets its own
  const angle = (s) => Math.atan2(s.ux, s.uz), crosses = (s, g) => c.stops.some((o) => o !== s && o.group === g && bend(angle(s), angle(o)) > 0.78);
  for (let round = 0; round < 6; round++) for (const s of [...c.stops].sort((p, q) => p.rank - q.rank)) {
    if (!crosses(s, s.group)) continue;
    const g = axes.map((q, i) => [bend(q, angle(s)), i]).sort((p, q) => p[0] - q[0]).find(([, i]) => !crosses(s, i))?.[1];
    if (g !== undefined) s.group = g;
    else if (axes.length < 3) { axes.push(angle(s)); s.group = axes.length - 1; }
  }
  const near = (a) => axes.map((q, i) => [bend(q, a), i]).sort((p, q) => p[0] - q[0])[0];
  const x = c.stops.reduce((s, q) => s + q.x, 0) / c.stops.length, z = c.stops.reduce((s, q) => s + q.z, 0) / c.stops.length;
  const j = { x, z, groups: axes.length, offset: 0 }, id = junctions.length;
  // Trams, each once per direction
  const pass = new Map();
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const t of trams.get(tramKey(x + a * 25, z + b * 25)) ?? []) {
    const d = Math.hypot(t.x - x, t.z - z), k = `${trams.size}|${t.line.phase}|${t.line.track[0]}|${Math.round(t.a)}`;
    if (d < 25 && d < (pass.get(k)?.d ?? 99)) pass.set(k, { d, t });
  }
  const hits = (offset) => [...pass.values()].reduce((n, { t }) => { const [off, g] = near(t.a); return n + (off < 0.7 && lightAt({ ...j, offset }, g, t.t) === GREEN && lightAt({ ...j, offset }, g, t.t + 4) === GREEN ? 1 : 0); }, 0);
  const base = Math.abs(Math.round(x * 7 + z * 13)) % CYCLE;
  let best = -1;
  for (let k = 0; k < CYCLE; k += 2) { const o = (base + k) % CYCLE, h = hits(o); if (h > best) { best = h; j.offset = o; } }
  tramGreen += best; tramAll += pass.size;
  stats.groups[axes.length - 1]++;
  junctions.push([r2(x), r2(z), axes.length, j.offset]);
  for (const s of c.stops) {
    const road = roadAt(s.x, s.z, s.ux, s.uz);
    if (!road) stats.offLine++;
    const w = road?.s.w ?? 6, one = road ? !!(road.s.flags & L_ONEWAY) : true, y = road?.y ?? groundAt(s.x, s.z);
    lines.push([r2(s.x), r2(s.z), r2(y), Math.round(Math.atan2(s.ux, s.uz) * 1000) / 1000, r2(w / 2), id, s.group]);
    const p = post(s.x, s.z, heads, [0.6, 0, 1.4, -1, 2.4, -2.2, 3.6], s.ux, s.uz, 1, w / 2, road);
    if (!p) { stats.noPost++; continue; }
    const mine = one ? w : w / 2, arm = mine >= 6 ? Math.min(7, mine * 0.6 + 0.7) : 0;
    if (arm) stats.arms++;
    heads.push([r2(p[0]), r2(p[1]), r2(p[2]), Math.round(Math.atan2(-s.ux, -s.uz) * 1000) / 1000, r2(arm), id, s.group]);
  }
  for (const { node: n, ux, uz } of c.walks) {
    const road = roadAt(n.x, n.z, ux, uz), w = road?.s.w ?? 6, [, g] = near(Math.atan2(ux, uz));
    for (const side of [1, -1]) {
      const p = post(n.x, n.z, heads, [2.6, -2.6, 3.2, -3.2, 4], ux, uz, side, w / 2, road);
      if (!p) { stats.noPost++; continue; }
      // Looks across the street at those on the other side
      heads.push([r2(p[0]), r2(p[1]), r2(p[2]), Math.round(Math.atan2(uz * side, -ux * side) * 1000) / 1000, -1, id, g]);
    }
  }
}
const file = path.join(root, 'public', cityFile('signals-city.json')), text = JSON.stringify({ junctions, lines, heads });
fs.writeFileSync(file, text);
console.log({ missing, junctions: junctions.length, lines: lines.length, heads: heads.length, ...stats, trams: `${tramGreen} of ${tramAll} on green`, kB: Math.round(text.length / 1000) });
