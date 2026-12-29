import { liveFuelOf } from '../fuel/fuelState';
import { CATALOG, SceneObject } from '../types';
import { sanitizeLayoutPayload } from './sanitizeLayout';
import { modeKey } from '../mode/gameMode';

export const AUTOSAVE_STORAGE_KEY = modeKey('planer_hali_autosaves_v1');
export const MAX_AUTOSAVES = 10;
export const AUTOSAVE_MP_INTERVAL_MS = 2 * 60 * 1000; // 2 min in multiplayer room
export const AUTOSAVE_SOLO_INTERVAL_MS = 5 * 60 * 1000; // 5 min outside room (1player)

export interface AutosaveEntry {
  id: string;
  /** "<roomCode>_<YYYY-MM-DD_HH-MM-SS>" or "1player_<YYYY-MM-DD_HH-MM-SS>" */
  name: string;
  /** Active room code or "1player" */
  room: string;
  savedAt: string;
  objects: SceneObject[];
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatAutosaveTimestamp(date = new Date()): string {
  return (
    `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}_` +
    `${pad2(date.getHours())}-${pad2(date.getMinutes())}-${pad2(date.getSeconds())}`
  );
}

export function buildAutosaveName(roomCode: string | null, date = new Date()): string {
  const prefix = roomCode && roomCode.trim() ? roomCode.trim() : '1player';
  return `${prefix}_${formatAutosaveTimestamp(date)}`;
}

/**
 * Snapshot every map object with explicit car colors, tuning, and any live driven pose,
 * so JSON exports and autosaves always preserve full car & map configuration.
 */
export function snapshotObjectsForSave(
  objects: SceneObject[],
  getLivePose?: (carId: string) => { x: number; z: number; rotY: number } | null
): SceneObject[] {
  return objects.map((obj) => {
    const spec = CATALOG[obj.kind];
    const live = spec.category === 'car' && getLivePose ? getLivePose(obj.id) : null;
    const copy: SceneObject = {
      ...obj,
      x: Math.round((live ? live.x : obj.x) * 100) / 100,
      z: Math.round((live ? live.z : obj.z) * 100) / 100,
      rotationY: live ? live.rotY : obj.rotationY,
    };
    if (spec.category === 'car') {
      copy.color = obj.color ?? spec.defaultColor;
      if (obj.tuning) {
        copy.tuning = { ...obj.tuning };
      }
      const fuel = live && liveFuelOf(obj.id);
      if (typeof fuel === 'number') copy.fuel = fuel;
    }
    return copy;
  });
}

export function loadAutosaves(): AutosaveEntry[] {
  try {
    const raw = localStorage.getItem(AUTOSAVE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: AutosaveEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      if (typeof r.id !== 'string' || typeof r.name !== 'string') continue;
      // Also hands the one height of older autosaves to every lift
      const objects = sanitizeLayoutPayload(r)?.objects;
      if (!objects?.length) continue;
      out.push({
        id: r.id,
        name: r.name,
        room: typeof r.room === 'string' && r.room ? r.room : '1player',
        savedAt: typeof r.savedAt === 'string' ? r.savedAt : new Date().toISOString(),
        objects,
      });
    }
    return out.slice(0, MAX_AUTOSAVES);
  } catch {
    return [];
  }
}

export function saveAutosaveSnapshot(
  roomCode: string | null,
  objects: SceneObject[],
  getLivePose?: (carId: string) => { x: number; z: number; rotY: number } | null
): AutosaveEntry[] {
  const now = new Date();
  const room = roomCode && roomCode.trim() ? roomCode.trim() : '1player';
  const name = buildAutosaveName(roomCode, now);
  const entry: AutosaveEntry = {
    id: `as-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    room,
    savedAt: now.toISOString(),
    objects: snapshotObjectsForSave(objects, getLivePose),
  };

  const prev = loadAutosaves();
  const next = [entry, ...prev].slice(0, MAX_AUTOSAVES);
  try {
    localStorage.setItem(AUTOSAVE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // If localStorage quota is tight, trim oldest entries and retry once
    try {
      localStorage.setItem(AUTOSAVE_STORAGE_KEY, JSON.stringify(next.slice(0, 5)));
    } catch {
      // ignore storage quota failure
    }
  }
  return next;
}

export function downloadAutosaveJson(entry: AutosaveEntry): void {
  const payload = {
    version: 1,
    name: entry.name,
    room: entry.room,
    savedAt: entry.savedAt,
    liftHeight: 0,
    objects: entry.objects,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${entry.name}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
