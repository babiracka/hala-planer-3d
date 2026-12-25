/**
 * Puts the short stretches of street between two bridges or ramps on an embankment, in the finished tiles.
 *
 *   node scripts/city/close-gaps.mjs [public/city] [--dry]     (after grade-streets.mjs; needs Node 22.18+)
 *   node scripts/city/build-traffic.mjs, build-transit.mjs, build-gps.mjs     (they take their heights from the tiles)
 *
 * Between two decks the axis of a street may touch the ground for a few metres. It lies on the terrain there, which falls
 * away under its edges: cars on the hard shoulder of the A8 dropped off the deck and went on underneath the next one.
 * Where a single deck ends beside such a drop, its embankment goes on until the terrain is level across the street.
 * Smaller ones are mended by the game (mendDecks in src/city/tileMesh.ts). A second run changes nothing.
 * Lamps, benches and signs beside a new embankment come up with it. PLACES holds single spots where the heights themselves are wrong.
 */
import fs from 'node:fs';
import path from 'node:path';
import { decodeLamps, encodeLamps, LAMP_N } from '../../src/city/lampFormat.ts';
import { L_BRIDGE, LINE, TILE_SIZE as T } from '../../src/city/tileFormat.ts';
import { root } from './street-tiles.mjs';
import { readTiles, writeTiles } from './tile-files.mjs';

const dir = path.resolve(process.argv.slice(2).find((q) => !q.startsWith('--')) ?? path.join(root, 'public/city')), DRY = process.argv.includes('--dry');
/** Longest stretch between two decks, points along it, an edge this far below the axis counts, a slope this far above it is left alone (m) */
const LONGEST = 100, EVERY = 4, SUNK = 0.3, SLOPE = 0.6;
/** Beside a drop at its end that a car does not climb back (STEP_UP in src/city/level.ts), what counts as level again, and how far that may be (m) */
const DROP = 0.55, LEVEL = 0.15, LONG = 250;
const HALF = T / 2, N = 26, S = 20;
const tiles = readTiles(dir);
const changed = new Set();

/**
 * Seen by eye. `ways`: points along a street with their new heights, on decks that are there or, between two of its
 * points on the ground, on new ones; without a height the way comes down to the terrain. `ground`: points of the terrain grid
 */
