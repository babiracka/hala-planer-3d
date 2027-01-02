/**
 * City tiles -> pictures of the ground for the zoomed-out map (public/city/far/), where reading the tiles themselves
 * would mean fetching thousands of them. Run again after changing the tiles of any region:
 *
 *   node scripts/city/build-far-map.mjs        (needs Python with Pillow)
 *
 * The features and their colours come from the game's own `loadTile`. Drawing is in far-map.py.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../../', import.meta.url));
const out = path.join(root, 'public/city/far');
const server = await createServer({ root, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
const load = (file) => server.ssrLoadModule(file);
const { loadTile } = await load('/src/city/cityMap.ts');
const { WORLD_AREAS } = await load('/src/city/bounds.ts');
const { MAP_AREA_KINDS, MAP_LINE_KINDS, MAP_PICTURE } = await load('/src/utils/mapLayers.ts');
const { MAP_AREA_COLORS, MAP_LINE_COLORS, MAP_COLORS } = await load('/src/utils/mapRaster.ts');

// `loadTile` fetches; here the files are on the disk
globalThis.fetch = async (url) => new Response(fs.readFileSync(path.join(root, 'public', String(url).split('?')[0])));

const size = MAP_PICTURE.px * MAP_PICTURE.mpp[0];
const blocks = new Map();
const add = (layer, order, pts, color, width = 0) => {
  const flat = pts.flatMap(([x, z]) => [Math.round(-z * 2) / 2, Math.round(x * 2) / 2]); // East, South
  let [e0, e1, s0, s1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < flat.length; i += 2) {
    e0 = Math.min(e0, flat[i]); e1 = Math.max(e1, flat[i]);
    s0 = Math.min(s0, flat[i + 1]); s1 = Math.max(s1, flat[i + 1]);
  }
  const pad = width / 2;
  for (let i = Math.floor((e0 - pad) / size); i * size < e1 + pad; i++) {
    for (let j = Math.floor((s0 - pad) / size); j * size < s1 + pad; j++) {
      const key = `${i}_${j}`;
      if (!blocks.has(key)) blocks.set(key, []);
      blocks.get(key).push([layer, order, color, width, flat]);
    }
  }
};

for (const area of [...WORLD_AREAS].reverse()) {
  const { rows } = JSON.parse(fs.readFileSync(path.join(root, 'public/city', area.dir, 'index.json'), 'utf8'));
  let n = 0;
  for (const [ix, list] of Object.entries(rows)) for (const iz of list) {
    const f = await loadTile(Number(ix), iz, area.dir);
    if (!f) continue;
    n++;
    for (const a of f.areas ?? []) add(0, MAP_AREA_KINDS.indexOf(a.kind), a.pts, a.color ?? MAP_AREA_COLORS[a.kind]);
    for (const l of f.lines ?? []) if (l.kind !== 'path') add(1, MAP_LINE_KINDS.indexOf(l.kind), l.pts, MAP_LINE_COLORS[l.kind], l.width);
    for (const b of f.buildings ?? []) add(2, 0, b.pts, b.color ?? MAP_COLORS.building);
  }
  console.log(area.id, n, 'tiles');
}
await server.close();

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const input = [JSON.stringify({ out, land: MAP_COLORS.land, ...MAP_PICTURE })];
for (const [key, items] of blocks) input.push(JSON.stringify({ key, items: items.sort((a, b) => a[0] - b[0] || a[1] - b[1]) }));
const jobs = path.join(out, 'jobs.tmp');
const fd = fs.openSync(jobs, 'w');
for (const line of input) fs.writeSync(fd, line + '\n');
fs.closeSync(fd);
const done = spawnSync('python', [path.join(root, 'scripts/city/far-map.py'), jobs], { stdio: 'inherit' });
fs.rmSync(jobs);
if (done.status) process.exit(done.status);

const files = fs.readdirSync(out).sort();
const hash = createHash('sha1');
let bytes = 0;
for (const f of files) { const b = fs.readFileSync(path.join(out, f)); hash.update(f).update(b); bytes += b.length; }
fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify({ v: hash.digest('hex').slice(0, 8), have: files.map((f) => f.replace('.webp', '')) }));
console.log(files.length, 'pictures', (bytes / 1e6).toFixed(1), 'MB');
process.exit(0);
