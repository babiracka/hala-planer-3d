/**
 * Lanes of the main streets, and the shape of the road where their number changes, added to the finished tiles.
 *
 *   node scripts/city/lay-lanes.mjs dls.v8 wlkp.v8 [--only=region,region] [--dry]     (after smooth-decks.mjs; needs Node 22.18+, all regions at once)
 *   node scripts/city/build-traffic.mjs, build-traffic-a4.mjs     (cars keep to these lanes)
 *
 * dls.v8, wlkp.v8: osm-extract.mjs with the boxes 15.66,50.5,17.3,51.7 and 16.33,51.50,17.05,52.50. What they say about
 * lanes and turns is used where it fits the width of the street in the tiles. Without them: lanes by the width alone.
 *
 * OpenStreetMap draws a street as one line that changes its width from one point to the next. Here
 *  - a lane that is added opens beside the others over some 10 to 70 m, the others go straight on,
 *  - carriageways that part begin side by side, each on its own half of the street,
 *  - slip roads leave and join on the outermost lane instead of the middle of the road.
 * The plain axes stay in the tile, the shapes come in addition (LaneShape in src/city/tileFormat.ts). Runs on its own
 * output: everything is made anew from the axes.
 */
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import { lonLatToHall } from '../../src/city/geo.ts';
import { MARGIN, SHOULDER } from '../../src/city/markings.ts';
import { decodeLamps, encodeLamps, LAMP_N } from '../../src/city/lampFormat.ts';
import { HEIGHT_N as N, HEIGHT_STEP as S, L_CROSSING, L_MARKED, LINE, TILE_SIZE as T, TURN } from '../../src/city/tileFormat.ts';
import { root } from './street-tiles.mjs';
import { POZNAN_REGIONS, streetSegments } from './street-segments.mjs';
import { readTiles, writeTiles } from './tile-files.mjs';

/** `--only a,b`: change the tiles of these alone, for a region that has come later; the others are read, and stay */
const ONLY = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',');
const REGIONS = ['', 'poznan', 'gokart', 'poznan-miasto', 'trasa', 'krzywa', 'trasa-krzywa', 'trasa-sowie'];
const DRY = process.argv.includes('--dry'), inputs = process.argv.slice(2).filter((a) => !a.startsWith('--'));
/** Metres along the road for a metre aside, in town and on fast roads; shortest and longest change */
const RUN = (kind) => (kind >= LINE.trunk ? 18 : 9), SHORT = 8, LONG = 75;
const EVERY = 3, WIDE = 0.15;

// --- streets: nodes, pieces ---------------------------------------------------------
const nodes = [], cells = new Map();
function node(x, z) {
  const cx = Math.round(x * 5), cz = Math.round(z * 5);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const n = cells.get((cx + a) * 4194304 + cz + b); if (n && Math.hypot(n.x - x, n.z - z) < 0.1) return n; }
  const n = { x, z, segs: [], lesser: [] };
  cells.set(cx * 4194304 + cz, n); nodes.push(n);
  return n;
}
const segs = [];
{
  const known = new Set();
  for (const s of streetSegments(LINE.living, null, REGIONS).values()) {
    const [a, b] = [node(...s.a), node(...s.b)], len = Math.hypot(b.x - a.x, b.z - a.z);
    if (a === b || len < 0.05) continue;
    const q = { a, b, len, kind: s.kind, one: s.one, w: s.w, flags: s.flags, y: s.y };
    if (s.kind < LINE.tertiary) { a.lesser.push(q); b.lesser.push(q); continue; }
    if (a.segs.some((o) => o.a === b || (o.b === b && known.has(o)))) continue;
    known.add(q); segs.push(q); a.segs.push(q); b.segs.push(q);
  }
}
const away = (s, n) => { const o = s.a === n ? s.b : s.a; return [(o.x - n.x) / s.len, (o.z - n.z) / s.len]; };
const cosOf = (p, q) => p[0] * q[0] + p[1] * q[1];
const crossOf = (p, q) => p[0] * q[1] - p[1] * q[0]; // > 0: q lies to the right of p

