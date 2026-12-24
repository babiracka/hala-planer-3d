import { withLiveFuel } from '../fuel/fuelState';
import { CATALOG, type ObjectKind, type SceneObject, type TrailerState } from '../types';
import { getGroundY } from './geometry';
import { isOnSite } from '../city/bounds';
import { parkedLevel } from '../city/carLevel';
import { TRAILERS, type TrailerType } from './trailerTypes';

/**
 * Bogdan's car trailer ("laweta"): one per hall, hitched to any car with a tow hook or standing on
 * its own, with at most one car on it.
 *
 * What everybody agrees on (what it is hitched to, what it carries, where it was left) lives in
 * `SceneObject.trailer` of Bogdan's car. `rig` below is the live pose of this very frame: the driver of
 * the towing car simulates it, the others follow the angle he sends (see `RigPacket`).
 *
 * Trailer frame: origin on the ground between the axles, +Z towards the coupler.
 */

/** Cars with a tow hook: how far behind the car's centre the ball is (m). A new car = one line here */
export const TOW_HOOKS: Partial<Record<ObjectKind, number>> = {
  bmw_f11_laweta: -2.52,
  subaru_forester_mk2: -2.3,
  range_rover_p38: -2.33,
};

/** Largest articulation (rad): beyond it the drawbar would hit the car */
const MAX_HITCH_ANGLE = 1.05;

/** The deck takes cars up to this size (m) */
const MAX_LOAD_LENGTH = 4.8;
const MAX_LOAD_WIDTH = 1.9;

/** Ramps lie from the rear edge of the deck down to the ground */
export const RAMP_HINGE_Z = -2.6;
export const RAMP_FOOT_Z = -4.55;
/** Height of the surface wheels roll on, along the trailer (z, y): the ramps and the model's sloping deck */
const WHEEL_PROFILE: TrailerType['profile'] = [[RAMP_FOOT_Z, 0], ...TRAILERS[0].profile];
export const DECK_Y = 0.8;

/** A car counts as driving on when its centre is within this of the trailer's axis and roughly straight */
const LINE_HALF_WIDTH = 0.8;
const LINE_MAX_ANGLE = 0.44;
const LINE_FROM_Z = -8.4;
const LINE_TO_Z = 1.2;
/** Faster than this nobody is trying to load a car: it is a crash (m/s) */
const LINE_MAX_SPEED = 8;
/** Centre behind this: still on the ramps, not on the deck */
const ON_DECK_Z = -3;
/** Where a car that did not make it onto the deck is put: clear of the ramps */
const BEHIND_Z = -7.4;

const HITCH_REACH = 0.7;
const HITCH_HINT_REACH = 4;
const HITCH_MAX_ANGLE = 0.62;
export const STILL_SPEED = 0.35;

export function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export interface Pose2D {
  x: number;
  z: number;
  rotY: number;
}

// ---------------------------------------------------------------------------
// Shared state (layout)

export interface ResolvedTrailer {
  /** The object that stores the state (Bogdan's car) */
  ownerId: string;
  hitch: string | null;
  hitchKind: ObjectKind | null;
  load: string | null;
  flip: boolean;
  /** Relative to the towing car */
  angle: number;
  /** Where it stands; follows from the towing car when hitched */
  x: number;
  z: number;
  rotY: number;
  /** Index in TRAILERS */
  type: number;
  rev: number;
}

/** Trailer pose behind a car, from the articulation angle */
export function poseBehind(kind: ObjectKind, tow: Pose2D, angle: number, drawbar = trailerType().drawbar): Pose2D {
  const hook = TOW_HOOKS[kind] ?? -2.4;
  const rotY = wrapAngle(tow.rotY + angle);
  return {
    x: tow.x + Math.sin(tow.rotY) * hook - Math.sin(rotY) * drawbar,
    z: tow.z + Math.cos(tow.rotY) * hook - Math.cos(rotY) * drawbar,
    rotY,
  };
}

export function fitsTrailer(kind: ObjectKind): boolean {
  const s = CATALOG[kind];
  return s.category === 'car' && s.length <= MAX_LOAD_LENGTH && s.width <= MAX_LOAD_WIDTH;
}

let resolvedFor: SceneObject[] | null = null;
let resolved: ResolvedTrailer | null = null;