const PLACES = {
  trasa: {
    // A road under the S5: the height model still has the old bank across the road
    ground: [
      [-47720, 15040, -30.4], [-47720, 15060, -30.9], [-47720, 15080, -30.8], [-47720, 15100, -30.4], [-47720, 15120, -30.6], [-47720, 15160, -31], [-47700, 15060, -31.2],
    ],
    ways: [
      [[-47706.3, 15123.5], [-47705.8, 15113.8], [-47705.4, 15104.2], [-47704.9, 15094.6], [-47704.4, 15085], [-47704, 15075.4]],
      // Slip roads that part on one bridge: one climbed over the other, and both had a hump
      [[-136036.2, 33881.1, -1.54], [-136041.5, 33880.7, -1.6], [-136046.9, 33880.2, -1.68], [-136052.2, 33879.8, -1.77], [-136057.6, 33879.4, -1.87], [-136062.9, 33879, -1.97], [-136068.2, 33878.6, -2.08], [-136074.5, 33878, -2.22], [-136080.8, 33877.3, -2.36], [-136085.6, 33877.1, -2.47], [-136093.1, 33875.3, -2.66], [-136100.6, 33873.6, -2.86], [-136107.1, 33871.6, -3.05], [-136113.7, 33869.5, -3.26], [-136120.2, 33867.5, -3.48], [-136129.1, 33863.2, -3.88], [-136138, 33859, -4.4]],
      [[-136036.2, 33881.1, -1.54], [-136043.3, 33881.8, -1.63], [-136050.3, 33882.6, -1.74], [-136057.4, 33883.3, -1.86], [-136064.5, 33884, -1.99]],
      // Ramps with a hump where the ground is level
      [[-136146.7, 34058.4, -6.52], [-136155.5, 34061.3, -6.64], [-136164.2, 34062.5, -6.76], [-136168.8, 34062.3], [-136177.9, 34061.4], [-136188.6, 34058.6], [-136194.3, 34055.9], [-136200, 34053.2], [-136209, 34046.6], [-136217, 34039.5], [-136225.1, 34032.4], [-136233.2, 34025.3]],
      [
        [-136280.7, 33978.2], [-136278, 33986.2], [-136275.2, 33994.2], [-136271.2, 34002.9], [-136268, 34012.4], [-136266.5, 34019], [-136264.9, 34025.6],
        [-136264.4, 34035.5], [-136265.7, 34046.5], [-136268, 34053.2], [-136272.5, 34062.7], [-136276.8, 34069.5],
      ],
      [[-152076.5, 30607.6, 9.97], [-152077.1, 30599, 10.06], [-152077.7, 30590.3, 10.13], [-152078.3, 30581.7, 10.19], [-152078.3, 30574.3, 10.22], [-152077.8, 30568.7, 10.23], [-152076.4, 30563.3, 10.23], [-152074.6, 30557.9, 10.16], [-152072.6, 30553.9, 10.1], [-152069.5, 30549.4, 10.02]],
      [[-152076.5, 30607.6, 9.97], [-152079.2, 30599.4, 10.06], [-152081.9, 30591.3, 10.12]],
    ],
  },
  city: {
    // The bank of the river began under the street
    ground: [[-8540, 3780, -12.4], [-8560, 3780, -12.4]],
    // The service road between two tracks near the main station lay under the bank of one of them
    ways: [[
      [-7243.9, 2099, -7.25], [-7247.8, 2106.7, -7.08], [-7251.8, 2114.3, -6.95], [-7255.8, 2122, -6.8], [-7259.7, 2129.6, -6.64], [-7263.7, 2137.3, -6.51], [-7267.8, 2145.3, -6.38], [-7271.8, 2153.3, -6.26], [-7275.8, 2161.3, -6.14],
      [-7283.9, 2177.3, -5.9], [-7288.5, 2185.8, -5.77], [-7293.1, 2194.4, -5.65], [-7297.7, 2202.9, -5.55], [-7302.3, 2211.4, -5.5],
    ],
    // Where the tiles of the eastern ring road meet the older ones, each side had heights of its own
    [[-16184.08, -5981.24], [-16180.12, -5989.98, -2.75], [-16176.14, -5998.72, -2.28], [-16172.18, -6007.46, -1.91], [-16168.2, -6016.2, -1.54]],
    [[-16188, -5995.8, -2.49], [-16185.7, -6002.9, -2.24], [-16182.4, -6011.7, -1.89]],
    [[-16194.2, -6005.8, -1.95], [-16196.9, -5998.8, -2.16]],
    [[-16202.6, -6004.9, -2.06], [-16204.4, -5996.5, -2.15], [-16206.2, -5988.1, -2.23]],
    [[-9491.7, -7679.7], [-9498.6, -7686.7], [-9506.7, -7688.9], [-9516.2, -7689.5], [-9521.8, -7690]],
    [[-9519.9, -7675.9], [-9513.3, -7678.8], [-9507.5, -7679.4], [-9501.9, -7679.2], [-9497.7, -7679.2], [-9491.7, -7679.7]],
    [[-4971.7, -5756, -8.9], [-4979.8, -5751.2, -8.84], [-4988, -5746.5, -8.86], [-4996.1, -5741.7, -8.9], [-5003.5, -5737.3, -8.93], [-5011, -5733, -8.86], [-5018.4, -5728.7, -8.75]],
    ],
  },
}[path.basename(dir)] ?? {};
for (const [k, q] of tiles) for (const [x, z, y] of PLACES.ground ?? []) {
  const i = (x - q.ox + HALF) / S, j = (z - q.oz + HALF) / S;
  if (i >= 0 && j >= 0 && i < N && j < N && Math.abs(q.t.heights[i * N + j] - y) > 0.006) { q.t.heights[i * N + j] = y; changed.add(k); }
}

function groundAt(x, z) {
  const q = tiles.get(`${Math.floor(x / T)}_${Math.floor(z / T)}`);
  if (!q) return NaN;
  const h = q.t.heights, u = (x - q.ox + HALF) / S, v = (z - q.oz + HALF) / S, i = Math.min(N - 2, Math.floor(u)), j = Math.min(N - 2, Math.floor(v)), fu = u - i, fv = v - j, at = i * N + j, p = h[at], s = h[at + N + 1];
  if (fu > fv) { const r = h[at + N]; return p + (r - p) * fu + (s - r) * fv; }
  const r = h[at + 1]; return p + (r - p) * fv + (s - r) * fu;
}

