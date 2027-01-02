import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import type { MapLine } from '../src/utils/mapLayers';
import { lonLatToHall } from '../src/city/geo';
import { GPS_ORIGIN, GPS_POZNAN_ARRIVAL, GPS_POZNAN_DEPARTURE, GPS_POZNAN_ORIGIN } from '../src/gps/gpsFormat';
import { POZNAN_ACCESS, POZNAN_START } from '../src/utils/poznanTrack';
import { GOKART_AT } from '../src/city/gokartSite';
import { RACE_TRACK_ACCESS, TOR_KRZYWA_FINISH_LINE } from '../src/utils/raceTrack';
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
const lines: MapLine[] = roads.map(([width, ...points]: number[]) => ({
  kind: 'road', width, pts: Array.from({ length: points.length / 2 }, (_, i) => [points[i * 2], points[i * 2 + 1]]),
}));
setGpsRoads(lines);
const city = readGuidance(hall, false)!;
assert(city.path.some(near([-36, 394])));
assert(city.distance > 9000 && city.distance < 16000);
// All the way to the start line of Tor Poznań, and back on the other carriageway
const trasa = JSON.parse(readFileSync('public/city/trasa/gps.json', 'utf8')) as Record<'there' | 'back', number[]>;
const [there, back] = [trasa.there, trasa.back].map((p) => Array.from({ length: p.length / 2 }, (_, i) => [p[i * 2], p[i * 2 + 1]] as const));
setGpsRoads(lines, [there, back]);
const middle = (p: typeof there) => p[Math.floor(p.length / 2)];
setGpsGoal(poznan);
const out = readGuidance(hall, false, 9000)!;
assert(out.distance > 180_000 && out.distance < 200_000, `there: ${out.distance}`);
assert(out.path.some(near(middle(there))) && !out.path.some(near(middle(back))) && out.path.some(near(POZNAN_ACCESS[12])));
setGpsGoal(hall);
const home = readGuidance(poznan, false, 9900)!;
assert(home.distance > 180_000 && home.distance < 200_000, `back: ${home.distance}`);
assert(home.path.some(near(middle(back))) && !home.path.some(near(middle(there))));
// The same with Tor Krzywa and the A4, up to the finish line on its roundabout
const a4 = JSON.parse(readFileSync('public/city/trasa-krzywa/gps.json', 'utf8')) as Record<'there' | 'back', number[]>;
const motorway = [a4.there, a4.back].map((p) => Array.from({ length: p.length / 2 }, (_, i) => [p[i * 2], p[i * 2 + 1]] as const));
setGpsRoads(lines, [there, back, ...motorway]);
const line = TOR_KRZYWA_FINISH_LINE;
const krzywa = { x: (line.x1 + line.x2) / 2, z: (line.z1 + line.z2) / 2, name: 'Tor Krzywa' };
setGpsGoal(krzywa);
const west = readGuidance(hall, false, 9950)!;
assert(west.distance > 100_000 && west.distance < 120_000, `Krzywa: ${west.distance}`);
assert(west.path.some(near(middle(motorway[0]))) && !west.path.some(near(middle(motorway[1]))) && west.path.some(near(RACE_TRACK_ACCESS[3])));
setGpsGoal(hall);
const east = readGuidance(krzywa, false, 9990)!;
assert(east.distance > 100_000 && east.distance < 120_000 && east.path.some(near(middle(motorway[1]))), `Krzywa, back: ${east.distance}`);
// With every street of the city: to the Market Square, turns and all
const file = readFileSync('public/gps-city.bin');
const streetsOf = (b: Buffer, origin: { x: number; z: number }) => ({ data: b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer, origin });
const at = (p: typeof there, [x, z]: readonly number[]) => p.findIndex((q) => q[0] === x && q[1] === z);
const arrival = at(there, GPS_POZNAN_ARRIVAL), departure = at(back, GPS_POZNAN_DEPARTURE);
assert(arrival > 0 && departure > 0);
setGpsRoads([], [there.slice(0, arrival + 1), back.slice(departure), ...motorway], [streetsOf(file, GPS_ORIGIN), streetsOf(readFileSync('public/gps-poznan.bin'), GPS_POZNAN_ORIGIN)]);
setGpsGoal({ x: rx, z: rz, name: 'Rynek' });
const town = readGuidance({ ...hall, x: 5 }, false, 20_000)!;
assert(town.distance > 9000 && town.distance < 14_000 && town.seconds > 500 && town.turns.length === 2, `Rynek: ${town.distance}`);
setGpsGoal(poznan);
assert(readGuidance(hall, false, 21_000)!.distance < 200_000);
setGpsGoal(krzywa);
assert(readGuidance(hall, false, 21_500)!.distance < 120_000);
// To the middle of Poznań and back, across it to GoKart Poznań, and from there to the circuit
const [mx, mz] = lonLatToHall(16.934, 52.4082);
const market = { x: mx, z: mz, name: 'Stary Rynek' }, kart = { x: GOKART_AT.x, z: GOKART_AT.z, name: 'GoKart' };
const lengths = [[hall, market, 170, 205], [market, hall, 170, 205], [market, kart, 4, 10], [kart, poznan, 12, 25]] as const;
lengths.forEach(([from, to, least, most], i) => {
  setGpsGoal(to);
  const km = readGuidance(from, false, 21_600 + i * 50)!.distance / 1000;
  assert(km > least && km < most, `${from.name} - ${to.name}: ${km} km`);
  console.log(`${from.name} - ${to.name}: ${km.toFixed(1)} km`);
});
// Going the wrong way: turn round
setGpsGoal(hall);
const away = readGuidance({ x: 64.3, z: -88, fx: 0.13, fz: -0.99, speed: 15 }, false, 22_000)!;
assert.equal(away.turns[0].kind, 'back');
assert.notEqual(readGuidance({ x: 64.3, z: -84, fx: -0.13, fz: 0.99, speed: 15 }, false, 23_000)!.turns[0].kind, 'back');
console.log(`Tor Krzywa: ${Math.round(west.distance / 1000)} km there, ${Math.round(east.distance / 1000)} km back`);
console.log(`Tor Poznań: ${Math.round(out.distance / 1000)} km there, ${Math.round(home.distance / 1000)} km back`);
clearGpsGoal();
assert.equal(readGuidance(hall, true), null);
console.log('GPS OK');
