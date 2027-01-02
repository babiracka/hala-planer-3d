/**
 * Routes of the city's traffic -> public/traffic-city.bin (read by src/traffic/routes.ts).
 *
 *   node scripts/city/build-traffic.mjs        (after lay-lanes.mjs; needs Node 22.18+, reads only public/city)
 *   node scripts/city/build-traffic.mjs poznan        (the traffic of Poznań -> public/traffic-poznan.bin)
 *
 * Main streets (tertiary and up) out of the finished tiles become closed loops of lane centrelines, so a car
 * driving along one never has to appear or vanish: its place follows from the clock alone.
 *   1. one directed graph out of all tiles, reduced to its largest strongly connected part,
 *   2. junctions with more ways in than out are balanced by driving the shortest way twice,
 *   3. at every junction each way in is paired with a way out, the straightest first: only loops are left,
 *   4. loops are moved to the right-hand lane that goes on, corners rounded, heights taken from terrain and bridges.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isOnSite, SITE_RECTS } from '../../src/city/bounds.ts';
import { BUMP, HEIGHT_N, HEIGHT_STEP, LINE, TILE_SIZE as T } from '../../src/city/tileFormat.ts';
import { laneAt } from './lane-place.mjs';
import { key, POZNAN_REGIONS, streetSegments } from './street-segments.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const HALF = T / 2;
const POZNAN = process.argv[2] === 'poznan';

// --- segments out of the tiles ------------------------------------------------
function terrainAt(h, x, z) { // as in tileMesh.ts
  const u = Math.max(0, Math.min(HEIGHT_N - 1, (x + HALF) / HEIGHT_STEP)), v = Math.max(0, Math.min(HEIGHT_N - 1, (z + HALF) / HEIGHT_STEP));
  const i = Math.min(HEIGHT_N - 2, Math.floor(u)), j = Math.min(HEIGHT_N - 2, Math.floor(v)), fu = u - i, fv = v - j, at = i * HEIGHT_N + j, p = h[at], s = h[at + HEIGHT_N + 1];
  if (fu > fv) { const q = h[at + HEIGHT_N]; return p + (q - p) * fu + (s - q) * fv; }
  const r = h[at + 1]; return p + (r - p) * fv + (s - r) * fu;
}
const heights = new Map();
const ground = (x, z) => { const i = Math.floor(x / T), j = Math.floor(z / T), h = heights.get(`${i}_${j}`); return h ? terrainAt(h, x - (i + 0.5) * T, z - (j + 0.5) * T) : 0; };
const bumps = [];
const segs = streetSegments(LINE.tertiary, (i, j, tile) => {
  const ox = (i + 0.5) * T, oz = (j + 0.5) * T;
  heights.set(`${i}_${j}`, tile.heights);
  for (const q of tile.bumps) if (q.kind !== BUMP.rumble && Math.abs(q.x) <= HALF && Math.abs(q.z) <= HALF) bumps.push([q.x + ox, q.z + oz, Math.cos(q.dir), Math.sin(q.dir), q.length]);
}, ...(POZNAN ? [POZNAN_REGIONS, true] : []));

// --- graph ----------------------------------------------------------------------
const nodeOf = new Map(), pos = [];
const node = (p) => { const k = key(...p); let n = nodeOf.get(k); if (n === undefined) { nodeOf.set(k, (n = pos.length)); pos.push(p); } return n; };
const nearKept = (x, z, r) => SITE_RECTS.some(([x0, z0, x1, z1]) => x > x0 - r && x < x1 + r && z > z0 - r && z < z1 + r);
/** Directed edges */
let edges = [];
for (const s of segs.values()) {
  if (nearKept(...s.a, 30) || nearKept(...s.b, 30)) continue;
  const [a, b] = [node(s.a), node(s.b)];
  if (a === b) continue;
  const len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
  edges.push({ a, b, len, s, back: false });
  if (!s.one) edges.push({ a: b, b: a, len, s, back: true });
}
const N = pos.length;
const lists = (es) => { const out = Array.from({ length: N }, () => []), inn = Array.from({ length: N }, () => []); for (const e of es) { out[e.a].push(e); inn[e.b].push(e); } return { out, inn }; };
function largestComponent(es) {
  const { out, inn } = lists(es);
  const reach = (from, adj, end) => { const seen = new Uint8Array(N), st = [from]; seen[from] = 1; while (st.length) for (const e of adj[st.pop()]) if (!seen[e[end]]) { seen[e[end]] = 1; st.push(e[end]); } return seen; };
  let best = null, size = 0;
  const tried = new Uint8Array(N);
  for (let v = 0; v < N; v++) {
    if (tried[v] || !out[v].length) continue;
    const f = reach(v, out, 'b'), g = reach(v, inn, 'a');
    let n = 0;
    for (let i = 0; i < N; i++) if (f[i] && g[i]) { tried[i] = 1; n++; }
    if (n > size) { size = n; best = f.map((x, i) => x & g[i]); }
    if (size > N / 2) break;
  }
  return es.filter((e) => best[e.a] && best[e.b]);
}
const before = edges.length;
edges = largestComponent(edges);
// Short dead ends go: nobody turns round in them
for (let changed = true; changed;) {
  changed = false;
  const { out, inn } = lists(edges), gone = new Set();
  for (let v = 0; v < N; v++) {
    const around = new Set([...out[v].map((e) => e.b), ...inn[v].map((e) => e.a)]);
    if (around.size !== 1) continue;
    const chain = [];
    let [from, at, len] = [-1, v, 0];
    for (;;) {
      const next = [...new Set([...out[at].map((e) => e.b), ...inn[at].map((e) => e.a)])].filter((n) => n !== from);
      if (next.length !== 1) break;
      const pair = out[at].filter((e) => e.b === next[0]).concat(inn[at].filter((e) => e.a === next[0]));
      chain.push(...pair); len += pair[0].len; from = at; at = next[0];
    }
    if (len < 400 || nearKept(...pos[v], 60)) chain.forEach((e) => gone.add(e));
  }
  if (gone.size) { edges = edges.filter((e) => !gone.has(e)); changed = true; }
}

