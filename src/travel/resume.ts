import type { SceneObject } from '../types';
import type { DrivingCameraView } from '../utils/driftPhysics';
import { isOnSite } from '../city/bounds';
import { movedWithCircuit } from '../utils/oldCircuit';
import { getRoomCodeFromUrl } from '../utils/multiplayer';
import { loadRoomSession } from '../utils/roomSession';
import { sanitizeSceneObject } from '../utils/sanitizeLayout';
import { isNormalMode } from '../mode/gameMode';

/**
 * Where this tab's player and the cars were, so that a refresh (a new build comes out many times a day) puts
 * everybody back there. sessionStorage: per tab, gone with it. `useResume` carries it out, `WalkthroughController`
 * says where the player is and turns their head.
 */

/** Bump when streets or Tor Poznań move, so that nobody comes back into a field. 2: the circuit in its real place, no S67 */
const MAP = '2';
const KEY = 'smardzow_place_v1';
const TTL_MS = 3 * 60 * 60 * 1000;

/** The player as the frame loop knows them */
export interface LivePlace {
  mode: 'foot' | 'drive' | 'ride';
  /** The car driven or ridden in */
  carId: string | null;
  x: number;
  z: number;
  /** Height of the ground, or of the car's wheels: tells a bridge from the street below */
  y: number;
  /** Where the car points (0 on foot) */
  rotY: number;
  /** On foot: heading. In a car: how far the head is turned */
  yaw: number;
  pitch: number;
  /** Car left outside the estate that goes home together with the player */
  awayCarId: string | null;
}

interface SavedPlace extends LivePlace {
  savedAt: number;
  map: string;
  room: string;
  /** Missing in places from before there were modes */
  normal?: boolean;
  view: DrivingCameraView;
  cars: Array<Pick<SceneObject, 'id' | 'x' | 'z' | 'y' | 'rotationY' | 'trailer' | 'fuel'> & { parts?: SceneObject['parts'] | null }>;
  /** The whole car we are in: it may never have been saved with the layout */
  own: SceneObject | null;
}

export interface ResumePlace extends SavedPlace {
  /** That place is gone from the map: in front of the hall instead */
  lost: boolean;
}

// ---------------------------------------------------------------------------
// Between the frame loop and `useResume`

let source: (() => LivePlace | null) | null = null;

/** The walkthrough controller is there and says where the player is; null = not worth remembering right now */
export function offerPlace(read: () => LivePlace | null): () => void {
  source = read;
  return () => { if (source === read) source = null; };
}
export const hasPlaceSource = (): boolean => source !== null;
export const readPlace = (): LivePlace | null => source?.() ?? null;

export interface Look { carId: string | null; yaw: number; pitch: number; awayCarId: string | null }
let look: Look | null = null;
export function setLook(next: Look | null): void { look = next; }
export const isLookPending = (): boolean => look !== null;
/** For the frame loop: which way to look, once the player sits in that car (null = stands) */
export function takeLook(carId: string | null): Look | null {
  if (!look || look.carId !== carId) return null;
  const l = look;
  look = null;
  return l;
}

/** Where the walk goes on after a break in the 3D view (the workshop); null = no such break */
let pause: LivePlace | null = null;
export function pauseWalk(at: LivePlace | null): void { pause = at; }
export const pausedWalk = (): LivePlace | null => pause;

// ---------------------------------------------------------------------------
// Storage

export function clearPlace(): void {
  try { sessionStorage.removeItem(KEY); } catch { /* private mode */ }
}

export function savePlace(live: LivePlace, objects: SceneObject[], isCar: (o: SceneObject) => boolean, view: DrivingCameraView): void {
  const cars = objects.filter(isCar);
  const place: SavedPlace = {
    ...live,
    savedAt: Date.now(),
    map: MAP,
    room: loadRoomSession()?.roomCode ?? getRoomCodeFromUrl() ?? '',
    normal: isNormalMode(),
    view,
    cars: cars.map(({ id, x, z, y, rotationY, trailer, fuel, parts }) => ({ id, x, z, y, rotationY, trailer, fuel, parts: parts ?? null })),
    own: cars.find((o) => o.id === live.carId) ?? null,
  };
  try { sessionStorage.setItem(KEY, JSON.stringify(place)); } catch { /* full or private mode */ }
}

/** The place to come back to, or null: none, too old, damaged or of another room */
export function loadPlace(): ResumePlace | null {
  try {
    const p = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as SavedPlace | null;
    if ((p?.normal ?? false) !== isNormalMode()) return null;
    if (!p || !(Date.now() - p.savedAt < TTL_MS) || !Array.isArray(p.cars)) return null;
    if (![p.x, p.z, p.y, p.rotY, p.yaw, p.pitch].every(Number.isFinite)) return null;
    // An invitation to another room wins
    if (p.room !== (getRoomCodeFromUrl() ?? loadRoomSession()?.roomCode ?? '')) return null;
    // Saved before the last change of the map: what stood on the circuit moves along with it, the S67 is gone
    const old = p.map !== MAP;
    const here = old ? movedWithCircuit(p.x, p.z) : null;
    const wasAway = (o: object) => (o as { away?: boolean }).away === true;
    return {
      ...p,
      ...here,
      mode: p.carId && (p.mode === 'drive' || p.mode === 'ride') ? p.mode : 'foot',
      view: p.view === 'chase' ? 'chase' : 'cockpit',
      cars: old ? p.cars.flatMap((c) => {
        const at = movedWithCircuit(c.x, c.z);
        return at ? [{ ...c, ...at }] : wasAway(c) ? [] : [c];
      }) : p.cars,
      lost: old && !here && !isOnSite(p.x, p.z) && wasAway(p),
    };
  } catch {
    return null;
  }
}

/** The layout with the cars (and the trailer) where they were. A room replaces it with its own once we are back in */
export function withSavedCars(objects: SceneObject[], place: ResumePlace): SceneObject[] {
  const all = place.own && !objects.some((o) => o.id === place.own!.id) ? [...objects, place.own] : objects;
  return all.flatMap((o) => {
    const at = place.cars.find((c) => c.id === o.id);
    if (!at) return objects.includes(o) ? [o] : [];
    const { x, z, y, rotationY, trailer, fuel, parts } = at;
    return sanitizeSceneObject({ ...o, x, z, y, rotationY, trailer: trailer ?? o.trailer, fuel: fuel ?? o.fuel, parts: parts === undefined ? o.parts : parts ?? undefined }) ?? (objects.includes(o) ? [o] : []);
  });
}
