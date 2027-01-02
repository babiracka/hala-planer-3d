/**
 * Checks public/relief (build-relief.py) on the finished tiles: neighbours meet along their edges, streets with traffic
 * and rails did not move, small streets did not become steep or end up under the ground. Also what it costs: triangles and time per tile.
 *   npx esbuild scripts/city/check-relief.ts --bundle --platform=node --format=esm --define:import.meta.env='{}' --outfile=/tmp/check-relief.mjs &&
 *   for i in 0 1 2 3; do node /tmp/check-relief.mjs $i 4 & done; wait
 */
import fs from 'node:fs';
import zlib from 'node:zlib';
import { WORLD_AREAS } from '../../src/city/bounds.ts';
import { squareOf } from '../../src/city/greenery.ts';
import { withLandmarks } from '../../src/city/landmarks/sites.ts';
import { decodeRelief, withRelief } from '../../src/city/relief.ts';
import { decodeTile, L_BRIDGE, LINE, shapeLines, TILE_SIZE, type CityTile } from '../../src/city/tileFormat.ts';
import { buildTile, terrainAt } from '../../src/city/tileMesh.ts';

const [part, parts] = [+(process.argv[2] ?? 0), +(process.argv[3] ?? 1)];
const HALF = TILE_SIZE / 2;
const buffer = (b: Buffer): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer;
const files = new Map<string, string>();
for (const a of WORLD_AREAS) for (const f of fs.readdirSync(`public/city/${a.dir}`)) if (/^-?\d+_-?\d+\.bin$/.test(f) && !files.has(f.slice(0, -4))) files.set(f.slice(0, -4), `public/city/${a.dir}${f}`);
const squares = new Map<string, ArrayBuffer | null>();
const square = (name: string): ArrayBuffer | null => {
  if (!squares.has(name)) squares.set(name, fs.existsSync(`public/relief/${name}.bin`) ? buffer(zlib.gunzipSync(fs.readFileSync(`public/relief/${name}.bin`))) : null);
  return squares.get(name)!;
};
const load = (ix: number, iz: number): [CityTile, CityTile] | null => {
  const f = files.get(`${ix}_${iz}`);
  if (!f) return null;
  const read = () => withLandmarks(shapeLines(decodeTile(buffer(fs.readFileSync(f)))), ix, iz);
  const data = square(squareOf(ix, iz));
  return [read(), withRelief(read(), data && decodeRelief(data, ix, iz))];
};
const worst = { edge: [0, ''], street: [0, ''] } as Record<string, [number, string]>;
const note = (k: string, v: number, at: string) => { if (v > worst[k][0]) worst[k] = [+v.toFixed(3), at]; };
const steep: Array<[number, string]> = [];
const buried: string[] = [];
const sum = { tiles: 0, finer: 0, before: 0, after: 0, msBefore: 0, msAfter: 0, most: 0 };
let n = 0;
for (const key of files.keys()) {
  if (n++ % parts !== part) continue;
  const [ix, iz] = key.split('_').map(Number);
  const [old, tile] = load(ix, iz)!;
  sum.tiles++;
  if (tile.heights.length === old.heights.length) continue;
  sum.finer++;
  for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    const next = load(ix + dx, iz + dz);
    if (next) for (let s = -HALF; s <= HALF; s += 2.5) {
      const [x, z] = dx ? [dx * HALF, s] : [s, dz * HALF];
      const was = Math.abs(terrainAt(old.heights, x, z) - terrainAt(next[0].heights, x - dx * TILE_SIZE, z - dz * TILE_SIZE));
      note('edge', Math.abs(terrainAt(tile.heights, x, z) - terrainAt(next[1].heights, x - dx * TILE_SIZE, z - dz * TILE_SIZE)) - was, `${key} ${x} ${z}`);
    }
  }
  for (const l of old.lines) if (l.kind >= LINE.service || l.kind === LINE.rail || l.kind === LINE.tram) for (let i = 2; i < l.pts.length; i += 2) {
    const [ax, az, bx, bz] = l.pts.slice(i - 2, i + 2);
    const len = Math.hypot(bx - ax, bz - az);
    const main = l.kind >= LINE.tertiary || l.kind <= LINE.tram;
    for (let s = 0; s + 5 <= len; s += 5) {
      const at = (h: Float32Array, d: number) => terrainAt(h, ax + ((bx - ax) * d) / len, az + ((bz - az) * d) / len);
      const [x, z] = [ax + ((bx - ax) * s) / len, az + ((bz - az) * s) / len];
      if (Math.max(Math.abs(x), Math.abs(z), Math.abs(x + ((bx - ax) * 5) / len), Math.abs(z + ((bz - az) * 5) / len)) > HALF) continue; // the neighbour's ground
      const where = `${Math.round(x + ix * TILE_SIZE + HALF)} ${Math.round(z + iz * TILE_SIZE + HALF)}`;
      if (main) note('street', Math.abs(at(tile.heights, s) - at(old.heights, s)), where);
      else {
        const [now, was] = [tile, old].map((t) => Math.abs(at(t.heights, s + 5) - at(t.heights, s)) / 5);
        if (now > 0.2 && now > was + 0.05) steep.push([+now.toFixed(2), where]);
      }
    }
  }
  // The same for those that were embankments and now lie on the ground
  for (const d of old.decks) if (d.kind >= LINE.service && d.kind < LINE.tertiary && !(d.flags & L_BRIDGE)) for (let i = 1; i < d.y.length; i++) {
    const [ax, az, bx, bz] = d.pts.slice(i * 2 - 2, i * 2 + 2);
    const len = Math.hypot(bx - ax, bz - az);
    for (let s = 0; s + 5 <= len; s += 5) {
      const [p, q] = [s / len, (s + 5) / len].map((k) => ({ x: ax + (bx - ax) * k, z: az + (bz - az) * k, y: d.y[i - 1] + (d.y[i] - d.y[i - 1]) * k }));
      if (Math.max(Math.abs(p.x), Math.abs(p.z), Math.abs(q.x), Math.abs(q.z)) > HALF) continue;
      const [a, b] = [p, q].map((v) => terrainAt(tile.heights, v.x, v.z));
      if (Math.abs(a - p.y) > 0.8 || Math.abs(b - q.y) > 0.8) continue;
      const [now, was] = [Math.abs(a - b) / 5, Math.abs(p.y - q.y) / 5];
      if (now > 0.2 && now > was + 0.05) steep.push([+now.toFixed(2), `deck ${Math.round(p.x + ix * TILE_SIZE + HALF)} ${Math.round(p.z + iz * TILE_SIZE + HALF)}`]);
    }
  }
  // Embankments that the ground now covers and did not before
  const under = (t: CityTile) => t.decks.flatMap((d) => d.y.flatMap((y, i) => {
    const [x, z] = [d.pts[i * 2], d.pts[i * 2 + 1]];
    return Math.max(Math.abs(x), Math.abs(z)) < HALF && terrainAt(t.heights, x, z) > y + 0.1 ? [`${d.kind}${d.flags & L_BRIDGE ? 'b' : ''} ${(terrainAt(t.heights, x, z) - y).toFixed(1)} @ ${Math.round(x + ix * TILE_SIZE + HALF)} ${Math.round(z + iz * TILE_SIZE + HALF)}`] : [];
  }));
  const before = new Set(under(old).map((v) => v.split('@')[1]));
  buried.push(...under(tile).filter((v) => !before.has(v.split('@')[1])));
  if (sum.finer % 6) continue; // the cost on some of them
  const run = (t: CityTile) => { const t0 = performance.now(); const r = buildTile(t, [], ix, iz); return [performance.now() - t0, (r.base.index.length + (r.overlay?.index.length ?? 0) + (r.buildings?.index.length ?? 0)) / 3]; };
  const [a, b] = [run(old), run(tile)];
  sum.msBefore += a[0]; sum.msAfter += b[0]; sum.before += a[1]; sum.after += b[1]; sum.most = Math.max(sum.most, b[1]);
}
const built = Math.floor(sum.finer / 6) || 1;
steep.sort((a, b) => b[0] - a[0]);
console.log(JSON.stringify({ tiles: sum.tiles, finer: sum.finer, ...worst, steep: steep.length, steepest: steep.slice(0, 6), buried: [buried.length, ...buried.slice(0, 12)], ms: [sum.msBefore / built, sum.msAfter / built].map(Math.round), triangles: [sum.before / built, sum.after / built, sum.most].map(Math.round) }));
if (worst.edge[0] > 0.03 || worst.street[0] > 0.06) process.exitCode = 1;
