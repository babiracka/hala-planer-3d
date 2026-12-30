import { CATALOG, ObjectKind } from '../types';
import {
  CarDamageSnapshot,
  CarImpactInfo,
  DAMAGE_PART_COUNT,
  DAMAGE_PART_IDS,
  DAMAGE_ZONE_COUNT,
  DEBRIS_POSE_LENGTH,
  DENT_STRIDE,
  DebrisHint,
  MAX_DENTS,
  MAX_DENT_DEPTH,
  PartStatus,
  applyCarImpact,
  exportCarDamageState,
  forEachCarDamage,
  importCarDamageState,
  peekCarDamage,
  renewCar,
  subscribeCarDamage,
} from './carDamage';
import { showCityNotice } from '../city/cityNotice';
import { crackSump, LEAK_NOTICE } from './oil';
import { isNewerDamage, type DamageStamp } from './damageStamp';
import type { DamageSyncRole, MultiplayerManager } from './multiplayer';
import { loadRoomDamage, saveRoomDamage } from './roomSession';

/**
 * Car damage sync between the players in a room.
 *
 * - Authority: whoever changed a car's damage locally (the driver who crashed, the player who
 *   hit a parked car, anyone repairing) publishes that car's COMPLETE state.
 * - Ramming a car another player drives: the attacker only sends `car_hit` to its driver, whose
 *   client applies the impact and publishes the result. (The driver can't notice it alone: the
 *   attacker's car is stopped before the two overlap on the driver's screen.)
 * - Wire: `car_damage` = one car's full state + stamp (gen, rev, origin). Full state, not deltas:
 *   applying it twice or losing an older one does no harm. The higher stamp wins, so concurrent
 *   changes converge. A repair starts a new `gen`, so damage from before it, however late, never
 *   undoes it. Repairing an intact car changes nothing and sends nothing.
 * - Host relays what it accepted and answers an outdated change with the current state. Joining
 *   guests get `car_damage_all`. The host keeps the room's damage in sessionStorage, so it
 *   survives the host's own reload.
 * - Local changes are found by diffing each car's exported state against the last one synced,
 *   so carDamage.ts needs no multiplayer hooks; remote imports update that baseline (no echo).
 */

const SEND_INTERVAL_MS = 150;
/** First send waits at least this long, so the rig has launched (and recorded) the parts that came off */
const MIN_SEND_DELAY_MS = 60;
/** Impacts / launches older than this are not replayed by receivers */
const LAUNCH_FRESH_SEC = 0.8;
/** Dents travel as integers (value * DENT_WIRE_SCALE): much smaller than doubles */
const DENT_WIRE_SCALE = 1000;
/** The same car is reported as hit again within this window (s) only if the new hit is harder */
const HIT_REPEAT_WINDOW_SEC = 0.35;
const MAX_CARS = 128;
const MAX_ID_LEN = 80;

/** Pose of a part lying in the scene (debris container space), see carDamageRig.detachedPartPose */
type DebrisPoseProvider = (carId: string, partIndex: number) => number[] | null;
let debrisPoseProvider: DebrisPoseProvider | null = null;

/** Set by CarDamageLayer: lets snapshots carry where detached parts lie */
export function setDebrisPoseProvider(provider: DebrisPoseProvider | null): void {
  debrisPoseProvider = provider;
}

interface DamageWireEntry extends DamageStamp {
  carId: string;
  kind: ObjectKind;
  zones: number[];
  /** partId -> [status, health]; parts not listed are intact */
  parts: Record<string, [number, number]>;
  /** Car-local dents, integers: see DENT_WIRE_SCALE */
  dents: number[];
  /** Wheel whose tyre is off; absent = none */
  tireOff?: number;
  /** Flat tyres, bit mask (tirePuncture.ts). Older builds leave it out; they and the room server pass it on as it is */
  tires?: number;
  /** The catalytic converter is gone; absent = it is there */
  noCat?: boolean;
  /** It leaks oil; absent = it does not */
  oilLeak?: boolean;
  /** PAPERS in carDamage.ts; absent = all in order */
  papers?: number;
  impact?: CarImpactInfo;
  /** partId -> pose (7: lying still; 13: launch with velocity), debris container space */
  debris?: Record<string, number[]>;
}

/** Ramming a car another player drives, sent to that driver */
export interface CarHit {
  carId: string;
  kind: ObjectKind;
  localDirX: number;
  localDirZ: number;
  speed: number;
  vx: number;
  vz: number;
  worldDirX: number;
  worldDirZ: number;
}

