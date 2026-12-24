import { useSyncExternalStore } from 'react';
import { hitsCityWall } from '../city/cityWorld';
import { CATALOG, type SceneObject } from '../types';
import { createAudioBus, getAudioContext } from '../utils/audioContext';
import { carAudioBusGain, getCarAudioSettings } from '../utils/carAudioSettings';
import { boxContact } from '../utils/carContact';
import { getCarSeats, type SeatSpec } from '../utils/carSeats';
import { acquireUiModal } from '../utils/uiModal';
import { isBlocked } from '../utils/walkCollision';
import { units } from './units';

/**
 * Being arrested: a short scene (ArrestScene.tsx) and the BUSTED screen (ArrestHud.tsx). Starts and ends with the hold
 * in police.ts, and only we see it: for everybody else in the room the car just stands there.
 */

/** Seconds into the scene */
export const T = { door: 1.5, grab: 1.9, out: 2.9, slam: 3.6, cuff: 5, up: 5.9, busted: 6.7, end: 12 } as const;

/** Where it is played: at the side of the car, or around somebody on foot */
export interface Stage {
  carId: string | null;
  car: SceneObject | null;
  /** Middle of the car on the ground, its heading, and which side everybody gets to: 1 = left */
  x: number; y: number; z: number; yaw: number; side: 1 | -1;
  /** From the middle to the car's side (m), 0 on foot */
  edge: number;
  seat: SeatSpec | null;
}

let stage: Stage | null = null;
let startedAt = 0;
let releaseKeys: (() => void) | null = null;
let heard = 0;

export type ArrestPhase = 'off' | 'scene' | 'busted';
let phase: ArrestPhase = 'off';
const listeners = new Set<() => void>();
function setPhase(next: ArrestPhase): void {
  if (next === phase) return;
  phase = next;
  listeners.forEach((fn) => fn());
}
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const useArrestPhase = (): ArrestPhase => useSyncExternalStore(subscribe, () => phase);

export const getStage = (): Stage | null => stage;
export const isArrested = (): boolean => stage !== null;
export const arrestTime = (): number => (performance.now() - startedAt) / 1000;
/** From here on the driver is a figure of the scene, no longer the one at the wheel */
export const isDriverOut = (): boolean => stage !== null && arrestTime() >= T.grab;
export const isArrestOver = (): boolean => !stage || arrestTime() > T.end;

/** A place next to the stage: `out` metres from the car's side, `along` it to the front */
export function stagePoint(s: Stage, out: number, along: number): [number, number] {
  const [sin, cos] = [Math.sin(s.yaw), Math.cos(s.yaw)];
  const l = s.side * (s.edge + out);
  return [s.x + cos * l + sin * along, s.z - sin * l + cos * along];
}

/** Is a wall, a car or a police car within `room` metres? */
export function isCrowded(x: number, z: number, room: number): boolean {
  if (isBlocked(x, z, room) || hitsCityWall(x, z, 0, room * 2, room * 2)) return true;
  let hit = false;
  units.forEach((u) => {
    hit ||= !!boxContact(u.x, u.z, Math.sin(u.yaw), Math.cos(u.yaw), u.width / 2, u.length / 2, x, z, 0, 1, room, room);
  });
  return hit;
}

/** On foot it may face any way: the one with the most room for the camera and the officers */
function pickHeading(s: Stage): void {
  const first = s.yaw;
  let [best, least] = [first, Infinity];
  for (let i = 0; i < 12 && least > 0; i++) {
    s.yaw = first + (i * Math.PI) / 6;
    let crowded = 0;
    for (const [out, along] of [[1, 0], [1.2, -1.6], [2, -2], [2, -3.6], [3, -2.5]]) {
      const [x, z] = stagePoint(s, out, along);
      if (isCrowded(x, z, 0.35)) crowded++;
    }
    if (crowded < least) [best, least] = [s.yaw, crowded];
  }
  s.yaw = best;
}

/** The driver's side if there is room next to it, else the other one */
function pickSide(s: Stage): void {
  const wanted = s.side;
  for (const side of [wanted, -wanted as 1 | -1]) {
    s.side = side;
    if ([-1.4, 0, 1.2].every((along) => { const [x, z] = stagePoint(s, 1.1, along); return !hitsCityWall(x, z, s.yaw, 1.4, 1.2); })) return;
  }
  s.side = wanted;
}

