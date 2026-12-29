import { useSyncExternalStore } from 'react';
import { showCityNotice } from '../city/cityNotice';
import { isRoundCar } from '../chameleon/rules';
import { isSurvivalOn } from '../needs/survival';
import { KART_KINDS, type SceneObject } from '../types';
import { leaksOil } from '../utils/carDamage';
import { spawnParticle, Particle, particleBudget } from '../utils/carParticles';
import type { EngineSpec, EngineState } from '../utils/engineModel';
import { getGroundY } from '../utils/geometry';
import { isElectric } from '../utils/noCat';
import { modeKey } from '../mode/gameMode';

/**
 * Breakdowns on the road: a temperature, oil, coolant, a belt, a battery and a half-shaft for every car we drive. Only the driver's
 * game counts them and keeps them in this browser; the others see the steam of nobody but themselves. A rough model
 * on purpose. Races and karts are left alone.
 */
export const PARTS = {
  coolant: { name: 'Płyn chłodniczy', price: 40, verb: 'Dolej' },
  oil: { name: 'Olej silnikowy', price: 60, verb: 'Dolej' },
  belt: { name: 'Pasek klinowy', price: 90, verb: 'Załóż' },
  battery: { name: 'Akumulator', price: 350, verb: 'Podłącz' },
  axle: { name: 'Półoś napędowa', price: 250, verb: 'Wymień' },
} as const;
export type Part = keyof typeof PARTS;
export const PART_IDS = Object.keys(PARTS) as Part[];
type Levels = Record<Part, number>;

const KEY = modeKey('planer_hali_awarie_v1');
const MOST_CARS = 60;
const MOST_PARTS = 5;
const SAVE_MS = 10_000;

/** °C: at work, where the engine gives up and where it starts again */
const WARM = 88;
export const HOT = 108;
const BOIL = 120;
const COOLED = 95;
const COLD = 20;
/** Full power at full revs adds this much, wind at motorway speed takes this much */
const STRESS_HEAT = 38;
const WIND_COOLS = 16;
const HEAT_S = 60;
const COOL_S = 45;
/** Below this share a level is worth seeing to */
export const LOW = 0.25;
/** Life of each (s): of the belt with an easy foot, of the oil in a sound and in a leaking sump, of the battery */
const BELT_S = 80 * 60;
const OIL_S = 100 * 60;
const LEAK_S = 5 * 60;
const BATTERY_S = 180 * 60;
/** Without a belt nothing charges it */
const DRAIN_S = 100;

const cars = new Map<string, Levels>();
const boot: Record<Part, number> = { coolant: 1, oil: 1, belt: 0, battery: 0, axle: 0 };
const unit = (v: unknown, or: number, max = 1): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, v)) : or);
try {
  const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { boot?: Partial<Record<Part, unknown>>; cars?: unknown } | null;
  PART_IDS.forEach((p) => { boot[p] = Math.floor(unit(raw?.boot?.[p], boot[p], MOST_PARTS)); });
  if (Array.isArray(raw?.cars)) for (const row of raw.cars.slice(-MOST_CARS) as unknown[]) {
    if (!Array.isArray(row) || typeof row[0] !== 'string') continue;
    cars.set(row[0], { coolant: unit(row[1], 1), oil: unit(row[2], 1), belt: unit(row[3], 1), battery: unit(row[4], 1), axle: unit(row[5], 1) });
  }
} catch { /* start fresh */ }

let savedAt = 0;
function save(): void {
  savedAt = performance.now();
  const rows = [...cars].slice(-MOST_CARS).map(([id, l]) => [id, ...PART_IDS.map((p) => Math.round(l[p] * 1000) / 1000)]);
  try { localStorage.setItem(KEY, JSON.stringify({ boot, cars: rows })); } catch { /* not kept */ }
}

/** A car nobody has driven yet is not quite new: the same for a car every time */
function firstLevels(id: string): Levels {
  let h = 7;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  const worn = (n: number): number => 0.55 + (((h >>> (n * 7)) % 100) / 100) * 0.45;
  return { coolant: 1, oil: worn(0), belt: worn(1), battery: worn(2), axle: 1 };
}

