import { useSyncExternalStore } from 'react';
import { showCityNotice } from '../city/cityNotice';
import { CHAMELEON_LOSS, CHAMELEON_WIN } from '../economy/rewards';
import { claimRace, earn, payFine } from '../economy/wallet';
import { OFFENCES } from '../police/fines';
import { forceTraffic } from '../traffic/trafficSettings';
import { DISGUISED_ID, setDisguise } from './disguise';
import { BUMP_CLOSING, BUMP_OWN, isPlayed, isRoundCar, PENALTY_MS, roundCarId } from './rules';
import type { ChameleonAction, ChameleonPlayer, ChameleonState } from './types';

/** The round as this player knows it, for the HUD, the maps and the frame loop */
interface View { state: ChameleonState | null; error: string | null }
let view: View = { state: null, error: null };
let localId: string | null = null;
let send: (action: ChameleonAction) => void = () => {};
/** Hit an innocent one: stands until then */
let penaltyUntil = 0;
/** Not at the start yet, or on the way home */
let moving = false;
/** Set while our own car (or our feet) wait for us to come back from a round */
let lent = false;
const listeners = new Set<() => void>();
const publish = (next: View): void => { view = next; listeners.forEach((fn) => fn()); };

export const getChameleon = (): View => view;
export const useChameleonView = (): View => useSyncExternalStore(
  (fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, getChameleon
);
export const connectRound = (peerId: string | null, sendAction: (action: ChameleonAction) => void): void => {
  send = sendAction;
  if (peerId === localId) return;
  localId = peerId;
  apply();
};
export const sendChameleon = (action: ChameleonAction): void => {
  if (view.error) publish({ ...view, error: null });
  send(action);
};
export const onChameleonError = (error: string): void => publish({ ...view, error });

export const mineIn = (s: ChameleonState | null): ChameleonPlayer | null => s?.players.find((p) => p.peerId === localId) ?? null;
export const isChameleon = (s: ChameleonState | null): boolean => s !== null && s.chameleon !== null && s.chameleon === localId;
/** We take part, from the moment the cars are given out until the results are gone */
export const isInRound = (): boolean => isPlayed(view.state) && mineIn(view.state) !== null;

export function onChameleonState(state: ChameleonState | null): void {
  if (state?.round !== view.state?.round) penaltyUntil = 0;
  publish({ state, error: state ? view.error : null });
  apply();
  payRound(state);
}

/** Once for a round, however often its result comes */
function payRound(s: ChameleonState | null): void {
  if (s?.phase !== 'finished' || !s.result || s.result.ending === 'void' || !mineIn(s) || !claimRace(`kameleon:${s.round}`)) return;
  const won = isChameleon(s) === (s.result.ending === 'escaped');
  earn(won ? CHAMELEON_WIN : CHAMELEON_LOSS, won ? 'Kameleon: wygrana' : 'Kameleon: za udział');
}

/** What the rest of the game has to know of it */
function apply(): void {
  const s = view.state;
  setDisguise(isPlayed(s) && s.players.some((p) => p.peerId === s.chameleon)
    ? { peerId: s.chameleon!, model: s.model, color: s.color, mine: s.chameleon === localId, found: s.phase === 'finished' } : null);
  forceTraffic(isInRound());
}

export const setMoving = (on: boolean): void => { moving = on; };
export const setLent = (on: boolean): void => { lent = on; };
/** Our real place in the world is another one: nothing may be saved of this one */
export const isAwayInRound = (): boolean => lent;
export const penaltyLeft = (): number => Math.max(0, penaltyUntil - performance.now());

/** Asked every frame: the car brakes to a stop whatever the pedals say */
export function isRoundHeld(): boolean {
  if (moving) return true;
  const s = view.state;
  if (!isInRound()) return false;
  if (s!.phase !== 'running') return true;
  const now = performance.now();
  return !isChameleon(s) && (now < s!.huntAt || now < penaltyUntil);
}

/**
 * Our car ran into a car of the traffic, or what looks like one. (vx, vz): how we went before. True = that is all that
 * comes of it: during a round a scrape moves nobody, or it would show who is real.
 */
export function roundBump(id: string, closing: number, dx: number, dz: number, vx: number, vz: number): boolean {
  const s = view.state;
  if (!isInRound() || isChameleon(s)) return false;
  if (id.startsWith('police:')) return true;
  if (s!.phase !== 'running' || isRoundHeld() || closing < BUMP_CLOSING || vx * dx + vz * dz < BUMP_OWN) return true;
  if (id === DISGUISED_ID) {
    sendChameleon({ type: 'hit' });
    return true;
  }
  penaltyUntil = performance.now() + PENALTY_MS;
  payFine(OFFENCES.crash.amount, 'Kolizja: to nie był kameleon');
  showCityNotice('To zwykły kierowca! Mandat i chwila postoju');
  sendChameleon({ type: 'miss' });
  return false;
}

/** The chameleon must not budge when it is pushed: the cars of the traffic do not either */
export const shrugsOff = (carId: string, vx: number, vz: number): boolean =>
  isRoundCar(carId) && isChameleon(view.state) && view.state?.phase === 'running' && Math.hypot(vx, vz) > 0.8;

/** The car of the round we are to be in */
export function ownRoundCar(): string | null {
  const s = view.state;
  const me = mineIn(s);
  return me && isPlayed(s) ? roundCarId(s, me) : null;
}
