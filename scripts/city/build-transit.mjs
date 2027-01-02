/**
 * Routes of the trams and trains -> public/transit-city.bin (read by src/traffic/transitRoute.ts).
 *
 *   node scripts/city/build-transit.mjs [wroclaw.v8]     (or: [poznan.v8] poznan; after build-tiles.mjs; needs Node 22.18+)
 *
 * The tracks come out of the finished tiles, the platforms out of transit-stops.json; given the extract of
 * osm-extract.mjs that list is made anew first.
 *   1. one graph of the tracks per kind (transit-tracks.mjs); a vehicle never turns sharper than a switch,
 *   2. trams: closed circuits out to a terminal loop and back, until nearly all tracks have a service,
 *   3. trains: from one edge of the map to another, on the right-hand track, past the platforms,
 *   4. the vehicles' start times are shifted until no two of them ever want the same piece of track at once.
 */
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import { fileURLToPath } from 'node:url';
import { lonLatToHall } from '../../src/city/geo.ts';
import { isOnSite } from '../../src/city/bounds.ts';
import { decodeTransit, encodeTransit, PT, timetableOf, trackAt, trackOf, TRANSIT_SPEC } from '../../src/traffic/transitRoute.ts';
import { directed, graphOf, gridOf, readTiles } from './transit-tracks.mjs';
import { cityFile, FOLDERS, POZNAN } from './which-city.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const STOPS = path.join(root, POZNAN ? 'scripts/city/transit-stops-poznan.json' : 'scripts/city/transit-stops.json');
const TRAM_HEADWAY = 240, TRAIN_HEADWAY = 600, FREIGHT_EVERY = 2, TRAM_LINES = 14;
let seed = POZNAN ? 11 : 7; // of a few tried in Poznań the one that leaves most lines
const random = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

// --- platforms --------------------------------------------------------------------
if (process.argv[2]) {
  const list = [];
  for (const { tags: t, ll } of v8.deserialize(fs.readFileSync(process.argv[2])).ways) {
    if (t.railway !== 'platform' && t.public_transport !== 'platform') continue;
    let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < ll.length; i += 2) { const [x, z] = lonLatToHall(ll[i], ll[i + 1]); x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    list.push([Math.round((x0 + x1) / 2), Math.round((z0 + z1) / 2)]);
  }
  fs.writeFileSync(STOPS, `${JSON.stringify({ source: '© OpenStreetMap contributors, ODbL', platforms: list.sort((a, b) => a[0] - b[0] || a[1] - b[1]) })}\n`);
}
const platforms = JSON.parse(fs.readFileSync(STOPS, 'utf8')).platforms;

const tiles = readTiles(...FOLDERS.map((d) => path.join(root, 'public/city', d)));

// --- shortest ways over directed edges ----------------------------------------------
function dijkstra(from, cost) {
  const dist = new Map(from.map((d) => [d, 0])), via = new Map(), heap = from.map((d) => [0, d]);
  const push = (x) => { heap.push(x); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; for (let i = 0; ;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break; [heap[c], heap[i]] = [heap[i], heap[c]]; i = c; } } return top; };
  while (heap.length) {
    const [d, u] = pop();
    if (d > dist.get(u)) continue;
    for (const n of u.next) { const nd = d + cost(n); if (nd < (dist.get(n) ?? Infinity)) { dist.set(n, nd); via.set(n, u); push([nd, n]); } }
  }
  return { dist, to: (goal) => { const out = [goal]; for (let u = goal; via.has(u); ) { u = via.get(u); out.push(u); } return out.reverse(); } };
}
const lengthOf = (list) => list.reduce((s, d) => s + d.len, 0);