/** The trailer as the layout describes it; null without Bogdan. No state saved = behind him, empty */
export function resolveTrailer(objects: SceneObject[]): ResolvedTrailer | null {
  if (objects === resolvedFor) return resolved;
  resolvedFor = objects;
  const owner = objects.find((o) => o.kind === 'bmw_f11_laweta');
  if (!owner) return (resolved = null);
  const t = owner.trailer;
  const byId = (id: string | null) => (id ? objects.find((o) => o.id === id) : undefined);
  let tow = byId(t ? t.hitch : owner.id);
  if (tow && TOW_HOOKS[tow.kind] === undefined) tow = undefined;
  const load = byId(t?.load ?? null);
  const type = t?.type !== undefined && TRAILERS[t.type] ? t.type : 0;
  const loadOk = load && TRAILERS[type].cars && load.id !== tow?.id && fitsTrailer(load.kind);
  const angle = tow ? Math.max(-MAX_HITCH_ANGLE, Math.min(MAX_HITCH_ANGLE, t?.angle ?? 0)) : 0;
  const pose = tow
    ? poseBehind(tow.kind, { x: tow.x, z: tow.z, rotY: tow.rotationY }, angle, TRAILERS[type].drawbar)
    : { x: t!.x, z: t!.z, rotY: t!.rotY };
  return (resolved = {
    ownerId: owner.id,
    hitch: tow?.id ?? null,
    hitchKind: tow?.kind ?? null,
    load: loadOk ? load.id : null,
    flip: t?.flip ?? false,
    angle,
    ...pose,
    type,
    rev: t?.rev ?? 0,
  });
}

export type TrailerPatch = Partial<Pick<TrailerState, 'hitch' | 'load' | 'flip' | 'angle' | 'x' | 'z' | 'rotY' | 'type'>>;

/**
 * The only way to change the trailer: moves the given cars, applies the patch and puts the load where
 * the trailer now is, all in one layout change.
 */
export function withTrailer(
  objects: SceneObject[], patch: TrailerPatch, cars: ReadonlyArray<{ id: string } & Pose2D> = []
): SceneObject[] {
  const moved = cars.length === 0 ? objects : objects.map((o) => {
    const p = cars.find((c) => c.id === o.id);
    return p ? { ...o, x: p.x, z: p.z, y: parkedLevel(o.id, p.x, p.z), rotationY: p.rotY } : o;
  });
  const cur = resolveTrailer(moved);
  if (!cur) return moved;
  const state: TrailerState = {
    hitch: cur.hitch, load: cur.load, flip: cur.flip, angle: cur.angle,
    x: cur.x, z: cur.z, rotY: cur.rotY, type: cur.type, ...patch, rev: cur.rev + 1,
  };
  const next = moved.map((o) => (o.id === cur.ownerId ? { ...o, trailer: state } : o));
  // Read back: validates the ids and works out where a hitched trailer stands
  const r = resolveTrailer(next)!;
  Object.assign(state, { x: r.x, z: r.z, rotY: r.rotY, hitch: r.hitch, load: r.load });
  if (!r.load) return next;
  const rotationY = wrapAngle(r.rotY + (r.flip ? Math.PI : 0));
  return next.map((o) => (o.id === r.load ? { ...o, x: r.x, z: r.z, rotationY } : o));
}

/** Two versions of Bogdan's car met: whoever changed the trailer last wins, whatever else changed */
export function keepNewerTrailer(applied: SceneObject, known: SceneObject | undefined): SceneObject {
  if (!known?.trailer || known.trailer.rev <= (applied.trailer?.rev ?? 0)) return applied;
  return { ...applied, trailer: known.trailer };
}

/** A layout loaded in place of the current one: its trailer must win over the one the room knows */
export function supersedeTrailer(next: SceneObject[], prev: SceneObject[]): SceneObject[] {
  const before = resolveTrailer(prev);
  const now = resolveTrailer(next);
  if (!before || !now || now.rev > before.rev) return next;
  const { hitch, load, flip, angle, x, z, rotY, type } = now;
  return next.map((o) =>
    o.id === now.ownerId ? { ...o, trailer: { hitch, load, flip, angle, x, z, rotY, type, rev: before.rev + 1 } } : o
  );
}