/** Kept for cars that are gone too: the same id may come back (layout reset) */
const stamps = new Map<string, DamageStamp>();
/** Signature of each car's state as last synced (sent or received); '' = intact */
const syncedSig = new Map<string, string>();

// === Sanitizing (everything from the wire or storage is untrusted) ===

function num(v: unknown, min: number, max: number, def = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def;
}

function isCarKind(kind: unknown): kind is ObjectKind {
  return typeof kind === 'string' && Object.prototype.hasOwnProperty.call(CATALOG, kind) && CATALOG[kind as ObjectKind].category === 'car';
}

function sanitizePose(raw: unknown): number[] | null {
  if (!Array.isArray(raw) || (raw.length !== 7 && raw.length !== DEBRIS_POSE_LENGTH)) return null;
  const out = new Array<number>(DEBRIS_POSE_LENGTH).fill(0);
  for (let k = 0; k < raw.length; k++) {
    const lim = k < 3 ? 200_000 : k < 7 ? 1 : 80;
    if (typeof raw[k] !== 'number' || !Number.isFinite(raw[k])) return null;
    out[k] = num(raw[k], -lim, lim);
  }
  if (Math.hypot(out[3], out[4], out[5], out[6]) < 1e-3) out[6] = 1;
  return out;
}

function sanitizeEntry(raw: unknown): DamageWireEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.carId !== 'string' || r.carId.length === 0 || r.carId.length > MAX_ID_LEN) return null;
  if (!isCarKind(r.kind)) return null;
  const zonesRaw = Array.isArray(r.zones) ? r.zones : [];
  const zones: number[] = [];
  for (let z = 0; z < DAMAGE_ZONE_COUNT; z++) zones.push(num(zonesRaw[z], 0, 1000));

  const parts: Record<string, [number, number]> = {};
  if (r.parts && typeof r.parts === 'object') {
    const keys = Object.keys(r.parts);
    if (keys.length > DAMAGE_PART_COUNT * 2) return null;
    for (const id of DAMAGE_PART_IDS) {
      const p = (r.parts as Record<string, unknown>)[id];
      if (!Array.isArray(p)) continue;
      const status = Math.round(num(p[0], 0, 2));
      parts[id] = [status, status === PartStatus.Detached ? 0 : num(p[1], 0, 1, 1)];
    }
  }

  const dentsRaw = Array.isArray(r.dents) ? r.dents : [];
  if (dentsRaw.length > MAX_DENTS * DENT_STRIDE) return null;
  const dents: number[] = [];
  const dent = (k: number, min: number, max: number, def = 0) => {
    const v = dentsRaw[k];
    return num(typeof v === 'number' ? v / DENT_WIRE_SCALE : v, min, max, def);
  };
  const dentCount = Math.floor(dentsRaw.length / DENT_STRIDE);
  for (let i = 0; i < dentCount; i++) {
    const o = i * DENT_STRIDE;
    dents.push(
      dent(o, -10, 10),
      dent(o + 1, -1, 6),
      dent(o + 2, -10, 10),
      dent(o + 3, -1, 1),
      dent(o + 4, -1, 1, 1),
      dent(o + 5, 0.05, 1.1, 0.4),
      dent(o + 6, 0, MAX_DENT_DEPTH),
      dent(o + 7, 0, 1)
    );
  }

  let impact: CarImpactInfo | undefined;
  if (r.impact && typeof r.impact === 'object') {
    const im = r.impact as Record<string, unknown>;
    impact = {
      age: num(im.age, 0, 5),
      carVx: num(im.carVx, -80, 80),
      carVz: num(im.carVz, -80, 80),
      dirX: num(im.dirX, -1, 1),
      dirZ: num(im.dirZ, -1, 1),
      severity: num(im.severity, 0, 50),
    };
  }

  let debris: Record<string, number[]> | undefined;
  if (r.debris && typeof r.debris === 'object') {
    debris = {};
    for (const id of DAMAGE_PART_IDS) {
      const pose = sanitizePose((r.debris as Record<string, unknown>)[id]);
      if (pose) debris[id] = pose;
    }
  }

  return {
    carId: r.carId,
    gen: Math.floor(num(r.gen, 0, 1e9)),
    rev: Math.floor(num(r.rev, 0, 1e9)),
    origin: typeof r.origin === 'string' ? r.origin.slice(0, MAX_ID_LEN) : '',
    kind: r.kind,
    zones,
    parts,
    dents,
    tireOff: Number.isInteger(r.tireOff) ? num(r.tireOff, -1, 3, -1) : -1,
    tires: typeof r.tires === 'number' ? Math.floor(num(r.tires, 0, 15)) : undefined,
    noCat: r.noCat === true,
    oilLeak: r.oilLeak === true,
    papers: Number.isInteger(r.papers) ? num(r.papers, 0, 2) : 0,
    impact,
    debris,
  };
}

