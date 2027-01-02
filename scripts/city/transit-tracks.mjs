/**
 * Tram and railway tracks out of the finished tiles, as one graph per kind. Used by build-transit.mjs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { decodeTile, HEIGHT_N, HEIGHT_STEP, LINE, TILE_SIZE as T } from '../../src/city/tileFormat.ts';

const HALF = T / 2;

function terrainAt(h, x, z) { // as in tileMesh.ts
  const u = Math.max(0, Math.min(HEIGHT_N - 1, (x + HALF) / HEIGHT_STEP)), v = Math.max(0, Math.min(HEIGHT_N - 1, (z + HALF) / HEIGHT_STEP));
  const i = Math.min(HEIGHT_N - 2, Math.floor(u)), j = Math.min(HEIGHT_N - 2, Math.floor(v)), fu = u - i, fv = v - j, at = i * HEIGHT_N + j, p = h[at], s = h[at + HEIGHT_N + 1];
  if (fu > fv) { const q = h[at + HEIGHT_N]; return p + (q - p) * fu + (s - q) * fv; }
  const r = h[at + 1]; return p + (r - p) * fv + (s - r) * fu;
}

/** Everything the routes need from the tiles: segments of tracks and main streets, terrain, which tiles there are */
export function readTiles(...dirs) {
  const heights = new Map(), segs = { tram: [], rail: [], road: [] };
  for (const dir of dirs) for (const f of fs.readdirSync(dir)) {
    const m = f.match(/^(-?\d+)_(-?\d+)\.bin$/);
    if (!m || heights.has(`${m[1]}_${m[2]}`) || (dirs.length > 1 && !(m[1] < -272))) continue; // of the road from Wrocław only the end
    const [i, j] = [Number(m[1]), Number(m[2])], ox = (i + 0.5) * T, oz = (j + 0.5) * T, b = fs.readFileSync(path.join(dir, f));
    const tile = decodeTile(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    heights.set(`${i}_${j}`, tile.heights);
    for (const [list, deck] of [[tile.lines, false], [tile.decks, true]]) for (const l of list) {
      const to = l.kind === LINE.tram ? segs.tram : l.kind === LINE.rail ? segs.rail : l.kind >= LINE.tertiary ? segs.road : null;
      if (!to) continue;
      for (let q = 0; q + 3 < l.pts.length; q += 2) {
        const [ax, az, bx, bz] = l.pts.slice(q, q + 4);
        if (Math.hypot(bx - ax, bz - az) < 0.05) continue;
        const s = { a: [ax + ox, az + oz], b: [bx + ox, bz + oz], y: deck ? [l.y[q / 2], l.y[q / 2 + 1]] : null };
        // Ends of long segments are cut off 60 m beyond the tile: put together again below
        const at = (x, z) => Math.abs(Math.max(Math.abs(x), Math.abs(z)) - HALF - 60) < 0.05;
        if (!deck && (at(ax, az) || at(bx, bz))) { s.cut = true; to.push(s); continue; }
        if (Math.abs(ax + bx) / 2 > HALF || Math.abs(az + bz) / 2 > HALF) continue; // the neighbour's
        to.push(s);
      }
    }
  }
  const ground = (x, z) => { const i = Math.floor(x / T), j = Math.floor(z / T), h = heights.get(`${i}_${j}`); return h ? terrainAt(h, x - (i + 0.5) * T, z - (j + 0.5) * T) : 0; };
  return { segs, ground, hasTile: (x, z) => heights.has(`${Math.floor(x / T)}_${Math.floor(z / T)}`) };
}

/** Segments the tiles cut, whole again */
function mend(segs) {
  const cut = segs.filter((s) => s.cut), out = segs.filter((s) => !s.cut), done = new Set();
  for (const s of cut) {
    if (done.has(s)) continue;
    const group = [s], len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]), u = [(s.b[0] - s.a[0]) / len, (s.b[1] - s.a[1]) / len];
    const along = (p) => (p[0] - s.a[0]) * u[0] + (p[1] - s.a[1]) * u[1], off = (p) => Math.abs((p[0] - s.a[0]) * u[1] - (p[1] - s.a[1]) * u[0]);
    let [lo, hi] = [0, len];
    for (let grown = true; grown;) {
      grown = false;
      for (const o of cut) {
        if (group.includes(o) || off(o.a) > 0.4 || off(o.b) > 0.4 || along(o.b) <= along(o.a) || along(o.a) > hi || along(o.b) < lo) continue;
        group.push(o); lo = Math.min(lo, along(o.a)); hi = Math.max(hi, along(o.b)); grown = true;
      }
    }
    group.forEach((g) => done.add(g));
    out.push({ a: group.reduce((p, g) => (along(g.a) < along(p) ? g.a : p), s.a), b: group.reduce((p, g) => (along(g.b) > along(p) ? g.b : p), s.b), y: null });
  }
  return out;
}

