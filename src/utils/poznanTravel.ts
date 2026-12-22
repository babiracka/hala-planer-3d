import { isPoznanSide } from './poznanTrack';

/**
 * Getting to Tor Poznań and back. The circuit lies far outside the estate, so the way there is a transfer
 * with a short fade: from Bogdan's trailer, or by driving under the road sign on Mikołaja Reja.
 *
 * The HUD asks for a trip, `WalkthroughController` carries it out on its next frame (it owns the car and the
 * camera). Leaf module apart from poznanTrack: geometry.ts imports the sign posts from here.
 */

export type PoznanTrip = 'track' | 'hall';

export interface PoznanTravelSnapshot {
  /** The local player is at Tor Poznań */
  atTrack: boolean;
  /** Fading out / moving right now */
  trip: PoznanTrip | null;
  /** Standing under the road sign: ask whether to go */
  roadPrompt: boolean;
}

/** Sign gantry across the west end of ul. Mikołaja Reja */
export const POZNAN_ROAD_SIGN = { x0: 30.05, x1: 38.5, z: 262 } as const;
export const POZNAN_ROAD_SIGN_POSTS = [POZNAN_ROAD_SIGN.x0, POZNAN_ROAD_SIGN.x1].map((x) => ({
  xMin: x - 0.15, xMax: x + 0.15, zMin: POZNAN_ROAD_SIGN.z - 0.15, zMax: POZNAN_ROAD_SIGN.z + 0.15,
  name: 'Drogowskaz Tor Poznań',
}));

/** Parking spots in the yard in front of the hall for cars that come back (first free one is used) */
export const POZNAN_RETURN_SPOTS: ReadonlyArray<{ x: number; z: number; rotY: number }> = [-11.5, -7.5].flatMap((x) =>
  Array.from({ length: 9 }, (_, i) => ({ x, z: 42 + i * 6, rotY: Math.PI }))
);

const FADE_MS = 380;
/** Leave the screen dark a little longer: the circuit's meshes are built on the first visit */
const REVEAL_MS = 260;

let snapshot: PoznanTravelSnapshot = { atTrack: false, trip: null, roadPrompt: false };
let ready: PoznanTrip | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let promptDismissed = false;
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

export function requestPoznanTrip(trip: PoznanTrip): void {
  if (snapshot.trip || snapshot.atTrack === (trip === 'track')) return;
  patch({ trip, roadPrompt: false });
  clearTimeout(timer);
  timer = setTimeout(() => {
    ready = trip;
  }, FADE_MS);
}

/** For the frame loop: the trip to carry out now, once */
export function takePoznanTrip(): PoznanTrip | null {
  const t = ready;
  ready = null;
  return t;
}

/** The frame loop has moved the player: fade back in */
export function finishPoznanTrip(): void {
  clearTimeout(timer);
  timer = setTimeout(() => patch({ trip: null }), REVEAL_MS);
}

/** Walkthrough mode closed: nobody is anywhere */
export function resetPoznanTravel(): void {
  clearTimeout(timer);
  ready = null;
  promptDismissed = false;
  if (snapshot.atTrack || snapshot.trip || snapshot.roadPrompt) patch({ atTrack: false, trip: null, roadPrompt: false });
}

export function dismissPoznanRoadPrompt(): void {
  promptDismissed = true;
  if (snapshot.roadPrompt) patch({ roadPrompt: false });
}

/** Called every frame with the local player's position */
export function trackPoznanPresence(x: number, z: number, driving: boolean): void {
  const atTrack = isPoznanSide(x, z);
  if (atTrack !== snapshot.atTrack) patch({ atTrack });
  const s = POZNAN_ROAD_SIGN;
  const atSign = driving && x > s.x0 - 1 && x < s.x1 + 1 && Math.abs(z - s.z) < 9;
  if (!atSign) promptDismissed = false;
  const roadPrompt = atSign && !promptDismissed && !snapshot.trip;
  if (roadPrompt !== snapshot.roadPrompt) patch({ roadPrompt });
}
