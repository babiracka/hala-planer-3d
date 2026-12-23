import type { SceneObject } from '../types';
import { DEFAULT_TUNING, estimatePowerHp } from '../utils/carTuning';
import type { EngineSpec, EngineState } from '../utils/engineModel';
import { isFuelOn } from './fuelSettings';
import { tankLitres } from './tanks';

/**
 * Fuel of the car driven on this device. Whoever drives counts it; between drives it lives in `SceneObject.fuel`
 * (l, absent = full), so it is saved, shared and handed over together with the car. While driving it is written
 * there every litre or so: often enough for a room, rarely enough for React.
 */
interface LiveFuel {
  carId: string;
  litres: number;
  capacity: number;
  /** What the layout holds */
  saved: number;
  boundAt: number;
  hp: number;
  tuning: SceneObject['tuning'];
}

let live: LiveFuel | null = null;
let commit: ((carId: string, litres: number) => void) | null = null;
/** Litres per hour right now */
let rate = 0;

const COMMIT_STEP = 1;
/** The previous driver's last word may still be on its way when somebody takes the wheel */
const HANDOVER_MS = 3000;
/** Seconds of driving left when the engine starts to miss */
const SPUTTER_S = 8;

const round = (l: number): number => Math.round(l * 100) / 100;
const fuelOf = (car: SceneObject): number => car.fuel ?? tankLitres(car.kind);

export function onFuelCommit(fn: (carId: string, litres: number) => void): () => void {
  commit = fn;
  return () => { if (commit === fn) commit = null; };
}

function save(): void {
  if (!live) return;
  live.saved = round(live.litres);
  commit?.(live.carId, live.saved);
}

/** `car`: as it is in the layout at this moment */
export function bindFuel(car: SceneObject): void {
  const litres = fuelOf(car);
  live = {
    carId: car.id, litres, capacity: tankLitres(car.kind), saved: litres, boundAt: performance.now(),
    hp: estimatePowerHp(car.kind, car.tuning ?? DEFAULT_TUNING), tuning: car.tuning,
  };
  rate = load = accel = lastSpeed = 0;
}

/** Driver got out. The layout has the last value already: `parkCar` took it */
export function releaseFuel(): void {
  live = null;
}

/** The layout changed: just after taking the wheel, what the previous driver left counts */
export function noteLayoutFuel(objects: readonly SceneObject[]): void {
  if (!live || performance.now() - live.boundAt > HANDOVER_MS) return;
  const car = objects.find((o) => o.id === live!.carId);
  if (!car || fuelOf(car) === live.saved) return;
  live.litres = live.saved = fuelOf(car);
}

/** Fuel of the car driven here where the layout is behind, else null */
export function liveFuelOf(carId: string): number | null {
  // Nothing burnt since the last write: the layout stays as it is
  return live?.carId === carId && round(live.litres) !== round(live.saved) ? round(live.litres) : null;
}

/** The layout with the live fuel of the car driven here */
export function withLiveFuel(objects: SceneObject[], carId: string): SceneObject[] {
  const fuel = liveFuelOf(carId);
  return fuel === null ? objects : objects.map((o) => (o.id === carId ? { ...o, fuel } : o));
}

export const getLiveFuel = (): Readonly<LiveFuel> | null => live;
export const isTankEmpty = (): boolean => live !== null && isFuelOn() && live.litres <= 0;

const AVERAGE_S = 2;
let load = 0;
let accel = 0;
let lastSpeed = 0;

/**
 * Litres per hour: friction grows with the revs, the rest with the power given; a shut throttle cuts the fuel.
 * Keys know only full gas and none, and the game's engine braking is strong, so tapping along at a steady speed would
 * burn like racing. Hence averages, and as long as the gas is not held and the wheels grip, no more power than
 * moving such a mass really takes.
 */
function burnRate(st: EngineState, spec: EngineSpec, hp: number, mass: number, speed: number, sliding: boolean, dt: number): number {
  const k = 1 - Math.exp(-dt / AVERAGE_S);
  if (dt > 0) accel += ((speed - lastSpeed) / dt - accel) * k;
  lastSpeed = speed;
  load += (st.load - load) * k;
  if (st.mode !== 'run') return 0;
  const kw = hp * 0.7355;
  const diesel = spec.clatter > 0;
  const idle = (0.4 + kw * 0.004) * (diesel ? 0.65 : 1);
  const revs = st.rpm / spec.idleRpm;
  if (load < 0.05 && st.gear !== 0 && revs > 1.4) return idle * 0.05;
  const full = kw * Math.min(1, (st.rpm / spec.redlineRpm) * 1.15);
  const needed = (mass * speed * Math.max(0, accel + 0.13) + 0.4 * speed ** 3) / 850;
  const held = sliding ? 1 : Math.max(0, Math.min(1, (load - 0.75) / 0.2));
  const given = load * full;
  const power = held * given + (1 - held) * Math.min(given, needed);
  return idle * (0.5 + 0.5 * revs) + power * (diesel ? 0.21 : 0.28);
}

/** Once per frame, after the engine's step. `mass` (kg) with whatever is towed */
export function burnFuel(car: SceneObject, st: EngineState, spec: EngineSpec, mass: number, speed: number, sliding: boolean, dt: number): void {
  if (!live || !isFuelOn() || live.litres <= 0) return;
  if (live.tuning !== car.tuning) {
    live.tuning = car.tuning;
    live.hp = estimatePowerHp(car.kind, car.tuning ?? DEFAULT_TUNING);
  }
  rate = burnRate(st, spec, live.hp, mass, Math.abs(speed), sliding, dt);
  live.litres = Math.max(0, live.litres - (rate * dt) / 3600);
  if (live.litres === 0 || Math.abs(live.saved - live.litres) >= COMMIT_STEP) save();
}

/** The last drops: the engine misses in bursts */
export function isSputtering(now: number): boolean {
  if (!live || !isFuelOn() || live.litres <= 0) return false;
  if (live.litres * 3600 > Math.max(rate, 1) * SPUTTER_S) return false;
  return Math.sin(now * 0.009) + Math.sin(now * 0.0231) > 0.35;
}

/** Returns the litres that went in */
export function addFuel(litres: number): number {
  if (!live) return 0;
  const put = Math.min(litres, live.capacity - live.litres);
  live.litres += put;
  return put;
}
/** Filling is over */
export const saveFuel = save;