// Two tiles may cut the same street into other pieces: the points of the places go into both
for (const q of tiles.values()) for (const l of q.t.lines) if (PLACES.ways && l.kind >= LINE.service) for (const [X, Z] of PLACES.ways.flat()) {
  const x = X - q.ox, z = Z - q.oz;
  if (Math.abs(x) > HALF + 40 || Math.abs(z) > HALF + 40) continue;
  for (let i = 2; i < l.pts.length; i += 2) {
    const [ax, az, bx, bz] = l.pts.slice(i - 2, i + 2), len = Math.hypot(bx - ax, bz - az), f = ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / (len * len);
    if (f * len > 0.5 && (1 - f) * len > 0.5 && Math.abs((x - ax) * (bz - az) - (z - az) * (bx - ax)) / len < 0.1) { l.pts.splice(i, 0, x, z); break; }
  }
}

// --- streets as nodes and stretches between them, whatever tiles they are in -------------
const nodes = [], cells = new Map();
/** The node at a point; tiles round the same point by up to a step of 2 cm */
function node(x, z) {
  const cx = Math.round(x * 10), cz = Math.round(z * 10);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const n = cells.get((cx + a) * 4194304 + cz + b); if (n && Math.hypot(n.x - x, n.z - z) < 0.08) return n; }
  const n = { id: nodes.length, x, z, y: NaN, segs: [] };
  cells.set(cx * 4194304 + cz, n); nodes.push(n);
  return n;
}
const nodesOf = (l, { ox, oz }) => Array.from({ length: l.pts.length / 2 }, (_, i) => node(l.pts[i * 2] + ox, l.pts[i * 2 + 1] + oz));
const keyOf = (a, b) => (a.id < b.id ? `${a.id}_${b.id}` : `${b.id}_${a.id}`);
const segs = new Map();
for (const q of tiles.values()) {
  // Where a deck ends, not where the edge of a tile cuts it
  for (const d of q.t.decks) if (d.kind >= LINE.service) { const ns = nodesOf(d, q); for (const i of [0, ns.length - 1]) if (Math.max(Math.abs(d.pts[i * 2]), Math.abs(d.pts[i * 2 + 1])) <= HALF) ns[i].y = d.y[i]; }
  for (const l of q.t.lines) if (l.kind >= LINE.service) nodesOf(l, q).forEach((b, i, ns) => {
    const a = ns[i - 1];
    if (!a || a === b || segs.has(keyOf(a, b))) return;
    const s = { a, b, w: l.width, len: Math.hypot(b.x - a.x, b.z - a.z) };
    segs.set(keyOf(a, b), s); a.segs.push(s); b.segs.push(s);
  });
}

// --- the places --------------------------------------------------------------------------
/** Stretch -> heights along it, seen from its node `a` */
const raised = new Map(), places = [];
for (const way of PLACES.ways ?? []) {
  const ys = way.map(([x, z, y]) => y ?? groundAt(x, z) + 0.02), spot = (x, z) => way.findIndex((p) => Math.hypot(p[0] - x, p[1] - z) < 0.12), found = new Set();
  for (const [k, q] of tiles) for (const d of q.t.decks) if (d.kind >= LINE.service) {
    const at = d.y.map((_, i) => spot(d.pts[i * 2] + q.ox, d.pts[i * 2 + 1] + q.oz));
    at.forEach((n, i) => {
      if (n < 0 || ![at[i - 1], at[i + 1]].some((o) => o >= 0 && Math.abs(o - n) === 1)) return;
      if (at[i + 1] >= 0) found.add(Math.min(n, at[i + 1]));
      if (Math.abs(d.y[i] - ys[n]) > 0.012) { d.y[i] = ys[n]; changed.add(k); }
    });
  }
  // A tile may know as a line on the ground what is a deck in the next one
  const at = way.map(([x, z]) => nodes.filter((n) => Math.hypot(n.x - x, n.z - z) < 0.12));
  for (let i = 1; i < way.length; i++) {
    const s = at[i - 1].flatMap((a) => at[i].map((b) => [segs.get(keyOf(a, b)), a])).find(([s]) => s);
    if (s) raised.set(s[0], s[0].a === s[1] ? [ys[i - 1], ys[i]] : [ys[i], ys[i - 1]]);
    else if (!found.has(i - 1)) console.log(`no street at ${way[i]}`);
  }
}

