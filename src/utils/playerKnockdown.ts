import type * as THREE from 'three';
import type { SceneObject } from '../types';
import { findStandSpot, isInsideAnyCar, type CarContact } from './carHitDetection';
import { playKnockdownSound } from './knockdownAudio';
import {
  bakeFlight,
  BODY_CENTER,
  createFlightPose,
  launchSpeeds,
  LIE_S,
  sampleFlight,
  type BakedFlight,
  type FlightPose,
  type KnockdownParams,
} from './knockdownSim';
import type { RemoteCarLiveState } from './multiplayer';

/**
 * Players on foot who were hit by a car (`player_knockdown` packets).
 *
 * The victim's own client decides: it is the only one that knows exactly where the victim stands.
 * It bakes the flight, tells the room (seed + launch parameters) and everybody plays the same
 * flight. While it lasts the victim's `player_pose` packets carry the body's position, so a lost
 * event or a late joiner still sees the player in the right place.
 */

/** What goes over the wire (`type` and `peerId` are added by the manager) */
export interface KnockdownEvent extends KnockdownParams {
  /** The car that hit: its driver feels a small bump */
  carId: string;
}

export interface ActiveKnockdown {
  event: KnockdownEvent;
  flight: BakedFlight;
  startMs: number;
}

export const STAND_RADIUS = 0.35;
/** After getting up (s) */
const IMMUNITY_S = 1.5;
/** After stepping out of a car or entering the walkthrough (s) */
const ENTER_GRACE_S = 1;

const remote = new Map<string, ActiveKnockdown>();
let local: (ActiveKnockdown & { standX: number; standZ: number; standReady: boolean }) | null = null;
let immuneUntilMs = 0;
let sender: ((e: KnockdownEvent) => void) | null = null;
const bump = { carId: '', atMs: -1e9 };

// --- hits -----------------------------------------------------------------------------------

export function createKnockdownEvent(
  contact: CarContact, x: number, z: number, yaw: number, gate: boolean
): KnockdownEvent {
  const { horizontal, up } = launchSpeeds(contact.carSpeed);
  return {
    seed: (Math.random() * 0xffffffff) >>> 0,
    x,
    z,
    vx: contact.dx * horizontal,
    vy: up,
    vz: contact.dz * horizontal,
    yaw,
    gate,
    carId: contact.carId,
  };
}

function noteHit(event: KnockdownEvent, flight: BakedFlight): void {
  bump.carId = event.carId;
  bump.atMs = performance.now();
  playKnockdownSound(event.x, event.z, Math.hypot(event.vx, event.vz), flight.landT);
}

/** Bake for a figure simulated on this client only (Pan Janek) */
export function startNpcKnockdown(event: KnockdownEvent): ActiveKnockdown {
  const flight = bakeFlight(event);
  noteHit(event, flight);
  return { event, flight, startMs: performance.now() };
}

/** Shorter or sideways variants of a flight that would otherwise end inside a car */
const VARIANTS: ReadonlyArray<[scale: number, turn: number]> = [
  [1, 0], [0.8, 0.25], [0.8, -0.25], [1, 0.5], [1, -0.5], [0.6, 0], [0.7, 0.9], [0.7, -0.9],
  [0.35, 0], [0.35, 1.5], [0.35, -1.5], [0.15, 0],
];

export function startLocalKnockdown(
  base: KnockdownEvent, objects: SceneObject[], remoteCars: Map<string, RemoteCarLiveState> | undefined
): void {
  let event = base;
  let flight = bakeFlight(base);
  for (let i = 1; i < VARIANTS.length; i++) {
    if (!isInsideAnyCar(flight.restX, flight.restZ, STAND_RADIUS, objects, remoteCars)) break;
    const [k, turn] = VARIANTS[i];
    const c = Math.cos(turn) * k;
    const s = Math.sin(turn) * k;
    event = { ...base, vx: base.vx * c + base.vz * s, vz: base.vz * c - base.vx * s };
    flight = bakeFlight(event);
  }
  local = {
    event, flight, startMs: performance.now(),
    standX: flight.restX, standZ: flight.restZ, standReady: false,
  };
  noteHit(event, flight);
  sender?.(event);
}

export function startRemoteKnockdown(peerId: string, event: KnockdownEvent): void {
  const flight = bakeFlight(event);
  remote.set(peerId, { event, flight, startMs: performance.now() });
  noteHit(event, flight);
}

// --- local player ---------------------------------------------------------------------------

export function isLocalKnockedDown(): boolean {
  return local !== null;
}

export function getLocalKnockdown(): ActiveKnockdown | null {
  return local;
}

export function isLocalImmune(): boolean {
  return local !== null || performance.now() < immuneUntilMs;
}

export function graceAfterEntering(): void {
  immuneUntilMs = Math.max(immuneUntilMs, performance.now() + ENTER_GRACE_S * 1000);
}

/** Got into a car / left the walkthrough in mid-flight: just drop it */
export function cancelLocalKnockdown(): void {
  local = null;
}

export function finishLocalKnockdown(): void {
  local = null;
  immuneUntilMs = performance.now() + IMMUNITY_S * 1000;
}

export function knockdownTime(k: ActiveKnockdown): number {
  return (performance.now() - k.startMs) / 1000;
}

