/**
 * Lays the A8 on the Rędzin Bridge as it was built, in the finished tiles.
 *
 *   node scripts/city/lift-redzin.mjs [public/city] [--dry]     (after build-tiles.mjs, before mend-tiles.mjs; needs Node 22.18+)
 *   node scripts/city/lift-redzin.mjs --lamps                   (after build-lamps.mjs: the lamps on its median)
 *
 * The height model knows nothing between the abutments, so build-tiles.mjs draws a straight line 7.5 m below the real
 * crest, and OpenStreetMap has the two roadways closer to each other than the decks are wide. A second run changes nothing.
 */
import fs from 'node:fs';
import path from 'node:path';
import { REDZIN, redzinAt, redzinOf, redzinRoad } from '../../src/city/landmarks/redzinPlan.ts';
import { decodeLamps, encodeLamps, LAMP, LAMP_N } from '../../src/city/lampFormat.ts';
import { appendPhoto, decodeTile, encodeTile, L_BRIDGE, LINE, TILE_SIZE as T } from '../../src/city/tileFormat.ts';
import { deckAt, root } from './street-tiles.mjs';

const dir = path.resolve(process.argv.slice(2).find((q) => !q.startsWith('--')) ?? path.join(root, 'public/city')), DRY = process.argv.includes('--dry');
/** Way over which the old line passes into the new one, along and across (m); points no further apart than this */
const [EASE, SPREAD, EVERY] = [60, 130, 12];
const smooth = (v) => { const u = Math.max(0, Math.min(1, v)); return u * u * (3 - 2 * u); };
const inReach = (s, t) => s > REDZIN.north - 5 && s < REDZIN.south + 5 && Math.abs(t) < 70;

function place(x, z, y) {
  const [s, t] = redzinOf(x, z);
  if (!inReach(s, t)) return [x, z, y];
  const k = 1 - smooth((Math.abs(s) - REDZIN.piers[3]) / SPREAD);
  const [nx, nz] = k > 0 ? redzinAt(s, t + (Math.sign(t) * REDZIN.lane - t) * k) : [x, z];
  return [nx, nz, y + (redzinRoad(s) - y) * smooth(Math.min(s - REDZIN.north, REDZIN.south - s) / EASE)];
}
const encode = (t) => { const b = encodeTile(t); return t.areas.some((a) => a.photo !== undefined) || t.buildings.some((q) => q.photo !== undefined) ? appendPhoto(b, t.areas.map((a) => a.photo ?? 0), t.buildings.map((q) => q.photo ?? 0)) : b; };

if (process.argv.includes('--lamps')) {
  // Back to back between the roadways, in the middle of the bays of the stays
  const f = path.join(root, 'public/lamps-city.bin'), data = fs.readFileSync(f), all = decodeLamps(data.buffer.slice(data.byteOffset, data.byteOffset + data.length));
  let n = 0;
  if (![...all.values()].some((l) => { for (let i = 0; i < l.length; i += LAMP_N) if (Math.hypot(l[i] - REDZIN.x, l[i + 1] - REDZIN.z) < 60 && l[i + 2] > REDZIN.deck - 1) return true; return false; })) {
    for (let s = Math.ceil((REDZIN.north + 10 - 22) / 36) * 36 + 22; s < REDZIN.south - 10; s += 36) {
      // The middle of the motorway leaves the axis on the northern viaduct
      const ts = [];
      for (let t = -70; t <= 70; t += 0.25) { const [x, z] = redzinAt(s, t); if (deckAt(x, z, redzinRoad(s)) !== null) ts.push(t); }
      const gap = ts.findIndex((t, i) => i && t - ts[i - 1] > 0.6);
      if (gap < 0) { console.log('no median at', s); continue; }
      const mid = (ts[gap] + ts[gap - 1]) / 2;
      for (const e of [-1, 1]) {
        const [x, z] = redzinAt(s, mid + e * 0.3), k = `${Math.floor(x / T)}_${Math.floor(z / T)}`;
        all.set(k, [...(all.get(k) ?? []), x, z, redzinRoad(s) + 0.2, Math.atan2(-REDZIN.uz * e, REDZIN.ux * e), LAMP.tall]);
        n++;
      }
    }
    if (!DRY) fs.writeFileSync(f, encodeLamps(all));
  }
  console.log({ lamps: n });
  process.exit(0);
}

const out = [];
let done = false;
for (const f of fs.readdirSync(dir)) {
  const m = /^(-?\d+)_(-?\d+)\.bin$/.exec(f);
  if (!m) continue;
  const [ox, oz] = [(+m[1] + 0.5) * T, (+m[2] + 0.5) * T];
  if (Math.hypot(ox - REDZIN.x, oz - REDZIN.z) > 1400) continue;
  const data = fs.readFileSync(path.join(dir, f)), t = decodeTile(data.buffer.slice(data.byteOffset, data.byteOffset + data.length));
  delete t.base; delete t.step;
  const up = (list, ...keys) => { for (const q of list) for (const key of keys) q[key] += 1e-6; }; // see mend-tiles.mjs
  up(t.lines, 'width'); up(t.decks, 'width'); up(t.buildings, 'drop'); up(t.passages, 'half'); up(t.bumps, 'dir', 'half', 'length');
  if (!Buffer.from(encode(t)).equals(data)) throw new Error(`${f}: does not come out as it went in`);
  let any = false;
  for (const d of t.decks) {
    if (d.kind !== LINE.motorway) continue;
    const pts = [], ys = [];
    let hit = false;
    for (let i = 0; i < d.y.length; i++) {
      const p = [d.pts[i * 2] + ox, d.pts[i * 2 + 1] + oz, d.y[i]], at = redzinOf(p[0], p[1]);
      if (inReach(...at)) { hit = true; if (d.flags & L_BRIDGE && Math.abs(at[0]) < 200 && Math.abs(p[2] - redzinRoad(at[0])) < 0.05) done = true; }
      const q = i && [d.pts[i * 2 - 2] + ox, d.pts[i * 2 - 1] + oz, d.y[i - 1]], n = q && inReach(...at) ? Math.ceil(Math.hypot(p[0] - q[0], p[1] - q[1]) / EVERY) : 1;
      for (let k = i ? 1 : n; k <= n; k++) { const [x, z, y] = place(...(k === n ? p : p.map((v, a) => q[a] + ((v - q[a]) * k) / n))); pts.push(x - ox, z - oz); ys.push(y); }
    }
    if (hit) { d.pts = pts; d.y = ys; any = true; }
  }
  if (any) out.push([f, t]);
}
if (done) { console.log('already there'); process.exit(0); }
console.log({ changed: out.length });
if (!DRY) {
  for (const [f, t] of out) fs.writeFileSync(path.join(dir, f), Buffer.from(encode(t)));
  const f = path.join(dir, 'index.json'), list = JSON.parse(fs.readFileSync(f, 'utf8'));
  fs.writeFileSync(f, JSON.stringify({ ...list, v: `${list.v.split('-')[0]}-${Date.now().toString(36)}` }));
}