// --- trams ------------------------------------------------------------------------------
const tramGraph = graphOf(tiles.segs.tram, tiles.ground);
let tramWays = directed(tramGraph, false, 0.8);
{ // Largest part in which every track can be reached from every other: leaves the depots out
  const prev = new Map(tramWays.map((d) => [d, []]));
  for (const d of tramWays) for (const n of d.next) prev.get(n).push(d);
  const reach = (from, next) => { const seen = new Set([from]), st = [from]; while (st.length) for (const n of next(st.pop())) if (!seen.has(n)) { seen.add(n); st.push(n); } return seen; };
  let best = new Set();
  const tried = new Set();
  for (const d of tramWays) {
    if (tried.has(d)) continue;
    const f = reach(d, (q) => q.next), g = reach(d, (q) => prev.get(q)), both = new Set([...f].filter((q) => g.has(q)));
    both.forEach((q) => tried.add(q));
    if (both.size > best.size) best = both;
    if (best.size > tramWays.length / 2) break;
  }
  tramWays = tramWays.filter((d) => best.has(d));
  tramWays.forEach((d) => { d.next = d.next.filter((n) => best.has(n)); });
}
const at = (d) => tramGraph.pos[d.a];
const used = new Map();
const uses = (d) => used.get(d) ?? 0;
const circuits = [];
while (circuits.length < TRAM_LINES) {
  // The longest stretch nobody serves yet, by what is close to it
  const open = tramWays.filter((d) => !uses(d));
  if (lengthOf(open) < 6000) break;
  let start = null, most = 0;
  for (let k = 0; k < 60; k++) {
    const d = open[Math.floor(random() * open.length)], [x, z] = at(d);
    const around = open.reduce((s, o) => s + (Math.hypot(at(o)[0] - x, at(o)[1] - z) < 900 ? o.len : 0), 0);
    if (around > most) { most = around; start = d; }
  }
  const cost = (d) => d.len * [0.6, 1, 1.5, 5, 12][Math.min(4, uses(d))];
  const out = dijkstra([start], cost);
  let best = null;
  const [sx, sz] = at(start);
  const far = open.filter((d) => { const l = Math.hypot(at(d)[0] - sx, at(d)[1] - sz); return l > 3000 && l < 13000; });
  for (let k = 0; k < 14 && far.length; k++) {
    const goal = far[Math.floor(random() * far.length)];
    const there = out.to(goal), back = dijkstra([goal], cost).to(start), all = [...there.slice(0, -1), ...back.slice(0, -1)];
    const fresh = [...new Set(all)].filter((d) => !uses(d)), len = lengthOf(all), twice = len - lengthOf([...new Set(all)]);
    const score = lengthOf(fresh) / len - (twice / len) * 1.5;
    if (len > 7000 && len < 34000 && (!best || score > best.score)) best = { all, score };
  }
  if (!best) { used.set(start, 1); continue; }
  best.all.forEach((d) => used.set(d, uses(d) + 1));
  circuits.push(best.all);
}

// --- trains ---------------------------------------------------------------------------------
const railGraph = graphOf(tiles.segs.rail, tiles.ground);
const railWays = directed(railGraph, true, 0.3);
const besideRail = gridOf(platforms.map(([x, z]) => ({ a: [x, z], b: [x, z] })));
for (const d of railWays) {
  const [x, z] = railGraph.pos[d.a];
  let platform = false;
  besideRail(x, z, 90, (s) => {
    const [dx, dz] = [s.a[0] - x, s.a[1] - z];
    if (Math.abs(dx * d.u[0] + dz * d.u[1]) < 80 && Math.abs(dx * d.u[1] - dz * d.u[0]) < 9) platform = true;
  });
  d.platform = platform;
}
/** Where the lines leave the map (m), named after where they go */
const EDGES = POZNAN ? {
  Wroclaw: [-143970, 19215], Kluczbork: [-142973, 10501], Warszawa: [-152655, 7460], Gniezno: [-156040, 8492],
  Pila: [-161030, 23021], Szczecin: [-161560, 27464], Berlin: [-148500, 28600],
} : {
  Strzelin: [2000, -6260], Siechnice: [-958, -9008], Jelcz: [-6970, -7290], Olesnica: [-15460, -6030], Trzebnica: [-17002, -1209], Poznan: [-20500, 9180],
  Glogow: [-18395, 15036], Legnica: [-16060, 19012], Walbrzych: [-4926, 11560], Sobotka: [1530, 7575],
};
const nearEdge = (n, [x, z]) => Math.hypot(railGraph.pos[n][0] - x, railGraph.pos[n][1] - z) < 160;
const degree = new Map();
for (const e of railGraph.edges) for (const n of [e.a, e.b]) degree.set(n, (degree.get(n) ?? 0) + 1);
const ending = (n) => degree.get(n) === 1;
function trainWay(from, to, freight) {
  const cost = (d) => d.len * (d.side < 0 ? 3 : 1) * (d.platform !== freight ? 0.8 : 1.3);
  const ways = dijkstra(railWays.filter((d) => ending(d.a) && nearEdge(d.a, EDGES[from])), cost);
  const goals = railWays.filter((d) => ending(d.b) && nearEdge(d.b, EDGES[to]) && ways.dist.has(d)).sort((a, b) => ways.dist.get(a) - ways.dist.get(b));
  return goals.length ? ways.to(goals[0]) : null;
}
const services = POZNAN ? [
  ['emu', 'Berlin', 'Warszawa'], ['emu', 'Warszawa', 'Berlin'], ['emu', 'Szczecin', 'Wroclaw'], ['emu', 'Wroclaw', 'Szczecin'],
  ['emu', 'Pila', 'Kluczbork'], ['emu', 'Kluczbork', 'Pila'], ['emu', 'Wroclaw', 'Gniezno'], ['emu', 'Gniezno', 'Wroclaw'],
  ['freight', 'Berlin', 'Warszawa'], ['freight', 'Gniezno', 'Berlin'], ['freight', 'Kluczbork', 'Szczecin'],
] : [
  ['emu', 'Legnica', 'Strzelin'], ['emu', 'Strzelin', 'Legnica'], ['emu', 'Poznan', 'Jelcz'], ['emu', 'Jelcz', 'Poznan'],
  ['emu', 'Walbrzych', 'Olesnica'], ['emu', 'Olesnica', 'Walbrzych'], ['emu', 'Glogow', 'Siechnice'], ['emu', 'Siechnice', 'Glogow'],
  ['emu', 'Sobotka', 'Trzebnica'],
  ['freight', 'Legnica', 'Strzelin'], ['freight', 'Strzelin', 'Poznan'], ['freight', 'Olesnica', 'Walbrzych'], ['freight', 'Walbrzych', 'Strzelin'],
];
const trains = [];
for (const [kind, from, to] of services) {
  const way = trainWay(from, to, kind === 'freight');
  if (way) trains.push({ kind, name: `${from}-${to}`, way });
  else console.log('no way', from, to);
}

