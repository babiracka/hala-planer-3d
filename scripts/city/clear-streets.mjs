/**
 * Takes houses and trees off the streets in the finished tiles.
 *
 *   node scripts/city/clear-streets.mjs [public/city] [--dry]     (after mend-tiles.mjs, before build-traffic.mjs; needs Node 22.18+)
 *
 * The map gives streets as lines, and their width here is a guess: corners of houses that reach over the kerb are moved
 * back to it. Streets on embankments get the archways through houses that build-tiles.mjs gives to those on the ground.
 * So do streets that go in and out of a house nobody opened for them, above all one that a neighbouring tile lists as well.
 * A second run changes nothing.
 */
import fs from 'node:fs';
import path from 'node:path';
import { appendPhoto, B_HIDDEN, B_RAISED, B_SHELL, decodeTile, encodeTile, L_BRIDGE, LINE, TILE_SIZE as T } from '../../src/city/tileFormat.ts';
import { root } from './street-tiles.mjs';

const dir = path.resolve(process.argv.slice(2).find((q) => !q.startsWith('--')) ?? path.join(root, 'public/city')), DRY = process.argv.includes('--dry');
/** Furthest a corner is moved from a street and from a mere driveway, and how far off the kerb it ends up (m) */
const FAR = 2.5, FAR_SERVICE = 1.2, KERB = 0.35;
/** A street this far below the foot of a house does not touch it (m), nor one above its roof; archways are 4 m high */
const LEVEL = 2.5;

const encode = (t) => { const b = encodeTile(t); return t.areas.some((a) => a.photo !== undefined) || t.buildings.some((q) => q.photo !== undefined) ? appendPhoto(b, t.areas.map((a) => a.photo ?? 0), t.buildings.map((q) => q.photo ?? 0)) : b; };
const tiles = new Map();
for (const f of fs.readdirSync(dir)) {
  const m = /^(-?\d+)_(-?\d+)\.bin$/.exec(f);
  if (!m) continue;
  const data = fs.readFileSync(path.join(dir, f)), t = decodeTile(data.buffer.slice(data.byteOffset, data.byteOffset + data.length));
  const own = { base: t.base, step: t.step };
  delete t.base; delete t.step; // encodeTile takes tiles without them for ordinary ones, not in the mountains
  const up = (list, ...keys) => { for (const q of list) for (const key of keys) q[key] += 1e-6; }; // see mend-tiles.mjs
  up(t.lines, 'width'); up(t.decks, 'width'); up(t.buildings, 'drop'); up(t.passages, 'half'); up(t.bumps, 'dir', 'half', 'length');
  const same = () => Buffer.from(encode(t)).equals(data);
  if (!same()) { Object.assign(t, own); if (!same()) throw new Error(`${f}: does not come out as it went in`); }
  tiles.set(`${m[1]}_${m[2]}`, { t, ox: (+m[1] + 0.5) * T, oz: (+m[2] + 0.5) * T, data, dirty: false });
}