/** After a restart nobody is outside the estate: a trailer left there on its own is back behind Bogdan */
export function bringTrailerHome(objects: SceneObject[]): SceneObject[] {
  const t = resolveTrailer(objects);
  if (!t || t.hitch || isOnSite(t.x, t.z)) return objects;
  return withTrailer(objects, { hitch: t.ownerId, angle: 0 });
}

// ---------------------------------------------------------------------------
// Live rig (this frame)

export const rig = {
  exists: false,
  ownerId: '',
  hitch: null as string | null,
  load: null as string | null,
  flip: false,
  /** Index in TRAILERS */
  type: 0,
  x: 0,
  z: 0,
  yaw: 0,
  y: 0,
  pitch: 0,
  /** Measured velocity of the origin (m/s) */
  vx: 0,
  vz: 0,
  /** Seconds without moving: the ramps are let down after a moment */
  stillFor: 0,
  /** 0 = ramps folded up, 1 = on the ground */
  ramps: 0,
  /** A car on the deck or the ramps that is not strapped down */
  guest: null as string | null,
  /** Furniture on it (moving/moving.ts): no room for a car */
  cargo: false,
};

/** What is standing there, or being towed */
export function trailerType(): TrailerType {
  return TRAILERS[rig.type];
}

export function isTrailerStill(): boolean {
  return rig.stillFor > 0.15;
}

let localX = 0;
let localZ = 0;
/** World point -> trailer frame, left in localX / localZ */
function toLocal(x: number, z: number): void {
  const c = Math.cos(rig.yaw);
  const s = Math.sin(rig.yaw);
  const dx = x - rig.x;
  const dz = z - rig.z;
  localX = dx * c - dz * s;
  localZ = dx * s + dz * c;
}

export function trailerPoint(lx: number, lz: number): { x: number; z: number } {
  const c = Math.cos(rig.yaw);
  const s = Math.sin(rig.yaw);
  return { x: rig.x + lx * c + lz * s, z: rig.z - lx * s + lz * c };
}

/** Angle between a car and the trailer's axis, whichever way round the car stands */
function lineAngle(rotY: number): number {
  const a = wrapAngle(rotY - rig.yaw);
  return Math.abs(a) > Math.PI / 2 ? wrapAngle(a + Math.PI) : a;
}

/** Is this car lined up behind the trailer or on it? Same answer for every player, from poses alone */
function isOnLine(x: number, z: number, rotY: number): boolean {
  if (!rig.exists || !trailerType().cars) return false;
  const dx = x - rig.x;
  const dz = z - rig.z;
  if (dx * dx + dz * dz > 80) return false;
  if (Math.abs(lineAngle(rotY)) > LINE_MAX_ANGLE) return false;
  toLocal(x, z);
  return Math.abs(localX) < LINE_HALF_WIDTH && localZ > LINE_FROM_Z && localZ < LINE_TO_Z;
}

/** Pose is on the deck or the ramps (or the load itself): wheels stand on the trailer, not on the road */
export function isOverDeck(x: number, z: number, rotY: number): boolean {
  return isOnLine(x, z, rotY);
}

/** Height of the trailer's surface under a wheel, or -Infinity beside it */
export function trailerSurfaceY(x: number, z: number): number {
  if (!trailerType().cars) return -Infinity;
  toLocal(x, z);
  if (Math.abs(localX) > 1.15 || localZ < RAMP_FOOT_Z || localZ > 2.7) return -Infinity;
  if (localZ < RAMP_HINGE_Z && rig.ramps < 0.5) return -Infinity;
  let h = DECK_Y;
  for (let i = 1; i < WHEEL_PROFILE.length; i++) {
    const [z1, y1] = WHEEL_PROFILE[i];
    if (localZ > z1) continue;
    const [z0, y0] = WHEEL_PROFILE[i - 1];
    h = y0 + ((y1 - y0) * (localZ - z0)) / (z1 - z0);
    break;
  }
  return rig.y + h - localZ * Math.sin(rig.pitch);
}

/** Where the load stands */
export function loadPose(): Pose2D {
  return { x: rig.x, z: rig.z, rotY: wrapAngle(rig.yaw + (rig.flip ? Math.PI : 0)) };
}

// ---------------------------------------------------------------------------
// Towing: rigid drawbar following the ball

