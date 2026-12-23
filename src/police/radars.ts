import data from './radars.json';

/** Speed cameras: fixed places (scripts/city/build-radars.mjs) with a list of the fastest passes each, kept on this device */
export interface Radar {
  id: number;
  name: string;
  /** On the lane it stands next to; height above the yard of the hall; heading of that lane */
  x: number; z: number; y: number; yaw: number;
  limit: number;
}
/** `me`: ours, whatever our nickname was then */
export interface SpeedRecord { name: string; kmh: number; car: string; me: boolean }

export const RADARS: readonly Radar[] = (data as unknown as Array<[string, number, number, number, number, number]>)
  .map(([name, x, z, y, yaw, limit], id) => ({ id, name, x, z, y, yaw, limit }));

const KEY = 'planer_hali_fotoradary_v1';
const KEPT = 8;
export const MAX_KMH = 500;
let records = new Map<number, SpeedRecord[]>();
let version = 0;
const listeners = new Set<() => void>();

try {
  const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
  for (const [id, rows] of Object.entries(raw)) {
    if (!RADARS[Number(id)] || !Array.isArray(rows)) continue;
    records.set(Number(id), rows.slice(0, KEPT).flatMap((r): SpeedRecord[] => (Array.isArray(r) && typeof r[0] === 'string' && Number.isFinite(r[1]) && typeof r[2] === 'string'
      ? [{ name: r[0].slice(0, 32), kmh: Math.max(0, Math.min(MAX_KMH, r[1])), car: r[2].slice(0, 40), me: r[3] === 1 }] : [])));
  }
} catch { records = new Map(); }

export const recordsOf = (radar: number): readonly SpeedRecord[] => records.get(radar) ?? [];
export const ownBest = (radar: number): number | null => recordsOf(radar).find((r) => r.me)?.kmh ?? null;
export const recordsVersion = (): number => version;
export function subscribeRecords(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** Everybody once, with their fastest pass. True when it changed the list */
export function addRecord(radar: number, entry: SpeedRecord): boolean {
  const list = recordsOf(radar);
  const old = list.find((r) => (entry.me ? r.me : !r.me && r.name === entry.name));
  if (old && old.kmh >= entry.kmh) return false;
  const next = [...list.filter((r) => r !== old), entry].sort((a, b) => b.kmh - a.kmh).slice(0, KEPT);
  if (!next.includes(entry)) return false;
  records.set(radar, next);
  version++;
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(Array.from(records, ([id, rows]) => [id, rows.map((r) => [r.name, r.kmh, r.car, r.me ? 1 : 0])]))));
  } catch { /* for this session only */ }
  listeners.forEach((fn) => fn());
  return true;
}
export const ownRecords = (): Array<{ radar: number; kmh: number; car: string }> =>
  Array.from(records).flatMap(([radar, rows]) => rows.filter((r) => r.me).map(({ kmh, car }) => ({ radar, kmh, car })));