// --- stretches of streets by cell, in the coordinates of the map; once each, however many tiles list them ------------
const C = 25, cells = new Map(), key = (i, j) => i * 65536 + j;
for (const { t, ox, oz } of tiles.values()) for (const l of [...t.lines, ...t.decks]) {
  if (l.kind < LINE.service) continue;
  for (let i = 2; i < l.pts.length; i += 2) {
    const s = { ax: l.pts[i - 2] + ox, az: l.pts[i - 1] + oz, bx: l.pts[i] + ox, bz: l.pts[i + 1] + oz, half: l.width / 2, kind: l.kind, y0: l.y?.[i / 2 - 1], y1: l.y?.[i / 2] };
    const p = s.half + 1;
    for (let a = Math.floor((Math.min(s.ax, s.bx) - p) / C); a <= Math.floor((Math.max(s.ax, s.bx) + p) / C); a++) for (let b = Math.floor((Math.min(s.az, s.bz) - p) / C); b <= Math.floor((Math.max(s.az, s.bz) + p) / C); b++) (cells.get(key(a, b)) ?? cells.set(key(a, b), []).get(key(a, b))).push(s);
  }
}
/** The street that reaches furthest over a point: distance from its middle, how deep within, direction away from it */
function over(x, z, level, pad, tall = 0) {
  let best = null;
  for (const s of cells.get(key(Math.floor(x / C), Math.floor(z / C))) ?? []) {
    const [dx, dz] = [s.bx - s.ax, s.bz - s.az], k = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1)));
    if (s.y0 !== undefined && level !== null) { const up = s.y0 + (s.y1 - s.y0) * k - level; if (up < -LEVEL || up > Math.max(LEVEL, tall)) continue; }
    const [ex, ez] = [x - s.ax - dx * k, z - s.az - dz * k], d = Math.hypot(ex, ez), deep = s.half + pad - d;
    if (deep > 1e-6 && (!best || deep > best.deep)) best = { deep, d, ex, ez, s };
  }
  return best;
}
function groundAt(h, x, z) {
  const n = Math.round(Math.sqrt(h.length)), step = T / (n - 1), u = (x + T / 2) / step, v = (z + T / 2) / step, i = Math.max(0, Math.min(n - 2, Math.floor(u))), j = Math.max(0, Math.min(n - 2, Math.floor(v))), a = i * n + j, fu = u - i, fv = v - j;
  return (h[a] * (1 - fu) + h[a + n] * fu) * (1 - fv) + (h[a + 1] * (1 - fu) + h[a + n + 1] * fu) * fv;
}
const cross = (ax, az, bx, bz, cx, cz, dx, dz) => { const r = (bx - ax) * (dz - cz) - (bz - az) * (dx - cx); if (Math.abs(r) < 1e-9) return false; const s = ((cx - ax) * (dz - cz) - (cz - az) * (dx - cx)) / r, t = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / r; return s >= 0 && s <= 1 && t >= 0 && t <= 1; };
/** Does the middle of a street run through one of the walls? Then the house stays as it is: that is what archways are for */
function entered(ring, level) {
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const [ax, az, bx, bz] = [ring[j], ring[j + 1], ring[i], ring[i + 1]], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 10));
    for (let k = 0; k <= n; k++) for (const s of cells.get(key(Math.floor((ax + ((bx - ax) * k) / n) / C), Math.floor((az + ((bz - az) * k) / n) / C))) ?? []) {
      if (s.y0 !== undefined && Math.abs((s.y0 + s.y1) / 2 - level) > LEVEL) continue;
      if (cross(ax, az, bx, bz, s.ax, s.az, s.bx, s.bz)) return true;
    }
  }
  return false;
}