interface Live { carId: string; levels: Levels; temp: number; boiled: boolean; stress: number; told: string; steam: number }
let live: Live | null = null;
let racing = false;
export const setBreakdownRacing = (on: boolean): void => { racing = on; };

export type Fault = '' | 'heat' | 'oil' | 'battery' | 'axle';
export const axleBroken = (): boolean => !!live && !racing && isSurvivalOn() && live.levels.axle <= 0;
/** Engine faults take priority when both repairs are needed. */
export function faultNow(): Fault {
  if (!live || racing || !isSurvivalOn()) return '';
  if (live.boiled) return 'heat';
  if (live.levels.oil <= 0) return 'oil';
  if (live.levels.battery <= 0) return 'battery';
  return axleBroken() ? 'axle' : '';
}
export function engineDisabled(): boolean {
  const fault = faultNow();
  return fault !== '' && fault !== 'axle';
}
export const isBrokenDown = (): boolean => faultNow() !== '';

export interface BreakdownView { carId: string; temp: number; fault: Fault; levels: Readonly<Levels>; boot: Readonly<Record<Part, number>> }
let view: BreakdownView | null = null;
let shownKey = '';
const listeners = new Set<() => void>();
function publish(): void {
  const next: BreakdownView | null = live && !racing && isSurvivalOn() ? {
    carId: live.carId, temp: Math.round(live.temp), fault: faultNow(), boot: { ...boot },
    levels: { coolant: pct(live.levels.coolant), oil: pct(live.levels.oil), belt: pct(live.levels.belt), battery: pct(live.levels.battery), axle: live.levels.axle },
  } : null;
  const key = JSON.stringify(next);
  if (key === shownKey) return;
  shownKey = key;
  view = next;
  listeners.forEach((fn) => fn());
}
const pct = (v: number): number => Math.ceil(v * 100) / 100;
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const useBreakdown = (): BreakdownView | null => useSyncExternalStore(subscribe, () => view);
let bootView = { ...boot };
const bootChanged = (): void => { bootView = { ...boot }; save(); publish(); listeners.forEach((fn) => fn()); };
export const useBoot = (): Readonly<Record<Part, number>> => useSyncExternalStore(subscribe, () => bootView);

const wears = (car: SceneObject): boolean => !KART_KINDS.includes(car.kind) && !isRoundCar(car.id) && !isElectric(car);

/** Somebody took the wheel here */
export function bindBreakdown(car: SceneObject): void {
  if (!wears(car)) { releaseBreakdown(); return; }
  const levels = cars.get(car.id) ?? firstLevels(car.id);
  // The newest last: the oldest are forgotten first
  cars.delete(car.id);
  cars.set(car.id, levels);
  live = { carId: car.id, levels, temp: 70, boiled: false, stress: 0, told: '', steam: 0 };
}
export function releaseBreakdown(): void {
  if (live) save();
  live = null;
  publish();
}

function tell(id: string, text: string): void {
  if (!live || live.told === id) return;
  live.told = id;
  showCityNotice(text);
}

