/**
 * Number plates as data: the default number of a car, the numbers of the street and the custom ones. Everybody gets the
 * same from the same id, so nothing is sent. Node runs this too (scripts/check-plates.ts).
 */
import { offerOf } from '../dealer/past.ts';
import { stolenKey } from '../economy/stolenKey.ts';
import type { ObjectKind, SceneObject } from '../types.ts';
import { isSmallPlate } from './spots.ts';

/** First letters of the voivodeships */
const VOIVODESHIPS = 'BCDEFGKLNOPRSTWZ';
/** What made-up numbers are written with: none that could be read as another one */
const LETTERS = 'ACEFGHJKLMNPRSTUVWXY';
const DIGITS = '0123456789';

/** Alina's NA from the default hall: this is what was painted on the model */
const ALINA_CAR = 'halina-car-mx5-na';
const ALINA_PLATE = 'DW 7LL88';

/** Patterns of what follows the area: 9 = a digit, A = a letter */
const TWO_LETTER = ['99999', '9999A', '999AA', '9A999', '9AA99'];
const THREE_LETTER = ['9999', '999A', '99AA', '9A99', 'A999', '99999', '999AA'];
const SMALL = ['999', '99A', '9A9', 'A99', '9AA', 'AA9'];

/** FNV-1a */
function hash(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** mulberry32: numbers in 0..1, always the same for the same key */
function randomFrom(key: string): () => number {
  let seed = hash(key);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(list: ArrayLike<T>, random: () => number): T => list[Math.floor(random() * list.length)];

function numberIn(region: string, small: boolean, random: () => number): string {
  const pattern = pick(small ? SMALL : region.length === 2 ? TWO_LETTER : THREE_LETTER, random);
  const end = Array.from(pattern, (c) => pick(c === '9' ? DIGITS : LETTERS, random)).join('');
  // A small plate has only the letter of the voivodeship, as in Poland
  return `${small ? region[0] : region} ${end}`;
}

/** The number of a car from `region` (see region.ts); `key` is what stays its own, its id as a rule */
export const regionalPlate = (region: string, key: string, small: boolean): string =>
  numberIn(region, small, randomFrom(key));

/** The number of a car of the used-car lot: by its offer, so it is one on the lot, on the test drive and in the hall */
export const offerPlate = (offerId: string, small: boolean): string => regionalPlate('DWR', offerId, small);

/** How many different numbers the traffic and the parked cars have */
export const STREET_POOL = 256;
export const streetIndex = (key: string | number): number => hash(String(key)) % STREET_POOL;

const HOME_AREAS = ['DW', 'DWR'];
const LOWER_SILESIA = ['DB', 'DBL', 'DDZ', 'DGR', 'DJA', 'DKL', 'DLB', 'DLU', 'DMI', 'DOA', 'DOL', 'DSR', 'DST', 'DSW', 'DTR', 'DWL', 'DZA', 'DZG'];
const ELSEWHERE = ['WA', 'WE', 'WI', 'KR', 'PO', 'POZ', 'GD', 'ZS', 'LU', 'FZ', 'EL', 'SK', 'OP', 'RZ', 'TK', 'NE', 'CB', 'WGM'];

export function streetPlate(index: number, small: boolean): string {
  const random = randomFrom(`street-${index}`);
  const from = random();
  const region = pick(from < 0.7 ? HOME_AREAS : from < 0.9 ? LOWER_SILESIA : ELSEWHERE, random);
  return numberIn(region, small, random);
}

/** The number on this car */
export function plateOf(car: SceneObject): string {
  if (car.plate) return car.plate;
  if (car.id === ALINA_CAR) return ALINA_PLATE;
  const key = stolenKey(car.id);
  // A stolen car keeps the number it had in the street
  if (key !== null) return streetPlate(streetIndex(key), isSmallPlate(car.kind));
  // Any other car goes by its id, which for one of the lot would differ between the test drive and the purchase
  return offerPlate(offerOf(car.id) || car.id, isSmallPlate(car.kind));
}

/** Letter, digit, space, then letters without Q with at most two digits at their end: "D0 HALIN" */
const CUSTOM = new RegExp(`^[${VOIVODESHIPS}][0-9] (?=[A-Z0-9]{3,5}$)[A-PR-Z]+[0-9]{0,2}$`);
/** As numberIn writes them: 2 or 3 letters and 4 or 5 signs, or on a small plate one letter and 3 signs */
const REGIONAL = new RegExp(
  `^[${VOIVODESHIPS}](?:[A-Z]{1,2} [${DIGITS}${LETTERS}]{4,5}| [${DIGITS}${LETTERS}]{3})$`,
);
const LONGEST = 'DWR 99999'.length;

/** A saved or received number that can be shown, else undefined */
export function sanitizePlate(v: unknown): string | undefined {
  if (typeof v !== 'string' || v.length > LONGEST) return undefined;
  return CUSTOM.test(v) || REGIONAL.test(v) ? v : undefined;
}

/** What the player typed at the office: the number as it will be, or what is wrong with it (in Polish, for them) */
export function checkCustomPlate(text: string, kind: ObjectKind): { plate: string } | { error: string } {
  // Before upper case: it would turn some foreign letters into plain ones
  if (text.length > 20 || !/^[A-Za-z0-9\s]*$/.test(text)) return { error: 'Tylko litery i cyfry, bez polskich znaków.' };
  const typed = text.replace(/\s/g, '').toUpperCase();
  if (!typed) return { error: 'Wpisz numer.' };
  const start = typed.slice(0, 2);
  const end = typed.slice(2);
  if (!VOIVODESHIPS.includes(start[0]) || !/^[0-9]$/.test(start.slice(1))) {
    return { error: 'Zacznij od litery województwa i cyfry, np. D0.' };
  }
  if (isSmallPlate(kind) && end.length !== 3) return { error: 'Na małej tablicy po literze i cyfrze są dokładnie 3 znaki.' };
  if (end.length < 3 || end.length > 5) return { error: 'Po literze i cyfrze wpisz od 3 do 5 znaków.' };
  if (end.includes('Q')) return { error: 'Litery Q nie ma na tablicach.' };
  const plate = `${start} ${end}`;
  return CUSTOM.test(plate) ? { plate } : { error: 'Cyfry tylko na końcu, najwyżej dwie, i choć jedna litera.' };
}
