/**
 * Areas of map discovery -> src/discovery/areas.json: the 48 osiedla of Wrocław, the gminy around it, and our two
 * special places (the hall with Smardzów and Tor Krzywa, Tor Poznań where the game has it).
 *
 *   node scripts/city/build-districts.mjs [overpass.json]     (Node 22.18+; without a file it asks Overpass)
 *   node scripts/city/build-districts.mjs poznan poznan.v8          (osm-extract.mjs; only adds the 42 osiedla of Poznań)
 *
 * Areas are listed in painting order and may overlap: a later one wins (see src/discovery/areas.ts). So nothing has
 * to be cut out. Borders are simplified way by way, so neighbours keep sharing exactly the same edge.
 * Data © OpenStreetMap contributors, ODbL.
 */
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import { fileURLToPath } from 'node:url';
import { CITY_BOUNDS as B, SITE_RECTS } from '../../src/city/bounds.ts';
import { lonLatToHall } from '../../src/city/geo.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TOLERANCE = 15; // m
const SPECIAL_SMARDZOW = 'Smardzów';

const query = `[out:json][timeout:180];
(rel["boundary"="administrative"]["admin_level"~"^(7|9)$"](50.99,16.76,51.24,17.24);
 rel["boundary"="administrative"]["admin_level"="8"]["name"="${SPECIAL_SMARDZOW}"](50.99,16.76,51.24,17.24););
out geom;`;
const POZNAN = process.argv[2] === 'poznan';
/** An extract in the form of an answer of Overpass */
function fromExtract(file) {
  const { ways, rels } = v8.deserialize(fs.readFileSync(file)), lines = new Map(ways.map((w) => [w.id, w.ll]));
  const geometry = (ll) => Array.from({ length: ll.length / 2 }, (_, i) => ({ lon: ll[i * 2], lat: ll[i * 2 + 1] }));
  return { elements: rels.filter((r) => r.tags.boundary === 'administrative').map((r) => ({ type: 'relation', id: r.id, tags: r.tags, members: r.members.map(([ref, role]) => ({ type: 'way', ref, role: role || 'outer', geometry: lines.has(ref) && geometry(lines.get(ref)) })) })) };
}
const raw = POZNAN ? fromExtract(process.argv[3]) : process.argv[2]
  ? JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
  : await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST', headers: { 'User-Agent': 'generic-map-script/1.0' }, body: new URLSearchParams({ data: query }),
    }).then((r) => { if (!r.ok) throw new Error(`Overpass: HTTP ${r.status}`); return r.json(); });

// --- borders ----------------------------------------------------------------
function simplify(p) {
  const keep = new Uint8Array(p.length);
  keep[0] = keep[p.length - 1] = 1;
  const todo = [[0, p.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop();
    const [ax, az] = p[a], dx = p[b][0] - ax, dz = p[b][1] - az, len = dx * dx + dz * dz;
    let far = -1, best = TOLERANCE;
    for (let i = a + 1; i < b; i++) {
      const t = len ? Math.max(0, Math.min(1, ((p[i][0] - ax) * dx + (p[i][1] - az) * dz) / len)) : 0;
      const d = Math.hypot(p[i][0] - ax - t * dx, p[i][1] - az - t * dz);
      if (d > best) { best = d; far = i; }
    }
    if (far >= 0) { keep[far] = 1; todo.push([a, far], [far, b]); }
  }
  return p.filter((_, i) => keep[i]);
}

const ways = new Map();
function borderOf(m) {
  let w = ways.get(m.ref);
  if (!w) ways.set(m.ref, (w = simplify(m.geometry.map((g) => lonLatToHall(g.lon, g.lat).map(Math.round)))));
  return w;
}

/** Rings of a boundary relation, outer and inner alike (filled even-odd) */
function rings(rel) {
  const left = rel.members.filter((m) => m.type === 'way' && m.geometry && (m.role === 'outer' || m.role === 'inner')).map(borderOf);
  const same = (a, b) => a[0] === b[0] && a[1] === b[1];
  const out = [];
  while (left.length) {
    let ring = [...left.pop()];
    while (!same(ring[0], ring.at(-1))) {
      const i = left.findIndex((w) => same(w[0], ring.at(-1)) || same(w.at(-1), ring.at(-1)));
      if (i < 0) throw new Error(`open border: ${rel.tags.name}`);
      const [w] = left.splice(i, 1);
      ring = ring.concat((same(w[0], ring.at(-1)) ? w : [...w].reverse()).slice(1));
    }
    out.push(ring.slice(0, -1));
  }
  return out;
}

/** Sutherland-Hodgman against the world, with a margin so that the edge of the veil has no border along it */
function clip(ring) {
  let p = ring;
  for (const [axis, limit, sign] of [[0, B.X_MIN - 8000, 1], [0, B.X_MAX + 8000, -1], [1, B.Z_MIN - 8000, 1], [1, B.Z_MAX + 8000, -1]]) {
    const out = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length];
      const ia = (a[axis] - limit) * sign >= 0, ib = (b[axis] - limit) * sign >= 0;
      if (ia) out.push(a);
      if (ia !== ib) { const t = (limit - a[axis]) / (b[axis] - a[axis]); out.push([Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t)]); }
    }
    p = out;
  }
  return p;
}

const slug = (s) => s.replace(/ł/g, 'l').replace(/Ł/g, 'L').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
const area = (id, name, parts, cut = clip) => ({ id, name, parts: parts.map((part) => part.map(cut).filter((r) => r.length > 2)).filter((part) => part.length) });
const rect = ([x0, z0, x1, z1]) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map((p) => p.map(Math.round));