/** Buckets of segments, for looking up what is near a point */
export function gridOf(segs, C = 40) {
  const cells = new Map(), k = (i, j) => i * 100003 + j;
  for (const s of segs) {
    for (let i = Math.floor(Math.min(s.a[0], s.b[0]) / C); i <= Math.floor(Math.max(s.a[0], s.b[0]) / C); i++) for (let j = Math.floor(Math.min(s.a[1], s.b[1]) / C); j <= Math.floor(Math.max(s.a[1], s.b[1]) / C); j++) {
      if (!cells.has(k(i, j))) cells.set(k(i, j), []);
      cells.get(k(i, j)).push(s);
    }
  }
  return (x, z, r, fn) => {
    const seen = new Set();
    for (let i = Math.floor((x - r) / C); i <= Math.floor((x + r) / C); i++) for (let j = Math.floor((z - r) / C); j <= Math.floor((z + r) / C); j++) for (const s of cells.get(k(i, j)) ?? []) if (!seen.has(s)) { seen.add(s); fn(s); }
  };
}

/** Nodes and undirected edges { a, b, len, ya, yb }, in the order of the points in OpenStreetMap */
export function graphOf(raw, ground) {
  const pos = [], cells = new Map();
  const node = ([x, z]) => {
    const [i, j] = [Math.floor(x), Math.floor(z)];
    for (let p = i - 1; p <= i + 1; p++) for (let q = j - 1; q <= j + 1; q++) for (const n of cells.get(`${p},${q}`) ?? []) if (Math.hypot(pos[n][0] - x, pos[n][1] - z) < 0.12) return n;
    pos.push([x, z]);
    if (!cells.has(`${i},${j}`)) cells.set(`${i},${j}`, []);
    cells.get(`${i},${j}`).push(pos.length - 1);
    return pos.length - 1;
  };
  let list = mend(raw).map((s) => ({ a: node(s.a), b: node(s.b), ya: s.y ? s.y[0] : ground(...s.a), yb: s.y ? s.y[1] : ground(...s.b), deck: !!s.y }));
  // Switches in the middle of a straight track lost their point when the tiles were simplified
  const level = new Map();
  for (const e of list) { level.set(e.a, e.ya); level.set(e.b, e.yb); }
  const nodesNear = (x0, z0, x1, z1, fn) => { for (let i = Math.floor(Math.min(x0, x1)) - 1; i <= Math.max(x0, x1) + 1; i++) for (let j = Math.floor(Math.min(z0, z1)) - 1; j <= Math.max(z0, z1) + 1; j++) for (const n of cells.get(`${i},${j}`) ?? []) fn(n); };
  let split = 0;
  list = list.flatMap((e) => {
    const [ax, az] = pos[e.a], [bx, bz] = pos[e.b], len = Math.hypot(bx - ax, bz - az), on = [];
    if (len < 0.3) return [e];
    // Along the line only: long diagonal ones have huge boxes
    const n = Math.ceil(len / 20), seen = new Set();
    for (let k = 0; k < n; k++) nodesNear(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n, ax + ((bx - ax) * (k + 1)) / n, az + ((bz - az) * (k + 1)) / n, (m) => {
      if (m === e.a || m === e.b || seen.has(m)) return;
      seen.add(m);
      const [x, z] = pos[m], s = ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / len, d = Math.abs((x - ax) * (bz - az) - (z - az) * (bx - ax)) / len;
      if (s > 0.1 && s < len - 0.1 && d < 0.2 && Math.abs(level.get(m) - (e.ya + ((e.yb - e.ya) * s) / len)) < 1.5) on.push([s, m]);
    });
    if (!on.length) return [e];
    on.sort((p, q) => p[0] - q[0]);
    split += on.length;
    const out = [];
    let [from, y0] = [e.a, e.ya];
    for (const [s, m] of [...on, [len, e.b]]) { const y = e.ya + ((e.yb - e.ya) * s) / len; out.push({ a: from, b: m, ya: y0, yb: y, deck: e.deck }); [from, y0] = [m, y]; }
    return out;
  });
  const seen = new Set(), edges = [];
  for (const e of list) {
    const k = e.a < e.b ? `${e.a},${e.b}` : `${e.b},${e.a}`;
    if (e.a === e.b || seen.has(k)) continue;
    seen.add(k);
    edges.push({ ...e, len: Math.hypot(pos[e.b][0] - pos[e.a][0], pos[e.b][1] - pos[e.a][1]) });
  }
  return { pos, edges, split };
}

