/** `me`: ours, whatever our nickname was then */
export interface SpeedRecord { name: string; kmh: number; car: string; me: boolean }

/** Our own best is kept below them too */
const KEPT = 8;
export const MAX_KMH = 500;

/** Lists of the fastest, one for each of `count` numbered places, kept on this device under `key` */
export interface RecordBook {
  of: (place: number) => readonly SpeedRecord[];
  ownBest: (place: number) => number | null;
  /** Everybody once, with their best. True when it changed the list */
  add: (place: number, entry: SpeedRecord) => boolean;
  own: () => Array<{ place: number; kmh: number; car: string }>;
  version: () => number;
  subscribe: (fn: () => void) => () => void;
}

export function makeRecordBook(key: string, count: number): RecordBook {
  let records = new Map<number, SpeedRecord[]>();
  let version = 0;
  const listeners = new Set<() => void>();
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, unknown>;
    for (const [id, rows] of Object.entries(raw)) {
      if (!(Number(id) >= 0 && Number(id) < count) || !Array.isArray(rows)) continue;
      records.set(Number(id), rows.slice(0, KEPT + 1).flatMap((r): SpeedRecord[] => (Array.isArray(r) && typeof r[0] === 'string' && Number.isFinite(r[1]) && typeof r[2] === 'string'
        ? [{ name: r[0].slice(0, 32), kmh: Math.max(0, Math.min(MAX_KMH, r[1])), car: r[2].slice(0, 40), me: r[3] === 1 }] : [])));
    }
  } catch { records = new Map(); }

  const of = (place: number): readonly SpeedRecord[] => records.get(place) ?? [];
  return {
    of,
    ownBest: (place) => of(place).find((r) => r.me)?.kmh ?? null,
    add(place, entry) {
      const list = of(place);
      const old = list.find((r) => (entry.me ? r.me : !r.me && r.name === entry.name));
      if (old && old.kmh >= entry.kmh) return false;
      const next = [...list.filter((r) => r !== old), entry].sort((a, b) => b.kmh - a.kmh).filter((r, i) => i < KEPT || r.me);
      if (!next.includes(entry)) return false;
      records.set(place, next);
      version++;
      try {
        localStorage.setItem(key, JSON.stringify(Object.fromEntries(Array.from(records, ([id, rows]) => [id, rows.map((r) => [r.name, r.kmh, r.car, r.me ? 1 : 0])]))));
      } catch { /* for this session only */ }
      listeners.forEach((fn) => fn());
      return true;
    },
    own: () => Array.from(records).flatMap(([place, rows]) => rows.filter((r) => r.me).map(({ kmh, car }) => ({ place, kmh, car }))),
    version: () => version,
    subscribe(fn) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
  };
}