// --- what OpenStreetMap says ------------------------------------------------------------
const C = 25, ck = (x, z) => Math.floor(x / C) * 1000003 + Math.floor(z / C);
const grid = new Map();
for (const s of segs) grid.set(ck((s.a.x + s.b.x) / 2, (s.a.z + s.b.z) / 2), [...(grid.get(ck((s.a.x + s.b.x) / 2, (s.a.z + s.b.z) / 2)) ?? []), s]);
const masks = (v) => v?.split('|').map((q) => q.split(';').reduce((m, t) => m | (/left|reverse/.test(t) && !/merge|slight/.test(t) ? TURN.left : /right/.test(t) && !/merge|slight/.test(t) ? TURN.right : /through|slight/.test(t) ? TURN.on : 0), 0));
const num = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : 0; };
let matched = 0;
for (const f of inputs) for (const w of v8.deserialize(fs.readFileSync(f)).ways) {
  const t = w.tags;
  if (!/^(motorway|trunk|primary|secondary|tertiary)(_link)?$/.test(t.highway ?? '')) continue;
  const p = [];
  for (let i = 0; i < w.ll.length; i += 2) p.push(lonLatToHall(w.ll[i], w.ll[i + 1]));
  for (let i = 1; i < p.length; i++) {
    const [a, b] = [p[i - 1], p[i]], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!(len > 0.05)) continue;
    const u = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], near = new Set();
    for (let k = 0, n = Math.ceil(len / 20); k <= n; k++) for (const x of [-12, 12]) for (const z of [-12, 12]) for (const s of grid.get(ck(a[0] + (b[0] - a[0]) * (k / n) + x, a[1] + (b[1] - a[1]) * (k / n) + z)) ?? []) near.add(s);
    for (const s of near) {
      const [mx, mz] = [(s.a.x + s.b.x) / 2 - a[0], (s.a.z + s.b.z) / 2 - a[1]], along = mx * u[0] + mz * u[1], d = Math.abs(mx * u[1] - mz * u[0]), c = cosOf(u, away(s, s.a));
      if (along < -0.1 || along > len + 0.1 || d > 0.6 || Math.abs(c) < 0.97 || (s.osm && s.osm.d <= d)) continue;
      if (!s.osm) matched++;
      s.osm = { t, d, rev: c < 0 };
    }
  }
}

/** Lanes of a piece and its edges, seen from a to b */
function layoutOf(s) {
  const shoulder = s.kind === LINE.motorway && s.one && s.w > 6, [mL, mR] = shoulder ? [MARGIN, SHOULDER] : [0, 0], span = s.w - mL - mR;
  const marked = !!(s.flags & L_MARKED);
  let total = !marked || (!s.one && s.w < 5.4) ? (s.one ? 1 : 2) : Math.max(s.one ? 1 : 2, Math.round(span / (shoulder ? 3.7 : 3.4)));
  let back = s.one ? 0 : Math.floor(total / 2), turns;
  const t = s.osm?.t, fits = (n) => n > 0 && (n === total || (span / n > 2.7 && span / n < 4.8));
  if (t) {
    const [forward, backward] = s.osm.rev ? ['backward', 'forward'] : ['forward', 'backward'];
    if (s.one) {
      const n = num(t.lanes) || masks(t['turn:lanes'])?.length;
      if (fits(n)) { total = n; const m = masks(t['turn:lanes'] ?? t['turn:lanes:forward']); if (m?.length === n && m.some(Boolean)) turns = m; }
    } else {
      const [mf, mb] = [masks(t[`turn:lanes:${forward}`]), masks(t[`turn:lanes:${backward}`])];
      let [nf, nb] = [num(t[`lanes:${forward}`]) || mf?.length || 0, num(t[`lanes:${backward}`]) || mb?.length || 0];
      const n = num(t.lanes) || nf + nb;
      if (!nf && nb) nf = n - nb; else if (!nb && nf) nb = n - nf; else if (!nf && !nb && n % 2 === 0) nf = nb = n / 2;
      if (nf > 0 && nb > 0 && fits(nf + nb) && !(nf + nb === 2 && total > 2)) {
        total = nf + nb; back = nb;
        if (mf?.length === nf || mb?.length === nb) { const m = [...(mb?.length === nb ? [...mb].reverse() : Array(nb).fill(0)), ...(mf?.length === nf ? mf : Array(nf).fill(0))]; if (m.some(Boolean)) turns = m; }
      }
    }
  }
  const bounds = Array.from({ length: total + 1 }, (_, i) => mL - s.w / 2 + (span * i) / total);
  return { back, fwd: total - back, bounds, eL: -s.w / 2, eR: s.w / 2, turns, one: s.one, w: s.w, kind: s.kind };
}
const mirror = (l) => ({ ...l, back: l.fwd, fwd: l.back, bounds: l.bounds.map((v) => -v).reverse(), eL: -l.eR, eR: -l.eL, turns: l.turns && [...l.turns].reverse() });
for (const s of segs) s.lay = layoutOf(s);
const alike = (p, q) => p.one === q.one && p.back === q.back && p.fwd === q.fwd && Math.abs(p.w - q.w) < WIDE && Math.abs(p.bounds[0] - p.eL - q.bounds[0] + q.eL) < 0.1;

