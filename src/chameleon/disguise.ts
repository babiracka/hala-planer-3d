import { cityHeightAt } from '../city/cityWorld';
import { HALL_ELEVATION } from '../utils/geometry';
import type { SampleTiming } from '../utils/netCodec';
import { Playback } from '../utils/netPlayback';
import { FLEET } from '../traffic/trafficFleet';
import { LOOKALIKES } from './rules';

/**
 * The chameleon's car as everybody else sees it: one more car of the traffic. Its packets end here instead of among
 * the players' cars, so whatever hangs on those (name, bubble, figure at the wheel, engine, lamps, skid marks, sway,
 * paint) has nothing to hang on. Leaf module: the traffic, the maps and the voice chat ask it.
 */
export interface Disguise {
  peerId: string;
  /** Model and paint, as the traffic numbers them */
  model: number;
  color: number;
  /** We are the chameleon ourselves */
  mine: boolean;
  /** The round is over: its hazard lights give it away */
  found: boolean;
}

/** Begins like the cars of the traffic: collisions treat it as one */
export const DISGUISED_ID = 'traffic:kameleon';
let disguise: Disguise | null = null;
let playback = new Playback();
let seen = false;

export interface DisguisedCar {
  id: string; model: number; color: number; width: number; length: number;
  x: number; z: number; y: number; yaw: number; pitch: number; vx: number; vz: number;
  braking: boolean; hazard: boolean; scale: number; dist: number;
  /** A tram runs through it, see `TrafficCar` */
  ghost: boolean;
}
const car: DisguisedCar = {
  id: DISGUISED_ID, model: 0, color: 0, width: 1.8, length: 4.6, x: 0, z: 0, y: NaN, yaw: 0, pitch: 0, vx: 0, vz: 0,
  braking: false, hazard: false, scale: 1, dist: Infinity, ghost: false,
};
let speed = 0;
let brakedAt = -Infinity;

export function setDisguise(next: Disguise | null): void {
  if (next?.peerId !== disguise?.peerId || next?.model !== disguise?.model) {
    playback = new Playback();
    seen = false;
    car.y = NaN;
    car.dist = Infinity;
  }
  disguise = next;
  if (next) Object.assign(car, { model: next.model, color: next.color, width: FLEET[next.model].width, length: FLEET[next.model].length, hazard: next.found });
}
export const getDisguise = (): Disguise | null => disguise;

/** Voices: neither may the chameleon be heard from where it is, nor may its own links break with the distance */
export const isVoiceHidden = (peerId: string): boolean => disguise !== null && !disguise.found && (disguise.mine || disguise.peerId === peerId);
export const isMarkerHidden = (peerId: string): boolean => disguise !== null && !disguise.mine && disguise.peerId === peerId;

/** 0-1, the same for everybody -> the chameleon's model for a part of the traffic, so that it is a common one */
export const lookalike = (r: number): number | null => (disguise && r < LOOKALIKES ? disguise.model : null);

/** `y`: as on the wire, above the yard of the hall */
export function noteDisguised(peerId: string, m: { x: number; z: number; y?: number; rotY: number; vx: number; vz: number }, timing: SampleTiming): void {
  if (disguise?.peerId !== peerId || disguise.mine) return;
  playback.push({ x: m.x, y: m.y === undefined ? NaN : m.y + HALL_ELEVATION, z: m.z, rotY: m.rotY, aux: 0, vx: m.vx, vz: m.vz }, timing, performance.now(), true);
  seen = true;
}

/** Once per frame, before the traffic moves. Null = none around */
export function stepDisguised(viewX: number, viewZ: number, reach: number, delta: number): DisguisedCar | null {
  if (!disguise || disguise.mine || !seen) return null;
  const now = performance.now();
  playback.step(now, delta);
  const at = playback.out;
  Object.assign(car, { x: at.x, z: at.z, yaw: at.rotY, vx: at.vx, vz: at.vz });
  car.dist = Math.hypot(at.x - viewX, at.z - viewZ);
  if (car.dist > reach) { car.y = NaN; return null; }

  // The lamps go on as those of the traffic do: slowing down or standing
  const v = Math.hypot(at.vx, at.vz);
  if (delta > 0 && (speed - v) / delta > 0.7) brakedAt = now;
  speed += (v - speed) * Math.min(1, delta * 8);
  car.braking = v < 0.4 || now - brakedAt < 250;

  // On its wheels like the others (`placeInLane`), without springs
  const h = car.length * 0.28;
  const [s, c] = [Math.sin(car.yaw) * h, Math.cos(car.yaw) * h];
  const near = Number.isFinite(car.y) ? car.y : Number.isFinite(at.y) ? at.y : undefined;
  const [front, rear] = [cityHeightAt(car.x + s, car.z + c, near), cityHeightAt(car.x - s, car.z - c, near)];
  const k = Number.isFinite(car.y) ? Math.min(1, delta * 12) : 1;
  car.y = k === 1 ? (front + rear) / 2 : car.y + ((front + rear) / 2 - car.y) * k;
  car.pitch += (-Math.atan2(front - rear, 2 * h) - car.pitch) * k;
  return car;
}
/** As last placed by `stepDisguised`, if it is anywhere near */
export const disguisedCar = (): DisguisedCar | null => (disguise && !disguise.mine && Number.isFinite(car.y) ? car : null);
