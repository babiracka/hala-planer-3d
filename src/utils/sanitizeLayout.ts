import {
  CATALOG,
  isRackKind, sanitizeStretch,
  isWidthConfigurableKind,
  LIFT_SPECS,
  ObjectKind,
  RACK_SPECS,
  SceneObject,
  TrailerState,
  WIDTH_SPECS,
} from '../types';
import { MAX_LEVEL } from '../city/carLevel';
import { clampToWorld } from '../city/bounds';
import { sameParts, sanitizeParts } from '../assembly/partList';
import { sameBarn, sanitizeBarn } from '../barn/wreck';
import { samePast, sanitizePast } from '../dealer/past';
import { tankLitres } from '../fuel/tanks';
import { sanitizeFitting } from '../installations/fitting';
import { sameRun, sanitizeRun } from '../installations/run';
import { isFuseBox, sanitizeCircuits, sanitizePower } from '../planner/power';
import { sanitizePalletRack } from '../planner/palletRack';
import { sanitizeRentItem } from '../rent/rentItems';
import { sanitizeTuning, tuningEquals } from './carTuning';
import { sanitizeRoof } from '../roof/roof';
import { isBannerId } from '../haliniarstwo/banners';
import { sanitizeFlagDesign } from '../haliniarstwo/flagData';
import { moveHalinaToItsAddress } from './halina';
import { moveToMeasuredHall } from './hallResize';
import { moveKartsToTheirTrack } from './kartLine';
import { keepKartsBelow } from './kartTracks';
import { TRAILERS } from './trailerTypes';

const MAX_LABEL_LENGTH = 60;
const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/** Wraps an angle to (-π, π]; huge values would also break PeerJS binary serialization. */
export function normalizeAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Keeps a position within the regions of the world */
function clampSite(x: number, z: number): { x: number; z: number } {
  const [cx, cz] = clampToWorld(x, z);
  return { x: cx, z: cz };
}

export function isKnownKind(kind: unknown): kind is ObjectKind {
  return typeof kind === 'string' && Object.prototype.hasOwnProperty.call(CATALOG, kind);
}