function sanitizeHit(raw: unknown): CarHit | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.carId !== 'string' || r.carId.length === 0 || r.carId.length > MAX_ID_LEN) return null;
  if (!isCarKind(r.kind)) return null;
  return {
    carId: r.carId,
    kind: r.kind,
    localDirX: num(r.localDirX, -1, 1),
    localDirZ: num(r.localDirZ, -1, 1),
    speed: num(r.speed, 0, 80),
    vx: num(r.vx, -80, 80),
    vz: num(r.vz, -80, 80),
    worldDirX: num(r.worldDirX, -1, 1),
    worldDirZ: num(r.worldDirZ, -1, 1),
  };
}

function sanitizeSnapshot(raw: unknown): DamageWireEntry[] | null {
  if (!raw || typeof raw !== 'object') return null;
  const cars = (raw as { cars?: unknown }).cars;
  if (!Array.isArray(cars) || cars.length > MAX_CARS) return null;
  const out: DamageWireEntry[] = [];
  for (const c of cars) {
    const e = sanitizeEntry(c);
    if (e) out.push(e);
  }
  return out;
}

// === Local state <-> wire ===

/** Nothing to repair. The papers are no damage */
const isIntact = (snap: CarDamageSnapshot): boolean =>
  snap.tireOff < 0 && !snap.noCat && !snap.oilLeak && snap.dents.length === 0 && !snap.tires && snap.status.every((s) => s === PartStatus.Attached) && snap.health.every((h) => h >= 1);

/** '' for an intact car with its papers, whether it has a state or not */
function signature(snap: CarDamageSnapshot | null): string {
  return !snap || (isIntact(snap) && !snap.papers) ? '' : JSON.stringify(snap);
}

const round = (v: number, k: number) => Math.round(v * k) / k;

function toEntry(carId: string, snap: CarDamageSnapshot, stamp: DamageStamp): DamageWireEntry {
  const parts: Record<string, [number, number]> = {};
  for (let i = 0; i < DAMAGE_PART_COUNT; i++) {
    if (snap.status[i] !== PartStatus.Attached || snap.health[i] < 1) {
      parts[DAMAGE_PART_IDS[i]] = [snap.status[i], round(snap.health[i], 1e4)];
    }
  }
  return {
    carId,
    gen: stamp.gen,
    rev: stamp.rev,
    origin: stamp.origin,
    kind: snap.kind,
    zones: snap.zones.map((z) => round(z, 1e4)),
    parts,
    dents: snap.dents.map((v) => Math.round(v * DENT_WIRE_SCALE)),
    ...(snap.tireOff >= 0 ? { tireOff: snap.tireOff } : null),
    tires: snap.tires ?? 0,
    ...(snap.noCat ? { noCat: true } : null),
    ...(snap.oilLeak ? { oilLeak: true } : null),
    ...(snap.papers ? { papers: snap.papers } : null),
  };
}

function fromEntry(e: DamageWireEntry): { snap: CarDamageSnapshot; debris: (DebrisHint | null)[] | undefined } {
  const health = new Array<number>(DAMAGE_PART_COUNT).fill(1);
  const status = new Array<number>(DAMAGE_PART_COUNT).fill(PartStatus.Attached);
  let debris: (DebrisHint | null)[] | undefined;
  DAMAGE_PART_IDS.forEach((id, i) => {
    const p = e.parts[id];
    if (p) {
      status[i] = p[0];
      health[i] = p[1];
    }
    const pose = e.debris?.[id];
    if (pose && status[i] === PartStatus.Detached) {
      debris ??= [];
      debris[i] = { pose };
    }
  });
  return { snap: { kind: e.kind, zones: e.zones, health, status, dents: e.dents, tireOff: e.tireOff ?? -1, tires: e.tires, noCat: e.noCat ?? false, oilLeak: e.oilLeak ?? false, papers: e.papers ?? 0 }, debris };
}

const NO_STAMP: DamageStamp = { gen: 0, rev: 0, origin: '' };