// --- geometry: chains between the switches -----------------------------------------------------
const road = gridOf(tiles.segs.road);
/** Points of one edge: x, z, y, limit; slower where a main street crosses */
function pointsOf(d, pos, tram) {
  const [ax, az] = pos[d.a], out = [[ax, az, d.ya, 60]];
  if (tram) {
    const slow = [];
    road((pos[d.a][0] + pos[d.b][0]) / 2, (pos[d.a][1] + pos[d.b][1]) / 2, d.len / 2 + 2, (r) => {
      const [rx, rz] = [r.b[0] - r.a[0], r.b[1] - r.a[1]], rl = Math.hypot(rx, rz), det = d.u[0] * rz - d.u[1] * rx;
      if (Math.abs(det) / rl < 0.6) return;
      const s = ((r.a[0] - ax) * rz - (r.a[1] - az) * rx) / det, q = ((r.a[0] - ax) * d.u[1] - (r.a[1] - az) * d.u[0]) / det;
      if (s >= 0 && s <= d.len && q >= 0 && q <= 1) slow.push(s);
    });
    const p = (s, v) => out.push([ax + d.u[0] * s, az + d.u[1] * s, d.ya + ((d.yb - d.ya) * s) / d.len, v]);
    let from = 0;
    for (const s of slow.sort((a, b) => a - b)) {
      const [lo, hi] = [Math.max(from, s - 10), Math.min(d.len, s + 6)];
      if (hi <= from) continue;
      if (lo - from > 1) p(lo, 7.5); else out[out.length - 1][3] = 7.5;
      if (d.len - hi > 1) p(hi, 60);
      from = hi;
    }
  }
  // Between far points on the ground the terrain may bend
  if (!d.e.deck && d.len > 25) {
    const full = [];
    out.push([...pos[d.b], d.yb, 60]);
    for (let i = 0; i + 1 < out.length; i++) {
      const [p, q] = [out[i], out[i + 1]], n = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / 20));
      for (let k = 0; k < n; k++) { const x = p[0] + ((q[0] - p[0]) * k) / n, z = p[1] + ((q[1] - p[1]) * k) / n; full.push([x, z, k ? tiles.ground(x, z) : p[2], p[3]]); }
    }
    return full;
  }
  return out;
}
function simplify(r) {
  const keep = [r[0]];
  for (let i = 0; i < r.length - 1;) {
    let j = i + 1;
    for (let n = j + 1; n < r.length && n < i + 40; n++) {
      const [a, b] = [r[i], r[n]], d = [0, 1, 2].map((c) => b[c] - a[c]), len = Math.hypot(d[0], d[1]);
      if (len < 0.5 || len > 250) break;
      let ok = true;
      for (let m = i + 1; m < n && ok; m++) {
        const p = r[m], t = ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (len * len);
        ok = p[3] === a[3] && t > 0 && t < 1 && Math.hypot(a[0] + d[0] * t - p[0], a[1] + d[1] * t - p[1]) < 0.06 && Math.abs(a[2] + d[2] * t - p[2]) < 0.15;
      }
      if (!ok) break;
      j = n;
    }
    keep.push(r[j]); i = j;
  }
  return keep;
}
const chains = [], lines = [], nodesOf = [];
function addLines(list, pos, tram) {
  // Where the lines part or meet
  const around = new Map(), ends = new Set();
  for (const { way, closed } of list) {
    way.forEach((d) => { for (const [n, m] of [[d.a, d.b], [d.b, d.a]]) { if (!around.has(n)) around.set(n, new Set()); around.get(n).add(m); } });
    if (closed) ends.add(way[0].a); else { ends.add(way[0].a); ends.add(way[way.length - 1].b); }
  }
  const joint = (n) => ends.has(n) || around.get(n).size !== 2;
  const ids = new Map();
  for (const l of list) {
    // Starting at a joint
    const track = [];
    for (let i = 0; i < l.way.length;) {
      let j = i;
      while (j + 1 < l.way.length && !joint(l.way[j].b)) j++;
      const part = l.way.slice(i, j + 1), [f, g] = [part[0], part[part.length - 1]];
      const name = `${f.a},${f.b},${g.b}`, reverse = `${g.b},${g.a},${f.a}`;
      if (ids.has(name)) track.push(ids.get(name) + 1);
      else if (ids.has(reverse)) track.push(-ids.get(reverse) - 1);
      else {
        const p = simplify([...part.flatMap((d) => pointsOf(d, pos, tram)), [...pos[g.b], g.yb, 60]]);
        // Steps have to fit into 16 bits
        const q = p.flatMap((a, k) => { const b = p[k + 1], n = b ? Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 300) : 1; return Array.from({ length: n }, (_, m) => (m ? [0, 1, 2].map((c) => a[c] + ((b[c] - a[c]) * m) / n).concat(a[3]) : a)); });
        ids.set(name, chains.length); track.push(chains.length + 1);
        chains.push(q.flat());
      }
      i = j + 1;
    }
    lines.push({ kind: l.kind, track, headway: 0, phase: 0, rounds: l.closed ? 1 : 0, stops: [] });
    nodesOf.push({ name: l.name, tram, way: l.way });
  }
}
addLines(circuits.map((way, i) => ({ kind: 'tram', name: `tram ${i + 1}`, way, closed: true })), tramGraph.pos, true);
addLines(trains, railGraph.pos, false);

