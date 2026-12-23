import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { lonLatToHall } from '../src/city/geo';
import { POZNAN_ACCESS, POZNAN_START } from '../src/utils/poznanTrack';
import { clearGpsGoal, getGpsGoal, gpsCode, parseGpsCode, readGuidance, setGpsGoal, setGpsRoads } from '../src/gps/navigation';

const hall = { x: 12, z: 7.25, name: 'Hala' };
const poznan = { ...POZNAN_START, name: 'Tor Poznań' };
const near = ([x, z]: readonly number[]) => (p: { x: number; z: number }) => Math.hypot(p.x - x, p.z - z) < 1;
assert.equal(parseGpsCode(gpsCode(poznan))!.x, +poznan.x.toFixed(1));
for (const text of ['GPS NaN 12', 'GPS 1 2 3', 'GPS 1500000 1', '[]', '1e3 7']) assert.equal(parseGpsCode(text), null);
assert(!setGpsGoal({ ...hall, z: Infinity }));
// No road leads to the circuit yet, but there is one from its gate to the start line
setGpsGoal(poznan);
assert.equal(readGuidance(hall, false, 1)!.path.length, 0);
const gate = { x: POZNAN_ACCESS[0][0], z: POZNAN_ACCESS[0][1] };
const lap = readGuidance(gate, false, 600)!;
assert(lap.path.some(near(POZNAN_ACCESS[12])));
assert(lap.distance > 900 && lap.distance < 6000);
setGpsGoal(hall);
assert(readGuidance(hall, true, 800)!.arrived);
assert.equal(readGuidance(hall, true, 5000), null);
assert.equal(getGpsGoal(), null);
const [rx, rz] = lonLatToHall(17.0322, 51.1097);
setGpsGoal({ x: rx, z: rz, name: 'Rynek' });
assert.equal(readGuidance(hall, false)!.path.length, 0);
const { roads } = JSON.parse(readFileSync(process.argv.includes('--stdin') ? 0 : 'public/city/overview.json', 'utf8'));
setGpsRoads(roads.map(([width, ...points]: number[]) => ({
  kind: 'road', width, pts: Array.from({ length: points.length / 2 }, (_, i) => [points[i * 2], points[i * 2 + 1]]),
})));
const city = readGuidance(hall, false)!;
assert(city.path.some(near([-36, 394])));
assert(city.distance > 9000 && city.distance < 16000);
clearGpsGoal();
assert.equal(readGuidance(hall, true), null);
console.log('GPS OK');
