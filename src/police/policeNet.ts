import { isInWorld } from '../city/bounds';
import { CATALOG, type SceneObject } from '../types';
import type { MultiplayerPlayer } from '../utils/multiplayer';
import { trafficClock } from '../traffic/trafficSim';
import { zoneRecords, ZONES } from '../speedzone/zones';
import { MAX_KMH } from '../utils/speedRecords';
import { radarRecords, RADARS } from './radars';
import { layStrip, strips } from './roadblock';
import { makeUnit, policeModel, units } from './units';

/**
 * Chases and speed records travel as extra rows of the traffic's `cars`: the room server passes on any rows of
 * numbers up to ten long, and builds that do not know these drop them for their length and their key.
 *   chase:  [CHASE + sender's slot * 8 + car, x, z, y, yaw, vx, vz, van]
 *   spikes: [SPIKES + sender's slot, x, z, y, yaw, half of the width]
 *   record: [RECORD + sender's slot, camera, km/h, place of the car in CATALOG]
 *   zone:   [ZONE + sender's slot, average speed check, km/h, place of the car in CATALOG]
 */
export type PoliceRow = number[];
const CHASE = 65536 * 64;
const RECORD = CHASE + 8192;
const SPIKES = RECORD + 8192;
const ZONE = SPIKES + 8192;
const SLOTS = 64;
const KINDS = Object.keys(CATALOG) as Array<keyof typeof CATALOG>;
/** Nothing heard of a car for this long: it is gone (s) */
const SILENT = 1.6;
const REPEAT = 20;

let players: readonly MultiplayerPlayer[] = [];
let localId: string | null = null;
export function setPoliceRoster(list: readonly MultiplayerPlayer[], local: string | null): void { players = list; localId = local; }

const r2 = (v: number): number => Math.round(v * 100) / 100;
const kindOf = (car: string): number => Math.max(0, KINDS.findIndex((k) => CATALOG[k].shortName === car));
export const carLabel = (objects: readonly SceneObject[], id: string | null): string => {
  const o = objects.find((c) => c.id === id);
  return o ? CATALOG[o.kind].shortName : '';
};

const fresh: Array<{ key: number; place: number; kmh: number; car: string }> = [];
let nextRepeat = 0;
let turn = 0;
/** Our own new record, for the others */
export const tellRecord = (place: number, kmh: number, car: string): void => { if (localId) fresh.push({ key: RECORD, place, kmh, car }); };
export const tellZone = (place: number, kmh: number, car: string): void => { if (localId) fresh.push({ key: ZONE, place, kmh, car }); };

/** What the others should know now */
export function takePoliceRows(): PoliceRow[] {
  const slot = players.find((p) => p.peerId === localId)?.slot;
  if (slot === undefined || slot >= SLOTS) return [];
  const out: PoliceRow[] = [];
  let n = 0;
  units.forEach((u) => {
    if ((u.role === 'chase' || u.role === 'block') && n < 8) out.push([CHASE + slot * 8 + n++, r2(u.x), r2(u.z), r2(u.y), r2(u.yaw), r2(u.vx), r2(u.vz), u.model === policeModel(true) ? 1 : 0]);
  });
  const own = strips.get('own');
  if (own) out.push([SPIKES + slot, r2(own.x), r2(own.z), r2(own.y), r2(own.yaw), r2(own.half)]);
  const now = trafficClock();
  // Again now and then, a few at a time, for those who came later
  if (now >= nextRepeat || nextRepeat - now > REPEAT) {
    nextRepeat = now + REPEAT;
    const all = [...zoneRecords.own().map((r) => ({ key: ZONE, ...r })), ...radarRecords.own().map((r) => ({ key: RECORD, ...r }))];
    for (let i = 0; i < Math.min(8, all.length); i++) fresh.push(all[turn++ % all.length]);
  }
  for (const f of fresh.splice(0, 8)) out.push([f.key + slot, f.place, f.kmh, kindOf(f.car)]);
  return out;
}

/** Untrusted list from the network: only the rows of the police, checked */
export function sanitizePoliceRows(raw: unknown): PoliceRow[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 40).filter((row): row is PoliceRow => {
    if (!Array.isArray(row) || !row.every((v) => typeof v === 'number' && Number.isFinite(v)) || !Number.isInteger(row[0])) return false;
    if (row.length === 8) {
      return row[0] >= CHASE && row[0] < CHASE + SLOTS * 8 && isInWorld(row[1], row[2]) && Math.abs(row[3]) < 1000 && Math.abs(row[4]) < 1000
        && Math.abs(row[5]) < 120 && Math.abs(row[6]) < 120;
    }
    if (row.length === 6) {
      return row[0] >= SPIKES && row[0] < SPIKES + SLOTS && isInWorld(row[1], row[2]) && Math.abs(row[3]) < 1000 && Math.abs(row[4]) < 1000 && row[5] > 0 && row[5] < 10;
    }
    const known = row[0] >= ZONE ? row[0] < ZONE + SLOTS && ZONES[row[1]] : row[0] >= RECORD && row[0] < RECORD + SLOTS && RADARS[row[1]];
    return row.length === 4 && !!known && row[2] > 0 && row[2] <= MAX_KMH && KINDS[row[3]] !== undefined;
  });
}

export function applyPoliceRows(rows: PoliceRow[]): void {
  const now = trafficClock();
  for (const row of rows) {
    if (row.length === 4) {
      const zone = row[0] >= ZONE;
      const who = players.find((p) => p.slot === row[0] - (zone ? ZONE : RECORD));
      const kmh = zone ? Math.round(row[2] * 10) / 10 : Math.round(row[2]);
      if (who && who.peerId !== localId) (zone ? zoneRecords : radarRecords).add(row[1], { name: who.nickname, kmh, car: CATALOG[KINDS[row[3]]].shortName, me: false });
      continue;
    }
    if (row.length === 6) {
      layStrip(`g${row[0] - SPIKES}`, { x: row[1], z: row[2], y: row[3], yaw: row[4], half: row[5] }, now, true);
      continue;
    }
    const [key, x, z, y, yaw, vx, vz, van] = row;
    const id = `police:g${key - CHASE}`;
    const u = units.get(id) ?? makeUnit(id, 'guest', policeModel(van === 1), x, z, y, yaw, now);
    // What it is off by is worked off as a shove over the next quarter of a second
    const [dx, dz] = [x - u.x, z - u.z];
    const far = Math.hypot(dx, dz) > 12;
    if (far) { u.x = x; u.z = z; u.y = y; u.yaw = yaw; }
    u.px = far ? 0 : dx * 4;
    u.pz = far ? 0 : dz * 4;
    u.vx = vx; u.vz = vz;
    u.at = yaw;
    u.since = now;
  }
}

/** Spikes of the others go when nothing is heard of them */
export function stepStrips(now: number): void {
  strips.forEach((s, id) => { if (s.guest && now - s.since > SILENT) strips.delete(id); });
}

export function stepGuest(id: string, dt: number, now: number): void {
  const u = units.get(id)!;
  if (now - u.since > SILENT) { units.delete(id); return; }
  const k = now - u.since < 0.25 ? 1 : 0;
  u.x += (u.vx + u.px * k) * dt;
  u.z += (u.vz + u.pz * k) * dt;
  u.yaw += Math.atan2(Math.sin(u.at - u.yaw), Math.cos(u.at - u.yaw)) * Math.min(1, dt * 8);
}