// --- stops, on the very track the game will see ---------------------------------------------------
const seen = decodeTransit(encodeTransit(chains, lines).buffer).chains;
const tracks = lines.map((l) => trackOf(seen, l));
lines.forEach((l, i) => {
  const t = tracks[i], half = TRANSIT_SPEC[l.kind].length / 2, near = [];
  const grid = gridOf(platforms.map(([x, z]) => ({ a: [x, z], b: [x, z] })));
  for (let k = 0; k + 1 < t.n; k++) {
    const [ux, uz] = [t.x[k + 1] - t.x[k], t.z[k + 1] - t.z[k]], len = Math.hypot(ux, uz);
    grid(t.x[k], t.z[k], 25, (p) => {
      const [dx, dz] = [p.a[0] - t.x[k], p.a[1] - t.z[k]], s = (dx * ux + dz * uz) / len, off = Math.abs(dx * uz - dz * ux) / len;
      if (s >= -0.01 && s <= len && off < (l.kind === 'tram' ? 6 : 9)) near.push(t.s[k] + s);
    });
  }
  near.sort((a, b) => a - b);
  if (l.kind === 'freight') return;
  const apart = l.kind === 'tram' ? 170 : 700;
  for (const s of near) {
    const front = s + half, last = l.stops[l.stops.length - 1];
    if (front < half * 2 + 5 || front > t.length - 40 || (last && front - last.s < apart)) continue;
    l.stops.push({ s: Math.round(front * 10) / 10, wait: l.kind === 'tram' ? 14 : 35 });
  }
});