/** Once per frame, after the engine's step. `speed` in m/s */
export function stepBreakdown(st: EngineState, spec: EngineSpec, speed: number, dt: number, driftLoad: number): void {
  if (!live || racing || !isSurvivalOn()) { publish(); return; }
  const { levels: l } = live;
  const running = st.mode === 'run';
  const revs = Math.max(0, Math.min(1, (st.rpm - spec.idleRpm) / Math.max(1, spec.redlineRpm - spec.idleRpm)));
  const stress = running ? st.load * revs : 0;
  const wind = Math.min(1, Math.abs(speed) / 30);
  const target = running
    ? WARM + STRESS_HEAT * stress - WIND_COOLS * wind * stress + 40 * (1 - l.coolant) + (l.belt <= 0 ? 45 : 0) + 25 * Math.max(0, 1 - l.oil / LOW)
    : COLD;
  live.temp += (target - live.temp) * (1 - Math.exp(-dt / (running ? HEAT_S : COOL_S)));
  if (running) {
    // Mean 30 minutes of powered sliding at full load. Sample elapsed time, not frames.
    if (l.axle > 0 && driftLoad > 0 && Math.random() < -Math.expm1(-dt * driftLoad / 1800)) {
      l.axle = 0;
      showCityNotice('Trzask! Urwana półoś. Auto straciło napęd.');
      save();
    }
    const wear = (sound: number, hard: number): number => (dt * (1 + hard * stress)) / sound;
    if (l.belt > 0) {
      l.belt = Math.max(0, l.belt - wear(BELT_S, 2));
      if (l.belt === 0) tell('belt', 'Trzask! Pękł pasek klinowy: silnik się grzeje, akumulator nie ładuje');
    } else l.battery = Math.max(0, l.battery - dt / DRAIN_S);
    l.battery = Math.max(0, l.battery - dt / BATTERY_S);
    l.oil = Math.max(0, l.oil - wear(leaksOil(live.carId) ? LEAK_S : OIL_S, 1));
  }
  if (!live.boiled && live.temp >= BOIL) {
    live.boiled = true;
    l.coolant = Math.max(0, l.coolant - 0.35);
    showCityNotice('Zagotował się! Stań i daj mu ostygnąć albo dolej płynu');
    save();
  } else if (live.boiled && live.temp < COOLED) {
    live.boiled = false;
    live.told = '';
  } else if (l.oil <= 0) tell('dry', 'Silnik stanął: nie ma w nim oleju');
  else if (l.battery <= 0) tell('flat', 'Padł akumulator');
  else if (live.temp > HOT) tell('hot', 'Silnik się przegrzewa, zdejmij nogę z gazu');
  if (performance.now() - savedAt > SAVE_MS) save();
  publish();
}

/** From under the bonnet, after the car has been moved */
export function steamFromBonnet(x: number, z: number, rotY: number, length: number, height: number, vx: number, vz: number, dt: number): void {
  if (!live || racing || !isSurvivalOn() || (!live.boiled && live.temp < HOT) || particleBudget.amount <= 0) return;
  live.steam += dt * (live.boiled ? 26 : 9) * particleBudget.amount;
  const ground = getGroundY(x, z);
  for (; live.steam >= 1; live.steam--) {
    const along = length * (0.3 + Math.random() * 0.14);
    const side = (Math.random() - 0.5) * 1.1;
    spawnParticle(
      Particle.Mist, x + Math.sin(rotY) * along + Math.cos(rotY) * side, ground + height * 0.62, z + Math.cos(rotY) * along - Math.sin(rotY) * side,
      vx * 0.4 + (Math.random() - 0.5) * 0.6, 1.4 + Math.random(), vz * 0.4 + (Math.random() - 0.5) * 0.6, 1.1 + Math.random() * 0.7, 0.45, ground, 0.6
    );
  }
}

/** A part out of the boot goes in */
export function fit(part: Part): boolean {
  if (!live || boot[part] < 1) return false;
  boot[part]--;
  live.levels[part] = 1;
  if (part === 'coolant') { live.temp = Math.min(live.temp, 80); live.boiled = false; }
  live.told = '';
  bootChanged();
  return true;
}
/** Everything as good as new: roadside help */
export function fixAll(carId?: string): void {
  if (!live || (carId && carId !== live.carId)) return;
  PART_IDS.forEach((p) => { live!.levels[p] = 1; });
  live.temp = 80;
  live.boiled = false;
  live.told = '';
  bootChanged();
}
export const bootFull = (part: Part): boolean => boot[part] >= MOST_PARTS;
export function stockPart(part: Part): void {
  if (bootFull(part)) return;
  boot[part]++;
  bootChanged();
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  (window as unknown as { __breakdown?: unknown }).__breakdown = {
    view: () => view, live: () => live, set: (p: Partial<Levels> & { temp?: number }) => {
      if (!live) return;
      const { temp, ...levels } = p;
      Object.assign(live.levels, levels);
      if (temp !== undefined) live.temp = temp;
    },
  };
}
