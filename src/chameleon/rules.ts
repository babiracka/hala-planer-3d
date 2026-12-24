import type { ObjectKind } from '../types';
import type { ChameleonPlayer, ChameleonState, Goal, Spot } from './types';
import areas from './areas.json';

/** Written by scripts/city/build-chameleon.mjs; © OpenStreetMap contributors */
export interface Area { name: string; x: number; z: number; spots: Spot[]; goals: Array<[name: string, x: number, z: number]> }
export const AREAS = areas as unknown as readonly Area[];
export const AREA_RADIUS = 500;
/** Further than this from its middle the chameleon gives itself away (m) */
export const LEASH = AREA_RADIUS + 120;
export const GOAL_RADIUS = 22;

export const HEAD_START_MS = 15_000;
export const ROUND_MS = 5 * 60_000;
/** Results on the screen; then everybody goes home */
export const RESULT_MS = 45_000;
export const MAX_PLAYERS = 16;

/** For ramming an innocent driver: the fine (as police/fines.ts has it) and the time to think it over */
export const PENALTY_MS = 13_000;
/** A bump on purpose: how fast the cars closed in, and how fast we were going at it (m/s) */
export const BUMP_CLOSING = 4;
export const BUMP_OWN = 3;

/**
 * Common models of the traffic (index in trafficFleet.ts) that players can drive too. `COLORS` of the traffic: how many
 */
export const CHAMELEON_KINDS: Readonly<Record<number, ObjectKind>> = {
  0: 'vw_golf_8', 2: 'toyota_corolla', 3: 'audi_a6_c8', 4: 'audi_s4_avant', 5: 'mercedes_e63', 6: 'tesla_model_y', 10: 'audi_q5', 14: 'audi_a4_2019', 15: 'hyundai_elantra',
};
export const PAINTS = 10;
/** This part of the traffic turns into the chameleon's model for the round */
export const LOOKALIKES = 0.2;

const PREFIX = 'kameleon-';
/** Cars of a round exist only while it lasts, and never in the layout */
export const isRoundCar = (carId: string): boolean => carId.startsWith(PREFIX);
export const roundCarId = (s: Pick<ChameleonState, 'round'>, p: Pick<ChameleonPlayer, 'slot'>): string => `${PREFIX}${s.round}-${p.slot}`;

export const allDone = (goals: readonly Goal[]): boolean => goals.length > 0 && goals.every((g) => g.done);
/** The cars of the round are out */
export const isPlayed = (s: ChameleonState | null): s is ChameleonState => s !== null && s.phase !== 'lobby';

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** From the referee: checked only as far as a broken message could break the game */
export function readChameleonState(raw: unknown): ChameleonState | null {
  if (!record(raw) || !Array.isArray(raw.players) || !Array.isArray(raw.goals)) return null;
  const { round, model, color, area, huntAt, endAt, phase, hint, result } = raw;
  if (![round, model, color, area, huntAt, endAt].every(finite) || !AREAS[area as number] || !CHAMELEON_KINDS[model as number]) return null;
  if (!((color as number) >= 0 && (color as number) < PAINTS)) return null;
  if (phase !== 'lobby' && phase !== 'prepare' && phase !== 'running' && phase !== 'finished') return null;
  const ok = raw.players.every((p) => record(p) && typeof p.peerId === 'string' && typeof p.nickname === 'string' && finite(p.slot)
    && Array.isArray(p.start) && p.start.length === 4 && p.start.every(finite));
  if (!ok || !raw.goals.every((g) => record(g) && finite(g.x) && finite(g.z) && typeof g.name === 'string')) return null;
  if (hint !== null && !(record(hint) && [hint.x, hint.z, hint.radius, hint.until].every(finite))) return null;
  if (result !== null && !(record(result) && Array.isArray(result.trail) && result.trail.every(finite))) return null;
  return raw as unknown as ChameleonState;
}

/** The referee's times on our clock */
export function onOurClock(s: ChameleonState, offset: number): ChameleonState {
  return { ...s, huntAt: s.huntAt + offset, endAt: s.endAt + offset, hint: s.hint && { ...s.hint, until: s.hint.until + offset } };
}
