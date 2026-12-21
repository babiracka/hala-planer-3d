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
  exportCarDamageState,
  forEachCarDamage,
  importCarDamageState,
  peekCarDamage,
  repairCar,
  subscribeCarDamage,
} from './carDamage';
import type { MultiplayerManager } from './multiplayer';
import { loadRoomSession } from './roomSession';

/**
 * Car damage sync between the players in a room.
 *
 * - Authority: whoever changed a car's damage locally (the driver who crashed, the player who
 *   hit a parked car, anyone pressing "Napraw") publishes that car's COMPLETE state. Impacts
 *   are only counted by the player driving the car that collided (Scene.tsx skips cars that
 *   another player drives), so one crash is never counted twice.
 * - Wire: `car_damage` = one car's full state + (rev, origin). Full state, not deltas: applying
 *   it twice or losing an older one does no harm. Higher (rev, origin) wins, so concurrent
 *   changes to one car converge to the same state everywhere.
 * - Host relays every change and hands joining guests `car_damage_all` (also after a reload).
 *   The host keeps the room's damage in sessionStorage, so it survives the host's own reload.
 * - Local changes are found by diffing each car's exported state against the last one synced,
 *   so carDamage.ts needs no multiplayer hooks; remote imports update that baseline (no echo).
 */

const SEND_INTERVAL_MS = 150;
/** First send waits at least this long, so the rig has launched (and recorded) the parts that came off */
const MIN_SEND_DELAY_MS = 60;
/** Impacts / launches older than this are not replayed by receivers */
const LAUNCH_FRESH_SEC = 0.8;
const STORAGE_KEY = 'smardzow_room_damage_v1';
const MAX_CARS = 64;
const MAX_ID_LEN = 80;

/** Pose of a part lying in the scene (debris container space), see carDamageRig.detachedPartPose */
type DebrisPoseProvider = (carId: string, partIndex: number) => number[] | null;
let debrisPoseProvider: DebrisPoseProvider | null = null;

/** Set by CarDamageLayer: lets snapshots carry where detached parts lie */
export function setDebrisPoseProvider(provider: DebrisPoseProvider | null): void {
  debrisPoseProvider = provider;
}

interface DamageWireEntry {
  carId: string;
  rev: number;
  origin: string;
  kind: ObjectKind;
  zones: number[];
  /** partId -> [status, health]; parts not listed are intact */
  parts: Record<string, [number, number]>;
  dents: number[];
  impact?: CarImpactInfo;
  /** partId -> pose (7: lying still; 13: launch with velocity), debris container space */
  debris?: Record<string, number[]>;
}

interface RevStamp {
  rev: number;
  origin: string;
}