/** Trailer heading once the ball has moved to (hx, hz), before the articulation limit */
function followYaw(hx: number, hz: number, carYaw: number, damp: number): number {
  const cur = wrapAngle(rig.yaw - carYaw);
  const raw = wrapAngle(Math.atan2(hx - rig.x, hz - rig.z) - carYaw);
  // Reversing makes the angle run away: let it grow at a fraction of the real rate, so it can be caught
  return Math.abs(raw) > Math.abs(cur) ? cur + wrapAngle(raw - cur) * damp : raw;
}

const REVERSE_GROWTH = 0.55;

/** Would this move of the towing car fold the trailer against it? Then the car has to stop */
export function wouldJackknife(kind: ObjectKind, x: number, z: number, rotY: number): boolean {
  const hook = TOW_HOOKS[kind] ?? -2.4;
  const rel = followYaw(x + Math.sin(rotY) * hook, z + Math.cos(rotY) * hook, rotY, REVERSE_GROWTH);
  return Math.abs(rel) > MAX_HITCH_ANGLE && Math.abs(rel) >= Math.abs(wrapAngle(rig.yaw - rotY)) - 1e-4;
}

/** Drag the trailer behind the car's new pose */
export function followCar(kind: ObjectKind, x: number, z: number, rotY: number): void {
  const hook = TOW_HOOKS[kind] ?? -2.4;
  const hx = x + Math.sin(rotY) * hook;
  const hz = z + Math.cos(rotY) * hook;
  const gap = Math.hypot(hx - rig.x, hz - rig.z);
  // Teleported: straight behind the car
  if (gap > trailerType().drawbar + 6 || gap < 0.01) return placeBehind(kind, x, z, rotY, 0);
  // The ball closing in on the axles = reversing
  const damp = gap < trailerType().drawbar ? REVERSE_GROWTH : 1;
  const rel = Math.max(-MAX_HITCH_ANGLE, Math.min(MAX_HITCH_ANGLE, followYaw(hx, hz, rotY, damp)));
  placeBehind(kind, x, z, rotY, rel);
}

export function placeBehind(kind: ObjectKind, x: number, z: number, rotY: number, angle: number): void {
  const p = poseBehind(kind, { x, z, rotY }, angle);
  rig.x = p.x;
  rig.z = p.z;
  rig.yaw = p.rotY;
}

/** Rest the trailer on the ground under its axles and its coupler */
export function restOnGround(): void {
  const c = trailerPoint(0, trailerType().drawbar);
  rig.y = getGroundY(rig.x, rig.z);
  rig.pitch = Math.atan2(rig.y - getGroundY(c.x, c.z), trailerType().drawbar);
}

// ---------------------------------------------------------------------------
// Hitching

export interface HitchCheck {
  /** Ball to coupler (m) */
  dist: number;
  near: boolean;
  /** Close enough and straight enough */
  ready: boolean;
  crooked: boolean;
  /** The ball is beyond the coupler, over the drawbar */
  past: boolean;
}

const hitchCheck: HitchCheck = { dist: Infinity, near: false, ready: false, crooked: false, past: false };

export function checkHitch(kind: ObjectKind, x: number, z: number, rotY: number): HitchCheck {
  const hook = TOW_HOOKS[kind];
  hitchCheck.dist = Infinity;
  hitchCheck.past = false;
  if (hook !== undefined && rig.exists && !rig.hitch) {
    toLocal(x + Math.sin(rotY) * hook, z + Math.cos(rotY) * hook);
    hitchCheck.dist = Math.hypot(localX, localZ - trailerType().drawbar);
    hitchCheck.past = Math.abs(localX) < 0.7 && localZ < trailerType().drawbar - 0.2;
  }
  hitchCheck.near = hitchCheck.dist < HITCH_HINT_REACH;
  hitchCheck.crooked = Math.abs(wrapAngle(rig.yaw - rotY)) > HITCH_MAX_ANGLE;
  hitchCheck.ready = hitchCheck.dist < HITCH_REACH && !hitchCheck.crooked;
  return hitchCheck;
}

// ---------------------------------------------------------------------------
// Driving on

export interface LoadLine {
  /** Lined up with the ramps and allowed on */
  on: boolean;
  /** Car centre along the trailer (m, 0 = parked in place) */
  along: number;
  onDeck: boolean;
}

const loadLine: LoadLine = { on: false, along: 0, onDeck: false };