// --- from deck to deck ----------------------------------------------------------------
const other = (s, n) => (s.a === n ? s.b : s.a);
for (const start of nodes) for (const first of Number.isNaN(start.y) ? [] : start.segs) {
  const chain = [[first, start]];
  let n = other(first, start), len = first.len;
  while (Number.isNaN(n.y) && len < LONG) {
    const [s] = chain.at(-1), p = other(s, n);
    const next = n.segs.filter((o) => o !== s && ((other(o, n).x - n.x) * (n.x - p.x) + (other(o, n).z - n.z) * (n.z - p.z)) / o.len / s.len > 0.8);
    if (next.length !== 1) break;
    chain.push([next[0], n]); n = other(next[0], n); len += next[0].len;
  }
  if (Number.isNaN(n.y) || n === start || len > LONG || chain.some(([s]) => raised.has(s))) continue;
  let at = 0, low = 0, high = 0, drop = 0;
  const heights = chain.map(([s, from]) => {
    const to = other(s, from), count = Math.max(1, Math.ceil(s.len / EVERY)), [nx, nz] = [(to.z - from.z) / s.len, (from.x - to.x) / s.len];
    const ys = Array.from({ length: count + 1 }, (_, k) => {
      const f = k / count, x = from.x + (to.x - from.x) * f, z = from.z + (to.z - from.z) * f, line = start.y + ((n.y - start.y) * (at + s.len * f)) / len;
      const edges = [-0.45, 0.45].map((o) => groundAt(x + nx * o * s.w, z + nz * o * s.w));
      const y = Math.max(len > LONGEST ? -Infinity : line, groundAt(x, z) + 0.02), end = at + s.len * f;
      low = Math.max(low, y - Math.min(...edges));
      if (end < EVERY || end > len - EVERY) drop = Math.max(drop, y - Math.min(...edges)); high = Math.max(high, Math.max(...edges) - y);
      return y;
    });
    at += s.len;
    return ys;
  });
  if (len > LONGEST && !(drop >= DROP)) continue;
  if (!(low > SUNK) || high > SLOPE) { if (high > SLOPE) places.push({ x: start.x, z: start.z, len, low, skipped: high }); continue; }
  chain.forEach(([s, from], i) => raised.set(s, from === s.a ? heights[i] : heights[i].reverse()));
  places.push({ x: start.x, z: start.z, len, low });
}

/** Stretch -> where it is cut in two */
const cuts = new Map();
const across = (x, z, nx, nz, w) => [-0.45, 0.45].map((o) => groundAt(x + nx * o * w, z + nz * o * w));
for (const start of nodes) for (const first of Number.isNaN(start.y) ? [] : start.segs) {
  if (raised.has(first)) continue;
  const parts = [];
  let s = first, n = start, len = 0, drop = 0, high = 0, done = false;
  while (!done && len < LONG) {
    const to = other(s, n), count = Math.max(1, Math.ceil(s.len / EVERY)), [nx, nz] = [(to.z - n.z) / s.len, (n.x - to.x) / s.len], ys = [];
    for (let k = 0; k <= count && !done; k++) {
      const x = n.x + ((to.x - n.x) * k) / count, z = n.z + ((to.z - n.z) * k) / count, g = groundAt(x, z), edges = across(x, z, nx, nz, s.w), low = g - Math.min(...edges);
      if (!parts.length && k <= 1) drop = Math.max(drop, low);
      high = Math.max(high, Math.max(...edges) - g);
      ys.push(!parts.length && !k ? start.y : g + 0.02);
      done = len + (s.len * k) / count > 3 && low < LEVEL;
    }
    if (!(drop >= DROP)) break;
    parts.push({ s, from: n, ys, count });
    if (done) break;
    len += s.len;
    const next = to.segs.filter((o) => o !== s && ((other(o, to).x - to.x) * (to.x - n.x) + (other(o, to).z - to.z) * (to.z - n.z)) / o.len / s.len > 0.8);
    if (next.length !== 1 || raised.has(next[0])) break;
    s = next[0]; n = to;
  }
  if (!(drop >= DROP)) continue;
  if (!done || high > SLOPE) { places.push({ x: start.x, z: start.z, len, low: drop, skipped: high }); continue; }
  for (const { s, from, ys, count } of parts) {
    let part = s;
    if (ys.length <= count) {
      const to = other(s, from), f = (ys.length - 1) / count, m = node(from.x + (to.x - from.x) * f, from.z + (to.z - from.z) * f);
      const piece = (a, b) => { const q = { a, b, w: s.w, len: Math.hypot(b.x - a.x, b.z - a.z) }; segs.set(keyOf(a, b), q); return q; };
      part = piece(from, m); piece(m, to); cuts.set(s, m);
    }
    raised.set(part, part.a === from ? ys : ys.reverse());
  }
  places.push({ x: start.x, z: start.z, len, low: drop, one: true });
}