// --- runs: pieces in a row with the same lanes ---------------------------------------------
/** Layout of a piece seen along the way that comes to (or leaves) the node */
const toNode = (s, n) => (s.b === n ? s.lay : mirror(s.lay)), fromNode = (s, n) => (s.a === n ? s.lay : mirror(s.lay));
for (const n of nodes) {
  n.pair = new Map();
  const all = [];
  for (let i = 0; i < n.segs.length; i++) for (let j = i + 1; j < n.segs.length; j++) {
    const [p, q] = [n.segs[i], n.segs[j]], c = cosOf(away(p, n), away(q, n));
    if (c < -0.6 && alike(toNode(p, n), fromNode(q, n))) all.push([c, p, q]);
  }
  for (const [, p, q] of all.sort((a, b) => a[0] - b[0])) if (!n.pair.has(p) && !n.pair.has(q)) { n.pair.set(p, q); n.pair.set(q, p); }
}
const runs = [];
for (const s of segs) {
  if (s.run) continue;
  // To its beginning
  let [cur, from] = [s, s.a];
  for (;;) { const p = from.pair.get(cur); if (!p || p === s) break; cur = p; from = p.a === from ? p.b : p.a; }
  const run = { parts: [], len: 0, ends: [null, null] };
  for (let p = cur; p && !p.run;) {
    const rev = p.b === from;
    p.run = run; p.at = run.len; p.rev = rev;
    run.parts.push(p); run.len += p.len;
    from = rev ? p.a : p.b;
    p = from.pair.get(p);
  }
  const [first, last] = [run.parts[0], run.parts.at(-1)];
  run.lay = first.rev ? mirror(first.lay) : first.lay;
  run.nodes = [first.rev ? first.b : first.a, last.rev ? last.a : last.b];
  run.pts = [[run.nodes[0].x, run.nodes[0].z, 0]];
  for (const p of run.parts) { const e = p.rev ? p.a : p.b; run.pts.push([e.x, e.z, p.at + p.len]); }
  runs.push(run);
}
const pointOf = (run, s) => { const p = run.pts; let i = 1; while (i < p.length - 1 && p[i][2] < s) i++; const f = Math.max(0, Math.min(1, (s - p[i - 1][2]) / (p[i][2] - p[i - 1][2] || 1))); return [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * f, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * f]; };
/** Distance to a run, not further along it than some way from a place */
function distTo(run, at, x, z) {
  let best = Infinity;
  for (let i = 1; i < run.pts.length; i++) {
    const [[ax, az, s0], [bx, bz, s1]] = [run.pts[i - 1], run.pts[i]];
    if (s1 < at - 250 || s0 > at + 250) continue;
    const [dx, dz] = [bx - ax, bz - az], t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

// --- what happens at the nodes ---------------------------------------------------------------
/** Edges of `k` lanes, from the middle of the street outwards, taken over from a street that has them at `q` */
function adopt(q, k, inner) {
  const m = q.length - 1, extra = k - m;
  if (k === 0) return [q[0]];
  if (extra >= 0) return inner ? [...Array(extra).fill(q[0]), ...q] : [...q, ...Array(extra).fill(q[m])];
  return inner ? [q[0], ...q.slice(1 - extra)] : q.slice(0, k + 1);
}
const isEnd = (s, n) => (s.run.nodes[0] === n && s.run.parts[0] === s ? 0 : s.run.nodes[1] === n && s.run.parts.at(-1) === s ? 1 : -1);
const place = (s, n) => (s.rev === (s.a === n) ? s.at + s.len : s.at);
/** `target`: edges the run has at its end, seen away from the node */
function treat(s, n, target, more = {}) {
  const e = isEnd(s, n);
  if (e < 0 || s.run.ends[e]) return false;
  const own = e === 0 ? s.run.lay : mirror(s.run.lay);
  const most = Math.max(Math.abs(target.eL - own.eL), Math.abs(target.eR - own.eR), ...target.bounds.map((v, i) => Math.abs(v - own.bounds[i])));
  if (most < 0.08) return false;
  s.run.ends[e] = { target, own, most, hold: 0, ...more };
  return true;
}
const count = { runs: runs.length, changes: 0, splits: 0, slips: 0 };
for (const n of nodes) {
  if (n.segs.length < 2) continue;
  const items = n.segs.map((s) => ({ s, d: away(s, n) }));
  let best = null;
  for (const h of items) {
    const t = [-h.d[0], -h.d[1]], on = items.filter((o) => o !== h && cosOf(o.d, t) > 0.75), same = items.filter((o) => o !== h && cosOf(o.d, h.d) > 0.75);
    if (!on.length || same.length) continue;
    const score = on.length * 10 + Math.max(...on.map((o) => cosOf(o.d, t)));
    if (!best || score > best.score + 1e-9) best = { h, t, on, score };
  }
  if (!best) continue;
  const { h, t, on } = best, H = toNode(h.s, n);
  // Lying to the right of each other, some way on
  const aside = (o) => { const e = isEnd(o.s, n), r = o.s.run, at = place(o.s, n), ahead = r.parts.indexOf(o.s) >= 0 && (o.s.rev ? o.s.b : o.s.a) === n ? 1 : -1, [x, z] = pointOf(r, Math.max(0, Math.min(r.len, at + ahead * 25))); return { e, lat: (z - n.z) * t[0] - (x - n.x) * t[1] }; };
  for (const o of on) { Object.assign(o, aside(o)); o.L = fromNode(o.s, n); }
  on.sort((p, q) => p.lat - q.lat);
  const crossing = [...n.segs.filter((s) => s !== h.s && !on.some((o) => o.s === s)), ...n.lesser.filter((s) => s.kind >= LINE.residential)].filter((s) => Math.abs(cosOf(away(s, n), t)) < 0.8);
  const hold = crossing.length ? Math.max(...crossing.map((s) => s.w / 2)) + 3 : 0;

  /** Both go on into each other: who changes, and how */
  const change = (o) => {
    const A = H, B = o.L; // along t: A before, B behind the node
    if (alike(A, B) || (A.one && B.one && !A.fwd !== !B.fwd)) return;
    const more = (B.fwd - A.fwd) + (B.back - A.back);
    let behind = more ? more > 0 : B.w > A.w; // the wider one changes
    if (crossing.length) behind = A.fwd !== B.fwd ? true : A.back === B.back; // what leads to a junction keeps its lanes up to it
    const room = (s) => s.run.len;
    if (!crossing.length && room(behind ? o.s : h.s) < 14 && room(behind ? h.s : o.s) > 30) behind = !behind;
    if (isEnd(behind ? o.s : h.s, n) < 0) behind = !behind;
    const [P, Q, s] = behind ? [B, A, o.s] : [mirror(A), mirror(B), h.s]; // both seen away from the node
    /** Is the lane that comes or goes the one next to the middle? */
    const inner = (fwd) => {
      const wide = (fwd ? P.fwd > Q.fwd : P.back > Q.back) ? P : Q, T = wide.turns, two = !wide.one;
      if (T) {
        const list = fwd ? T.slice(wide.back) : T.slice(0, wide.back).reverse();
        if (list[0] && !(list[0] & TURN.on) && list[0] & TURN.left) return true;
        const last = list.at(-1);
        if (last && !(last & TURN.on) && last & TURN.right) return false;
      }
      return two;
    };
    let bounds;
    if (P.one !== Q.one) { const k = P.bounds.length - 1; bounds = P.bounds.map((_, i) => Q.bounds[0] + ((Q.bounds.at(-1) - Q.bounds[0]) * i) / k); }
    else {
      const left = adopt(Q.bounds.slice(0, Q.back + 1).reverse(), P.back, inner(false)).reverse(), right = adopt(Q.bounds.slice(Q.back), P.fwd, inner(true));
      bounds = [...left.slice(0, -1), ...right];
    }
    if (treat(s, n, { bounds, eL: Q.eL, eR: Q.eR }, { hold })) count.changes++;
  };
  if (on.length === 1) { change(on[0]); continue; }
  if (on.length > 3) continue;
  /** The lanes i to i + k of the street before the node, as the beginning of another one */
  const share = (o, i, k) => { const m = o.L.bounds.length - 1, b = H.bounds; return { bounds: o.L.bounds.map((_, q) => { const f = i + (k * q) / m, j = Math.min(b.length - 2, Math.floor(f)); return b[j] + (b[j + 1] - b[j]) * (f - j); }), eL: i === 0 ? H.eL : b[i], eR: i + k === b.length - 1 ? H.eR : b[i + k] }; };
  const lanes = H.bounds.length - 1;
  if (!H.one && on.length === 2 && on.every((o) => o.L.one)) {
    // Carriageways part: those against us on the left
    const [l, r] = on;
    if (!l.L.fwd && !r.L.back && H.back && H.fwd) {
      if (treat(l.s, n, share(l, 0, H.back), { split: r.s })) count.splits++;
      if (treat(r.s, n, share(r, H.back, H.fwd), { split: l.s })) count.splits++;
    }
    continue;
  }
  // Slip roads beside the street that goes on
  const main = on.reduce((p, q) => { const v = (o) => (o.s.run === h.s.run ? 9 : 0) + (o.L.one === H.one ? 3 : 0) + o.L.w / 10 + cosOf(o.d, t); return v(q) > v(p) ? q : p; });
  const side = on.filter((o) => o !== main);
  if (side.some((o) => !o.L.one) || (H.one && side.some((o) => !o.L.fwd !== !H.fwd)) || (H.one && (!main.L.one || !main.L.fwd !== !H.fwd))) continue;
  let [first, last] = [0, lanes];
  for (const o of side) {
    const n0 = o.L.bounds.length - 1, right = o.lat > main.lat, [from, to] = H.one ? [0, lanes] : right ? [H.back, lanes] : [0, H.back];
    if (!H.one && !o.L.fwd === right) continue; // across the other direction
    const k = Math.min(n0, to - from);
    if (k < 1) continue;
    if (treat(o.s, n, share(o, right ? to - k : from, k), { beside: main.s })) count.slips++;
    if (right) last -= k; else first += k;
  }
  const mine = main.L.bounds.length - 1;
  if (H.one && mine < lanes && mine <= lanes) { const i = Math.max(0, Math.min(lanes - mine, side.every((o) => o.lat > main.lat) ? 0 : first)); if (treat(main.s, n, share(main, i, mine))) count.changes++; }
  else if (main.s.run !== h.s.run) change(main);
}

// --- along the runs ------------------------------------------------------------------------------
const smooth = (v) => { const u = Math.max(0, Math.min(1, v)); return u * u * (3 - 2 * u); };
for (const run of runs) {
  const both = run.ends[0] && run.ends[1];
  run.ends.forEach((q, e) => {
    if (!q) return;
    const room = run.len * (both ? 0.5 : 0.95), at = (s) => pointOf(run, e ? run.len - s : s);
    q.hold = Math.min(q.hold, room * 0.4);
    const c0 = (q.target.eL + q.target.eR) / 2, other = q.split ?? q.beside;
    q.L = Math.min(room - q.hold, Math.max(SHORT, Math.min(LONG, q.most * RUN(run.lay.kind))));
    const [w0, w1] = [q.target.eR - q.target.eL, q.own.w];
    q.rows = [];
    let keep = Math.abs(c0);
    const far = other ? Math.min(140, room) : q.L + q.hold, steps = Math.max(2, Math.ceil(far / EVERY));
    for (let i = 0; i <= steps; i++) {
      const s = (far * i) / steps, k = smooth((s - q.hold) / q.L);
      let c = 0;
      if (other) {
        const d = distTo(other.run, place(other, run.nodes[e]), ...at(s)), w = w0 + (w1 - w0) * k;
        keep = Math.min(keep, Math.max(0, q.split ? w / 2 - d / 2 : Math.abs(c0) + (w - w0) / 2 - d)) ;
        if (i === 0) keep = Math.abs(c0);
        c = Math.sign(c0) * keep * (1 - smooth((s / far - 0.5) * 2)) - c0 * (1 - k);
      }
      // Seen away from the node: what is added to the usual edges
      q.rows.push([s, q.target.bounds.map((v, j) => (v - q.own.bounds[j]) * (1 - k) + c), (q.target.eL - q.own.eL) * (1 - k) + c, (q.target.eR - q.own.eR) * (1 - k) + c]);
      if (other && keep < 0.02 && k > 0.999) break;
    }
    const lastRow = q.rows.at(-1);
    q.rows[q.rows.length - 1] = [lastRow[0], lastRow[1].map(() => 0), 0, 0];
    q.far = lastRow[0];
  });
}
/** Edges of the lanes and the road at a place of a run */
function edgesAt(run, s) {
  let [b, l, r] = [[...run.lay.bounds], run.lay.eL, run.lay.eR];
  run.ends.forEach((q, e) => {
    if (!q) return;
    const d = e ? run.len - s : s;
    if (d >= q.far) return;
    let i = 1;
    while (i < q.rows.length - 1 && q.rows[i][0] < d) i++;
    const [p, o] = [q.rows[i - 1], q.rows[i]], f = Math.max(0, Math.min(1, (d - p[0]) / (o[0] - p[0] || 1))), mix = (u, v) => u + (v - u) * f;
    const add = p[1].map((v, j) => mix(v, o[1][j])), [al, ar] = [mix(p[2], o[2]), mix(p[3], o[3])];
    if (e) { b = b.map((v, j) => v - add[add.length - 1 - j]); l -= ar; r -= al; } else { b = b.map((v, j) => v + add[j]); l += al; r += ar; }
  });
  return [b, l, r];
}

// --- into the tiles --------------------------------------------------------------------------------
const byCell = new Map();
for (const s of segs) for (let k = 0, n = Math.ceil(s.len / 20); k <= n; k++) { const c = ck(s.a.x + ((s.b.x - s.a.x) * k) / n, s.a.z + ((s.b.z - s.a.z) * k) / n); const l = byCell.get(c) ?? byCell.set(c, []).get(c); if (l.at(-1) !== s) l.push(s); }
function pieceAt(x, z, u, kind, deckY) {
  let best = null;
  for (const a of [-12.5, 12.5]) for (const b of [-12.5, 12.5]) for (const s of byCell.get(ck(x + a, z + b)) ?? []) {
    const d = away(s, s.a), t = (x - s.a.x) * d[0] + (z - s.a.z) * d[1], off = Math.abs((x - s.a.x) * d[1] - (z - s.a.z) * d[0]);
    if (s.kind !== kind || cosOf(d, u) < 0.99 || t < -0.1 || t > s.len + 0.1 || off > 0.12) continue;
    const gap = s.y && deckY !== null ? Math.abs(s.y[0] + ((s.y[1] - s.y[0]) * t) / s.len - deckY) : 0;
    if (gap < 1.5 && (!best || off + gap < best.off)) best = { s, t, off: off + gap };
  }
  return best;
}
const total = { tiles: 0, changed: 0, lanes: 0, shapes: 0, unknown: 0 };
const poznan = new Map();
for (const region of REGIONS) {
  const dir = path.join(root, 'public/city', region), tiles = readTiles(dir), changed = [];
  if (POZNAN_REGIONS.includes(region)) for (const [k, q] of tiles) if (!poznan.has(k)) poznan.set(k, q);
  if (ONLY && !ONLY.includes(region)) continue;
  for (const [k, { t, ox, oz }] of tiles) {
    total.tiles++;
    let any = false;
    const redo = (l) => {
      const seen = (q) => JSON.stringify([q.lanes, q.shape], (_, v) => (typeof v === 'number' ? Math.round(v * 100) : v)), was = seen(l);
      if (l.kind < LINE.tertiary) return [l];
      // Where on which run every piece lies
      const at = [], m = l.pts.length / 2;
      for (let i = 1; i < m; i++) {
        const [ax, az, bx, bz] = [l.pts[i * 2 - 2] + ox, l.pts[i * 2 - 1] + oz, l.pts[i * 2] + ox, l.pts[i * 2 + 1] + oz], len = Math.hypot(bx - ax, bz - az), u = [(bx - ax) / (len || 1), (bz - az) / (len || 1)];
        const p = len < 0.05 ? null : pieceAt((ax + bx) / 2, (az + bz) / 2, u, l.kind, l.y ? (l.y[i - 1] + l.y[i]) / 2 : null);
        if (!p) { if (len >= 0.05 && Math.max(Math.abs(l.pts[i * 2] + l.pts[i * 2 - 2]), Math.abs(l.pts[i * 2 + 1] + l.pts[i * 2 - 1])) < T) total.unknown++; at.push(null); continue; }
        const mid = p.s.at + (p.s.rev ? p.s.len - p.t : p.t), h = (p.s.rev ? -len : len) / 2;
        at.push({ run: p.s.run, flip: p.s.rev, lay: p.s.lay, s0: mid - h, s1: mid + h });
      }
      // The map may have got more lanes since in the middle of a line: cut there
      const same = (p, q) => !p || !q || alike(p.lay, q.lay), cuts = [0];
      for (let i = 1, last = at[0]; i < at.length; i++) { if (!same(last, at[i])) cuts.push(i); last = at[i] ?? last; }
      cuts.push(at.length);
      const out = cuts.slice(1).map((to, c) => {
        const from = cuts[c], q = { ...l, pts: l.pts.slice(from * 2, to * 2 + 2), ...(l.y ? { y: l.y.slice(from, to + 1) } : {}) };
        delete q.lanes; delete q.shape;
        lay(q, at.slice(from, to));
        return q;
      });
      if (out.length > 1 || seen(out[0]) !== was) any = true;
      for (const q of out) { if (q.lanes) total.lanes++; if (q.shape) total.shapes++; }
      return out;
    };
    const lay = (l, at) => {
      const known = at.filter(Boolean), layout = (known.find((q) => q.lay.turns) ?? known[0])?.lay;
      if (!layout) return;
      const n = layout.bounds.length - 1, lanes = { back: layout.back, fwd: layout.fwd, turns: layout.turns };
      if (n > 1 || !(l.flags & L_MARKED)) l.lanes = lanes;
      const near = (q, s, more = 0) => q.run.ends.some((e, j) => e && (j ? q.run.len - s : s) < e.far + more);
      if (!known.some((q) => near(q, q.s0) || near(q, q.s1))) return;
      const rows = [], dirs = at.map((_, i) => { const [x, z] = [l.pts[i * 2 + 2] - l.pts[i * 2], l.pts[i * 2 + 3] - l.pts[i * 2 + 1]], q = Math.hypot(x, z); return q < 0.05 ? null : [x / q, z / q]; });
      at.forEach((q, i) => {
        const end = i === at.length - 1;
        if (!dirs[i]) { if (!end || !rows.length) return; }
        const len = q ? Math.abs(q.s1 - q.s0) : 0, stops = [0], parts = Math.ceil(len / EVERY);
        for (let v = 1; v < parts; v++) if (near(q, q.s0 + ((q.s1 - q.s0) * v) / parts, EVERY)) stops.push(v / parts);
        if (end) stops.push(1);
        for (const f of stops) {
          let [b, left, right] = q ? edgesAt(q.run, Math.max(0, Math.min(q.run.len, q.s0 + (q.s1 - q.s0) * f))) : [layout.bounds, layout.eL, layout.eR];
          if (q?.flip) [b, left, right] = [b.map((v) => -v).reverse(), -right, -left];
          const own = dirs[i] ?? dirs[i - 1], prev = f === 0 && i > 0 ? dirs[i - 1] : null, e = prev && own ? [own[0] + prev[0], own[1] + prev[1]] : own ?? prev ?? [1, 0], el = Math.hypot(...e) || 1, c = (left + right) / 2;
          rows.push([l.pts[i * 2] + (l.pts[i * 2 + 2] - l.pts[i * 2]) * f - (e[1] / el) * c, l.pts[i * 2 + 1] + (l.pts[i * 2 + 3] - l.pts[i * 2 + 1]) * f + (e[0] / el) * c, right - left, b.map((v) => v - c), l.y ? l.y[i] + (l.y[i + 1] - l.y[i]) * f : 0]);
        }
      });
      if (rows.length < 2) return;
      l.lanes = lanes;
      // As whole as the file keeps them
      const cm = (v) => Math.round(v * 100) / 100, step = (v) => Math.round(v / 0.02) * 0.02;
      l.shape = { pts: rows.flatMap((r) => [step(r[0]), step(r[1])]), widths: rows.map((r) => cm(r[2])), bounds: rows.map((r) => r[3].map(cm)), y: l.y && rows.map((r) => cm(r[4])) };
    };
    t.lines = t.lines.flatMap(redo); t.decks = t.decks.flatMap(redo);
    if (any) changed.push(k);
  }
  total.changed += changed.length;
  if (!DRY) writeTiles(dir, tiles, changed);
  if (!region) clearOf(tiles, ['lamps-city.bin', 'furniture-city.bin', 'signs-city.bin'], 'signals-city.json');
}
if (!ONLY || ONLY.some((r) => POZNAN_REGIONS.includes(r))) clearOf(poznan, ['lamps-poznan.bin', 'furniture-poznan.bin', 'signs-poznan.bin'], 'signals-poznan.json');
/** Lamps, benches, signs and signals that stand where the street has become wider step aside; those that find no room go, signals stay */
function clearOf(tiles, files, signals) {
  const C = 25, cells = new Map(), plain = new Map(), taken = new Map(), ck = (x, z) => Math.floor(x / C) * 1048576 + Math.floor(z / C);
  const add = (to, a, b, wa, wb) => { const r = Math.max(wa, wb) / 2 + 2; for (let i = Math.floor((Math.min(a[0], b[0]) - r) / C); i <= (Math.max(a[0], b[0]) + r) / C; i++) for (let j = Math.floor((Math.min(a[1], b[1]) - r) / C); j <= (Math.max(a[1], b[1]) + r) / C; j++) { const k = i * 1048576 + j; (to.get(k) ?? to.set(k, []).get(k)).push([a, b, wa, wb]); } };
  for (const { t, ox, oz } of tiles.values()) for (const l of [...t.lines, ...t.decks]) {
    const across = l.flags & L_CROSSING ? 4.4 : l.kind === LINE.tram || l.kind === LINE.rail ? 3.6 : 0;
    if (l.kind < LINE.service && !across) continue;
    const pts = (p, y) => Array.from({ length: p.length / 2 }, (_, i) => [p[i * 2] + ox, p[i * 2 + 1] + oz, y ? y[i] : heightAt(t, p[i * 2], p[i * 2 + 1])]);
    const p = pts(l.pts, l.y), q = l.shape && pts(l.shape.pts, l.shape.y);
    if (across) for (let i = 1; i < p.length; i++) add(taken, p[i - 1], p[i], across, across);
    if (l.kind < LINE.service) continue;
    for (let i = 1; i < p.length; i++) add(plain, p[i - 1], p[i], l.width, l.width);
    for (let i = 1; i < (q?.length ?? 0); i++) add(cells, q[i - 1], q[i], l.shape.widths[i - 1], l.shape.widths[i]);
  }
  /** How far a point lies inside a street of its own level, and the way out */
  const inside = (from, x, z, y, more) => {
    let best = null;
    for (const [a, b, wa, wb] of from.get(ck(x, z)) ?? []) {
      const [dx, dz] = [b[0] - a[0], b[1] - a[1]], f = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))), [ex, ez] = [x - a[0] - dx * f, z - a[1] - dz * f], d = Math.hypot(ex, ez), deep = (wa + (wb - wa) * f) / 2 + more - d;
      if (deep > 0 && Math.abs(a[2] + (b[2] - a[2]) * f - y) < 1.4 && (!best || deep > best[0])) { const l = Math.hypot(dx, dz) || 1; best = d > 0.2 ? [deep, ex / d, ez / d] : [deep, -dz / l, dx / l]; }
    }
    return best;
  };
  const aside = (x, z, y) => {
    if (!inside(cells, x, z, y, 0.15) || inside(plain, x, z, y, 0)) return null;
    let [a, b] = [x, z];
    for (let k = 0; k < 4; k++) { const q = inside(cells, a, b, y, 0.45); if (!q) break; a += q[1] * (q[0] + 0.03); b += q[2] * (q[0] + 0.03); }
    return inside(cells, a, b, y, 0.15) || inside(plain, a, b, y, 0.15) || inside(taken, a, b, y, 0) ? 'gone' : [a, b];
  };
  const pub = (f) => path.join(root, 'public', f), things = {};
  for (const f of files.filter((f) => fs.existsSync(pub(f)))) {
    const data = fs.readFileSync(pub(f)), all = decodeLamps(data.buffer.slice(data.byteOffset, data.byteOffset + data.length)), c = (things[f] = { aside: 0, gone: 0 });
    for (const [k, l] of all) {
      const out = [];
      for (let i = 0; i < l.length; i += LAMP_N) { const q = [...l.slice(i, i + LAMP_N)], to = aside(q[0], q[1], q[2]); if (to === 'gone') { c.gone++; continue; } if (to) { [q[0], q[1]] = to; c.aside++; } out.push(...q); }
      all.set(k, out);
    }
    if (!DRY && c.aside + c.gone) fs.writeFileSync(pub(f), encodeLamps(all));
  }
  if (!fs.existsSync(pub(signals))) return console.log(things);
  const f = pub(signals), all = JSON.parse(fs.readFileSync(f, 'utf8')), c = (things.signals = { aside: 0, kept: 0 });
  for (const q of all.heads) { const to = aside(q[0], q[1], q[2]); if (to === 'gone') c.kept++; else if (to) { q[0] = +to[0].toFixed(2); q[1] = +to[1].toFixed(2); c.aside++; } }
  if (!DRY && c.aside) fs.writeFileSync(f, JSON.stringify(all));
  console.log(things);
}
function heightAt(t, x, z) {
  const u = Math.max(0, Math.min(N - 1.001, (x + T / 2) / S)), v = Math.max(0, Math.min(N - 1.001, (z + T / 2) / S)), i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j, h = (a, b) => t.heights[(i + a) * N + j + b];
  return (h(0, 0) * (1 - fu) + h(1, 0) * fu) * (1 - fv) + (h(0, 1) * (1 - fu) + h(1, 1) * fu) * fv;
}
console.log({ segs: segs.length, matched, ...count, ...total });
