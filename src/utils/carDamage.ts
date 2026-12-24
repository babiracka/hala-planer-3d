import { CATALOG, ObjectKind } from '../types';

/**
 * Per-car damage model (pure data, no three.js).
 *
 * Impacts are bucketed into 4 body zones (front / rear / left / right, car-local).
 * Every zone keeps an accumulated damage value — unused by the renderer today, it is the
 * input reserved for the later sheet-metal deformation step. Every detachable part keeps
 * its own health: impacts in the zones it belongs to wear it down; below HANG_HEALTH a
 * hinged part hangs loose, at 0 it detaches and flies off as debris.
 *
 * State lives in a module-level Map keyed by scene object id, so it survives leaving and
 * re-entering a car (driveState is reset on exit) and is never serialized into the layout.
 */

export const DamageZone = { Front: 0, Rear: 1, Left: 2, Right: 3 } as const;
export const DAMAGE_ZONE_COUNT = 4;

export const PartStatus = { Attached: 0, Hanging: 1, Detached: 2 } as const;
export type PartStatusValue = (typeof PartStatus)[keyof typeof PartStatus];

export const DAMAGE_PART_IDS = [
  'frontBumper',
  'rearBumper',
  'hood',
  'trunk',
  'doorL',
  'doorR',
  'mirrorL',
  'mirrorR',
  'headlightL',
  'headlightR',
] as const;
export type DamagePartId = (typeof DAMAGE_PART_IDS)[number];
export const DAMAGE_PART_COUNT = DAMAGE_PART_IDS.length;

export interface DamagePartDef {
  id: DamagePartId;
  /** Health lost per unit of impact severity, per zone [front, rear, left, right] */
  sensitivity: [number, number, number, number];
  /** Hinged parts hang loose before falling off */
  canHang: boolean;
}

/** +X is the car's left (driver) side, +Z its front */
export const DAMAGE_PART_DEFS: readonly DamagePartDef[] = [
  { id: 'frontBumper', sensitivity: [0.55, 0, 0.06, 0.06], canHang: true },
  { id: 'rearBumper', sensitivity: [0, 0.55, 0.06, 0.06], canHang: true },
  { id: 'hood', sensitivity: [0.32, 0, 0.03, 0.03], canHang: true },
  { id: 'trunk', sensitivity: [0, 0.32, 0.03, 0.03], canHang: true },
  { id: 'doorL', sensitivity: [0, 0, 0.36, 0], canHang: true },
  { id: 'doorR', sensitivity: [0, 0, 0, 0.36], canHang: true },
  { id: 'mirrorL', sensitivity: [0.06, 0, 0.65, 0], canHang: false },
  { id: 'mirrorR', sensitivity: [0.06, 0, 0, 0.65], canHang: false },
  { id: 'headlightL', sensitivity: [0.42, 0, 0.16, 0], canHang: false },
  { id: 'headlightR', sensitivity: [0.42, 0, 0, 0.16], canHang: false },
];

/** Closing speed (m/s, along the contact normal) below which an impact does nothing (~11 km/h) */
export const IMPACT_MIN_SPEED = 3.0;
/**
 * Closing speed (m/s) below which impacts only dent sheet metal and never loosen/detach parts
 * (~27 km/h — light & medium bumps crumple panels without tearing bumpers/doors off).
 */
const PART_DAMAGE_MIN_SPEED = 7.5;
/**
 * Closing speed above the minimum that gives severity 1 (≈ 10.5 m/s ≈ 38 km/h total):
 * normal hall bumps only dent the bodywork, while heavy 55+ km/h crashes tear parts loose.
 */
const IMPACT_SPEED_SCALE = 7.5;
/** Hinged parts hang loose below this health */
export const HANG_HEALTH = 0.35;
/** Re-hits in the same zone within this window (s) only count the part above the earlier hit */
const ZONE_RECENT_WINDOW = 0.35;

/**
 * Sheet-metal dents, car-local (+X left, +Z front, y up from the ground, same space as the
 * car template). One dent = DENT_STRIDE floats:
 * [centerX, centerY, centerZ, dirX, dirZ (unit, outward), radius (m), depth (m), seed]
 */
