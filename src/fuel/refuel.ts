import { getGpsGoal, setGpsGoal } from '../gps/navigation';
import { isFuelOn } from './fuelSettings';
import { addFuel, getLiveFuel, saveFuel } from './fuelState';
import { setPumpSound } from './pumpSound';
import { funds, isEconomyOn, pay } from '../economy/wallet';
import { litrePrice, nearestStation, pumpAt, STATIONS, stationGoal } from './stations';
import { RESERVE } from './tanks';

/** One key does it all: at a pump it fills, with a dry tank it pours from the canister, on reserve it leads to a station */
export type FuelPrompt = '' | 'pump' | 'can' | 'gps';
export interface FuelView {
  /** Consumption on: worth showing at all */
  on: boolean;
  litres: number;
  capacity: number;
  low: boolean;
  empty: boolean;
  prompt: FuelPrompt;
  /** Litres from the pump so far, or how far the canister is (0..1); 0 = not filling */
  filling: number;
  /** For what has been filled so far (zł) */
  cost: number;
  /** At a pump without money */
  broke: boolean;
}
export const NO_FUEL: FuelView = { on: false, litres: 0, capacity: 1, low: false, empty: false, prompt: '', filling: 0, cost: 0, broke: false };

/** A whole tank (s), and a few litres from the canister (s, l) */
const FILL_S = 11;
const CAN_S = 4;
const CAN_L = 5;
/** Slower than this counts as standing (m/s) */
const STILL = 0.4;

let prompt: FuelPrompt = '';
let filling = 0;
/** Paid when the nozzle goes back */
let cost = 0;
let broke = false;
let wasHeld = false;

/** Any other goal gives way: it is no use without fuel */
const leadsToStation = (): boolean => {
  const goal = getGpsGoal();
  return !!goal && STATIONS.some((s) => s.name === goal.name);
};

export const getFuelPrompt = (): FuelPrompt => prompt;

function stop(): void {
  if (filling > 0 && prompt === 'pump') saveFuel();
  if (cost > 0) pay(Math.min(cost, funds()), 'Paliwo');
  cost = 0;
  filling = 0;
  setPumpSound(false);
}

export function resetRefuel(): void {
  stop();
  prompt = '';
  wasHeld = false;
}

/** Once per frame for the car driven here. `held`: the fuel key, null where it means something else */
export function stepRefuel(x: number, z: number, speed: number, held: boolean | null, dt: number): void {
  const live = getLiveFuel();
  const pressed = held === true && !wasHeld;
  wasHeld = held === true;
  let next: FuelPrompt = '';
  if (live && isFuelOn() && held !== null) {
    const still = Math.abs(speed) < STILL;
    // A sip short of full: no offer to top up a car that has just been filled
    if (still && pumpAt(x, z) && (filling > 0 || live.litres < live.capacity - 0.3)) next = 'pump';
    else if (still && (live.litres <= 0 || (prompt === 'can' && filling > 0))) next = 'can';
    else if (live.litres < live.capacity * RESERVE && live.litres > 0 && !leadsToStation()) next = 'gps';
  }
  if (next !== prompt || !held) stop();
  prompt = next;
  const station = prompt === 'pump' ? pumpAt(x, z) : null;
  const price = station && isEconomyOn() ? litrePrice(station) : 0;
  // A złoty at least: the wallet knows no smaller change
  broke = price > 0 && funds() - cost < 1;
  if (!held || !live) return;
  if (prompt === 'pump') {
    if (broke) { stop(); return; }
    const litres = (live.capacity / FILL_S) * dt;
    const put = addFuel(price ? Math.min(litres, (funds() - cost) / price) : litres);
    filling += put;
    cost += put * price;
    setPumpSound(true);
    // Full: done, or the idling engine would have it topped up for ever
    if (live.litres >= live.capacity) stop();
  } else if (prompt === 'can') {
    filling += dt / CAN_S;
    if (filling < 1) return;
    addFuel(CAN_L);
    saveFuel();
    filling = 0;
  } else if (prompt === 'gps' && pressed) {
    setGpsGoal(stationGoal(nearestStation(x, z)));
  }
}

/** For the HUD, rounded so that React hears of it only when something it shows has changed */
export function readFuelView(): FuelView {
  const live = getLiveFuel();
  if (!live || !isFuelOn()) return NO_FUEL;
  return {
    on: true,
    litres: filling > 0 && prompt === 'pump' ? Math.round(live.litres * 10) / 10 : live.litres > 0 ? Math.max(1, Math.round(live.litres)) : 0,
    capacity: live.capacity,
    low: live.litres < live.capacity * RESERVE,
    empty: live.litres <= 0,
    prompt,
    filling: Math.round(filling * 10) / 10,
    cost: Math.round(cost),
    broke: broke && prompt === 'pump',
  };
}