/** Police cars leaning on the doors move aside. Nobody sees it: the camera cuts to the scene in the same frame */
function clearRoom(s: Stage): void {
  const [x, z] = stagePoint(s, 1.3, -0.4);
  const [sin, cos] = [Math.sin(s.yaw), Math.cos(s.yaw)];
  units.forEach((u) => {
    if (Math.hypot(u.x - x, u.z - z) > 12) return;
    u.v = u.vx = u.vz = u.px = u.pz = 0;
    for (let i = 0; i < 3; i++) {
      const c = boxContact(u.x, u.z, Math.sin(u.yaw), Math.cos(u.yaw), u.width / 2, u.length / 2, x, z, sin, cos, 1.3, 2);
      if (!c) return;
      // Always away from the car: the short way out may lead through it
      const out = [cos * s.side, -sin * s.side];
      const away = c.nx * out[0] + c.nz * out[1] > -0.3 ? [c.nx, c.nz] : out;
      u.x += away[0] * (c.pen + 0.05);
      u.z += away[1] * (c.pen + 0.05);
    }
  });
}

export function startArrest(car: SceneObject | null, x: number, y: number, z: number, yaw: number): void {
  const seat = car ? getCarSeats(car.kind)[0] : null;
  stage = {
    carId: car?.id ?? null, car, x, y, z, yaw, seat,
    edge: car ? CATALOG[car.kind].width / 2 : 0,
    side: seat && seat.hip[0] < 0 ? -1 : 1,
  };
  if (car) pickSide(stage);
  else pickHeading(stage);
  clearRoom(stage);
  startedAt = performance.now();
  heard = 0;
  releaseKeys ??= acquireUiModal();
  setPhase('scene');
}

export function endArrest(): void {
  stage = null;
  releaseKeys?.();
  releaseKeys = null;
  setPhase('off');
}

/** First to the BUSTED screen, then out of it */
export function skipArrest(): void {
  if (!stage) return;
  startedAt = performance.now() - (phase === 'scene' ? T.busted : T.end) * 1000;
  heard = Math.max(heard, T.busted - 0.01);
}

// --- sounds ---------------------------------------------------------------------------------

function tone(type: OscillatorType, from: number, to: number, length: number, volume: number, delay = 0): void {
  const c = getAudioContext();
  const bus = createAudioBus(carAudioBusGain(getCarAudioSettings()));
  if (!c || !bus) return;
  const at = c.currentTime + delay;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, at);
  osc.frequency.exponentialRampToValueAtTime(to, at + length);
  g.gain.setValueAtTime(volume, at);
  g.gain.exponentialRampToValueAtTime(0.001, at + length);
  osc.connect(g).connect(bus);
  osc.onended = () => bus.disconnect();
  osc.start(at);
  osc.stop(at + length + 0.02);
}
/** The door of a cell slides open */
export function playJailDoor(): void {
  for (let i = 0; i < 9; i++) tone('square', 190 + (i % 2) * 40, 120, 0.05, 0.08, i * 0.08);
  tone('triangle', 420, 90, 0.35, 0.4, 0.75);
}
/** The ratchet of a handcuff */
const click = (): void => { for (let i = 0; i < 4; i++) tone('square', 2600 + i * 250, 1500, 0.03, 0.09, i * 0.045); };

const SOUNDS: ReadonlyArray<[at: number, onlyCar: boolean, play: () => void]> = [
  [T.door + 0.1, true, () => tone('triangle', 240, 70, 0.14, 0.4)],
  [T.slam, true, () => tone('sine', 120, 38, 0.28, 0.8)],
  [T.cuff, false, click],
  [T.cuff + 0.4, false, click],
  [T.busted, false, () => { tone('sine', 95, 28, 1.3, 0.9); tone('sawtooth', 73, 55, 0.9, 0.16); }],
];

/** Once per frame of the scene */
export function stepArrest(): void {
  if (!stage) return;
  const t = arrestTime();
  for (const [at, onlyCar, play] of SOUNDS) if (heard < at && t >= at && !(onlyCar && !stage.car)) play();
  heard = t;
  if (t >= T.busted) setPhase('busted');
}
