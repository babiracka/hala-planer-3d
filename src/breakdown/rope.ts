import { useSyncExternalStore } from 'react';
import { showCityNotice } from '../city/cityNotice';
import { isTankEmpty } from '../fuel/fuelState';
import { isCarStuck, pullOut } from '../qte/carRescue';
import type { DriftCarState } from '../utils/driftPhysics';
import { isBrokenDown } from './breakdown';

/**
 * A tow rope between two players' cars. The car on the rope belongs to its own driver's game, who also decides about
 * the rope and tells the room every second; the one who pulls asks for it. Each game works out the pull on its own
 * car from where it sees the other one, so nothing but the rope itself is sent.
 */
const LENGTH = 4.5;
const SNAPS_AT = LENGTH + 9;
/** Between the hooks when it is put on (m) */
const REACH = 9;
const STILL = 1.5;
const TELL_MS = 1000;
const SILENT_MS = 4000;
/** How fast the ends are brought to one speed (1/s), and the spring (1/s²) */
const PULLED = 7;
const PULLER = 5;
const SPRING = 5;
/** The other car is seen this much too late (s), about */
const LATE_S = 0.12;
/** Once both roll, the one who pulls feels no more than this (m/s²): what is seen late would brake them for good */
const DRAG = 1.1;
const ROLLS = 1;
/** A taut rope gets a car out of a ditch in this time (s) */
const OUT_S = 1.8;

export interface Hook { x: number; z: number; vx: number; vz: number; rotY: number; length: number }
/** Another player's car as it is seen here, or null when it is gone */
export type FindCar = (carId: string) => Hook | null;

/** What a driver tells: in need of a rope, or on one */
interface Told { carId: string; by: string | null; byCar: string; at: number }
const told = new Map<string, Told>();
let own: { carId: string; by: string; byCar: string } | null = null;
let carId: string | null = null;
let speed = 0;
let needy = false;
let toldAt = 0;
let pullFor = 0;
let drivenAt = -Infinity;
/** The player whose car could be taken on the rope now */
let near: string | null = null;

let myId: string | null = null;
let send: ((data: unknown) => void) | null = null;
export function setRopeLink(peerId: string | null, sender: ((data: unknown) => void) | null): void {
  myId = peerId;
  send = sender;
  if (!sender) { told.clear(); own = null; near = null; publish(); }
}

export type RopeView = { role: 'none' } | { role: 'offer' | 'pulling'; peerId: string } | { role: 'pulled'; peerId: string } | { role: 'waiting' };
let view: RopeView = { role: 'none' };
const listeners = new Set<() => void>();
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const useRope = (): RopeView => useSyncExternalStore(subscribe, () => view);
const pulledByMe = (): [string, Told] | undefined => [...told].find(([, t]) => t.by !== null && t.by === myId);
function publish(): void {
  const pulled = pulledByMe();
  const next: RopeView = own ? { role: 'pulled', peerId: own.by }
    : pulled ? { role: 'pulling', peerId: pulled[0] }
      : near ? { role: 'offer', peerId: near }
        : needy && send ? { role: 'waiting' } : { role: 'none' };
  if (JSON.stringify(next) === JSON.stringify(view)) return;
  view = next;
  listeners.forEach((fn) => fn());
}

/** Both cars of every rope in sight, the pulling one first */
export function ropes(): Array<[string, string]> {
  const all: Array<[string, string]> = own ? [[own.byCar, own.carId]] : [];
  // Old news is only cleared while driving, so skip it here: whoever left the room took their rope with them
  const now = performance.now();
  told.forEach((t) => { if (t.by && now - t.at <= SILENT_MS) all.push([t.byCar, t.carId]); });
  return all;
}

function tell(): void {
  toldAt = performance.now();
  if (carId) send?.({ op: 'rope', car: carId, by: own?.by ?? null, byCar: own?.byCar ?? '' });
}
function drop(text: string): void {
  if (!own) return;
  own = null;
  tell();
  showCityNotice(text);
  publish();
}

export function hookUp(): void {
  if (near && carId) send?.({ op: 'hook', to: near, car: carId });
}
export function unhook(): void {
  if (own) { drop('Linka odpięta'); return; }
  const pulled = pulledByMe();
  if (pulled) send?.({ op: 'unhook', to: pulled[0] });
}

const front = (h: Hook, end: 1 | -1): { x: number; z: number } =>
  ({ x: h.x + Math.sin(h.rotY) * (h.length / 2) * end, z: h.z + Math.cos(h.rotY) * (h.length / 2) * end });

