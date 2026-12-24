import type { BarnFind, SceneObject } from '../types';
import { PLACES } from './places';

/** What the layout knows about a car out of a barn. A leaf module: sanitizeLayout reads it, in the room server too */

/** Steps of the rebuild, in order. `barn.step` = how many are done, so only ever append */
export const STEPS = [
  { name: 'Mycie', about: 'Schodzi dziesięć lat kurzu i kurze gniazdo.', price: 200, game: 'mash', goal: 14, verb: 'Szoruj' },
  { name: 'Blacharka', about: 'Rdza pod szlifierkę, dziury pod spaw, na to podkład.', price: 2400, game: 'mash', goal: 22, verb: 'Szlifuj' },
  { name: 'Koła', about: 'Nowe piasty, opony i pięć śrub w dobrym momencie.', price: 1300, game: 'aim', goal: 5, verb: 'Dokręć' },
  { name: 'Silnik', about: 'Jednostka po remoncie. Wraca też maska.', price: 3900, game: 'aim', goal: 6, verb: 'Dokręć' },
  { name: 'Lakier i tabliczka', about: 'Dwa kolory, złoty pasek i mosiężna tabliczka z miejscem znalezienia.', price: 2200, game: 'mash', goal: 18, verb: 'Maluj' },
] as const;
export const DONE = STEPS.length;
/** Done, and it shows */
export const WASHED = 1;
export const PRIMED = 2;
export const WHEELS_ON = 3;
export const ENGINE_IN = 4;

export function sanitizeBarn(v: unknown): BarnFind | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const { place, step, day } = v as Record<string, unknown>;
  if (![place, step, day].every((n) => typeof n === 'number' && Number.isInteger(n))) return undefined;
  if (!PLACES[place as number]) return undefined;
  return { place: place as number, step: Math.max(0, Math.min(DONE, step as number)), day: Math.max(0, Math.min(1e6, day as number)) };
}
export const sameBarn = (a?: BarnFind, b?: BarnFind): boolean => a === b || (!!a && !!b && a.place === b.place && a.step === b.step && a.day === b.day);

/** Not finished yet: it does not drive */
export const isWreck = (o: SceneObject | null | undefined): boolean => !!o?.barn && o.barn.step < DONE;

const PREFIX = 'stodola-';
export const findId = (place: number, owner: string): string => `${PREFIX}${place}-${owner}`;

const DAY_MS = 86_400_000;
export const today = (): number => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60_000) / DAY_MS);
export const dayText = (day: number): string => new Date(day * DAY_MS).toLocaleDateString('pl-PL', { timeZone: 'UTC', day: 'numeric', month: 'numeric', year: 'numeric' });