// --- times without two vehicles on the same piece of track -------------------------------------------
/** Tracks that cross or run into one another without a common point: conflicts by the pair */
const touching = new Map();
for (const { pos, edges } of [tramGraph, railGraph]) {
  const near = gridOf(edges.map((e) => ({ a: pos[e.a], b: pos[e.b], e }))), P = (e, f) => [pos[e.a][0] + (pos[e.b][0] - pos[e.a][0]) * f, pos[e.a][1] + (pos[e.b][1] - pos[e.a][1]) * f, e.ya + (e.yb - e.ya) * f];
  const inUse = new Set(lines.flatMap((_, i) => (nodesOf[i].tram === (pos === tramGraph.pos) ? nodesOf[i].way.map((d) => d.e) : [])));
  let id = 0;
  for (const e of inUse) {
    e.id = id++;
    const found = new Set(), n = Math.ceil(e.len / 1.5);
    for (let k = 0; k <= n; k++) {
      const [x, z, y] = P(e, k / n);
      near(x, z, 2, ({ e: o }) => {
        if (o === e || !inUse.has(o) || found.has(o)) return;
        const [ax, az] = pos[o.a], [bx, bz] = pos[o.b], f = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / (o.len * o.len))), q = P(o, f);
        if (Math.hypot(q[0] - x, q[1] - z) < 2 && Math.abs(q[2] - y) < 3) found.add(o);
      });
    }
    touching.set(e, found);
  }
}
/** Vehicles touch before they reach the switch where their tracks meet (m) */
const CLEAR = 14;
/** Per node of the track: from when until when the vehicle covers it */
function occupancy(i, extraAt, extra) {
  const l = lines[i], t = tracks[i], spec = TRANSIT_SPEC[l.kind], H = l.kind === 'tram' ? TRAM_HEADWAY : TRAIN_HEADWAY;
  const stops = l.stops.map((p, k) => (k === extraAt ? { ...p, wait: p.wait + extra } : p));
  const tt = timetableOf(t, l.kind, stops, t.closed ? Math.round(baseTime[i] + extra) : 0);
  const margin = l.kind === 'tram' ? 3 : 10, out = new Map();
  const time = (s) => { // first moment the front is at s
    let turns = 0;
    if (!t.closed) s = Math.max(0, s);
    if (t.closed) { turns = Math.floor(s / t.length); s -= turns * t.length; }
    let lo = 0, hi = tt.s.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (tt.s[m] < s) lo = m; else hi = m; }
    const len = tt.s[hi] - tt.s[lo], f = len > 0 ? (s - tt.s[lo]) / len : 0, [v0, v1] = [tt.v[lo], tt.v[hi]];
    const v = Math.sqrt(Math.max(0, v0 * v0 + (v1 * v1 - v0 * v0) * f)), whole = tt.t[hi] - tt.t[lo];
    return turns * tt.total + tt.t[lo] + (len > 0 && v0 + v1 > 0 ? (whole * f * (v0 + v1)) / (v0 + v || 1) : 0);
  };
  const { way, tram } = nodesOf[i], scale = t.length / lengthOf(way);
  let s = 0;
  way.forEach((d, k) => {
const hold = (key, from) => { if (!out.has(key)) out.set(key, []); out.get(key).push([time(from * scale - CLEAR) - margin, time(from * scale + spec.length + CLEAR) + margin]); };
    hold(`${tram ? 't' : 'r'}${d.a}`, s);
    // Somebody may stand in the middle of a long one
    const n = Math.floor(d.len / 14);
    for (let q = 1; q < n; q++) hold(`${tram ? 'm' : 'n'}${d.e.id}/${d.back ? n - q : q}`, s + (d.len * q) / n);
    for (const o of touching.get(d.e)) {
      if ([o.a, o.b].includes(d.a) || [o.a, o.b].includes(d.b)) continue;
      const key = `${tram ? 'T' : 'R'}${Math.min(d.e.id, o.id ?? 0)}-${Math.max(d.e.id, o.id ?? 0)}`;
      if (!out.has(key)) out.set(key, []);
      out.get(key).push([time(s * scale - CLEAR) - margin, time((s + d.len) * scale + spec.length + CLEAR) + margin]);
    }
    s += d.len;
  });
  return { H, out };
}
const baseTime = lines.map((l, i) => timetableOf(tracks[i], l.kind, l.stops).total);
/** Seconds of conflict for every shift of `mine` against `other` (both modulo H) */
function clash(mine, other, later, H, into) {
  const diff = new Float64Array(H + 1);
  for (const [n, list] of mine) for (const [a0, a1] of list) for (const [b0, b1] of other.get(n) ?? []) {
    // mine + shift overlaps other: shift in (b0 - a1, b1 - a0)
    const lo = Math.ceil(b0 + later - a1), hi = Math.floor(b1 + later - a0);
    if (hi - lo >= H) { diff[0]++; diff[H]--; continue; }
    const p = ((lo % H) + H) % H, q = p + (hi - lo) + 1;
    diff[p]++; if (q <= H) diff[q]--; else { diff[H]--; diff[0]++; diff[q - H]--; }
  }
  for (let k = 0, sum = 0; k < H; k++) { sum += diff[k]; into[k] += sum; }
}
function selfClash({ out, H }) {
  let bad = 0;
  for (const list of out.values()) for (let i = 0; i < list.length; i++) {
    if (list[i][1] - list[i][0] > H) bad++;
    for (let j = i + 1; j < list.length; j++) { if (list[j][0] < list[i][1] && list[i][0] < list[j][1]) continue; /* one vehicle, still on both */ const d = (((list[j][0] - list[i][0]) % H) + H) % H; if (d < list[i][1] - list[i][0] || H - d < list[j][1] - list[j][0]) bad++; }
  }
  return bad;
}
const plan = lines.map(() => null), dropped = [];
for (const group of [lines.map((_, i) => i).filter((i) => lines[i].kind === 'tram'), lines.map((_, i) => i).filter((i) => lines[i].kind !== 'tram')]) {
  const H = lines[group[0]].kind === 'tram' ? TRAM_HEADWAY : TRAIN_HEADWAY;
  const options = new Map(group.map((i) => {
    if (!lines[i].rounds) return [i, [{ at: -1, extra: 0, ...occupancy(i, -1, 0) }]];
    // Closed: a whole number of headways, the rest is spent waiting at one of the stops
    const rounds = Math.ceil(baseTime[i] / H), extra = rounds * H - baseTime[i];
    lines[i].rounds = rounds;
    const all = lines[i].stops.map((_, k) => ({ at: k, extra, ...occupancy(i, k, extra) }));
    return [i, all.map((o) => ({ o, bad: selfClash(o) })).sort((a, b) => a.bad - b.bad).slice(0, 14).map(({ o, bad }) => ({ ...o, bad }))];
  }));
  const alive = new Set(group);
  const cost = (i, o) => { const into = new Float64Array(H).fill((o.bad ?? 0) * 1); for (const j of alive) if (j !== i && plan[j]) clash(o.out, plan[j].out, plan[j].phase, H, into); return into; };
  const improve = () => {
    let total = 0;
    for (const i of [...alive].sort(() => random() - 0.5)) {
      let best = null;
      for (const o of options.get(i)) { const into = cost(i, o); for (let p = 0; p < H; p++) if (!best || into[p] < best.bad) best = { bad: into[p], o, p }; if (best.bad === 0) break; }
      plan[i] = { ...best.o, phase: best.p, clash: best.bad };
      total += best.bad;
    }
    return total;
  };
  for (;;) {
    let total = Infinity;
    for (let round = 0; round < 24 && total > 0; round++) { if (round % 6 === 5) for (const i of alive) if (random() < 0.4) plan[i] = null; total = improve(); }
    if (total === 0) break;
    // The one most in the way of the others has to go
    const worst = [...alive].sort((a, b) => plan[b].clash - plan[a].clash)[0];
    console.log('dropped', nodesOf[worst].name, plan[worst].clash);
    alive.delete(worst); dropped.push(worst); plan[worst] = null;
  }
  for (const i of alive) {
    const l = lines[i];
    l.phase = plan[i].phase;
    l.headway = l.kind === 'freight' ? H * FREIGHT_EVERY : H;
    if (plan[i].at >= 0) l.stops[plan[i].at].wait = Math.round((l.stops[plan[i].at].wait + plan[i].extra) * 10) / 10;
  }
}