export const DENT_STRIDE = 8;
export const MAX_DENTS = 24;
/** Deepest a single dent gets (m); overlapping dents add up to MAX_TOTAL_DENT in the renderer */
export const MAX_DENT_DEPTH = 0.22;
export const MAX_TOTAL_DENT = 0.28;
/** A new dent this close (fraction of its radius) to an existing one deepens it instead */
const DENT_MERGE_FRACTION = 0.45;

/** Kept by the owner, taken by the police, or back with a stamp that makes them look away once */
export const PAPERS = { ok: 0, taken: 1, stamped: 2 } as const;

export interface CarDamageState {
  kind: ObjectKind;
  /** Per part health, 1 = new, 0 = gone */
  health: Float32Array;
  status: Uint8Array;
  /** Accumulated severity per zone — reserved input for future body deformation */
  zoneDamage: Float32Array;
  /** Severity of the latest hit per zone and when it happened (s), for bounce de-duplication */
  recentSeverity: Float32Array;
  recentTime: Float64Array;
  /** Dents, DENT_STRIDE floats each (see DENT_STRIDE) */
  dents: Float32Array;
  dentCount: number;
  /** Wheel (wheelRig.ts index) whose tyre has come off the rim, -1 = all are on. See tireOff.ts */
  tireOff: number;
  /** Punctured tyres, bit i = wheel i (FL, FR, RL, RR), see tirePuncture.ts */
  flatTires: number;
  /** The catalytic converter has been cut out: see qte/catTheft.ts */
  noCat: boolean;
  /** The sump is cracked: it leaves oil on the road, see oil.ts */
  oilLeak: boolean;
  /** Registration document: one of PAPERS. Not damage, but it belongs to the car and travels the same way */
  papers: number;
  /** The faults the car was bought with are in here: see dealer/syncPast.ts. Not sent, everybody has them from the layout */
  pastApplied: boolean;
  /** Bumped when dents change, so the renderer only re-deforms when needed */
  dentVersion: number;
  /** Bumped on every visible change; renderers sync when it differs from what they drew */
  version: number;
  /** Last impact that changed something: world-space car velocity and direction to the hit point */
  lastImpact: {
    time: number;
    carVx: number;
    carVz: number;
    dirX: number;
    dirZ: number;
    severity: number;
  };
  /**
   * Multiplayer (damageSync.ts): how a part that came off on another player's screen should
   * appear here. Consumed by the rig when it launches that part. null pose = drop it beside the car.
   */
  debrisHint?: (DebrisHint | null)[];
  /** What the rig did when it launched a part here (sent to the other players) */
  lastLaunch?: (DebrisLaunch | null)[];
}

/** Debris pose in the debris container's space: [px, py, pz, qx, qy, qz, qw, vx, vy, vz, ax, ay, az] */
export const DEBRIS_POSE_LENGTH = 13;
export interface DebrisHint {
  pose: number[] | null;
}
export interface DebrisLaunch {
  pose: number[];
  /** performance.now() / 1000 of the launch */
  time: number;
}

const states = new Map<string, CarDamageState>();
const listeners = new Set<() => void>();
let globalVersion = 0;
/** Global dent revision counter: a fresh state never reuses a revision a renderer already drew */
let dentSerial = 0;

function notify(): void {
  globalVersion++;
  listeners.forEach((l) => l());
}

function createState(kind: ObjectKind): CarDamageState {
  const health = new Float32Array(DAMAGE_PART_COUNT);
  health.fill(1);
  return {
    kind,
    health,
    status: new Uint8Array(DAMAGE_PART_COUNT),
    zoneDamage: new Float32Array(DAMAGE_ZONE_COUNT),
    recentSeverity: new Float32Array(DAMAGE_ZONE_COUNT),
    recentTime: new Float64Array(DAMAGE_ZONE_COUNT).fill(-1e9),
    dents: new Float32Array(MAX_DENTS * DENT_STRIDE),
    dentCount: 0,
    tireOff: -1,
    flatTires: 0,
    noCat: false,
    oilLeak: false,
    papers: PAPERS.ok,
    pastApplied: false,
    dentVersion: 0,
    version: 1,
    lastImpact: { time: -1e9, carVx: 0, carVz: 0, dirX: 0, dirZ: 1, severity: 0 },
  };
}

/** Damage state of a car, created on first use; reset when the car's kind changed under the same id */
export function getCarDamage(carId: string, kind: ObjectKind): CarDamageState {
  let s = states.get(carId);
  if (!s || s.kind !== kind) {
    const prevVersion = s ? s.version : 0;
    s = createState(kind);
    s.version = prevVersion + 1;
    states.set(carId, s);
  }
  return s;
}

