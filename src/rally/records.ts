import type { RaceDriver, RaceRoute } from '../race/types';
import { totalMs } from '../race/engine';
import { trailOf } from '../offroad/trails';
import { stageKey } from './stages';
import { isRealRun } from '../utils/realDriveSettings';
import { modeKey } from '../mode/gameMode';

const keyOf = (route: RaceRoute): string => { const trail = trailOf(route); return trail ? `trail:${trail.id}` : stageKey(route); };

/** Best times on the stages and the off-road trails, on this device */
export interface StageRecord { ms: number; splits: number[] }
const KEY = modeKey('planer_hali_rally_records_v1');
const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

function read(): Record<string, StageRecord> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, StageRecord>;
    return Object.fromEntries(Object.entries(raw).filter(([, r]) => ok(r?.ms) && Array.isArray(r.splits) && r.splits.every(ok)));
  } catch {
    return {};
  }
}

export const getRecord = (route: RaceRoute): StageRecord | null => read()[keyOf(route)] ?? null;

/** True: a new record */
export function saveRecord(route: RaceRoute, d: RaceDriver): boolean {
  const ms = totalMs(d);
  if (!ms || isRealRun()) return false;
  const splits = route.legs ? [] : d.splits ?? [];
  const all = read();
  const key = keyOf(route);
  if (all[key] && all[key].ms <= ms) return false;
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...all, [key]: { ms, splits } }));
  } catch { /* no storage */ }
  return true;
}
