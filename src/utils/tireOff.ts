import { isOnSite } from '../city/bounds';
import { showCityNotice } from '../city/cityNotice';
import { getTeleport, requestTeleport } from '../travel/teleport';
import { payRepair } from '../economy/repair';
import { isRoundOn } from '../rent/rentStore';
import type { SceneObject } from '../types';
import { fixTire, peekCarDamage, popTire, repairCar } from './carDamage';
import { getStockTire, getTireSize } from './carTuning';
import type { DriftCarState } from './driftPhysics';
import type { RemoteCarLiveState } from './multiplayer';
import { localPlayerPose, POSE_STALE_MS, remotePlayerPosesRef } from './playerPresence';
import { tireStretchAmount } from './wheelFitment';
import { wheelIsFront, wheelSide } from './wheelRig';
import { payFine } from '../economy/wallet';
import { isNormalMode } from '../mode/gameMode';

/**
 * A stretched tyre that comes off its rim on a speed bump. The car still drives, but that
 * wheel has hardly any grip left (`bareRim` in driftPhysics.ts). To get the tyre back on, stop and wait for another
 * player or for the tow truck, or limp to the hall and repair the car there. Which tyre is off belongs to the
 * car's damage (carDamage.ts), so everybody in the room sees it.
 */

/** A stretched tyre holds up to this speed over a bump (km/h) */
export const TIRE_OFF_KMH = 130;
/** From here on the tyre counts as stretched (tireStretchAmount) */
const STRETCHED = 0.5;
const TOW_S = 40;
/** Help on the road in the normal mode (zł) */
const HELP_FEE = 200;
const FRIEND_S = 6;
const FRIEND_ON_FOOT_M = 6;
const FRIEND_CAR_M = 9;

/** The tyre that would give way in a hard landing, one of the stretched ones; -1 = none is stretched */
export function pickStretchedWheel(car: SceneObject): number {
  const t = car.tuning;
  if (!t) return -1;
  const stock = getStockTire(car.kind);
  const tire = getTireSize(car.kind, t);
  const wheels = [0, 1, 2, 3].filter((i) => tireStretchAmount(car.kind, stock, tire, t, wheelIsFront(i)) >= STRETCHED);
  return wheels.length ? wheels[Math.floor(Math.random() * wheels.length)] : -1;
}

/** Its place in the order of the physics: FL, FR, RL, RR */
export const rimSlot = (wheel: number): number => (wheel < 0 ? -1 : (wheelIsFront(wheel) ? 0 : 2) + (wheelSide(wheel) > 0 ? 0 : 1));

export const tireOffWheel = (carId: string): number => peekCarDamage(carId)?.tireOff ?? -1;

/** At the hall there is everything to put a tyre on; on the road "Napraw" only does the body */
export const canRepairTire = (): boolean => isOnSite(localPlayerPose.x, localPlayerPose.z);
export function repairDrivenCar(carId: string): boolean {
  if (!payRepair(carId)) return false;
  repairCar(carId, !canRepairTire());
  return true;
}

/** How the body leans on the bare rim: added to the pose of the springs */
export function rimLean(carId: string): { heave: number; pitch: number; roll: number } {
  const i = tireOffWheel(carId);
  if (i < 0) return LEVEL;
  LEAN.pitch = wheelIsFront(i) ? 0.014 : -0.014;
  LEAN.roll = -wheelSide(i) * 0.03;
  return LEAN;
}
const LEVEL = { heave: 0, pitch: 0, roll: 0 };
const LEAN = { heave: -0.02, pitch: 0, roll: 0 };

export interface TireOffView {
  stranded: boolean;
  /** Standing: help can be called */
  stopped: boolean;
  /** Close enough to the hall for a repair */
  atHall: boolean;
  /** Seconds until the tow truck comes, 0 = not called */
  tow: number;
  /** How far a friend is with the tyre, 0..1 */
  friend: number;
}
const NONE: TireOffView = { stranded: false, stopped: false, atHall: false, tow: 0, friend: 0 };