/** Existing state or undefined (no allocation) */
export function peekCarDamage(carId: string): CarDamageState | undefined {
  return states.get(carId);
}

export function forEachCarDamage(fn: (state: CarDamageState, carId: string) => void): void {
  states.forEach(fn);
}

/** Impact severity for a closing speed (m/s); 0 below the threshold, quadratic above (∝ energy) */
export function impactSeverity(closingSpeed: number): number {
  const over = closingSpeed - IMPACT_MIN_SPEED;
  if (!(over > 0)) return 0;
  const s = over / IMPACT_SPEED_SCALE;
  return s * s;
}
/** The other way round (m/s) */
export const closingSpeedOf = (severity: number): number => IMPACT_MIN_SPEED + IMPACT_SPEED_SCALE * Math.sqrt(severity);

/**
 * Apply one impact. `localDirX/Z` is the unit direction from the car centre towards the
 * contact (car-local: +X left, +Z front). `carVx/Vz` is the car's world velocity just before
 * the hit and `worldDirX/Z` the same contact direction in world space (both for debris launch).
 * `pointX/Z` is where the car was hit (car-local); without it the hit lands where the direction points.
 * Returns true when any part changed status (the renderer then re-syncs).
 */
export function applyCarImpact(
  carId: string,
  kind: ObjectKind,
  localDirX: number,
  localDirZ: number,
  closingSpeed: number,
  nowSec: number,
  carVx = 0,
  carVz = 0,
  worldDirX = 0,
  worldDirZ = 0,
  pointX?: number,
  pointZ?: number
): boolean {
  const severity = impactSeverity(closingSpeed);
  if (severity <= 0) return false;

  const len = Math.hypot(localDirX, localDirZ);
  const dx = len > 1e-6 ? localDirX / len : 0;
  const dz = len > 1e-6 ? localDirZ / len : 1;
  const s = getCarDamage(carId, kind);

  // Zone weights from the contact direction: a corner hit loads two zones
  const w0 = dz > 0 ? dz : 0;
  const w1 = dz < 0 ? -dz : 0;
  const w2 = dx > 0 ? dx : 0;
  const w3 = dx < 0 ? -dx : 0;

  // Effective severity per zone, minus what a hit in the same zone moments ago already dealt
  // (bounces and pushing into a wall at high FPS must not stack up)
  let e0 = 0;
  let e1 = 0;
  let e2 = 0;
  let e3 = 0;
  for (let z = 0; z < DAMAGE_ZONE_COUNT; z++) {
    const wz = z === 0 ? w0 : z === 1 ? w1 : z === 2 ? w2 : w3;
    if (wz <= 0.05) continue;
    const zoneSev = severity * wz;
    const recent = nowSec - s.recentTime[z] < ZONE_RECENT_WINDOW ? s.recentSeverity[z] : 0;
    const eff = zoneSev - recent;
    if (eff <= 0) continue;
    s.recentSeverity[z] = zoneSev;
    s.recentTime[z] = nowSec;
    s.zoneDamage[z] += eff;
    if (z === 0) e0 = eff;
    else if (z === 1) e1 = eff;
    else if (z === 2) e2 = eff;
    else e3 = eff;
  }
  if (e0 + e1 + e2 + e3 <= 0) return false;

  // Dent the panel facing the contact, scaled by what this hit added on top of recent ones
  const dented = addDent(s, kind, dx, dz, Math.max(e0, e1, e2, e3) / Math.max(w0, w1, w2, w3, 0.05), pointX, pointZ);
  /** -1 (right) .. 1 (left): a corner hit leaves the lamp on the other side alone */
  const side = pointX === undefined ? 0 : pointX / (CATALOG[kind].width * 0.5);

  let changed = dented;
  let worn = false;
  if (closingSpeed >= PART_DAMAGE_MIN_SPEED) {
    for (let i = 0; i < DAMAGE_PART_COUNT; i++) {
      if (s.status[i] === PartStatus.Detached) continue;
      const def = DAMAGE_PART_DEFS[i];
      const loss =
        e0 * def.sensitivity[0] + e1 * def.sensitivity[1] + e2 * def.sensitivity[2] + e3 * def.sensitivity[3];
      if (loss <= 0) continue;
      if ((def.id === 'headlightL' && side < -0.4) || (def.id === 'headlightR' && side > 0.4)) continue;
      const h = Math.max(0, s.health[i] - loss);
      s.health[i] = h;
      worn = true;
      const next =
        h <= 0 ? PartStatus.Detached : def.canHang && h < HANG_HEALTH ? PartStatus.Hanging : PartStatus.Attached;
      if (next !== s.status[i]) {
        s.status[i] = next;
        changed = true;
      }
    }
  }

  if (changed) {
    const li = s.lastImpact;
    li.time = nowSec;
    li.carVx = carVx;
    li.carVz = carVz;
    li.dirX = worldDirX;
    li.dirZ = worldDirZ;
    li.severity = severity;
    s.version++;
    notify();
  } else if (worn) {
    // Health only (UI condition %); no version bump, the model looks the same
    notify();
  }
  return changed;
}