/** Every car's damage, with the poses of detached parts lying around */
function buildSnapshot(): { cars: DamageWireEntry[] } {
  const cars: DamageWireEntry[] = [];
  forEachCarDamage((_, carId) => {
    if (cars.length >= MAX_CARS) return;
    const snap = exportCarDamageState(carId);
    if (!snap) return;
    const entry = toEntry(carId, snap, stamps.get(carId) ?? NO_STAMP);
    for (let i = 0; i < DAMAGE_PART_COUNT; i++) {
      if (snap.status[i] !== PartStatus.Detached) continue;
      const pose = debrisPoseProvider?.(carId, i);
      if (pose && pose.length >= 7) (entry.debris ??= {})[DAMAGE_PART_IDS[i]] = pose.slice(0, 7).map((v) => round(v, 1e4));
    }
    cars.push(entry);
  });
  return { cars };
}

// === Sync ===

let applyingRemote = false;

function markSynced(carId: string): void {
  syncedSig.set(carId, signature(exportCarDamageState(carId)));
}

/** A remote car state: apply it if it is newer than ours. Returns true if applied. */
function applyEntry(e: DamageWireEntry, force: boolean): boolean {
  const stamp = { gen: e.gen, rev: e.rev, origin: e.origin };
  if (!force && !isNewerDamage(stamp, stamps.get(e.carId))) return false;
  const { snap, debris } = fromEntry(e);
  // An older build says nothing about tyres: only its repair (a new gen) or a whole room's state clears them
  if (force || e.gen !== (stamps.get(e.carId)?.gen ?? 0)) snap.tires ??= 0;
  applyingRemote = true;
  try {
    importCarDamageState(e.carId, snap, performance.now() / 1000, { impact: e.impact ?? null, debris });
  } finally {
    applyingRemote = false;
  }
  stamps.set(e.carId, stamp);
  markSynced(e.carId);
  return true;
}

/** The room's damage replaces ours entirely: cars it doesn't mention are intact */
function applySnapshot(entries: DamageWireEntry[]): void {
  const listed = new Set<string>();
  stamps.clear();
  for (const e of entries) {
    listed.add(e.carId);
    applyEntry(e, true);
  }
  const stale: string[] = [];
  forEachCarDamage((_, carId) => {
    if (!listed.has(carId)) stale.push(carId);
  });
  applyingRemote = true;
  try {
    for (const carId of stale) renewCar(carId);
  } finally {
    applyingRemote = false;
  }
  for (const carId of stale) markSynced(carId);
}

let sendHit: ((hit: CarHit) => void) | null = null;
const recentHits = new Map<string, { time: number; speed: number }>();

/** We rammed a car another player drives: its driver decides what that does to it */
export function reportRemoteCarHit(hit: CarHit): void {
  const now = performance.now() / 1000;
  const last = recentHits.get(hit.carId);
  if (last && now - last.time < HIT_REPEAT_WINDOW_SEC && hit.speed <= last.speed) return;
  recentHits.set(hit.carId, { time: now, speed: hit.speed });
  sendHit?.(hit);
}

export interface DamageSync {
  /** Host coming back after a reload: the room's damage as it was. Call once its layout is restored. */
  restoreHostedRoom: (roomCode: string) => void;
  detach: () => void;
}