// --- as many ways out of every junction as into it ----------------------------------
const twice = [];
{
  const { out, inn } = lists(edges);
  const need = pos.map((_, v) => inn[v].length - out[v].length); // > 0: a way out is missing
  for (let v = 0; v < N; v++) while (need[v] > 0) {
    const dist = new Map([[v, 0]]), via = new Map(), heap = [[0, v]];
    let goal = -1;
    const push = (x) => { heap.push(x); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break; [heap[c], heap[i]] = [heap[i], heap[c]]; i = c; } } return top; };
    while (heap.length) {
      const [d, u] = pop();
      if (d > dist.get(u)) continue;
      if (need[u] < 0) { goal = u; break; }
      for (const e of out[u]) { const nd = d + e.len; if (nd < (dist.get(e.b) ?? Infinity)) { dist.set(e.b, nd); via.set(e.b, e); push([nd, e.b]); } }
    }
    if (goal < 0) throw new Error('junction cannot be balanced');
    for (let u = goal; u !== v; u = via.get(u).a) twice.push({ ...via.get(u) });
    need[v]--; need[goal]++;
  }
}
edges.push(...twice);

// --- pairs of ways in and out -------------------------------------------------------
const dirOf = (e) => [(pos[e.b][0] - pos[e.a][0]) / e.len, (pos[e.b][1] - pos[e.a][1]) / e.len];
const turn = (e, f) => { const [p, q] = [dirOf(e), dirOf(f)]; return Math.acos(Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1]))); };
const costOf = (e, f) => { const t = turn(e, f); return (e.a === f.b ? 100 : 0) + (t > 2.5 ? 20 : 0) + t * t; };
{
  const { out, inn } = lists(edges);
  for (let v = 0; v < N; v++) {
    const [I, O] = [inn[v], out[v]], n = I.length;
    if (!n) continue;
    // Best by swapping pairs until nothing improves: exact enough for a handful of ways
    const p = O.map((_, i) => i);
    for (let better = true; better;) {
      better = false;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        if (costOf(I[i], O[p[j]]) + costOf(I[j], O[p[i]]) < costOf(I[i], O[p[i]]) + costOf(I[j], O[p[j]]) - 1e-9) { [p[i], p[j]] = [p[j], p[i]]; better = true; }
      }
    }
    for (let i = 0; i < n; i++) I[i].next = O[p[i]];
  }
}
const MIN_LOOP = 4000;
let loops;
for (let round = 0; round < 12; round++) {
  loops = [];
  edges.forEach((e) => { e.loop = -1; });
  for (const e of edges) { if (e.loop >= 0) continue; const l = []; for (let f = e; f.loop < 0; f = f.next) { f.loop = loops.length; l.push(f); } loops.push(l); }
  // Small loops (round a block, round a roundabout for ever) join a neighbour at a junction they share
  const { inn } = lists(edges), touched = new Set();
  for (const l of loops) {
    const id = l[0].loop;
    if (l.reduce((s, e) => s + e.len, 0) >= MIN_LOOP || touched.has(id)) continue;
    let best = null, cost = 3.2;
    for (const e of l) for (const o of inn[e.b]) {
      if (o.loop === id || touched.has(o.loop)) continue;
      const c = costOf(e, o.next) + costOf(o, e.next) - costOf(e, e.next) - costOf(o, o.next);
      if (c < cost) { cost = c; best = [e, o]; }
    }
    if (best) { const [e, o] = best; [e.next, o.next] = [o.next, e.next]; touched.add(id); touched.add(o.loop); }
  }
  if (!touched.size) break;
}
loops = loops.filter((l) => l.reduce((s, e) => s + e.len, 0) >= 1500);