/**
 * Record a dent at the point of contact or, when that is not known, where the contact direction
 * (car-local unit dx, dz) leaves the car's footprint. `severity` is the impact severity in the hit zone. Returns true if the
 * dent list changed.
 */
function addDent(s: CarDamageState, kind: ObjectKind, dx: number, dz: number, severity: number, pointX?: number, pointZ?: number): boolean {
  if (!(severity > 0)) return false;
  const spec = CATALOG[kind];
  const halfW = spec.width * 0.5;
  const halfL = spec.length * 0.5;
  // Ray from the centre to the footprint rectangle; pull the centre a little inside the skin
  const tx = Math.abs(dx) > 1e-6 ? halfW / Math.abs(dx) : Infinity;
  const tz = Math.abs(dz) > 1e-6 ? halfL / Math.abs(dz) : Infinity;
  const t = Math.min(tx, tz) * 0.97;
  const cx = pointX === undefined ? dx * t : Math.max(-halfW, Math.min(halfW, pointX)) * 0.97;
  const cz = pointZ === undefined ? dz * t : Math.max(-halfL, Math.min(halfL, pointZ)) * 0.97;
  // Bumpers / sills take most hits: a bit lower on the nose and tail than on the doors
  const cy = spec.height * (Math.abs(dz) > Math.abs(dx) ? 0.36 : 0.42);
  const depth = Math.min(MAX_DENT_DEPTH, 0.028 + 0.095 * severity);
  const radius = Math.min(0.95, 0.38 + 0.2 * Math.sqrt(severity));

  // Close to an existing dent: deepen and widen it
  for (let i = 0; i < s.dentCount; i++) {
    const o = i * DENT_STRIDE;
    const ex = s.dents[o] - cx;
    const ey = s.dents[o + 1] - cy;
    const ez = s.dents[o + 2] - cz;
    const r = s.dents[o + 5];
    if (ex * ex + ey * ey + ez * ez < (r * DENT_MERGE_FRACTION) ** 2) {
      s.dents[o + 6] = Math.min(MAX_DENT_DEPTH, s.dents[o + 6] + depth * 0.7);
      s.dents[o + 5] = Math.min(1.1, Math.max(r, radius) + 0.04);
      s.dentVersion = ++dentSerial;
      return true;
    }
  }

  let slot = s.dentCount;
  if (slot >= MAX_DENTS) {
    // Full: replace the shallowest dent
    slot = 0;
    for (let i = 1; i < MAX_DENTS; i++) {
      if (s.dents[i * DENT_STRIDE + 6] < s.dents[slot * DENT_STRIDE + 6]) slot = i;
    }
  } else {
    s.dentCount++;
  }
  const o = slot * DENT_STRIDE;
  s.dents[o] = cx;
  s.dents[o + 1] = cy;
  s.dents[o + 2] = cz;
  s.dents[o + 3] = dx;
  s.dents[o + 4] = dz;
  s.dents[o + 5] = radius;
  s.dents[o + 6] = depth;
  // Deterministic from slot and position, so replaying the same hit elsewhere (multiplayer) crumples alike
  s.dents[o + 7] = (((slot * 0.618 + cx * 3.1 + cz * 1.7 + cy * 0.7) % 1) + 1) % 1;
  s.dentVersion = ++dentSerial;
  return true;
}

