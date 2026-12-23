/**
 * Tiles around the real Tor Poznań, written to public/city/poznan.
 *
 *   node scripts/city/osm-overpass.mjs 52.386,16.755,52.448,16.855 poznan.v8
 *   node scripts/city/poznan-tiles.mjs poznan.v8 nmt-folder public/city/poznan
 *
 * nmt-folder: squares 505_345, 505_350, 510_345 and 510_350 (address in heights.mjs).
 *
 * Runs build-tiles.mjs with the parts that are only about Wrocław taken out (its boundary, the way from the hall, the
 * villages beyond and those in the east), so that streets, kerbs, bridges and houses come out the same. Each replacement has to fit exactly once: when
 * build-tiles.mjs changes there, this stops instead of making something else.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { POZNAN_LEVEL } from '../../src/city/poznanSite.ts';

const here = import.meta.dirname, outDir = path.resolve(process.argv[4] ?? '');
// build-tiles.mjs empties its output folder first
if (path.basename(outDir) !== 'poznan') throw new Error('the output folder has to be .../poznan');

const AROUND = 1000; // m of real surroundings, and one more ring of tiles as scenery
const HALL_ZERO = 129.09; // m above sea level: `loadTerrain(...).zero` of the Wrocław squares
const ZERO = HALL_ZERO + POZNAN_LEVEL; // the circuit is height 0
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'poznan-tiles-'));
const site = pathToFileURL(path.join(here, '../../src/city/poznanSite.ts')).href;

function adapt(file, changes) {
  let s = fs.readFileSync(path.join(here, file), 'utf8');
  for (const [from, to] of changes) {
    if (s.split(from).length !== 2) throw new Error(`${file}: has to occur once: ${from.slice(0, 90)}`);
    s = s.replace(from, () => to);
  }
  // Its own modules by their full address, except the adapted heights.mjs next to it
  s = s.replace(/(from |import\()'(\.[^']+)'/g, (all, how, rel) => (rel === './heights.mjs' ? all : `${how}'${pathToFileURL(path.join(here, rel)).href}'`));
  fs.writeFileSync(path.join(work, file), s);
}

adapt('heights.mjs', [
  ["import { CITY_BOUNDS, siteDistance } from '../../src/city/bounds.ts';", `import { POZNAN_PLATE as P } from '${site}';
const CITY_BOUNDS = { X_MIN: P[0] - 2500, X_MAX: P[2] + 2500, Z_MIN: P[1] - 2500, Z_MAX: P[3] + 2500 };
const siteDistance = (x, z) => Math.hypot(Math.max(P[0] - x, 0, x - P[2]), Math.max(P[1] - z, 0, z - P[3]));`],
  // Level with the circuit at its edge, the real ground from 180 m away
  ['fine: (x, z) => { const h = raw(x, z); return Number.isNaN(h) ? 0 : (h - zero) * siteWeight(x, z); }',
    `fine: (x, z) => { const h = raw(x, z); return Number.isNaN(h) ? 0 : (h - ${ZERO}) * siteWeight(x, z); }`],
]);
adapt('build-tiles.mjs', [
  ["import { isOnSite, SITE_RECTS } from '../../src/city/bounds.ts';", `import { POZNAN_PLATE } from '${site}';
const SITE_RECTS = [POZNAN_PLATE], isOnSite = (x, z) => x >= POZNAN_PLATE[0] && x <= POZNAN_PLATE[2] && z >= POZNAN_PLATE[1] && z <= POZNAN_PLATE[3];`],
  // No boundary, no way from the hall, nothing east of it
  [`const admin = assemble(rels.find((r) => r.id === WROCLAW)).map((q) => q.outer);
const graph = buildGraph(ways);
const way = route(graph, GATE, RYNEK);
console.log(\`corridor: \${way.names.join(' > ')}\`);
const eastRings = EAST.flatMap((id) => assemble(rels.find((r) => r.id === id)).map((q) => q.outer));
const eastWays = [...EAST_CENTRES.map((c) => [GATE, c]), [EAST_CENTRES[1], EAST_CENTRES[0]], [EAST_CENTRES[1], EAST_CENTRES[2]]].map(([a, b]) => route(graph, a, b));
for (const w of eastWays) console.log(\`east: \${w.names.join(' > ')}\`);
`, 'const eastWays = [];\n'],
  ['for (const [x, z] of way.pts) addAround(x, z, 560);\naddAround(10, -70, 1000);\nfor (const [x, z] of BEYOND) addAround(x, z, 700);\n',
    `for (let x = POZNAN_PLATE[0]; x <= POZNAN_PLATE[2]; x += 100) for (let z = POZNAN_PLATE[1]; z <= POZNAN_PLATE[3]; z += 100) addAround(x, z, ${AROUND});\n`],
  ['if (SLICE) addAround(RYNEK[0], RYNEK[1] - 900, 1500);\nelse for (const ring of admin) addRing(ring);\n', ''],
  ['if (!SLICE) {\n  const before', 'if (false) {\n  const before'],
]);

await import(pathToFileURL(path.join(work, 'build-tiles.mjs')).href);
fs.rmSync(work, { recursive: true });

// The same input gives the same files, the stamp included
const stamp = createHash('sha1'), index = path.join(outDir, 'index.json');
for (const f of fs.readdirSync(outDir).sort()) if (f !== 'index.json') stamp.update(fs.readFileSync(path.join(outDir, f)));
fs.writeFileSync(index, JSON.stringify({ ...JSON.parse(fs.readFileSync(index, 'utf8')), v: stamp.digest('hex').slice(0, 10) }));
