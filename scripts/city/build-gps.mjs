/**
 * Streets of Wrocław for the GPS -> public/gps-city.bin (read by src/gps/roads.ts).
 *
 *   node scripts/city/build-gps.mjs        (after build-tiles.mjs; needs Node 22.18+, reads only public/city)
 *   node scripts/city/build-gps.mjs poznan        (those of Poznań -> public/gps-poznan.bin)
 *
 * All streets from `living` up out of the finished tiles, joined where they share a point, with one-way streets and
 * roundabouts. Between junctions they are lines within TOLERANCE of the real ones.
 *
 * Int16, little endian: number of junctions, their x, z; then per street: junction from, junction to,
 * kind | flags << 4 (GPS_ONEWAY, GPS_RING), number of points between them, their x, z. Coordinates as in gpsFormat.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LINE } from '../../src/city/tileFormat.ts';
import { UNDERPASS_ROADS } from '../../src/city/underpass.ts';
import { GPS_CITY_JOINTS, GPS_ONEWAY, GPS_ORIGIN, GPS_POZNAN_ARRIVAL, GPS_POZNAN_DEPARTURE, GPS_POZNAN_GATE, GPS_POZNAN_ORIGIN, GPS_RING, GPS_STEP } from '../../src/gps/gpsFormat.ts';
import { key, POZNAN_REGIONS, streetSegments } from './street-segments.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TOLERANCE = 1.5;
const POZNAN = process.argv[2] === 'poznan', ORIGIN = POZNAN ? GPS_POZNAN_ORIGIN : GPS_ORIGIN;

const ids = new Map(), pos = [];
const node = (p) => { const k = key(...p); let n = ids.get(k); if (n === undefined) { ids.set(k, (n = pos.length)); pos.push(p); } return n; };
const segs = [];
for (const s of (POZNAN ? streetSegments(LINE.living, undefined, POZNAN_REGIONS, true) : streetSegments(LINE.living)).values()) { const [a, b] = [node(s.a), node(s.b)]; if (a !== b) segs.push({ a, b, kind: s.kind, one: s.one, ring: false }); }
const N = pos.length, at = Array.from({ length: N }, () => []);
for (const s of segs) { at[s.a].push(s); at[s.b].push(s); }
const other = (s, n) => (s.a === n ? s.b : s.a);
const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

// --- where the map cuts a dual road off, one turns round: from the end of one carriageway to the start of the other --
let turns = 0;
{
  const cutOff = (back) => pos.flatMap((_, n) => (at[n].length === 1 && at[n][0].one && at[n][0].kind >= LINE.secondary && (back ? at[n][0].a : at[n][0].b) === n ? [n] : []));
  const starts = cutOff(true);
  for (const n of cutOff(false)) {
    const m = starts.reduce((q, i) => (q < 0 || dist(pos[i], pos[n]) < dist(pos[q], pos[n]) ? i : q), -1);
    if (m < 0 || dist(pos[m], pos[n]) > 60) continue;
    const s = { a: n, b: m, kind: LINE.living, one: true, ring: false };
    segs.push(s); at[n].push(s); at[m].push(s); turns++;
  }
}

// --- other small one-way streets that lead nowhere, or that nothing leads to: both ways ---------------------------
const reach = (from, back) => {
  const seen = new Uint8Array(N), st = [from]; seen[from] = 1;
  while (st.length) { const n = st.pop(); for (const s of at[n]) { if (s.one && (back ? s.b : s.a) !== n) continue; const m = other(s, n); if (!seen[m]) { seen[m] = 1; st.push(m); } } }
  return seen;
};
let opened = 0;
{
  // Somewhere in the middle of the largest network
  let best = null, size = 0;
  for (let n = 0; n < N; n += 997) { const [f, g] = [reach(n, false), reach(n, true)], c = f.reduce((q, v, i) => q + (v & g[i]), 0); if (c > size) { size = c; best = f.map((v, i) => v & g[i]); } if (size > N / 2) break; }
  for (const s of segs) if (s.one && s.kind < LINE.secondary && !(best[s.a] && best[s.b])) { s.one = false; opened++; }
}

// --- roundabouts: one-way, always bending left, once round -----------------------
const yaw = (s) => Math.atan2(pos[s.b][0] - pos[s.a][0], pos[s.b][1] - pos[s.a][1]);
const bend = (s, t) => { const d = yaw(t) - yaw(s); return Math.atan2(Math.sin(d), Math.cos(d)); };
let rings = 0;
for (const first of segs) {
  if (!first.one || first.ring) continue;
  const way = [first];
  let [s, len, turned] = [first, dist(pos[first.a], pos[first.b]), 0];
  for (;;) {
    const next = at[s.b].filter((t) => t.one && t.a === s.b).map((t) => ({ t, by: bend(s, t) })).filter((o) => o.by > -0.12 && o.by < 1.1).sort((p, q) => q.by - p.by)[0];
    if (!next || turned > 7) break;
    turned += next.by;
    if (next.t === first) { if (Math.abs(turned - Math.PI * 2) < 0.1) { way.forEach((w) => { w.ring = true; }); rings++; } break; }
    len += dist(pos[next.t.a], pos[next.t.b]);
    if (len > 320 || way.includes(next.t)) break;
    way.push(s = next.t);
  }
}

// --- junctions: where streets meet, end or change, and where the lines of other files join (cityMap.ts) -----------
const keep = new Set(), coords = pos.map((p) => p);
const nearest = (x, z, fits = () => true) => { let n = -1, d = Infinity; pos.forEach((p, i) => { const e = dist(p, [x, z]); if (e < d && fits(i)) { d = e; n = i; } }); return { n, d }; };
const sowie = JSON.parse(fs.readFileSync(path.join(root, 'public/city/trasa-sowie/gps.json'), 'utf8')), trasa = JSON.parse(fs.readFileSync(path.join(root, 'public/city/trasa/gps.json'), 'utf8'));
const ends = (p) => [p.slice(0, 2), p.slice(-2)];
for (const [x, z] of POZNAN ? [GPS_POZNAN_ARRIVAL, GPS_POZNAN_DEPARTURE, GPS_POZNAN_GATE[0]] : [...GPS_CITY_JOINTS, ...UNDERPASS_ROADS.flatMap(ends), ...ends(sowie.city)]) {
  const { n, d } = nearest(x, z);
  if (d < 3) { keep.add(n); coords[n] = [x, z]; } else console.log('joins nothing:', x, z, 'nearest', d.toFixed(1), pos[n]);
}
if (!POZNAN) for (const [x, z] of [trasa.there, trasa.back, sowie.there, sowie.back].flatMap(ends)) {
  const { n, d } = nearest(x, z, (i) => at[i].some((s) => s.kind >= LINE.secondary));
  if (d < 100) { keep.add(n); console.log('carriageway end', x, z, 'joins', d.toFixed(1), 'm away'); }
}
const same = (s, t) => s.kind === t.kind && s.one === t.one && s.ring === t.ring;
for (let n = 0; n < N; n++) {
  const [s, t] = at[n];
  if (at[n].length !== 2 || !same(s, t) || (s.one && (s.b === n) === (t.b === n))) keep.add(n);
}

const simplify = (p) => {
  if (p.length < 3) return p;
  const [a, b] = [p[0], p[p.length - 1]], dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz;
  let [far, k] = [TOLERANCE, 0];
  for (let i = 1; i < p.length - 1; i++) { const t = l ? Math.max(0, Math.min(1, ((p[i][0] - a[0]) * dx + (p[i][1] - a[1]) * dz) / l)) : 0, d = dist(p[i], [a[0] + dx * t, a[1] + dz * t]); if (d > far) { far = d; k = i; } }
  return k ? [...simplify(p.slice(0, k + 1)).slice(0, -1), ...simplify(p.slice(k))] : [a, b];
};
const streets = [], used = new Set();
function follow(n, s) {
  const way = [n];
  for (let m = n; ;) {
    used.add(s); m = other(s, m); way.push(m);
    if (keep.has(m) || m === n) break;
    s = at[m].find((t) => !used.has(t));
    if (!s) break;
  }
  keep.add(way[way.length - 1]);
  if (s.one && s.b !== way[way.length - 1]) way.reverse();
  streets.push({ ...s, way });
}
for (const n of [...keep]) for (const s of at[n]) if (!used.has(s)) follow(n, s);
for (const s of segs) if (!used.has(s)) { keep.add(s.a); follow(s.a, s); } // closed loops with nothing joined

const junctions = [...keep].filter((n) => at[n].length), index = new Map(junctions.map((n, i) => [n, i]));
const pack = ([x, z]) => [Math.round((x - ORIGIN.x) / GPS_STEP), Math.round((z - ORIGIN.z) / GPS_STEP)];
const out = [junctions.length, ...junctions.flatMap((n) => pack(coords[n]))];
for (const { way, kind, one, ring } of streets) {
  const inner = simplify(way.map((n) => coords[n])).slice(1, -1);
  out.push(index.get(way[0]), index.get(way[way.length - 1]), kind | ((one ? GPS_ONEWAY : 0) | (ring ? GPS_RING : 0)) << 4, inner.length, ...inner.flatMap(pack));
}
if (out.some((v) => v < -32768 || v > 32767)) throw new Error('Beyond the range of Int16');
fs.writeFileSync(path.join(root, POZNAN ? 'public/gps-poznan.bin' : 'public/gps-city.bin'), new Uint8Array(Int16Array.from(out).buffer));
console.log({ junctions: junctions.length, streets: streets.length, rings, turns, opened, km: Math.round(segs.reduce((q, s) => q + dist(pos[s.a], pos[s.b]), 0) / 1000), kB: Math.round(out.length * 2 / 1000) });