/** Puncture tyres (bit mask) of a car; false when they were all flat already */
export function flattenTires(carId: string, kind: ObjectKind, mask: number): boolean {
  const off = states.get(carId)?.tireOff ?? -1;
  if (off >= 0) mask &= ~(1 << (3 - off));
  if (!mask || ((states.get(carId)?.flatTires ?? 0) & mask) === mask) return false;
  const s = getCarDamage(carId, kind);
  s.flatTires |= mask;
  s.version++;
  notify();
  return true;
}

/** A tyre comes off its rim; one at a time is enough to stop a car */
export function popTire(carId: string, kind: ObjectKind, wheel: number): void {
  const s = getCarDamage(carId, kind);
  if (s.tireOff >= 0) return;
  s.tireOff = wheel;
  // No tyre left to be flat (flatTires counts the wheels the other way round)
  s.flatTires &= ~(1 << (3 - wheel));
  s.version++;
  notify();
}

export function fixTire(carId: string): void {
  const s = states.get(carId);
  if (!s || s.tireOff < 0) return;
  s.tireOff = -1;
  s.version++;
  notify();
}

/** Somebody has cut the catalytic converter out */
export function removeCat(carId: string, kind: ObjectKind): void {
  const s = getCarDamage(carId, kind);
  if (s.noCat) return;
  s.noCat = true;
  s.version++;
  notify();
}
/** A hard hit from the front has cracked the sump. False when it leaked already */
export function startOilLeak(carId: string, kind: ObjectKind): boolean {
  const s = getCarDamage(carId, kind);
  if (s.oilLeak) return false;
  s.oilLeak = true;
  s.version++;
  notify();
  return true;
}
/** Weaker than they look: the health of these parts, if it was better. Nothing to see until the next hit */
export function wearParts(carId: string, kind: ObjectKind, parts: readonly number[], health: number): void {
  const s = getCarDamage(carId, kind);
  for (const i of parts) s.health[i] = Math.min(s.health[i], health);
  notify();
}
export const leaksOil = (carId: string): boolean => states.get(carId)?.oilLeak ?? false;

const LAMP_L = DAMAGE_PART_IDS.indexOf('headlightL');
/** This headlight (0 = left, 1 = right) has been knocked out */
export const lampLost = (carId: string, side: number): boolean => states.get(carId)?.status[LAMP_L + side] === PartStatus.Detached;

export const papersOf = (carId: string): number => states.get(carId)?.papers ?? PAPERS.ok;
export function setPapers(carId: string, kind: ObjectKind, papers: number): void {
  if (papersOf(carId) === papers) return;
  getCarDamage(carId, kind).papers = papers;
  notify();
}

export const hasNoCat = (carId: string): boolean => states.get(carId)?.noCat ?? false;

/**
 * Restore every part of a car. `keepTire`: on the road, a tyre that has come off stays off and a missing cat missing.
 * No repair brings back papers the police took.
 */
export function repairCar(carId: string, keepTire = false): void {
  const s = states.get(carId);
  if (!s) return;
  if (!keepTire) {
    s.tireOff = -1;
    s.noCat = false;
  }
  s.oilLeak = false;
  s.health.fill(1);
  s.status.fill(PartStatus.Attached);
  s.zoneDamage.fill(0);
  s.recentSeverity.fill(0);
  s.recentTime.fill(-1e9);
  s.dents.fill(0);
  s.dentCount = 0;
  s.flatTires = 0;
  s.dentVersion = ++dentSerial;
  s.version++;
  notify();
}

/** Jobs of the service zone of a rally (rally/Service.tsx) */
export type RepairJob = 'tire' | 'front' | 'suspension' | 'oil' | 'lights' | 'body';
const LAMPS: readonly DamagePartId[] = ['headlightL', 'headlightR'];
const partsOf = (job: RepairJob): number[] => (job === 'lights' || job === 'body'
  ? DAMAGE_PART_IDS.flatMap((id, i) => (LAMPS.includes(id) === (job === 'lights') ? [i] : [])) : []);

/** How much of this job there is on a car: number of tyres, or accumulated damage; 0 = nothing to do */
export function repairNeed(carId: string, job: RepairJob): number {
  const s = states.get(carId);
  if (!s) return 0;
  const [front, rear, left, right] = s.zoneDamage;
  switch (job) {
    case 'tire': return [1, 2, 4, 8].filter((bit) => s.flatTires & bit).length + (s.tireOff >= 0 ? 1 : 0);
    case 'front': return front;
    case 'suspension': return rear + left + right;
    case 'oil': return s.oilLeak ? 1 : 0;
    default: return partsOf(job).reduce((sum, i) => sum + 1 - s.health[i], job === 'body' ? s.dentCount * 0.1 : 0);
  }
}

