/**
 * Sanity checks for the day cycle and the weather grip link. Run:
 *   npx esbuild scripts/check-weather.ts --bundle --platform=node --format=esm --outfile=/tmp/check-weather.mjs && node /tmp/check-weather.mjs
 *
 * 1. Sun trajectory for Smardzów (axis mapping, noon altitude in summer/winter, sunrise side).
 * 2. Braking distance from 70 km/h on the asphalt road: dry vs rain vs snow,
 *    plus a hall-floor control run that must not change with the weather.
 */
import { CATALOG } from '../src/types';
import { sunPosition, formatHour } from '../src/utils/dayCycle';
import { CAR_DRIFT_SPECS, createInitialDriftState, stepDriftPhysics } from '../src/utils/driftPhysics';
import { getSurfaceAt, Surface, SURFACE_PARAMS } from '../src/utils/surfaces';
import { updateWeatherGrip } from '../src/utils/weather';

let failures = 0;
function check(cond: boolean, msg: string): void {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) failures++;
}

// ---------------------------------------------------------------------------
// 1. Sun
// ---------------------------------------------------------------------------
console.log('\n== Słońce (51.1°N, 17.2°E) ==');
for (const [label, doy] of [
  ['21.06', 172],
  ['21.12', 355],
] as const) {
  let maxAlt = -90;
  let noonHour = 0;
  let rise = NaN;
  let set = NaN;
  let prev = sunPosition(doy, 0).altitudeDeg;
  for (let m = 1; m <= 24 * 60; m++) {
    const h = m / 60;
    const p = sunPosition(doy, h);
    if (p.altitudeDeg > maxAlt) {
      maxAlt = p.altitudeDeg;
      noonHour = h;
    }
    if (prev < -0.83 && p.altitudeDeg >= -0.83) rise = h;
    if (prev >= -0.83 && p.altitudeDeg < -0.83) set = h;
    prev = p.altitudeDeg;
  }
  const noon = sunPosition(doy, noonHour);
  console.log(
    `${label}: wschód ${formatHour(rise)}, górowanie ${formatHour(noonHour)} (${maxAlt.toFixed(1)}°), zachód ${formatHour(set)}, ` +
      `kierunek w południe [${noon.dir.map((v) => v.toFixed(2)).join(', ')}]`
  );
  check(noon.dir[0] > 0 && Math.abs(noon.dir[2]) < 0.05, `${label}: w południe słońce na południu (+X), Z ≈ 0`);
  const morning = sunPosition(doy, noonHour - 3);
  check(morning.dir[2] < 0, `${label}: rano słońce od wschodu (−Z)`);
  if (doy === 172) check(Math.abs(maxAlt - 62.3) < 1.0, `21.06: górowanie ≈ 62° (jest ${maxAlt.toFixed(1)}°)`);
  if (doy === 355) check(Math.abs(maxAlt - 15.5) < 1.0, `21.12: górowanie ≈ 15,5° (jest ${maxAlt.toFixed(1)}°)`);
}

// ---------------------------------------------------------------------------
// 2. Braking
// ---------------------------------------------------------------------------
console.log('\n== Droga hamowania ==');
const kind = 'bmw_e46_compact' as const;
const carSpec = CATALOG[kind];
const driftSpec = CAR_DRIFT_SPECS[kind];
const noCollision = () => false;
const DT = 1 / 60;

interface BrakeResult {
  distance: number;
  time: number;
  surfaces: Set<Surface>;
}

function brakeRun(x: number, z: number, rotY: number, speed: number): BrakeResult {
  const ds = createInitialDriftState('test', x, z, rotY);
  ds.vx = Math.sin(rotY) * speed;
  ds.vz = Math.cos(rotY) * speed;
  ds.vFwd = speed;
  const input = { throttle: 0, brakeRev: 1, steerLeft: 0, steerRight: 0, handbrake: 0, clutchKick: 0 };
  const surfaces = new Set<Surface>();
  let t = 0;
  while (Math.hypot(ds.vx, ds.vz) > 0.3 && t < 30) {
    // Stop pressing at near-standstill so the brake input does not turn into reverse gear
    stepDriftPhysics(ds, input, carSpec, driftSpec, DT, noCollision);
    ds.wheelSurfaces.forEach((s) => surfaces.add(s));
    t += DT;
  }
  return { distance: Math.hypot(ds.x - x, ds.z - z), time: t, surfaces };
}

const names = (set: Set<Surface>) => [...set].map((s) => SURFACE_PARAMS[s].label).join('+');

// Straight road section [45, 76] -> [63.3, -80.1] (asphalt, ~157 m)
const ROAD_X = 45.5;
const ROAD_Z = 70;
const ROAD_ROT = Math.atan2(63.3 - 45, -80.1 - 76);
check(getSurfaceAt(ROAD_X, ROAD_Z) === Surface.Asphalt, 'punkt startowy testu leży na asfalcie');
const V0 = 70 / 3.6;

const weatherCases: [string, number, number][] = [
  ['sucho', 0, 0],
  ['deszcz', 1, 0],
  ['śnieg', 0.35, 1],
];
const road: Record<string, BrakeResult> = {};
for (const [label, wet, snow] of weatherCases) {
  updateWeatherGrip(wet, snow);
  road[label] = brakeRun(ROAD_X, ROAD_Z, ROAD_ROT, V0);
  console.log(
    `asfalt 70 km/h, ${label.padEnd(6)}: ${road[label].distance.toFixed(1)} m, ${road[label].time.toFixed(2)} s (${names(road[label].surfaces)})`
  );
}
check(road['deszcz'].distance > road['sucho'].distance * 1.2, 'deszcz: droga hamowania co najmniej 20 % dłuższa niż na sucho');
check(road['śnieg'].distance > road['deszcz'].distance * 1.4, 'śnieg: droga hamowania wyraźnie dłuższa niż w deszczu');
check([...road['deszcz'].surfaces].every((s) => s === Surface.Asphalt), 'cały test deszczowy na asfalcie');

// Hall floor control: 8 m/s along the hall's long axis
const hall: number[] = [];
for (const [label, wet, snow] of weatherCases) {
  updateWeatherGrip(wet, snow);
  const r = brakeRun(2, 7.25, Math.PI / 2, 8);
  hall.push(r.distance);
  console.log(`posadzka hali 29 km/h, ${label.padEnd(6)}: ${r.distance.toFixed(2)} m (${names(r.surfaces)})`);
}
check(hall.every((d) => Math.abs(d - hall[0]) < 1e-6), 'posadzka hali: identyczna droga hamowania przy każdej pogodzie');

updateWeatherGrip(0, 0);
console.log(failures ? `\n${failures} błędów` : '\nWszystko OK');
process.exit(failures ? 1 : 0);