const rels = raw.elements.filter((e) => e.type === 'relation');
const level = (n) => rels.filter((r) => r.tags.admin_level === String(n)).sort((a, b) => a.tags.name.localeCompare(b.tags.name, 'pl'));
if (POZNAN) {
  const city = rings(rels.find((r) => r.id === 2989158)), file = path.join(root, 'src/discovery/areas.json');
  const mid = (part) => { const r = part[0]; return [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length]; };
  const whole = level(9).filter((r) => r.members.every((m) => m.geometry)).map((r) => [r, rings(r)]).filter(([, part]) => inRings(city, ...mid(part)));
  const added = whole.map(([r, part]) => { const name = r.tags.name.replace(/^Osiedle /, ''); return area(`poznan/${slug(name)}`, name, [part], (p) => p); });
  const old = JSON.parse(fs.readFileSync(file, 'utf8')).filter((a) => !added.some((b) => b.id === a.id));
  const all = [...old, ...added.map((a) => ({ ...a, parts: a.parts.map((p) => p.map((r) => r.flat())) }))];
  if (new Set(all.map((a) => a.id)).size !== all.length) throw new Error('duplicate ids');
  fs.writeFileSync(file, `[\n${all.map((a) => JSON.stringify(a)).join(',\n')}\n]\n`);
  console.log(`${added.length} osiedla of Poznań: ${added.map((a) => a.name).join(', ')}`);
  process.exit();
}
const osiedla = level(9).map((r) => area(`wroclaw/${slug(r.tags.name)}`, r.tags.name, [rings(r)])).filter((a) => a.parts.length);
let gminy = level(7).filter((r) => r.tags.name !== 'Wrocław').map((r) => {
  const name = r.tags.name.replace(/^gmina /, '');
  return area(`okolice/${slug(name)}`, `Gmina ${name}`, [rings(r)]);
}).filter((a) => a.parts.length);
const village = level(8).map(rings).find((r) => inRings(r, 0, 0) || r.some((ring) => ring.some(([x, z]) => Math.hypot(x, z) < 1500)));
if (!village) throw new Error('no Smardzów');
// SITE_RECTS: the estate with the hall and Tor Krzywa
const special = [
  area('wroclaw/hala', 'Hala i Smardzów', [village, ...SITE_RECTS.map((r) => [rect(r)])]),
  // Follows the circuit wherever it is moved (never cut to the world); the gmina underneath stays whole, progress keeps the id
];

// --- check, and fold away what nobody can reach -------------------------------
function inRings(part, x, z) {
  let inside = false;
  for (const r of part) for (let i = 0, k = r.length - 1; i < r.length; k = i++) {
    if (r[i][1] > z !== r[k][1] > z && x < ((r[k][0] - r[i][0]) * (z - r[i][1])) / (r[k][1] - r[i][1]) + r[i][0]) inside = !inside;
  }
  return inside;
}
const { rows } = JSON.parse(fs.readFileSync(path.join(root, 'public/city/index.json'), 'utf8'));
const STEP = 50;
function survey(areas) {
  const size = new Map(areas.map((a) => [a, 0]));
  let total = 0, holes = 0;
  for (let x = B.X_MIN + STEP / 2; x < B.X_MAX; x += STEP) {
    for (let z = B.Z_MIN + STEP / 2; z < B.Z_MAX; z += STEP) {
      if (!rows[Math.floor(x / 500)]?.includes(Math.floor(z / 500))) continue;
      total++;
      const hit = areas.findLast((a) => a.parts.some((p) => inRings(p, x, z)));
      if (hit) size.set(hit, size.get(hit) + 1);
      else holes++;
    }
  }
  return { size, total, holes };
}
const all = () => [...gminy, ...osiedla, ...special];
// A gmina with under 0.5 km² of built world joins the nearest one that has more
const first = survey(all());
const small = gminy.filter((a) => first.size.get(a) * STEP * STEP < 500_000);
gminy = gminy.filter((a) => !small.includes(a));
for (const s of small) {
  const points = s.parts.flat(2);
  const gap = (a) => Math.min(...a.parts.flat(2).map(([x, z]) => Math.min(...points.map(([u, v]) => Math.hypot(x - u, z - v)))));
  const host = gminy.map((a) => [gap(a), a]).sort((a, b) => a[0] - b[0])[0][1];
  host.parts.push(...s.parts);
  console.log(`${s.name} -> ${host.name}`);
}

const areas = all();
const { size, total, holes } = survey(areas);
for (const a of areas) console.log(`${(size.get(a) * STEP * STEP / 1e6).toFixed(2).padStart(7)} km²  ${a.id}`);
console.log(`areas ${areas.length} (osiedla ${osiedla.length}, gminy ${gminy.length}), uncovered ${holes}/${total} samples`);
if (osiedla.length !== 48) throw new Error('expected 48 osiedla');
if (new Set(areas.map((a) => a.id)).size !== areas.length) throw new Error('duplicate ids');

const flat = areas.map((a) => ({ ...a, parts: a.parts.map((p) => p.map((r) => r.flat())) }));
const json = `[\n${flat.map((a) => JSON.stringify(a)).join(',\n')}\n]\n`;
fs.writeFileSync(path.join(root, 'src/discovery/areas.json'), json);
console.log(`${(json.length / 1024).toFixed(1)} KB`);