// --- write, without the chains nobody uses any more ----------------------------------------------------
const final = lines.map((l, i) => [l, i]).filter(([, i]) => !dropped.includes(i));
const renumber = new Map(), kept = [];
for (const [l] of final) l.track = l.track.map((r) => { const id = Math.abs(r) - 1; if (!renumber.has(id)) { renumber.set(id, kept.length); kept.push(chains[id]); } return Math.sign(r) * (renumber.get(id) + 1); });
const bytes = encodeTransit(kept, final.map(([l]) => l));
fs.writeFileSync(path.join(root, 'public', cityFile('transit-city.bin')), bytes);

// --- checks: the whole timetable played through, second by second -----------------------------------------
{
  const file = decodeTransit(bytes.buffer), all = file.lines.map((l) => { const track = trackOf(file.chains, l); return { l, track, tt: timetableOf(track, l.kind, l.stops, l.rounds * l.headway) }; });
  let closest = Infinity, turn = 0, onSite = 0, longest = 0;
  const { progressAt } = await import('../../src/traffic/transitRoute.ts');
  const count = {}, cell = (x, z) => `${Math.floor(x / 4)},${Math.floor(z / 4)}`, hits = new Map();
  for (const { l, track } of all) for (let i = 1; i + 1 < track.n; i++) {
    longest = Math.max(longest, track.s[i] - track.s[i - 1]);
    if (isOnSite(track.x[i], track.z[i])) onSite++;
    const [ux, uz, wx, wz] = [track.x[i] - track.x[i - 1], track.z[i] - track.z[i - 1], track.x[i + 1] - track.x[i], track.z[i + 1] - track.z[i]];
    turn = Math.max(turn, Math.abs(Math.atan2(ux * wz - uz * wx, ux * wx + uz * wz)));
  }
  for (let clock = 0; clock < 1200; clock += 2) {
    const grid = new Map();
    all.forEach(({ l, track, tt }, r) => {
      const len = TRANSIT_SPEC[l.kind].length, rounds = l.rounds || Math.ceil(tt.total / l.headway), base = (((clock - l.phase) % l.headway) + l.headway) % l.headway;
      for (let k = 0; k < rounds; k++) {
        const tau = base + k * l.headway;
        if (tau > tt.total) continue;
        if (!clock) count[l.kind] = (count[l.kind] ?? 0) + 1;
        const { s } = progressAt(tt, tau, { s: 0, v: 0, i: 0 }), p = { x: 0, z: 0, y: 0, i: 0 };
        for (let q = 0; q <= len; q += 3) if (trackAt(track, s - q, p)) {
          for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of grid.get(cell(p.x + i * 4, p.z + j * 4)) ?? []) {
            if (o.id === `${r}/${k}` || Math.abs(o.y - p.y) > 3) continue;
            const d = Math.hypot(o.x - p.x, o.z - p.z);
            closest = Math.min(closest, d);
            if (d < 1.9) { const n = `${r}-${o.r}`; if (!hits.has(n)) hits.set(n, [clock, Math.round(p.x), Math.round(p.z)]); }
          }
          const c = cell(p.x, p.z);
          if (!grid.has(c)) grid.set(c, []);
          grid.get(c).push({ x: p.x, z: p.z, y: p.y, id: `${r}/${k}`, r });
        }
      }
    });
  }
  const km = (m) => +(m / 1000).toFixed(1);
  console.table(all.map(({ l, track, tt }, r) => ({ r, name: nodesOf[final[r][1]].name, kind: l.kind, km: km(track.length), min: +(tt.total / 60).toFixed(1), kmh: +((track.length / tt.total) * 3.6).toFixed(0), stops: l.stops.length, longestWait: Math.max(0, ...l.stops.map((s) => s.wait)), phase: l.phase, vehicles: l.rounds || Math.ceil(tt.total / l.headway) })));
  console.log({ tramKm: km(lengthOf(tramWays)), unserved: km(lengthOf(tramWays.filter((d) => !uses(d)))), chains: kept.length, points: kept.reduce((s, c) => s + c.length / PT, 0), vehicles: count, longestStep: +longest.toFixed(1), sharpest: +turn.toFixed(2), onSite, closest: +closest.toFixed(2), overlaps: JSON.stringify([...hits]), kB: Math.round(bytes.length / 1000) });
}