/** Turns one untrusted object (localStorage, JSON file, URL, multiplayer) into a valid SceneObject, or null. */
export function sanitizeSceneObject(raw: unknown): SceneObject | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (!isKnownKind(o.kind)) return null;
  const kind = o.kind;
  const id = typeof o.id === 'string' && o.id ? o.id.slice(0, 80) : null;
  if (!id) return null;

  const obj: SceneObject = {
    id,
    kind,
    // Old saves have the lift under a shortened model name
    label: (typeof o.label === 'string' && o.label !== 'Ravaglioli KPS32' ? o.label : CATALOG[kind].shortName).slice(0, MAX_LABEL_LENGTH),
    ...clampSite(finiteOr(o.x, 0), finiteOr(o.z, 0)),
    rotationY: normalizeAngle(finiteOr(o.rotationY, 0)),
  };
  if (o.locked === true && kind !== 'rent') obj.locked = true;
  if (kind === 'rent') {
    const rent = sanitizeRentItem(o.rent);
    return rent && { ...obj, rent };
  }
  if (kind === 'installation') {
    const run = sanitizeRun(o.run);
    if (run) return { ...obj, run };
    const fitting = sanitizeFitting(o.fitting);
    if (!fitting) return null;
    const circuits = isFuseBox({ fitting }) ? sanitizeCircuits(o.circuits) : undefined;
    const drawn = isFuseBox({ fitting }) ? undefined : sanitizePower(o.power);
    return { ...obj, fitting, ...(circuits && { circuits }), ...(drawn && { power: drawn }) };
  }
  if (typeof o.color === 'string' && HEX_COLOR.test(o.color)) obj.color = o.color;
  if (isRackKind(kind) && typeof o.customHeight === 'number' && Number.isFinite(o.customHeight)) {
    obj.customHeight = clamp(o.customHeight, RACK_SPECS.MIN_HEIGHT, RACK_SPECS.MAX_HEIGHT);
  }
  if (isRackKind(kind) && typeof o.shelfLevels === 'number' && Number.isFinite(o.shelfLevels)) {
    obj.shelfLevels = clamp(Math.round(o.shelfLevels), RACK_SPECS.MIN_LEVELS, RACK_SPECS.MAX_LEVELS);
  }
  if (isWidthConfigurableKind(kind) && typeof o.customWidth === 'number' && Number.isFinite(o.customWidth)) {
    obj.customWidth = clamp(o.customWidth, WIDTH_SPECS.MIN_WIDTH, WIDTH_SPECS.MAX_WIDTH);
  }
  if (kind === 'pallet_rack') {
    const rack = sanitizePalletRack(o.rack);
    if (rack) obj.rack = rack;
  }
  const stretch = sanitizeStretch(kind, o.stretch ?? (o as { scale?: unknown }).scale);
  if (stretch) obj.stretch = stretch;
  const power = CATALOG[kind].category === 'car' ? undefined : sanitizePower(o.power);
  if (power) obj.power = power;
  // Workshop tuning: cars only; known keys, clamped ranges, bad field -> factory value, lower-only cars capped
  if (CATALOG[kind].category === 'car') {
    if (typeof o.y === 'number' && Number.isFinite(o.y)) obj.y = clamp(o.y, -MAX_LEVEL, MAX_LEVEL);
    const tuning = sanitizeTuning(o.tuning, id);
    if (tuning) obj.tuning = tuning;
    const roof = sanitizeRoof(kind, o.roof);
    if (roof) obj.roof = roof;
    if (typeof o.fuel === 'number' && Number.isFinite(o.fuel)) obj.fuel = clamp(o.fuel, 0, tankLitres(kind));
    if (o.bailiff === true) obj.bailiff = true;
    const past = sanitizePast(o.past);
    if (past) obj.past = past;
    const barn = sanitizeBarn(o.barn);
    if (barn) obj.barn = barn;
    const parts = sanitizeParts(o.parts, clampSite);
    if (parts) obj.parts = parts;
  }
  if (kind === 'bmw_f11_laweta') {
    const trailer = sanitizeTrailer(o.trailer);
    if (trailer) obj.trailer = trailer;
  }
  if (kind === 'ravaglioli_kps32' && typeof o.liftHeight === 'number' && Number.isFinite(o.liftHeight)) {
    obj.liftHeight = clamp(o.liftHeight, 0, LIFT_SPECS.MAX_LIFT_HEIGHT);
  }
  if (typeof o.ownerId === 'string' && o.ownerId) obj.ownerId = o.ownerId.slice(0, 80);
  if (o.keyAccess === 'owner' || o.keyAccess === 'crew' || o.keyAccess === 'all') obj.keyAccess = o.keyAccess;
  if (typeof o.propertyId === 'string' && o.propertyId) obj.propertyId = o.propertyId.slice(0, 80);
  if (kind === 'halina_banner') {
    const customFlag = sanitizeFlagDesign(o.customFlag);
    if (customFlag) obj.customFlag = customFlag;
    if (isBannerId(o.bannerId)) obj.bannerId = o.bannerId;
  }
  return obj;
}

/** Whether the cars it names exist is checked when the state is read (resolveTrailer) */
function sanitizeTrailer(raw: unknown): TrailerState | null {
  if (!raw || typeof raw !== 'object') return null;
  const t = raw as Record<string, unknown>;
  const id = (v: unknown) => (typeof v === 'string' && v ? v.slice(0, 80) : null);
  const pose = sanitizePose(t.x, t.z, t.rotY);
  if (!pose) return null;
  return {
    hitch: id(t.hitch),
    load: id(t.load),
    flip: t.flip === true,
    angle: normalizeAngle(finiteOr(t.angle, 0)),
    ...pose,
    type: clamp(Math.round(finiteOr(t.type, 0)), 0, TRAILERS.length - 1),
    rev: clamp(Math.round(finiteOr(t.rev, 1)), 1, 1e9),
  };
}

function sameTrailer(a: TrailerState | undefined, b: TrailerState | undefined): boolean {
  if (!a || !b) return a === b;
  return (
    a.rev === b.rev && a.hitch === b.hitch && a.load === b.load && a.flip === b.flip &&
    a.angle === b.angle && a.x === b.x && a.z === b.z && a.rotY === b.rotY && (a.type ?? 0) === (b.type ?? 0)
  );
}

/** Drops invalid entries and duplicate ids. */
export function sanitizeObjects(raw: unknown): SceneObject[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: SceneObject[] = [];
  for (const entry of raw) {
    const obj = sanitizeSceneObject(entry);
    if (!obj || seen.has(obj.id)) continue;
    seen.add(obj.id);
    out.push(obj);
  }
  return out;
}