/** Where a car we drive is on its way onto the trailer */
export function checkLoadLine(carId: string, kind: ObjectKind, x: number, z: number, rotY: number): LoadLine {
  loadLine.on =
    rig.exists && carId !== rig.hitch && !rig.load && !rig.cargo && (rig.guest === null || rig.guest === carId) &&
    fitsTrailer(kind) && isTrailerStill() && isOnLine(x, z, rotY);
  loadLine.along = loadLine.on ? localZ : -Infinity;
  loadLine.onDeck = loadLine.along > ON_DECK_Z;
  return loadLine;
}

interface GuidedCar extends Pose2D {
  vx: number;
  vz: number;
  yawRate: number;
}

/** Past this point the front wheels are about to climb the ramps */
const RAMP_ZONE_Z = -6.6;
const RAMP_SPEED = 2.6;
const GUIDE_BRAKE = 14;

/**
 * Forgiving ramps: the car is eased onto the trailer's axis as it rolls, slowed down and stopped in
 * place at the front, so neither edge of the deck can be driven off.
 */
export function guideAlongRamps(car: GuidedCar, prevX: number, prevZ: number, dt: number): void {
  toLocal(prevX, prevZ);
  const from = localZ;
  toLocal(car.x, car.z);
  let lx = localX;
  let lz = localZ;
  const s = Math.sin(rig.yaw);
  const c = Math.cos(rig.yaw);
  let along = car.vx * s + car.vz * c;
  let side = car.vx * c - car.vz * s;

  const rolled = Math.abs(lz - from);
  const onRamps = lz > RAMP_ZONE_Z;
  const ease = Math.exp(-rolled * (onRamps ? 2.2 : 1.2));
  lx *= ease;
  side *= ease;
  let err = lineAngle(car.rotY) * ease;
  if (onRamps) {
    lx = Math.max(-0.3, Math.min(0.3, lx));
    err = Math.max(-0.09, Math.min(0.09, err));
    side = 0;
    car.yawRate *= 0.4;
    if (Math.abs(along) > RAMP_SPEED) {
      along = Math.sign(along) * Math.max(RAMP_SPEED, Math.abs(along) - GUIDE_BRAKE * dt);
    }
  }
  if (lz > 0) {
    lz = 0;
    along = Math.min(0, along);
  }
  car.rotY += err - lineAngle(car.rotY);
  car.x = rig.x + lx * c + lz * s;
  car.z = rig.z - lx * s + lz * c;
  car.vx = along * s + side * c;
  car.vz = along * c - side * s;
}

/**
 * A driver has left (or lost) a car: strapped down if most of it is on the deck, put behind the ramps if
 * it is half way up, null when it has nothing to do with the trailer. Every client decides the same.
 */
export function settleOnTrailer(carId: string, kind: ObjectKind, pose: Pose2D): { load: boolean; flip: boolean; pose: Pose2D } | null {
  if (!rig.exists || rig.load || rig.cargo || carId === rig.hitch || !fitsTrailer(kind)) return null;
  if (!isOnLine(pose.x, pose.z, pose.rotY) || localZ < RAMP_ZONE_Z + 0.4) return null;
  const flip = Math.cos(pose.rotY - rig.yaw) < 0;
  const rotY = wrapAngle(rig.yaw + (flip ? Math.PI : 0));
  if (localZ > ON_DECK_Z) return { load: true, flip, pose: { x: rig.x, z: rig.z, rotY } };
  return { load: false, flip, pose: { ...trailerPoint(0, BEHIND_Z), rotY } };
}

/**
 * Somebody stopped driving a car: the layout with the car where it was left, the trailer behind it as
 * it was folded, or the car strapped onto the trailer. `byRemote`: the driver was another player.
 */
export function parkCar(layout: SceneObject[], carId: string, pose: Pose2D, byRemote = false): SceneObject[] {
  const objects = withLiveFuel(layout, carId);
  const car = objects.find((o) => o.id === carId);
  if (!car) return objects;
  if (resolveTrailer(objects)?.hitch === carId) {
    const sent = byRemote && remote?.towId === carId ? wrapAngle(remote.yaw - remote.rotY) : null;
    return withTrailer(objects, { angle: sent ?? wrapAngle(rig.yaw - pose.rotY) }, [{ id: carId, ...pose }]);
  }
  const settled = settleOnTrailer(carId, car.kind, pose);
  if (settled?.load) return withTrailer(objects, { load: carId, flip: settled.flip });
  const at = settled?.pose ?? pose;
  return objects.map((o) => (o.id === carId ? { ...o, x: at.x, z: at.z, y: parkedLevel(o.id, at.x, at.z), rotationY: at.rotY } : o));
}