/** One job done: for `tire` one tyre */
export function repairPart(carId: string, job: RepairJob): void {
  const s = states.get(carId);
  if (!s) return;
  if (job === 'tire') {
    if (s.tireOff >= 0) s.tireOff = -1;
    else s.flatTires &= s.flatTires - 1;
  } else if (job === 'front') s.zoneDamage[0] = 0;
  else if (job === 'suspension') s.zoneDamage.fill(0, 1);
  else if (job === 'oil') s.oilLeak = false;
  for (const i of partsOf(job)) {
    s.health[i] = 1;
    s.status[i] = PartStatus.Attached;
  }
  if (job === 'body') {
    s.dents.fill(0);
    s.dentCount = 0;
    s.dentVersion = ++dentSerial;
  }
  s.version++;
  notify();
}

/** Overwrite a car's part state (multiplayer sync); returns true if anything changed */
export function setCarDamageStatus(
  carId: string,
  kind: ObjectKind,
  status: ArrayLike<number>,
  health?: ArrayLike<number>
): boolean {
  const s = getCarDamage(carId, kind);
  let changed = false;
  for (let i = 0; i < DAMAGE_PART_COUNT && i < status.length; i++) {
    const st = status[i] | 0;
    if (st !== s.status[i]) {
      s.status[i] = st;
      changed = true;
    }
    if (health && i < health.length) s.health[i] = health[i];
  }
  if (changed) {
    s.version++;
    notify();
  }
  return changed;
}

/** Drop state of cars that no longer exist (or whose kind changed under the same id) */
export function pruneCarDamage(cars: ReadonlyArray<{ id: string; kind: ObjectKind }>): void {
  if (states.size === 0) return;
  let removed = false;
  states.forEach((s, id) => {
    const car = cars.find((c) => c.id === id);
    if (!car || car.kind !== s.kind) {
      states.delete(id);
      removed = true;
    }
  });
  if (removed) notify();
}

/**
 * Repair every car (layout reset / load). States are repaired in place rather than deleted,
 * so models that stay mounted under the same id see the version bump and put their parts
 * back; states of cars that are gone are pruned on the next objects update.
 */
export function clearAllCarDamage(): void {
  if (states.size === 0) return;
  states.forEach((_, id) => renewCar(id));
}
/** As from the factory, papers included */
export function renewCar(carId: string): void {
  const s = states.get(carId);
  if (s) {
    s.papers = PAPERS.ok;
    s.pastApplied = false;
  }
  repairCar(carId);
}

/** `keepTire`: is there anything to do for a repair on the road, see repairCar */
export function isCarDamaged(carId: string, keepTire = false): boolean {
  const s = states.get(carId);
  if (!s) return false;
  if (!keepTire && (s.tireOff >= 0 || s.noCat)) return true;
  if (s.dentCount > 0 || s.flatTires || s.oilLeak) return true;
  for (let i = 0; i < DAMAGE_PART_COUNT; i++) {
    if (s.health[i] < 1) return true;
  }
  return false;
}

/** What one flat tyre takes off the condition shown in the UI */
const FLAT_TIRE_PERCENT = 5;

/** 0..100 % overall condition for the UI */
export function carConditionPercent(carId: string): number {
  const s = states.get(carId);
  if (!s) return 100;
  let sum = 0;
  for (let i = 0; i < DAMAGE_PART_COUNT; i++) sum += s.health[i];
  let flat = 0;
  for (let i = 0; i < 4; i++) if (s.flatTires & (1 << i)) flat++;
  return Math.max(0, Math.round((sum / DAMAGE_PART_COUNT) * 100) - flat * FLAT_TIRE_PERCENT);
}