/**
 * Parses a saved layout payload ({ objects, liftHeight }). Returns null when nothing usable is inside.
 * `liftHeight` is from the time all lifts moved together: it applies to every lift without its own
 * height. We write 0 there and keep the heights in the lifts.
 * `fromRoom`: the caller moves an old layout to the measured hall in an edit, once for everybody. Done here it would
 * repeat with every message, also for what has been moved since.
 */
export function sanitizeLayoutPayload(raw: unknown, fromRoom = false): { objects: SceneObject[] } | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  if (!Array.isArray(p.objects)) return null;
  const placed = keepKartsBelow(moveKartsToTheirTrack(moveHalinaToItsAddress(sanitizeObjects(p.objects))));
  const objects = fromRoom ? placed : moveToMeasuredHall(placed);
  // An explicitly empty hall is valid (everything deleted); a non-empty list with nothing usable is not.
  if (objects.length === 0 && p.objects.length > 0) return null;
  const shared = clamp(finiteOr(p.liftHeight, 0), 0, LIFT_SPECS.MAX_LIFT_HEIGHT);
  for (const o of objects) if (o.kind === 'ravaglioli_kps32') o.liftHeight ??= shared;
  return { objects };
}

/** Validates a car pose received over the network. Returns null for non-finite values. */
export function sanitizePose(
  x: unknown,
  z: unknown,
  rotY: unknown
): { x: number; z: number; rotY: number } | null {
  if (typeof x !== 'number' || typeof z !== 'number' || typeof rotY !== 'number') return null;
  if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(rotY)) return null;
  const at = clampSite(x, z);
  return {
    x: Math.round(at.x * 100) / 100,
    z: Math.round(at.z * 100) / 100,
    rotY: normalizeAngle(rotY),
  };
}

/** Same object apart from where it stands (x, z, height, rotation) */
export function sameExceptPose(a: SceneObject, b: SceneObject): boolean {
  return sameObject({ ...a, x: 0, z: 0, y: 0, rotationY: 0 }, { ...b, x: 0, z: 0, y: 0, rotationY: 0 });
}

function sameObject(a: SceneObject, b: SceneObject): boolean {
  return (
    a.id === b.id &&
    a.kind === b.kind &&
    a.label === b.label &&
    a.x === b.x &&
    a.z === b.z &&
    a.y === b.y &&
    a.rotationY === b.rotationY &&
    a.color === b.color &&
    a.customWidth === b.customWidth &&
    a.customHeight === b.customHeight &&
    a.shelfLevels === b.shelfLevels &&
    a.locked === b.locked &&
    a.ownerId === b.ownerId &&
    a.keyAccess === b.keyAccess &&
    a.propertyId === b.propertyId &&
    a.bannerId === b.bannerId &&
    (a.customFlag === b.customFlag || JSON.stringify(a.customFlag) === JSON.stringify(b.customFlag)) &&
    (a.stretch === b.stretch || JSON.stringify(a.stretch) === JSON.stringify(b.stretch)) &&
    (a.rack === b.rack || JSON.stringify(a.rack) === JSON.stringify(b.rack)) &&
    a.fuel === b.fuel &&
    a.roof === b.roof &&
    a.bailiff === b.bailiff &&
    (a.rent === b.rent || JSON.stringify(a.rent) === JSON.stringify(b.rent)) &&
    sameRun(a.run, b.run) &&
    (a.fitting === b.fitting || JSON.stringify(a.fitting) === JSON.stringify(b.fitting)) &&
    (a.power === b.power || JSON.stringify(a.power) === JSON.stringify(b.power)) &&
    (a.circuits === b.circuits || JSON.stringify(a.circuits) === JSON.stringify(b.circuits)) &&
    samePast(a.past, b.past) &&
    sameBarn(a.barn, b.barn) &&
    sameParts(a.parts, b.parts) &&
    (a.liftHeight ?? 0) === (b.liftHeight ?? 0) &&
    tuningEquals(a.tuning, b.tuning) &&
    sameTrailer(a.trailer, b.trailer)
  );
}

/**
 * Returns `next`, but reuses objects from `prev` that did not change, so memoized 3D objects
 * don't re-render when a synced layout arrives. Returns `prev` itself when nothing changed.
 */
export function mergePreservingRefs(prev: SceneObject[], next: SceneObject[]): SceneObject[] {
  const byId = new Map(prev.map((o) => [o.id, o]));
  let changed = prev.length !== next.length;
  const merged = next.map((o, i) => {
    const old = byId.get(o.id);
    if (old && sameObject(old, o)) {
      if (prev[i] !== old) changed = true;
      return old;
    }
    changed = true;
    return o;
  });
  return changed ? merged : prev;
}