/** Is this driven car on the deck or the ramps, not strapped down? */
export function isGuest(carId: string, x: number, z: number, rotY: number): boolean {
  return carId !== rig.hitch && carId !== rig.load && isOnLine(x, z, rotY) && localZ > -6.2;
}

/**
 * Trailer as an obstacle for a car: null when it does not concern it (towing it, on it, driving on).
 * Off the line, too fast or too big, the trailer is as solid as any car.
 */
export function trailerObstacleFor(carId: string, x: number, z: number, rotY: number, width: number, length: number): typeof rig | null {
  if (!rig.exists || carId === rig.hitch || carId === rig.load) return null;
  const dx = x - rig.x;
  const dz = z - rig.z;
  if (dx * dx + dz * dz > 36) return null;
  if (
    length <= MAX_LOAD_LENGTH && width <= MAX_LOAD_WIDTH && !rig.load && !rig.cargo && isTrailerStill() &&
    (rig.guest === null || rig.guest === carId) && lineSpeed < LINE_MAX_SPEED && isOnLine(x, z, rotY)
  ) return null;
  return rig;
}

let lineSpeed = 0;
/** Speed of the car we drive, asked for by the obstacle test above */
export function setLineSpeed(v: number): void {
  lineSpeed = v;
}

// ---------------------------------------------------------------------------
// Network: who tows sends the trailer's heading along with his car

/** [towing car, its x, z, rotation, trailer's rotation] */
export type RigPacket = [string, number, number, number, number];

/** Someone far away is heard of twice a second, and packets get lost */
const RIG_TIMEOUT_MS = 2500;
let remote: { towId: string; x: number; z: number; rotY: number; yaw: number; at: number } | null = null;

export function receiveRig(raw: unknown): void {
  if (!Array.isArray(raw) || raw.length < 5) return;
  const [towId, x, z, rotY, yaw] = raw as unknown[];
  if (typeof towId !== 'string') return;
  for (const v of [x, z, rotY, yaw]) if (typeof v !== 'number' || !Number.isFinite(v)) return;
  remote = { towId, x: x as number, z: z as number, rotY: rotY as number, yaw: yaw as number, at: performance.now() };
}

export function remoteRig(): typeof remote {
  return remote && performance.now() - remote.at < RIG_TIMEOUT_MS ? remote : null;
}

export function clearRemoteRig(): void {
  remote = null;
}

/** Somebody else's shuttle is under way with this car: nobody sits in it, yet it drives */
export function isOnRemoteAutopilot(carId: string, driven: boolean): boolean {
  return !driven && remoteRig()?.towId === carId;
}

export function rigPacket(towId: string, x: number, z: number, rotY: number): RigPacket {
  return [towId, x, z, rotY, rig.yaw];
}

// ---------------------------------------------------------------------------
// HUD

export type TrailerAction = 'hitch' | 'unhitch' | 'strap';

export interface TrailerHudState {
  action: TrailerAction | null;
  hint: string | null;
  /** Index in TRAILERS: what the button hitches */
  type: number;
}

let hud: TrailerHudState = { action: null, hint: null, type: 0 };
const hudListeners = new Set<() => void>();
let actionRequested = false;

export function getTrailerHud(): TrailerHudState {
  return hud;
}

export function subscribeTrailerHud(fn: () => void): () => void {
  hudListeners.add(fn);
  return () => {
    hudListeners.delete(fn);
  };
}

export function setTrailerHud(action: TrailerAction | null, hint: string | null): void {
  if (hud.action === action && hud.hint === hint && hud.type === rig.type) return;
  hud = { action, hint, type: rig.type };
  hudListeners.forEach((fn) => fn());
}

/** Key K or the button: carried out by the frame loop, which knows what is possible right now */
export function requestTrailerAction(): void {
  if (hud.action) actionRequested = true;
}

export function takeTrailerAction(): boolean {
  const asked = actionRequested;
  actionRequested = false;
  return asked;
}