// --- geometry -----------------------------------------------------------------------
/** Metres over which a car moves over to another lane, half of them */
const MOVE = 16;
/** Place of the lane `d` metres along edge `i` of a loop, moving over gently where it is not the same as before */
function offAt(loop, i, d) {
  let sum = 0;
  for (let k = -4; k <= 4; k++) {
    let [j, s] = [i, d + (k * MOVE) / 4];
    for (let hops = 0; s < 0 && hops < 12; hops++) { const p = (j + loop.length - 1) % loop.length; if (turn(loop[p], loop[j]) > 0.35) break; s += loop[p].len; j = p; }
    for (let hops = 0; s > loop[j].len && hops < 12; hops++) { const q = (j + 1) % loop.length; if (turn(loop[j], loop[q]) > 0.35) break; s -= loop[j].len; j = q; }
    const e = loop[j]; s = Math.max(0, Math.min(e.len, s));
    sum += laneAt(e.s, e.back ? e.len - s : s, e.back)[0];
  }
  return sum / 9;
}
/** Over speed bumps (m/s) */
const BUMP_SPEED = 5.6;
const BUMP_CELL = 50, bumpCells = new Map(), bumpKey = (x, z) => `${Math.floor(x / BUMP_CELL)},${Math.floor(z / BUMP_CELL)}`;
for (const q of bumps) { const k = bumpKey(q[0], q[1]); if (!bumpCells.has(k)) bumpCells.set(k, []); bumpCells.get(k).push(q); }
/** Stretches of an edge that lie on speed bumps: from, to (m), in order */
function bumpsOn(e) {
  const [ux, uz] = dirOf(e), [ax, az] = pos[e.a], [bx, bz] = pos[e.b], out = [];
  for (let i = Math.floor(Math.min(ax, bx) / BUMP_CELL) - 1; i <= Math.floor(Math.max(ax, bx) / BUMP_CELL) + 1; i++) for (let j = Math.floor(Math.min(az, bz) / BUMP_CELL) - 1; j <= Math.floor(Math.max(az, bz) / BUMP_CELL) + 1; j++) {
    for (const [x, z, dx, dz, length] of bumpCells.get(`${i},${j}`) ?? []) {
      const s = (x - ax) * ux + (z - az) * uz;
      if (s < 0 || s > e.len || Math.abs((x - ax) * uz - (z - az) * ux) > 1.5 || Math.abs(dx * ux + dz * uz) < 0.9) continue;
      out.push([s - length / 2 - 1, s + length / 2 + 1]);
    }
  }
  return out.sort((a, b) => a[0] - b[0]);
}
const SPEED = { [LINE.tertiary]: 12, [LINE.secondary]: 13, [LINE.primary]: 14, [LINE.trunk]: 18, [LINE.motorway]: 25 };
let slowed = 0;
function geometry(loop) {
  const out = []; // x, z, y, left, speed
  const parts = loop.map((e, i) => {
    const [ux, uz] = dirOf(e), lane = (s) => laneAt(e.s, e.back ? e.len - s : s, e.back)[1], left = Math.min(lane(0), lane(e.len / 2), lane(e.len)), y = e.s.y && (e.back ? [e.s.y[1], e.s.y[0]] : e.s.y);
    const at = (s) => { const x = pos[e.a][0] + ux * s, z = pos[e.a][1] + uz * s, off = offAt(loop, i, s); return [x - uz * off, z + ux * off, y ? y[0] + (y[1] - y[0]) * (s / e.len) : ground(x, z), off]; };
    return { e, u: [ux, uz], left, at, v: SPEED[e.s.kind] };
  });
  parts.forEach((p, i) => {
    const prev = parts[(i + parts.length - 1) % parts.length], next = parts[(i + 1) % parts.length];
    const trim = (t) => Math.min(p.e.len * 0.45, 0.3 + 8 * Math.sin(Math.min(t, Math.PI / 2)));
    const s0 = trim(turn(prev.e, p.e)), t1 = turn(p.e, next.e), s1 = p.e.len - trim(t1);
    const put = (q, left = p.left, v = p.v) => out.push([q[0], q[1], q[2], left, v]);
    put(p.at(s0));
    // Points in between only where the ground bends
    let from = s0;
    const slow = bumpsOn(p.e).map(([a, b]) => [Math.max(s0 + 0.3, a), Math.min(s1 - 0.3, b)]).filter(([a, b]) => b - a > 0.5);
    slowed += slow.length;
    const past = (s) => { while (slow.length && slow[0][0] <= s) { const [a, b] = slow.shift(); if (a <= from) continue; put(p.at(a), p.left, BUMP_SPEED); put(p.at(b)); from = b; } };
    for (let s = s0 + 10; s < s1 - 5; s += 10) {
      past(s);
      if (from >= s) continue;
      const [a, m, b] = [p.at(from), p.at(s), p.at(Math.min(s1, s + 10))], k = (s - from) / (Math.min(s1, s + 10) - from);
      if (Math.abs(a[2] + (b[2] - a[2]) * k - m[2]) > 0.12 || Math.abs(a[3] + (b[3] - a[3]) * k - m[3]) > 0.1) { put(p.at(s)); from = s; }
    }
    past(s1);
    const a = p.at(s1);
    put(a);
    if (t1 < 0.15) return;
    const b = next.at(Math.min(next.e.len * 0.45, 0.3 + 8 * Math.sin(Math.min(t1, Math.PI / 2))));
    const left = Math.min(p.left, next.left), n = t1 > 2.5 ? 8 : 5;
    if (t1 > 2.5) { // turning round: half a circle
      const [cx, cz] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], r = Math.max(2.5, Math.hypot(b[0] - a[0], b[1] - a[1]) / 2);
      for (let k = 1; k < n; k++) { const w = (k / n) * Math.PI; put([cx + (a[0] - cx) * Math.cos(w) + p.u[0] * r * Math.sin(w), cz + (a[1] - cz) * Math.cos(w) + p.u[1] * r * Math.sin(w), a[2] + ((b[2] - a[2]) * k) / n], left); }
      return;
    }
    // Rounded towards the point where the two lanes meet
    const det = p.u[0] * next.u[1] - p.u[1] * next.u[0], reach = det ? ((b[0] - a[0]) * next.u[1] - (b[1] - a[1]) * next.u[0]) / det : -1;
    const c = reach > 0 && reach < 25 ? [a[0] + p.u[0] * reach, a[1] + p.u[1] * reach] : [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    for (let k = 1; k < n; k++) { const t = k / n, q = 1 - t; put([q * q * a[0] + 2 * q * t * c[0] + t * t * b[0], q * q * a[1] + 2 * q * t * c[1] + t * t * b[1], a[2] + (b[2] - a[2]) * t], left); }
  });
  return out.filter((q, i) => { const o = out[(i + 1) % out.length]; return Math.hypot(q[0] - o[0], q[1] - o[1]) > 0.25; });
}
/** Without the points a straight line passes within 12 cm of anyway */
function simplify(r) {
  const keep = [r[0]];
  for (let i = 0; i < r.length - 1;) {
    let j = i + 1;
    for (let n = j + 1; n < r.length && n < i + 40; n++) {
      const [a, b] = [r[i], r[n]], d = [0, 1, 2].map((c) => b[c] - a[c]), len = Math.hypot(d[0], d[1]);
      if (len < 0.5 || len > 300) break;
      let ok = true;
      for (let m = i + 1; m < n && ok; m++) {
        const p = r[m], t = ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (len * len);
        ok = p[3] === a[3] && p[4] === a[4] && t > 0 && t < 1 && Math.hypot(a[0] + d[0] * t - p[0], a[1] + d[1] * t - p[1]) < 0.12 && Math.abs(a[2] + d[2] * t - p[2]) < 0.12;
      }
      if (!ok) break;
      j = n;
    }
    keep.push(r[j]); i = j;
  }
  return keep;
}
const routes = loops.map(geometry).map(simplify);

