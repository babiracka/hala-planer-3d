import { cityHeightAt, isCityWater, isClosedCity } from '../city/cityWorld';
import { flight } from '../city/level';
import { JUMP_STAR, starPrize } from '../economy/rewards';
import { earn, isEconomyOn } from '../economy/wallet';
import { leagueResult } from '../league/league';
import { isPoliceRacing } from '../police/police';
import { getZoneView } from '../speedzone/zoneStore';
import { isInTandem } from '../tandem/tandemStore';
import { HALL_ELEVATION } from '../utils/geometry';
import { wheelsY } from '../utils/suspensionPhysics';
import { jumpAt, type StuntJump } from './jumps';
import { getStuntView, jumpRecords, setStuntView, starsOf } from './stuntStore';
import { isRealRun } from '../utils/realDriveSettings';

/** One flight off a stunt ramp: from the edge to where the wheels touch down, with the slow motion and the view from the side */

/** Slower than this over the edge is falling off, not jumping (m/s) */
const MIN_SPEED = 8;
/** From this speed the time slows down and the camera swings out (m/s) */
const SHOW_SPEED = 14;
const SLOW = 0.5;
/** The camera's turn round the car (rad) and how much further back it goes */
const SWING = 1.15;
const PULL = 0.75;
const RESULT_TIME = 9;

/** What of the driven car is read (utils/driftPhysics.ts) */
type Car = Parameters<typeof wheelsY>[0] & { x: number; z: number; vx: number; vz: number; airborne: boolean };

let run: { jump: StuntJump; kmh: number; since: number; top: number; show: boolean; side: number } | null = null;
let ramp: StuntJump | null = null;
let resultUntil = 0;
/** 0..1: how far into the slow motion and the side view we are */
let show = 0;
/** Which way the camera turns, and how much of the whole turn (-1..1) */
let side = 1;
let clock = 0;
let landed = false;

const alongOf = (j: StuntJump, x: number, z: number): number => (x - j.x) * Math.sin(j.yaw) + (z - j.z) * Math.cos(j.yaw);

/** The side with more room for the camera beside the first part of the flight; between houses it turns only a little */
function openSide(j: StuntJump): number {
  const [s, c] = [Math.sin(j.yaw), Math.cos(j.yaw)];
  const closed = (e: number): number => [6, 14, 22, 30, 38, 46].filter((k) => isClosedCity(j.x + s * k + c * 9 * e, j.z + c * k - s * 9 * e)).length;
  const [left, right] = [closed(-1), closed(1)];
  // A positive turn takes the camera to the left
  return (left <= right ? 1 : -1) * (Math.min(left, right) ? 0.3 : 1);
}

/** Before the frame's own time is used: slower while a jump is on show. A shared clock (a race, a measured stretch) never waits */
export const stuntTime = (): number => 1 - (1 - SLOW) * show;
/** Added to the player's own turning of the view from behind, and to its distance */
export const stuntYaw = (): number => side * SWING * show;
export const stuntPull = (): number => 1 + PULL * show * Math.abs(side);
/** The wheels have just touched down after a jump off a ramp: made for it, so the car suffers less */
export const isStuntLanding = (): boolean => landed;

function end(jump: StuntJump, car: Car, name: string): void {
  const r = run!;
  run = null;
  landed = true;
  const metres = Math.round(Math.hypot(car.x - jump.x, car.z - jump.z) * 10) / 10;
  const why = isCityWater(car.x, car.z) ? 'Prosto do wody' : metres < jump.stars[0] ? 'Za krótko' : null;
  const before = jumpRecords.ownBest(jump.id);
  const stars = why ? 0 : starsOf(jump, metres);
  let prize = 0;
  if (!why && !isRealRun()) {
    leagueResult(`jump:${jump.id}`, metres);
    jumpRecords.add(jump.id, { name: 'Ty', kmh: metres, car: name, me: true });
    if (isEconomyOn()) prize = starPrize(JUMP_STAR, starsOf(jump, before), stars);
    if (prize) earn(prize, `Skok: ${jump.name}`);
  }
  resultUntil = clock + RESULT_TIME;
  setStuntView({ flight: null, result: { jump: jump.id, why, metres, kmh: r.kmh, seconds: clock - r.since, stars, before, prize } });
}

/** Every frame at the wheel, after the suspension. `dt` is the time of the physics, slowed down with it */
export function stepStunts(car: Car, name: string, dt: number): void {
  clock += dt;
  landed = false;
  const y = wheelsY(car) + HALL_ELEVATION;
  const on = jumpAt(car.x, car.z, y);
  // Walls and decks below a flying car are measured from its own height (city/level.ts)
  flight.x = car.x;
  flight.z = car.z;
  flight.y = car.airHeight > 0.5 || on ? y : NaN;

  if (on) ramp = on;
  else if (ramp) {
    const j = ramp;
    ramp = null;
    const speed = Math.hypot(car.vx, car.vz);
    const along = alongOf(j, car.x, car.z);
    // Over the edge, not off a side or back down
    if (!run && along > 0 && along < 6 && speed > MIN_SPEED && car.airborne) {
      const shared = isPoliceRacing() || isInTandem() || getZoneView().run !== null;
      run = { jump: j, kmh: Math.round(speed * 3.6), since: clock, top: 0, show: speed > SHOW_SPEED && !shared, side: openSide(j) };
      side = run.side;
      resultUntil = 0;
    }
  }

  if (run) {
    if (!car.airborne) end(run.jump, car, name);
    else {
      const metres = Math.floor(Math.hypot(car.x - run.jump.x, car.z - run.jump.z));
      run.top = Math.max(run.top, Math.round(y - cityHeightAt(car.x, car.z, NaN)));
      const shown = getStuntView().flight;
      if (!shown || shown.metres !== metres || shown.height !== run.top) setStuntView({ flight: { jump: run.jump.id, metres, height: run.top }, result: null });
    }
  }
  if (resultUntil && clock > resultUntil) { resultUntil = 0; setStuntView({ flight: null, result: null }); }
  const target = run?.show ? 1 : 0;
  show += (target - show) * (1 - Math.exp(-(target ? 5 : 3) * dt));
  if (!target && show < 0.002) show = 0;
}

/** Nobody at the wheel to see it any more */
export function hideStuntResult(): void {
  resultUntil = 0;
  if (getStuntView().result) setStuntView({ flight: null, result: null });
}

/** Out of the car, fished out of the water, somewhere else on the map */
export function stopStunts(): void {
  flight.y = NaN;
  ramp = run = null;
  landed = false;
  show = 0;
  if (getStuntView().flight) setStuntView({ flight: null, result: null });
}