export function subscribeCarDamage(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getCarDamageVersion(): number {
  return globalVersion;
}

/** Complete, self-contained damage of one car (multiplayer sync / room snapshots) */
export interface CarDamageSnapshot {
  kind: ObjectKind;
  /** Accumulated severity per zone [front, rear, left, right] */
  zones: number[];
  /** Per part, DAMAGE_PART_IDS order */
  health: number[];
  status: number[];
  /** dentCount * DENT_STRIDE floats */
  dents: number[];
  /** Wheel without its tyre, -1 = none */
  tireOff: number;
  /** Flat tyres (bit mask). Missing = the sender knows nothing about them: keep ours */
  tires?: number;
  noCat: boolean;
  oilLeak: boolean;
  papers: number;
}

/** The latest impact, relative to now, so a receiver can launch parts the same way */
export interface CarImpactInfo {
  /** Seconds since the impact */
  age: number;
  carVx: number;
  carVz: number;
  dirX: number;
  dirZ: number;
  severity: number;
}

export function exportCarDamageState(carId: string): CarDamageSnapshot | null {
  const s = states.get(carId);
  if (!s) return null;
  return {
    kind: s.kind,
    zones: Array.from(s.zoneDamage),
    health: Array.from(s.health),
    status: Array.from(s.status),
    dents: Array.from(s.dents.subarray(0, s.dentCount * DENT_STRIDE)),
    tireOff: s.tireOff,
    tires: s.flatTires,
    noCat: s.noCat,
    oilLeak: s.oilLeak,
    papers: s.papers,
  };
}

/**
 * Overwrite a car's whole damage state with a (sanitized) snapshot from another player.
 * Parts that come off here get `opts.debris[i]` as their launch / resting pose; without it they
 * fly off like after `opts.impact`, or (no impact either) just drop beside the car.
 * Returns true if anything changed.
 */
export function importCarDamageState(
  carId: string,
  snap: CarDamageSnapshot,
  nowSec: number,
  opts?: { impact?: CarImpactInfo | null; debris?: ReadonlyArray<DebrisHint | null> }
): boolean {
  const s = getCarDamage(carId, snap.kind);
  let visible = false;
  let any = false;
  for (let i = 0; i < DAMAGE_PART_COUNT; i++) {
    const h = snap.health[i] ?? 1;
    if (s.health[i] !== h) {
      s.health[i] = h;
      any = true;
    }
    const next = snap.status[i] ?? PartStatus.Attached;
    const prev = s.status[i];
    if (next === prev) continue;
    s.status[i] = next;
    visible = true;
    const hints = (s.debrisHint ??= []);
    if (next === PartStatus.Detached) {
      const given = opts?.debris?.[i];
      hints[i] = given ? given : opts?.impact ? null : { pose: null };
    } else {
      hints[i] = null;
    }
  }
  for (let z = 0; z < DAMAGE_ZONE_COUNT; z++) {
    const v = snap.zones[z] ?? 0;
    if (s.zoneDamage[z] !== v) {
      s.zoneDamage[z] = v;
      any = true;
    }
  }
  if (s.tireOff !== snap.tireOff) {
    s.tireOff = snap.tireOff;
    visible = true;
  }
  if (s.noCat !== snap.noCat) {
    s.noCat = snap.noCat;
    visible = true;
  }
  if (s.oilLeak !== snap.oilLeak || s.papers !== snap.papers) {
    s.oilLeak = snap.oilLeak;
    s.papers = snap.papers;
    any = true;
  }
  const count = Math.min(MAX_DENTS, Math.floor(snap.dents.length / DENT_STRIDE));
  let dentsDiffer = count !== s.dentCount;
  for (let k = 0; !dentsDiffer && k < count * DENT_STRIDE; k++) {
    if (s.dents[k] !== Math.fround(snap.dents[k])) dentsDiffer = true;
  }
  if (dentsDiffer) {
    s.dents.fill(0);
    s.dents.set(snap.dents.slice(0, count * DENT_STRIDE));
    s.dentCount = count;
    s.dentVersion = ++dentSerial;
    visible = true;
  }
  if (snap.tires !== undefined && snap.tires !== s.flatTires) {
    s.flatTires = snap.tires;
    visible = true;
  }
  if (visible && opts?.impact) {
    const li = s.lastImpact;
    const im = opts.impact;
    li.time = nowSec - im.age;
    li.carVx = im.carVx;
    li.carVz = im.carVz;
    li.dirX = im.dirX;
    li.dirZ = im.dirZ;
    li.severity = im.severity;
  }
  if (visible) s.version++;
  if (visible || any) notify();
  return visible || any;
}
