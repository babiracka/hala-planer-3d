import { decodeRun, encodeRun, HASH_KEY, type GhostRun } from '../ghost/format';
import { isRealRun } from '../utils/realDriveSettings';
import { modeKey } from '../mode/gameMode';

/** Best results on each course, in this browser only, with the best run as the leader in the format of the ghost links */
export interface TandemRecord {
  lead: number;
  chase: number;
  /** Both runs of a match in a room */
  pair: number;
  /** Both runs alone */
  solo: number;
  ghost?: string;
}

const KEY = modeKey('planer_hali_tandem_v1');
const EMPTY: TandemRecord = { lead: 0, chase: 0, pair: 0, solo: 0 };

function read(): Record<string, Partial<TandemRecord>> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return typeof raw === 'object' && raw !== null ? raw as Record<string, Partial<TandemRecord>> : {};
  } catch { return {}; }
}
export function getRecord(place: string): TandemRecord {
  const r = read()[place];
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  return r ? { lead: n(r.lead), chase: n(r.chase), pair: n(r.pair), solo: n(r.solo), ghost: typeof r.ghost === 'string' ? r.ghost : undefined } : EMPTY;
}
function write(place: string, next: Partial<TandemRecord>): void {
  try { localStorage.setItem(KEY, JSON.stringify({ ...read(), [place]: { ...getRecord(place), ...next } })); } catch { /* private mode */ }
}

/** True = a new record */
export function noteResult(place: string, what: 'lead' | 'chase' | 'pair' | 'solo', points: number): boolean {
  if (isRealRun() || points <= getRecord(place)[what]) return false;
  write(place, { [what]: points });
  return true;
}

export async function saveGhost(run: GhostRun): Promise<void> {
  if (isRealRun()) return;
  try { write(run.place, { ghost: (await encodeRun(run, '')).slice(HASH_KEY.length + 2) }); } catch { /* an old browser */ }
}
export async function loadGhost(place: string): Promise<GhostRun | null> {
  const { ghost } = getRecord(place);
  if (!ghost) return null;
  try {
    const run = await decodeRun(ghost);
    return run.place === place ? run : null;
  } catch { return null; }
}