/**
 * Ways to drive the edges: { a, b, len, e, back, side, next: [] }; next = where a vehicle may go on without a jerk.
 * `side`: 1 = the other track of the line is on the left, as it should be, -1 = on the right, 0 = alone or in between.
 */
export function directed({ pos, edges }, bothWays, maxTurn) {
  const ds = [];
  for (const e of edges) {
    const f = { a: e.a, b: e.b, len: e.len, e, back: false, ya: e.ya, yb: e.yb };
    ds.push(f);
    if (bothWays) { const g = { a: e.b, b: e.a, len: e.len, e, back: true, ya: e.yb, yb: e.ya }; f.twin = g; g.twin = f; ds.push(g); }
  }
  for (const d of ds) d.u = [(pos[d.b][0] - pos[d.a][0]) / d.len, (pos[d.b][1] - pos[d.a][1]) / d.len];
  const out = new Map();
  for (const d of ds) { if (!out.has(d.a)) out.set(d.a, []); out.get(d.a).push(d); }
  const cos = Math.cos(maxTurn);
  for (const d of ds) d.next = (out.get(d.b) ?? []).filter((o) => o.e !== d.e && d.u[0] * o.u[0] + d.u[1] * o.u[1] > cos);
  const near = gridOf(edges.map((e) => ({ a: pos[e.a], b: pos[e.b], e })));
  for (const d of ds) {
    if (d.back) { d.side = -d.twin.side; continue; }
    const [mx, mz] = [(pos[d.a][0] + pos[d.b][0]) / 2, (pos[d.a][1] + pos[d.b][1]) / 2];
    let [left, right] = [false, false];
    near(mx, mz, 7, (s) => {
      if (s.e === d.e) return;
      const len = s.e.len, vx = (s.b[0] - s.a[0]) / len, vz = (s.b[1] - s.a[1]) / len;
      if (Math.abs(vx * d.u[0] + vz * d.u[1]) < 0.985) return;
      const t = (mx - s.a[0]) * vx + (mz - s.a[1]) * vz;
      if (t < 0 || t > len) return;
      const off = (s.a[0] + vx * t - mx) * -d.u[1] + (s.a[1] + vz * t - mz) * d.u[0]; // > 0 = right
      if (Math.abs(off) < 2.2 || Math.abs(off) > 6.5) return;
      if (off > 0) right = true; else left = true;
    });
    d.side = left === right ? 0 : left ? 1 : -1;
  }
  return ds;
}