// --- corners -------------------------------------------------------------------------------------------------------
const at = (x, z) => `${Math.round(x * 25)},${Math.round(z * 25)}`; // corners shared by neighbours move together, or not at all
const moves = new Map(), fixed = new Set();
for (const { t, ox, oz } of tiles.values()) for (const h of t.buildings) for (const r of h.rings) {
  const ring = r.map((v, i) => v + (i % 2 ? oz : ox));
  const stay = h.flags & (B_RAISED | B_SHELL | B_HIDDEN) || h.minHeight > 2 || entered(ring, h.ground);
  for (let i = 0; i < ring.length; i += 2) {
    const [x, z] = [ring[i], ring[i + 1]], k = at(x, z);
    if (stay) { fixed.add(k); continue; }
    const o = over(x, z, h.ground, 0, h.height);
    if (!o || o.d < 0.3 || o.deep + KERB > (o.s.kind === LINE.service ? FAR_SERVICE : FAR)) continue;
    const m = (o.s.half + KERB) / o.d, to = [x + o.ex * (m - 1), z + o.ez * (m - 1)];
    if (!over(...to, h.ground, 0, h.height)) moves.set(k, to); // else into the next street
  }
}
const inRing = (x, z, r) => { let hit = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) hit = !hit; return hit; };
const off = (x, z, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - ax - dx * k, z - az - dz * k); };
/** Stretches on the ground that lead through a house from wall to wall, by themselves or together, or are `open` in another tile; not those that end in it */
function through(rings, open) {
  const r = rings[0], near = new Map(), node = (p) => `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`;
  let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); z0 = Math.min(z0, r[i + 1]); z1 = Math.max(z1, r[i + 1]); }
  for (let a = Math.floor(x0 / C); a <= Math.floor(x1 / C); a++) for (let b = Math.floor(z0 / C); b <= Math.floor(z1 / C); b++) for (const s of cells.get(key(a, b)) ?? []) if (s.y0 === undefined) near.set([s.ax, s.az, s.bx, s.bz].map((v) => v.toFixed(1)).join(), s);
  const parts = [], up = new Map(), top = (k) => { while (up.get(k) !== k) k = up.get(k); return k; };
  for (const s of near.values()) {
    const [dx, dz] = [s.bx - s.ax, s.bz - s.az], len = Math.hypot(dx, dz), cuts = [0, 1];
    for (const q of rings) for (let i = 0, j = q.length - 2; i < q.length; j = i, i += 2) {
      const [ex, ez] = [q[i] - q[j], q[i + 1] - q[j + 1]], det = dx * ez - dz * ex;
      if (Math.abs(det) < 1e-9) continue;
      const u = ((q[j] - s.ax) * ez - (q[j + 1] - s.az) * ex) / det, v = ((q[j] - s.ax) * dz - (q[j + 1] - s.az) * dx) / det;
      if (u > 0 && u < 1 && v >= 0 && v <= 1) cuts.push(u);
    }
    cuts.sort((a, b) => a - b);
    for (let i = 1; i < cuts.length; i++) {
      if ((cuts[i] - cuts[i - 1]) * len < 0.3) continue;
      const [p, q, m] = [cuts[i - 1], cuts[i], (cuts[i - 1] + cuts[i]) / 2].map((u) => [s.ax + dx * u, s.az + dz * u]);
      if (!inRing(...m, r) || rings.slice(1).some((h) => inRing(...m, h))) continue;
      parts.push({ s, p, q, m });
      for (const k of [node(p), node(q)]) if (!up.has(k)) up.set(k, k);
      up.set(top(node(p)), top(node(q)));
    }
  }
  const doors = new Map(); // where each lot of connected stretches meets the walls
  for (const { p, q } of parts) for (const e of [p, q]) if (rings.some((h) => { for (let i = 0, j = h.length - 2; i < h.length; j = i, i += 2) if (off(...e, h[j], h[j + 1], h[i], h[i + 1]) < 0.15) return true; return false; })) (doors.get(top(node(e))) ?? doors.set(top(node(e)), new Set()).get(top(node(e)))).add(node(e));
  return parts.filter(({ p, m }) => (doors.get(top(node(p)))?.size ?? 0) > 1 || open(...m));
}
/** Archways of all tiles by cell, in the coordinates of the map */
const gates = new Map();
for (const { t, ox, oz } of tiles.values()) for (const { pts } of t.passages) for (let i = 3; i < pts.length; i += 2) {
  const [ax, az, bx, bz] = [pts[i - 3] + ox, pts[i - 2] + oz, pts[i - 1] + ox, pts[i] + oz];
  for (let a = Math.floor((Math.min(ax, bx) - 1) / C); a <= Math.floor((Math.max(ax, bx) + 1) / C); a++) for (let b = Math.floor((Math.min(az, bz) - 1) / C); b <= Math.floor((Math.max(az, bz) + 1) / C); b++) (gates.get(key(a, b)) ?? gates.set(key(a, b), []).get(key(a, b))).push([ax, az, bx, bz]);
}
const isOpen = (x, z) => (gates.get(key(Math.floor(x / C), Math.floor(z / C))) ?? []).some((g) => off(x, z, ...g) < 0.3);
let corners = 0, arches = 0, steps = 0, trees = 0;
const area = (r) => { let a = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; return a / 2; };
for (const q of tiles.values()) {
  const { t, ox, oz } = q;
  for (const h of t.buildings) h.rings = h.rings.map((r) => {
    const out = [...r];
    let n = 0;
    for (let i = 0; i < r.length; i += 2) { const k = at(r[i] + ox, r[i + 1] + oz), to = fixed.has(k) ? undefined : moves.get(k); if (to) { out[i] = to[0] - ox; out[i + 1] = to[1] - oz; n++; } }
    // Nothing is left of a shed that stood in the street: better the shed
    if (!n || area(out) * area(r) <= 0 || Math.abs(area(out)) < Math.abs(area(r)) * 0.6) return r;
    corners += n; q.dirty = true;
    return out;
  });

  // --- archways ---
  for (const h of t.buildings) {
    if (h.flags & (B_RAISED | B_SHELL | B_HIDDEN) || h.minHeight > 2) continue;
    const r = h.rings[0];
    for (const d of t.decks) {
      if (d.kind < LINE.service) continue;
      let [from, to] = [Infinity, 0];
      for (let i = 1; i < d.y.length; i++) if (Math.abs((d.y[i] + d.y[i - 1]) / 2 - h.ground) < LEVEL) for (let a = 0, b = r.length - 2; a < r.length; b = a, a += 2) if (cross(...d.pts.slice(i * 2 - 2, i * 2 + 2), r[b], r[b + 1], r[a], r[a + 1])) { from = Math.min(from, i - 1); to = i; break; }
      if (!to) continue;
      const pts = d.pts.slice(Math.max(0, from - 1) * 2, (to + 2) * 2);
      if (t.passages.some((p) => p.pts.length === pts.length && p.pts.every((v, i) => Math.abs(v - pts[i]) < 0.05))) continue;
      t.passages.push({ half: Math.max(1.6, Math.min(6, d.width / 2 + 0.7)), pts });
      arches++; q.dirty = true;
    }
  }

  for (const h of t.buildings) {
    if (h.flags & (B_RAISED | B_SHELL) || h.minHeight > 2) continue;
    for (const { s, m } of through(h.rings.map((r) => r.map((v, i) => v + (i % 2 ? oz : ox))), isOpen)) {
      if (t.passages.some((p) => { for (let i = 3; i < p.pts.length; i += 2) if (off(m[0] - ox, m[1] - oz, p.pts[i - 3], p.pts[i - 2], p.pts[i - 1], p.pts[i]) < 0.3) return true; return false; })) continue;
      t.passages.push({ half: Math.max(1.6, Math.min(6, s.half + 0.7)), pts: [s.ax - ox, s.az - oz, s.bx - ox, s.bz - oz] });
      arches++; q.dirty = true;
    }
  }

  // --- steps and paths on banks across a street, too low to pass under: they come down beside a footbridge ---
  t.decks = t.decks.flatMap((d) => {
    if (d.flags & L_BRIDGE || d.kind < LINE.path || d.kind >= LINE.service) return [d];
    const gone = d.y.map((_, i) => {
      if (!i) return false;
      const [ax, az, bx, bz] = [d.pts[i * 2 - 2] + ox, d.pts[i * 2 - 1] + oz, d.pts[i * 2] + ox, d.pts[i * 2 + 1] + oz];
      return [...new Set([[ax, az], [bx, bz], [(ax + bx) / 2, (az + bz) / 2]].flatMap(([x, z]) => cells.get(key(Math.floor(x / C), Math.floor(z / C))) ?? []))].some((s) => {
        const up = (d.y[i] + d.y[i - 1]) / 2 - (s.y0 === undefined ? groundAt(t.heights, (ax + bx) / 2 - ox, (az + bz) / 2 - oz) : (s.y0 + s.y1) / 2);
        return s.kind >= LINE.living && up > 0.8 && up < 3 && cross(ax, az, bx, bz, s.ax, s.az, s.bx, s.bz);
      });
    });
    if (!gone.includes(true)) return [d];
    steps++; q.dirty = true;
    const out = [];
    for (let a = 0, i = 1; i <= d.y.length; i++) if (i === d.y.length || gone[i]) { if (i - 1 > a) out.push({ ...d, pts: d.pts.slice(a * 2, i * 2), y: d.y.slice(a, i) }); a = i; }
    return out;
  });

  // --- trees ---
  const keep = [];
  for (let i = 0; i < t.trees.length; i += 2) { if (over(t.trees[i] + ox, t.trees[i + 1] + oz, null, 0.3)) { trees++; q.dirty = true; } else keep.push(t.trees[i], t.trees[i + 1]); }
  t.trees = keep;
}

let changed = 0;
for (const [k, { t, data, dirty }] of tiles) if (dirty) { const b = Buffer.from(encode(t)); if (b.equals(data)) continue; changed++; if (!DRY) fs.writeFileSync(path.join(dir, `${k}.bin`), b); }
console.log({ corners, arches, steps, trees, changed });
if (changed && !DRY) { const f = path.join(dir, 'index.json'), list = JSON.parse(fs.readFileSync(f, 'utf8')); fs.writeFileSync(f, JSON.stringify({ ...list, v: `${list.v.split('-')[0]}-${Date.now().toString(36)}` })); }