/** `end`: which end of our car the rope is on */
function pull(ds: DriftCarState, me: Hook, other: Hook, end: 1 | -1, rate: number, dt: number): boolean {
  const [a, b] = [front(me, end), front(other, end === 1 ? -1 : 1)];
  b.x += other.vx * LATE_S;
  b.z += other.vz * LATE_S;
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  const dist = Math.hypot(dx, dz);
  if (dist <= LENGTH) return false;
  const [ux, uz] = [dx / dist, dz / dist];
  const apart = Math.max(0, (other.vx - ds.vx) * ux + (other.vz - ds.vz) * uz);
  const most = end === -1 && Math.hypot(other.vx, other.vz) > ROLLS ? DRAG * dt : 3;
  const dv = Math.min(most, apart * (1 - Math.exp(-rate * dt)) + (dist - LENGTH) * SPRING * dt);
  ds.vx += ux * dv;
  ds.vz += uz * dv;
  // The nose follows the rope a little; the rest is up to whoever steers
  if (end === 1) ds.yawRate += Math.sin(Math.atan2(ux, uz) - ds.rotY) * dv * 0.12;
  return true;
}

/** Once per frame for the car driven here, after its physics */
export function stepRope(id: string, ds: DriftCarState, length: number, find: FindCar, dt: number): void {
  const now = performance.now();
  drivenAt = now;
  if (carId !== id) { if (own) drop('Linka odpięta'); carId = id; }
  speed = Math.hypot(ds.vx, ds.vz);
  const stuck = isCarStuck();
  const wasNeedy = needy;
  needy = stuck || isTankEmpty() || isBrokenDown();
  if (send && (needy !== wasNeedy || ((needy || own) && now - toldAt > TELL_MS))) tell();
  told.forEach((t, peer) => { if (now - t.at > SILENT_MS) told.delete(peer); });

  const me: Hook = { x: ds.x, z: ds.z, vx: ds.vx, vz: ds.vz, rotY: ds.rotY, length };
  near = null;
  if (own) {
    const other = find(own.byCar);
    if (!other) drop('Kierowca z linką odjechał');
    else {
      const [a, b] = [front(me, 1), front(other, -1)];
      if (Math.hypot(b.x - a.x, b.z - a.z) > SNAPS_AT) drop('Linka pękła!');
      else {
        const taut = pull(ds, me, other, 1, PULLED, dt);
        pullFor = stuck && taut ? pullFor + dt : 0;
        if (pullFor > OUT_S) { pullFor = 0; pullOut(); }
      }
    }
  } else {
    const pulled = pulledByMe();
    if (pulled) {
      const other = find(pulled[1].carId);
      if (other) pull(ds, me, other, -1, PULLER, dt);
    } else if (!needy && speed < STILL) {
      let best = REACH;
      told.forEach((t, peer) => {
        const other = t.by ? null : find(t.carId);
        if (!other) return;
        const [a, b] = [front(me, -1), front(other, 1)];
        const d = Math.hypot(b.x - a.x, b.z - a.z);
        if (d < best) { best = d; near = peer; }
      });
    }
  }
  publish();
}
/** Nobody at the wheel here any more */
export function releaseRope(): void {
  if (!carId) return;
  if (own) drop('Linka odpięta');
  unhook();
  needy = false;
  if (send) tell();
  carId = near = null;
  publish();
}

const text = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 80;
/** From another player: untrusted */
export function onRopeMessage(peerId: string, raw: unknown): void {
  if (!raw || typeof raw !== 'object') return;
  const m = raw as Record<string, unknown>;
  if (m.op === 'rope') {
    if (!text(m.car)) return;
    const by = text(m.by) && text(m.byCar) ? m.by : null;
    const before = told.get(peerId);
    told.set(peerId, { carId: m.car, by, byCar: by ? (m.byCar as string) : '', at: performance.now() });
    if (by && by === myId && before?.by !== myId) showCityNotice('Linka zapięta. Ruszaj powoli');
    if (!by && before?.by === myId) showCityNotice('Linka odpięta');
    publish();
  } else if (m.to !== myId) return;
  else if (m.op === 'hook') {
    if (own || !carId || !needy || !text(m.car) || m.car === carId || performance.now() - drivenAt > 1000) return;
    own = { carId, by: peerId, byCar: m.car };
    pullFor = 0;
    tell();
    showCityNotice('Jesteś na lince. Kieruj i hamuj, resztę robi ziomek');
    publish();
  } else if (m.op === 'unhook' && own?.by === peerId) drop('Linka odpięta');
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  (window as unknown as { __rope?: unknown }).__rope = { view: () => view, state: () => ({ own, told, near, needy }), onRopeMessage, setRopeLink };
}