/** Wire car damage into a multiplayer manager. Call once, right after the manager is created. */
export function attachDamageSync(manager: MultiplayerManager): DamageSync {
  let role: DamageSyncRole | null = null;
  /** Local changes may be published. Guest: only after the room's damage (car_damage_all) arrived */
  let ready = false;
  let sendTimer: number | null = null;
  let persistTimer: number | null = null;
  let lastSendAt = 0;
  let sentCount = 0;

  const persist = () => {
    persistTimer = null;
    const roomCode = manager.getRoomCode();
    if (role === 'host' && roomCode) saveRoomDamage(roomCode, buildSnapshot());
  };
  const schedulePersist = () => {
    if (role === 'host' && persistTimer === null) persistTimer = window.setTimeout(persist, 500);
  };

  const flush = () => {
    sendTimer = null;
    lastSendAt = performance.now();
    if (!ready) return;
    const origin = manager.getLocalPeerId() ?? '';
    const nowSec = performance.now() / 1000;
    // Cars pruned with the layout (on every peer alike)
    for (const carId of Array.from(syncedSig.keys())) {
      if (!peekCarDamage(carId)) syncedSig.delete(carId);
    }
    forEachCarDamage((state, carId) => {
      const snap = exportCarDamageState(carId);
      if (!snap) return;
      const sig = signature(snap);
      if (sig === (syncedSig.get(carId) ?? '')) return;
      syncedSig.set(carId, sig);
      const prev = stamps.get(carId) ?? NO_STAMP;
      const stamp = isIntact(snap) ? { gen: prev.gen + 1, rev: 0, origin } : { gen: prev.gen, rev: prev.rev + 1, origin };
      stamps.set(carId, stamp);
      const entry = toEntry(carId, snap, stamp);
      const li = state.lastImpact;
      if (sig !== '' && nowSec - li.time < LAUNCH_FRESH_SEC) {
        entry.impact = {
          age: round(nowSec - li.time, 1e3),
          carVx: round(li.carVx, 1e3),
          carVz: round(li.carVz, 1e3),
          dirX: round(li.dirX, 1e4),
          dirZ: round(li.dirZ, 1e4),
          severity: round(li.severity, 1e4),
        };
      }
      // Parts that just flew off here: the receivers launch them the same way
      state.lastLaunch?.forEach((launch, i) => {
        if (!launch || snap.status[i] !== PartStatus.Detached || nowSec - launch.time > LAUNCH_FRESH_SEC) return;
        (entry.debris ??= {})[DAMAGE_PART_IDS[i]] = launch.pose.map((v) => round(v, 1e4));
      });
      sentCount++;
      manager.sendCarDamage(entry);
    });
    schedulePersist();
  };

  const onLocalChange = () => {
    if (applyingRemote || !ready || sendTimer !== null) return;
    const wait = Math.max(MIN_SEND_DELAY_MS, lastSendAt + SEND_INTERVAL_MS - performance.now());
    sendTimer = window.setTimeout(flush, wait);
  };

  const onRemoteDamage = (data: unknown): { accepted: boolean; current?: unknown } => {
    const e = sanitizeEntry(data);
    if (!e) return { accepted: false };
    if (applyEntry(e, false)) {
      schedulePersist();
      return { accepted: true };
    }
    // Outdated: what the car really looks like. No state = the car is intact (or gone)
    const snap = exportCarDamageState(e.carId) ?? fromEntry({ ...e, zones: [0, 0, 0, 0], parts: {}, dents: [], tireOff: -1, noCat: false, oilLeak: false, papers: 0 }).snap;
    return { accepted: false, current: toEntry(e.carId, snap, stamps.get(e.carId) ?? NO_STAMP) };
  };

  manager.setDamageSyncHandler({
    onRoleChange: (next) => {
      // A host's peer reports "open" again after regaining the signaling server
      if (next === 'host' && role === 'host') return;
      role = next;
      ready = next === 'host';
      if (ready) {
        // What the hall looks like now is the room's starting point
        forEachCarDamage((_, carId) => markSynced(carId));
        schedulePersist();
      }
    },
    onRemoteDamage,
    onDamageSnapshot: (data) => {
      const entries = sanitizeSnapshot(data);
      if (!entries) return;
      applySnapshot(entries);
      ready = true;
    },
    getDamageSnapshot: buildSnapshot,
    onCarHit: (data) => {
      const h = sanitizeHit(data);
      if (!h) return;
      const nowSec = performance.now() / 1000;
      applyCarImpact(h.carId, h.kind, h.localDirX, h.localDirZ, h.speed, nowSec, h.vx, h.vz, h.worldDirX, h.worldDirZ);
      if (crackSump(h.carId, h.kind, h.localDirZ, h.speed)) showCityNotice(LEAK_NOTICE);
    },
  });
  sendHit = (hit) => manager.sendCarHit(hit.carId, hit);
  const unsubscribe = subscribeCarDamage(onLocalChange);

  // Reload: store where the parts lie now (the last change was saved while they still flew)
  window.addEventListener('pagehide', persist);

  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__damageSync = {
      snapshot: buildSnapshot,
      stamps: () => Object.fromEntries(stamps),
      ready: () => ready,
      role: () => role,
      sent: () => sentCount,
      /** Feed a packet in as if it came from another player */
      inject: onRemoteDamage,
    };
  }

  return {
    restoreHostedRoom: (roomCode) => {
      const stored = sanitizeSnapshot(loadRoomDamage(roomCode));
      if (stored) applySnapshot(stored);
    },
    detach: () => {
      window.removeEventListener('pagehide', persist);
      if (sendTimer !== null) window.clearTimeout(sendTimer);
      if (persistTimer !== null) {
        window.clearTimeout(persistTimer);
        persist();
      }
      unsubscribe();
      sendHit = null;
      manager.setDamageSyncHandler(null);
    },
  };
}
