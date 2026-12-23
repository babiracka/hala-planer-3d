import { areaAt, HOME_AREA, type WorldArea } from '../city/bounds';
import { isInPoznan } from './poznanTrack';
import { isAway } from './s67';

/**
 * Being away from the estate: at Tor Poznań or on the S67 that leads there. One drives there and back; the only
 * transfer is the emergency way home with a short fade ("Do hali"), for a wrecked car or somebody left on foot.
 *
 * The other regions (WORLD_AREAS) are too far to drive to: the big map takes a car there (travel/regionTrip.ts) and the
 * same way home brings it back.
 *
 * The HUD asks for the trip, `WalkthroughController` carries it out on its next frame (it owns the car and the
 * camera). geometry.ts imports the sign posts from here.
 */

export type Trip = 'home' | WorldArea;

export interface PoznanTravelSnapshot {
  /** The local player is at Tor Poznań */
  atTrack: boolean;
  /** Outside the estate: on the road, at the circuit or in another region */
  away: boolean;
  /** The region the player is in, null = the one with the hall */
  region: WorldArea | null;
  /** At the wheel of a car that may be taken somewhere */
  driving: boolean;
  /** Fading out / moving there right now */
  trip: Trip | null;
}

/** Sign gantry across the west end of ul. Mikołaja Reja, where the way to the S67 begins */
export const POZNAN_ROAD_SIGN = { x0: 29.2, x1: 38.7, z: 262 } as const;
export const POZNAN_ROAD_SIGN_POSTS = [POZNAN_ROAD_SIGN.x0, POZNAN_ROAD_SIGN.x1].map((x) => ({
  xMin: x - 0.15, xMax: x + 0.15, zMin: POZNAN_ROAD_SIGN.z - 0.15, zMax: POZNAN_ROAD_SIGN.z + 0.15,
  name: 'Drogowskaz S67',
}));

/** Parking spots in the yard in front of the hall for cars that come back (first free one is used) */
export const POZNAN_RETURN_SPOTS: ReadonlyArray<{ x: number; z: number; rotY: number }> = [-11.5, -7.5].flatMap((x) =>
  Array.from({ length: 9 }, (_, i) => ({ x, z: 42 + i * 6, rotY: Math.PI }))
);

export const FADE_MS = 380;
const REVEAL_MS = 160;

let snapshot: PoznanTravelSnapshot = { atTrack: false, away: false, region: null, driving: false, trip: null };
let ready = false;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function patch(p: Partial<PoznanTravelSnapshot>): void {
  snapshot = { ...snapshot, ...p };
  listeners.forEach((fn) => fn());
}

export function getPoznanTravel(): PoznanTravelSnapshot {
  return snapshot;
}

export function subscribePoznanTravel(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function requestTripHome(): void {
  if (snapshot.trip || !snapshot.away) return;
  patch({ trip: 'home' });
  clearTimeout(timer);
  timer = setTimeout(() => {
    ready = true;
  }, FADE_MS);
}

/** Towards a region, only at the wheel (travel/regionTrip.ts). False = not now */
export function beginTrip(to: WorldArea): boolean {
  if (snapshot.trip || !snapshot.driving) return false;
  patch({ trip: to });
  clearTimeout(timer);
  return true;
}

/** For the frame loop: true once, when the trip home is to be carried out */
export function takeTripHome(): boolean {
  const r = ready;
  ready = false;
  return r;
}

/** The frame loop has moved the player: fade back in */
export function finishTrip(): void {
  clearTimeout(timer);
  timer = setTimeout(() => patch({ trip: null }), REVEAL_MS);
}

/** Walkthrough mode closed: nobody is anywhere */
export function resetPoznanTravel(): void {
  clearTimeout(timer);
  ready = false;
  patch({ atTrack: false, away: false, region: null, driving: false, trip: null });
}

/** Called every frame with the local player's position */
export function trackPoznanPresence(x: number, z: number, driving: boolean): void {
  const area = areaAt(x, z);
  const region = area === HOME_AREA ? null : area;
  const away = region !== null || isAway(x, z);
  const atTrack = away && !region && isInPoznan(x, z);
  if (away !== snapshot.away || atTrack !== snapshot.atTrack || region !== snapshot.region || driving !== snapshot.driving) patch({ away, atTrack, region, driving });
}