// --- checks -------------------------------------------------------------------------
let gap = 0, kept = 0;
for (const r of routes) r.forEach((p, i) => { const q = r[(i + 1) % r.length]; gap = Math.max(gap, Math.hypot(q[0] - p[0], q[1] - p[1])); if (isOnSite(p[0], p[1])) kept++; });
if (kept) throw new Error(`${kept} points on the hall's map or at the circuit`);

// --- write: per route its first point (int32 cm), then steps (int16 cm), height (int16 cm), left lane (0.1 m), speed (0.2 m/s)
for (let i = 0; i < routes.length; i++) { // steps have to fit into int16
  routes[i] = routes[i].flatMap((p, k, r) => { const q = r[(k + 1) % r.length], n = Math.ceil(Math.max(Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1])) / 300); return Array.from({ length: Math.max(1, n) }, (_, j) => [0, 1, 2].map((c) => p[c] + ((q[c] - p[c]) * j) / Math.max(1, n)).concat(p[3], p[4])); });
}
const size = 4 + routes.reduce((s, r) => s + 12 + r.length * 8, 0), buf = new DataView(new ArrayBuffer(size));
let o = 0;
buf.setUint32(o, routes.length, true); o += 4;
for (const r of routes) {
  let [x, z] = [Math.round(r[0][0] * 100), Math.round(r[0][1] * 100)];
  buf.setUint32(o, r.length, true); buf.setInt32(o + 4, x, true); buf.setInt32(o + 8, z, true); o += 12;
  for (const p of r) {
    const [nx, nz] = [Math.round(p[0] * 100), Math.round(p[1] * 100)];
    buf.setInt16(o, nx - x, true); buf.setInt16(o + 2, nz - z, true); buf.setInt16(o + 4, Math.round(p[2] * 100), true); buf.setUint8(o + 6, Math.round(p[3] * 10)); buf.setUint8(o + 7, Math.round(p[4] * 5)); o += 8;
    x = nx; z = nz;
  }
}
fs.writeFileSync(path.join(root, POZNAN ? 'public/traffic-poznan.bin' : 'public/traffic-city.bin'), new Uint8Array(buf.buffer));
const km = (es) => +(es.reduce((s, e) => s + e.len, 0) / 1000).toFixed(1);
console.log({ slowed, edges: [before, edges.length], laneKm: km(edges), twiceKm: km(twice), loops: loops.length, loopKm: loops.map(km).sort((a, b) => b - a).slice(0, 12), uTurns: edges.filter((e) => e.a === e.next.b).length, points: routes.reduce((s, r) => s + r.length, 0), longestStep: +gap.toFixed(1), kB: Math.round(size / 1000) });