let view = NONE;
let carId = '';
let towLeft = 0;
let friend = 0;
/** The truck has the car: only the ground at the hall is still loading */
let loaded = false;
let wasHeld = false;
const listeners = new Set<() => void>();

export const getTireOffView = (): TireOffView => view;
export function subscribeTireOff(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
/** Fast travel must not do the tow truck's job */
export const isStranded = (): boolean => view.stranded && !loaded;

function show(next: TireOffView): void {
  if (next.stranded === view.stranded && next.stopped === view.stopped && next.atHall === view.atHall && next.tow === view.tow && next.friend === view.friend) return;
  view = next;
  listeners.forEach((fn) => fn());
}

export function resetTireOff(): void {
  carId = '';
  towLeft = friend = 0;
  loaded = wasHeld = false;
  show(NONE);
}

/** Another player standing by the car, or pulled up next to it. A passenger of ours is in the same trouble */
function friendNear(own: string, x: number, z: number, cars: ReadonlyMap<string, RemoteCarLiveState> | undefined): boolean {
  const now = performance.now();
  for (const p of remotePlayerPosesRef.current.values()) {
    if (p.mode === 'walk' && now - p.lastUpdateMs < POSE_STALE_MS && Math.hypot(p.x - x, p.z - z) < FRIEND_ON_FOOT_M) return true;
  }
  if (cars) for (const [id, c] of cars) {
    if (id !== own && Math.hypot(c.vx, c.vz) < 1 && Math.hypot(c.interpX - x, c.interpZ - z) < FRIEND_CAR_M) return true;
  }
  return false;
}

/** Once per frame for the car driven here. `held`: the key that calls the tow truck */
export function stepTireOff(
  id: string, ds: DriftCarState, held: boolean, cars: ReadonlyMap<string, RemoteCarLiveState> | undefined, dt: number
): void {
  if (tireOffWheel(id) < 0) {
    if (view.stranded) resetTireOff();
    return;
  }
  if (id !== carId) {
    resetTireOff();
    carId = id;
  }
  const pressed = held && !wasHeld;
  wasHeld = held;
  // The truck could not leave the car at the hall: back to waiting
  if (loaded && !getTeleport()) loaded = false;
  const stopped = Math.hypot(ds.vx, ds.vz) < 0.6;
  friend = !loaded && stopped && friendNear(id, ds.x, ds.z, cars) ? friend + dt / FRIEND_S : 0;
  if (friend >= 1) {
    fixTire(id);
    resetTireOff();
    showCityNotice('Ziomek nabił oponę. Można jechać!');
    return;
  }
  const atHall = isOnSite(ds.x, ds.z);
  // Driven off: the truck would not find us
  if (!stopped || atHall) towLeft = 0;
  if (pressed && stopped && !atHall && towLeft <= 0 && !loaded) towLeft = TOW_S;
  else if (towLeft > 0) {
    towLeft -= dt;
    if (towLeft <= 0 && (isRoundOn() || isNormalMode())) {
      // No free ride home in the rent round and in the normal mode
      if (isNormalMode()) payFine(HELP_FEE, 'Pomoc drogowa');
      fixTire(id);
      resetTireOff();
      showCityNotice('Pomoc drogowa nabiła oponę na miejscu');
      return;
    }
    if (towLeft <= 0) {
      towLeft = 0;
      loaded = true;
      requestTeleport({
        x: HALL_YARD.x, z: HALL_YARD.z, home: true,
        onArrive: () => { fixTire(id); showCityNotice('Laweta odstawiła auto pod halę, opona nabita'); },
        onFail: () => showCityNotice('Laweta nie dojechała, zadzwoń jeszcze raz'),
      }, 'Laweta zabiera auto do hali');
    }
  }
  show({ stranded: true, stopped, atHall, tow: Math.ceil(towLeft), friend: Math.round(friend * 20) / 20 });
}
const HALL_YARD = { x: -9.5, z: 42 };

if (import.meta.env.DEV) {
  (window as unknown as Record<string, unknown>).__tireOff = { popTire, fixTire, view: getTireOffView };
}