/**
 * Once the body lies still: pick the free spot to get up on, as late as possible because cars
 * keep moving. Everyone else learns it from our `player_pose`.
 */
export function prepareStandSpot(
  objects: SceneObject[], remoteCars: Map<string, RemoteCarLiveState> | undefined
): void {
  if (!local || local.standReady || knockdownTime(local) < local.flight.settleT + LIE_S * 0.8) return;
  findStandSpot(local.flight.restX, local.flight.restZ, STAND_RADIUS, local.event.gate, objects, remoteCars, spot);
  local.standX = spot[0];
  local.standZ = spot[1];
  local.standReady = true;
}
const spot: [number, number] = [0, 0];

/** Our body right now; false when nothing is going on */
export function sampleLocalKnockdown(standYaw: number, out: FlightPose): boolean {
  if (!local) return false;
  sampleFlight(local.flight, knockdownTime(local), local.standX, local.standZ, standYaw, out);
  return true;
}

export function getLocalStandSpot(out: [number, number]): void {
  if (!local) return;
  out[0] = local.standX;
  out[1] = local.standZ;
}

// --- other players --------------------------------------------------------------------------

export function dropRemoteKnockdown(peerId: string): void {
  remote.delete(peerId);
}

export function clearRemoteKnockdowns(): void {
  remote.clear();
}

export function isRemoteKnockedDown(peerId: string): boolean {
  return remote.has(peerId);
}

/** Another player's body right now; false when they are not flying (or have just finished) */
export function sampleRemoteKnockdown(
  peerId: string, standX: number, standZ: number, standYaw: number, out: FlightPose
): boolean {
  const k = remote.get(peerId);
  if (!k) return false;
  const t = knockdownTime(k);
  if (t >= k.flight.duration) {
    remote.delete(peerId);
    return false;
  }
  sampleFlight(k.flight, t, standX, standZ, standYaw, out);
  return true;
}

// --- wire -----------------------------------------------------------------------------------

export function setKnockdownSender(fn: ((e: KnockdownEvent) => void) | null): void {
  sender = fn;
}

/** Validate an untrusted packet (null = drop it) */
export function sanitizeKnockdown(raw: unknown): KnockdownEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  for (const key of ['seed', 'x', 'z', 'vx', 'vy', 'vz', 'yaw']) {
    if (typeof m[key] !== 'number' || !Number.isFinite(m[key])) return null;
  }
  const e = m as unknown as KnockdownEvent;
  const speed = Math.hypot(e.vx, e.vz);
  if (speed > 20 || Math.abs(e.vy) > 20) return null;
  return {
    seed: e.seed >>> 0, x: e.x, z: e.z, vx: e.vx, vy: e.vy, vz: e.vz, yaw: e.yaw,
    gate: Boolean(m.gate), carId: typeof m.carId === 'string' ? m.carId : '',
  };
}

// --- driver ---------------------------------------------------------------------------------

/** Speed lost by the car that hit somebody */
const BUMP_SPEED_KEEP = 0.78;

/** Driving loop, after the physics step: the car we drive has just hit somebody */
export function applyHitBump(ds: { carId: string | null; vx: number; vz: number; heaveVel: number; pitchVel: number }): void {
  if (!ds.carId || bump.carId !== ds.carId) return;
  if (performance.now() - bump.atMs < 400) {
    ds.vx *= BUMP_SPEED_KEEP;
    ds.vz *= BUMP_SPEED_KEEP;
    ds.heaveVel += 0.35;
    ds.pitchVel += 0.25;
  }
  bump.carId = '';
}

// --- avatar ---------------------------------------------------------------------------------

interface FlyingRig {
  root: THREE.Object3D;
  body: THREE.Object3D;
  legL: THREE.Object3D;
  legR: THREE.Object3D;
  armL: THREE.Object3D;
  armR: THREE.Object3D;
  head: THREE.Object3D;
}

/** Root stays upright (it carries the nick badge); `body` tumbles about its own centre */
export function applyTumble(root: THREE.Object3D, body: THREE.Object3D, p: FlightPose): void {
  root.position.set(p.x, p.y - BODY_CENTER, p.z);
  root.rotation.y = p.yaw;
  body.position.set(
    0,
    BODY_CENTER - BODY_CENTER * Math.cos(p.tumble),
    -BODY_CENTER * Math.sin(p.tumble)
  );
  body.rotation.set(p.tumble, 0, 0);
}

export function applyFlightPose(rig: FlyingRig, p: FlightPose): void {
  applyTumble(rig.root, rig.body, p);
  rig.armL.rotation.set(p.armLx, 0, -p.armLz);
  rig.armR.rotation.set(p.armRx, 0, p.armRz);
  rig.legL.rotation.set(p.legLx, 0, -p.legSplay);
  rig.legR.rotation.set(p.legRx, 0, p.legSplay);
  rig.head.rotation.set(p.headX, 0, 0);
}

/** Undo what the walking animation doesn't write itself */
export function resetFlightPose(rig: FlyingRig): void {
  rig.body.position.set(0, 0, 0);
  rig.body.rotation.set(0, 0, 0);
  rig.legL.rotation.set(0, 0, 0);
  rig.legR.rotation.set(0, 0, 0);
}

export { createFlightPose };
export type { FlightPose };
