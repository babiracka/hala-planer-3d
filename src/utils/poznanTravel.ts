import { showCityNotice } from '../city/cityNotice';
import { isJailed, policeBlock } from '../police/jail';
import { isPoliceRacing } from '../police/police';
import { isCarStuck } from '../qte/carRescue';
import { isRoundOn } from '../rent/rentStore';
import { areaAt, HOME_AREA, type WorldArea } from '../city/bounds';
import { isInPoznan } from './poznanTrack';
import { isNormalMode } from '../mode/gameMode';

/**
 * Being away in another region (WORLD_AREAS), Tor Poznań among them. They are far to drive to: the big map takes a
 * car there (travel/regionTrip.ts) and "Do hali", with a short fade, brings it back.
 *
 * The HUD asks for the trip, `WalkthroughController` carries it out on its next frame (it owns the car and the
 * camera).
 */

export type Trip = 'home' | WorldArea;

export interface PoznanTravelSnapshot {
  /** The local player is at Tor Poznań */
  atTrack: boolean;
  /** In another region */
  away: boolean;
  /** The region the player is in, null = the one with the hall */
  region: WorldArea | null;
  /** At the wheel of a car that may be taken somewhere */
  driving: boolean;
  /** Fading out / moving there right now */
  trip: Trip | null;
}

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

/** During a race the second press within this time goes home */
const SURE_MS = 4000;
let askedAt = -Infinity;

/** `stolen`: at the wheel of a stolen car, which has to be driven home in the rent round */
export function requestTripHome(stolen: boolean): void {
  if (isCarStuck() || isJailed()) return;
  if (snapshot.trip || !snapshot.away || isNormalMode()) return;
  const why = policeBlock();
  if (why) return showCityNotice(why);
  if (stolen && isRoundOn()) return showCityNotice('Kradzionym autem trzeba dojechać samemu');
  // H is next to the cruise control and the chat: one slip must not end a race
  const now = performance.now();
  if (isPoliceRacing() && now - askedAt > SURE_MS) {
    askedAt = now;
    return showCityNotice('Jesteś w trakcie gry. Naciśnij jeszcze raz, żeby wrócić do hali');
  }
  askedAt = -Infinity;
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
  const away = region !== null;
  const atTrack = isInPoznan(x, z);
  if (away !== snapshot.away || atTrack !== snapshot.atTrack || region !== snapshot.region || driving !== snapshot.driving) patch({ away, atTrack, region, driving });
}