// --- lines become decks ------------------------------------------------------------------
/** Points of the new embankments: x, z, height, how far what stands beside them comes along */
const banks = [];
/** The line with the points where stretches of it are cut */
function split(l, q) {
  const pts = l.pts.slice(0, 2);
  nodesOf(l, q).forEach((b, i, ns) => {
    if (!i) return;
    const m = cuts.get(ns[i - 1] === b ? null : segs.get(keyOf(ns[i - 1], b)));
    if (m) pts.push(m.x - q.ox, m.z - q.oz);
    pts.push(l.pts[i * 2], l.pts[i * 2 + 1]);
  });
  return pts.length > l.pts.length ? { ...l, pts } : l;
}
for (const [k, q] of tiles) {
  const lines = [], decks = [];
  for (const whole of q.t.lines) {
    const l = whole.kind >= LINE.service ? split(whole, q) : whole;
    const ns = l.kind >= LINE.service ? nodesOf(l, q) : [], up = ns.map((b, i) => (i && ns[i - 1] !== b ? raised.get(segs.get(keyOf(ns[i - 1], b))) : undefined));
    if (!up.some(Boolean)) { lines.push(whole); continue; }
    for (let i = 1; i < ns.length; ) {
      let to = i;
      while (to + 1 < ns.length && !up[to + 1] === !up[i]) to++;
      if (!up[i]) lines.push({ ...l, pts: l.pts.slice(i * 2 - 2, to * 2 + 2) });
      else {
        const pts = l.pts.slice(i * 2 - 2, i * 2), y = [];
        for (let p = i; p <= to; p++) {
          const s = segs.get(keyOf(ns[p - 1], ns[p])), ys = s.a === ns[p - 1] ? up[p] : [...up[p]].reverse(), [ax, az, bx, bz] = l.pts.slice(p * 2 - 2, p * 2 + 2);
          if (p === i) y.push(ys[0]);
          for (let v = 1; v < ys.length; v++) { const f = v / (ys.length - 1); pts.push(ax + (bx - ax) * f, az + (bz - az) * f); y.push(ys[v]); }
        }
        y.forEach((v, n) => banks.push([pts[n * 2] + q.ox, pts[n * 2 + 1] + q.oz, v, l.width / 2 + 2]));
        decks.push({ ...l, flags: l.flags & ~L_BRIDGE, pts, y });
      }
      i = to + 1;
    }
  }
  if (decks.length) { q.t.lines = lines; q.t.decks.push(...decks); changed.add(k); }
}
console.log({ tiles: tiles.size, changed: changed.size, closed: places.filter((p) => p.skipped === undefined).length, left: places.filter((p) => p.skipped !== undefined).length });
for (const p of places.sort((a, b) => b.low - a.low).slice(0, process.argv.includes('--list') ? 500 : 0)) console.log(p.x.toFixed(0), p.z.toFixed(0), `${p.len.toFixed(0)} m, edge ${p.low.toFixed(2)} m lower`, p.one ? 'one deck' : '', p.skipped === undefined ? '' : `left alone, slope ${p.skipped.toFixed(1)} m above`);
if (DRY || !changed.size) process.exit();
writeTiles(dir, tiles, [...changed]);
if (path.basename(dir) !== 'city') process.exit(); // the other regions have none

const things = {}, near = new Map(), cell = (x, z) => `${Math.floor(x / 20)}_${Math.floor(z / 20)}`;
for (const [x, z, y, reach] of banks) { const k = cell(x, z); (near.get(k) ?? near.set(k, []).get(k)).push([x, z, y, reach]); }
for (const name of ['lamps-city.bin', 'furniture-city.bin', 'signs-city.bin']) {
  const f = path.join(root, 'public', name), data = fs.readFileSync(f), lamps = decodeLamps(data.buffer.slice(data.byteOffset, data.byteOffset + data.length));
  things[name] = 0;
  for (const l of lamps.values()) for (let i = 0; i < l.length; i += LAMP_N) {
    const [x, z, y] = [l[i], l[i + 1], l[i + 2]];
    let best = null;
    for (const a of [-20, 0, 20]) for (const b of [-20, 0, 20]) for (const p of near.get(cell(x + a, z + b)) ?? []) { const d = Math.hypot(p[0] - x, p[1] - z); if (d < p[3] && (!best || d < best[0])) best = [d, p[2]]; }
    if (best && best[1] - y > 0.2 && best[1] - y < 2 && Math.abs(groundAt(x, z) - y) < 0.6) { l[i + 2] = best[1] - 0.1; things[name]++; }
  }
  if (things[name]) fs.writeFileSync(f, encodeLamps(lamps));
}
console.log(things);
