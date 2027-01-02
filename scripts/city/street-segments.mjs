/** The streets out of the finished tiles (public/city), put together again where a tile's edge cut them */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeTile, L_ONEWAY, TILE_SIZE as T } from '../../src/city/tileFormat.ts';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../public/city');
const HALF = T / 2;

/** Points this close are one */
export const key = (x, z) => `${Math.round(x * 5)},${Math.round(z * 5)}`;

/** Poznań: the city and what lies among it; of the road from Wrocław the end along the city */
export const POZNAN_REGIONS = ['poznan-miasto', 'poznan', 'gokart', 'trasa'];
const inPoznan = (i) => i < -272;

/** Straight pieces of the streets of kind `from` and up: { a, b, kind, one, w, y, lanes, shapes }, from a to b if `one` way. `regions`: folders in public/city, '' = Wrocław. `open`: leave out the outermost tiles, which nobody can enter */
export function streetSegments(from, onTile, regions = [''], open = false) {
  const segs = new Map(), cut = [];
  for (const region of regions) {
   const { rows } = JSON.parse(fs.readFileSync(path.join(dir, region, 'index.json'), 'utf8'));
   for (const f of fs.readdirSync(path.join(dir, region))) {
    const m = f.match(/^(-?\d+)_(-?\d+)\.bin$/);
    if (!m) continue;
    if (open && (!rows[m[1]]?.includes(Number(m[2])) || (region === 'trasa' && !inPoznan(Number(m[1]))))) continue;
    const [i, j] = [Number(m[1]), Number(m[2])], ox = (i + 0.5) * T, oz = (j + 0.5) * T, b = fs.readFileSync(path.join(dir, region, f));
    const tile = decodeTile(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    onTile?.(i, j, tile);
    for (const [list, deck] of [[tile.lines, false], [tile.decks, true]]) for (const l of list) {
      if (l.kind < from) continue;
      const shapes = l.shape && [{ pts: l.shape.pts.map((v, i) => v + (i % 2 ? oz : ox)), bounds: l.shape.bounds }];
      for (let q = 0; q + 3 < l.pts.length; q += 2) {
        const [ax, az, bx, bz] = l.pts.slice(q, q + 4);
        const s = { a: [ax + ox, az + oz], b: [bx + ox, bz + oz], kind: l.kind, one: !!(l.flags & L_ONEWAY), w: l.width, flags: l.flags, lanes: l.lanes, shapes, y: deck ? [l.y[q / 2], l.y[q / 2 + 1]] : null };
        if (Math.hypot(bx - ax, bz - az) < 0.05) continue;
        // Ends of long segments are cut off 60 m beyond the tile: those are put together again below
        const at = (x, z) => Math.abs(Math.max(Math.abs(x), Math.abs(z)) - HALF - 60) < 0.05;
        if (!deck && (at(ax, az) || at(bx, bz))) { cut.push({ ...s, ca: at(ax, az), cb: at(bx, bz) }); continue; }
        if (Math.abs(ax + bx) / 2 > HALF || Math.abs(az + bz) / 2 > HALF) continue; // the neighbour's
        segs.set(`${key(...s.a)}>${key(...s.b)}`, s);
      }
    }
   }
  }
  {
    const done = new Set(), whole = [...segs.values()].filter((o) => !o.y && Math.hypot(o.b[0] - o.a[0], o.b[1] - o.a[1]) > 60);
    for (const s of cut) {
      if (done.has(s)) continue;
      const group = [s], [dx, dz] = [s.b[0] - s.a[0], s.b[1] - s.a[1]], len = Math.hypot(dx, dz), u = [dx / len, dz / len];
      const along = (p) => (p[0] - s.a[0]) * u[0] + (p[1] - s.a[1]) * u[1], off = (p) => Math.abs((p[0] - s.a[0]) * u[1] - (p[1] - s.a[1]) * u[0]);
      let [lo, hi] = [0, len];
      for (let grown = true; grown;) {
        grown = false;
        for (const o of cut) {
          if (group.includes(o) || o.kind !== s.kind || o.w !== s.w || off(o.a) > 0.4 || off(o.b) > 0.4 || along(o.b) <= along(o.a)) continue;
          if (along(o.a) > hi || along(o.b) < lo) continue;
          group.push(o); lo = Math.min(lo, along(o.a)); hi = Math.max(hi, along(o.b)); grown = true;
        }
      }
      group.forEach((g) => done.add(g));
      // A neighbour may have all of it
      if (whole.some((o) => o.kind === s.kind && o.w === s.w && off(o.a) < 0.4 && off(o.b) < 0.4 && along(o.a) < lo + 0.3 && along(o.b) > hi - 0.3)) continue;
      const a = group.reduce((p, g) => (along(g.a) < along(p) ? g.a : p), s.a), b = group.reduce((p, g) => (along(g.b) > along(p) ? g.b : p), s.b);
      segs.set(`${key(...a)}>${key(...b)}`, { ...s, a, b, shapes: group.flatMap((g) => g.shapes ?? []) });
    }
  }
  return segs;
}