const revs = new Map<string, RevStamp>();
/** Signature of each car's state as last synced (sent or received) */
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
    const lim = k < 3 ? 5000 : k < 7 ? 1 : 80;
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
  const dentCount = Math.floor(dentsRaw.length / DENT_STRIDE);
  for (let i = 0; i < dentCount; i++) {
    const o = i * DENT_STRIDE;
    dents.push(
      num(dentsRaw[o], -10, 10),
      num(dentsRaw[o + 1], -1, 6),
      num(dentsRaw[o + 2], -10, 10),
      num(dentsRaw[o + 3], -1, 1),
      num(dentsRaw[o + 4], -1, 1, 1),
      num(dentsRaw[o + 5], 0.05, 1.1, 0.4),
      num(dentsRaw[o + 6], 0, MAX_DENT_DEPTH),
      num(dentsRaw[o + 7], 0, 1)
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
    rev: Math.floor(num(r.rev, 0, 1e9)),
    origin: typeof r.origin === 'string' ? r.origin.slice(0, MAX_ID_LEN) : '',
    kind: r.kind,
    zones,
    parts,
    dents,
    impact,
    debris,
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

function signature(snap: CarDamageSnapshot | null): string {
  return snap ? JSON.stringify(snap) : '';
}

const round = (v: number, k: number) => Math.round(v * k) / k;

function toEntry(carId: string, snap: CarDamageSnapshot, stamp: RevStamp): DamageWireEntry {
  const parts: Record<string, [number, number]> = {};
  for (let i = 0; i < DAMAGE_PART_COUNT; i++) {
    if (snap.status[i] !== PartStatus.Attached || snap.health[i] < 1) {
      parts[DAMAGE_PART_IDS[i]] = [snap.status[i], round(snap.health[i], 1e4)];
    }
  }
  return {
    carId,
    rev: stamp.rev,
    origin: stamp.origin,
    kind: snap.kind,
    zones: snap.zones.map((z) => round(z, 1e4)),
    parts,
    dents: snap.dents,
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
  return { snap: { kind: e.kind, zones: e.zones, health, status, dents: e.dents }, debris };
}

function newer(a: RevStamp, b: RevStamp | undefined): boolean {
  if (!b) return true;
  return a.rev > b.rev || (a.rev === b.rev && a.origin > b.origin);
}

/** Every car's damage, with the poses of detached parts lying around */
function buildSnapshot(): { cars: DamageWireEntry[] } {
  const cars: DamageWireEntry[] = [];
  forEachCarDamage((_, carId) => {
    if (cars.length >= MAX_CARS) return;
    const snap = exportCarDamageState(carId);
    if (!snap) return;
    const entry = toEntry(carId, snap, revs.get(carId) ?? { rev: 0, origin: '' });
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
  const stamp = { rev: e.rev, origin: e.origin };
  if (!force && !newer(stamp, revs.get(e.carId))) return false;
  const { snap, debris } = fromEntry(e);
  applyingRemote = true;
  try {
    importCarDamageState(e.carId, snap, performance.now() / 1000, { impact: e.impact ?? null, debris });
  } finally {
    applyingRemote = false;
  }
  revs.set(e.carId, stamp);
  markSynced(e.carId);
  return true;
}

/** The room's damage replaces ours entirely: cars it doesn't mention are intact */
function applySnapshot(entries: DamageWireEntry[]): void {
  const listed = new Set<string>();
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
    for (const carId of stale) repairCar(carId);
  } finally {
    applyingRemote = false;
  }
  for (const carId of stale) {
    revs.delete(carId);
    markSynced(carId);
  }
}

function loadStoredSnapshot(roomCode: string): DamageWireEntry[] | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { roomCode?: unknown; snapshot?: unknown };
    if (!parsed || parsed.roomCode !== roomCode) return null;
    return sanitizeSnapshot(parsed.snapshot);
  } catch {
    return null;
  }
}

/**
 * Wire car damage into a multiplayer manager. Returns the cleanup.
 * Call once, right after the manager is created (before a stored room is resumed).
 */
export function attachDamageSync(manager: MultiplayerManager): () => void {
  /** Room the current baseline belongs to; null = not in a room */
  let room: string | null = null;
  /** Guest: got the room's damage (car_damage_all) since joining */
  let ready = false;
  let sendTimer: number | null = null;
  let persistTimer: number | null = null;
  let lastSendAt = 0;

  /** Notice entering / leaving a room: a host's current damage becomes the room's baseline */
  const refreshRoom = (): string | null => {
    const code = manager.isInRoom() ? manager.getRoomCode() : null;
    if (code !== room) {
      room = code;
      ready = code !== null && manager.isRoomHost();
      if (ready) forEachCarDamage((_, carId) => markSynced(carId));
    }
    return room;
  };

  /** `atUnload`: the manager may already have dropped its peer, use the room known so far */
  const persist = (atUnload = false) => {
    persistTimer = null;
    const code = atUnload ? room : refreshRoom();
    if (!code || !manager.isHostRole()) return;
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ roomCode: code, snapshot: buildSnapshot() }));
    } catch {
      // ignore (quota / private mode)
    }
  };
  const schedulePersist = () => {
    if (persistTimer === null) persistTimer = window.setTimeout(() => persist(), 500);
  };

  const flush = () => {
    sendTimer = null;
    lastSendAt = performance.now();
    if (!refreshRoom() || !ready) return;
    const origin = manager.getLocalPeerId() ?? '';
    const nowSec = performance.now() / 1000;
    // Forget cars whose state is gone (pruned with the layout on every peer alike)
    for (const carId of Array.from(syncedSig.keys())) {
      if (!peekCarDamage(carId)) {
        syncedSig.delete(carId);
        revs.delete(carId);
      }
    }
    forEachCarDamage((state, carId) => {
      const snap = exportCarDamageState(carId);
      if (!snap) return;
      const sig = signature(snap);
      if (sig === syncedSig.get(carId)) return;
      syncedSig.set(carId, sig);
      const stamp = { rev: (revs.get(carId)?.rev ?? 0) + 1, origin };
      revs.set(carId, stamp);
      const entry = toEntry(carId, snap, stamp);
      const li = state.lastImpact;
      if (nowSec - li.time < LAUNCH_FRESH_SEC) {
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
      manager.sendCarDamage(entry);
    });
    schedulePersist();
  };

  const onLocalChange = () => {
    if (applyingRemote) return;
    if (!refreshRoom()) return;
    if (sendTimer !== null) return;
    const wait = Math.max(MIN_SEND_DELAY_MS, lastSendAt + SEND_INTERVAL_MS - performance.now());
    sendTimer = window.setTimeout(flush, wait);
  };

  manager.setDamageSyncHandler({
    onRemoteDamage: (data) => {
      refreshRoom();
      const e = sanitizeEntry(data);
      if (e && applyEntry(e, false)) schedulePersist();
    },
    onDamageSnapshot: (data) => {
      refreshRoom();
      const entries = sanitizeSnapshot(data);
      if (!entries) return;
      applySnapshot(entries);
      ready = true;
    },
    getDamageSnapshot: () => {
      refreshRoom();
      return buildSnapshot();
    },
  });
  const unsubscribe = subscribeCarDamage(onLocalChange);

  // Host coming back after a reload: the room's damage as it was (guests get it on rejoin)
  const session = loadRoomSession();
  if (session?.role === 'host') {
    const stored = loadStoredSnapshot(session.roomCode);
    if (stored) applySnapshot(stored);
  }

  // Reload: store where the parts lie now (the last change was saved while they still flew)
  const onPageHide = () => {
    if (persistTimer !== null) window.clearTimeout(persistTimer);
    persist(true);
  };
  window.addEventListener('pagehide', onPageHide);

  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__damageSync = {
      snapshot: buildSnapshot,
      revs: () => Object.fromEntries(revs),
      ready: () => ready,
    };
  }

  return () => {
    window.removeEventListener('pagehide', onPageHide);
    if (sendTimer !== null) window.clearTimeout(sendTimer);
    if (persistTimer !== null) {
      window.clearTimeout(persistTimer);
      persist();
    }
    unsubscribe();
    manager.setDamageSyncHandler(null);
  };
}
