import type { ObjectKind } from '../types';

/**
 * Looks-only tuning: window decals, tint, rims, calipers, underglow (catalogue, no three.js here).
 * Stored flat in CarTuning. Drawn by components/objects/carStyleRig.ts.
 * All lists are append only: positions are saved in layouts and links.
 */
export interface CarStyleFields {
  /** Strip across the top of the windscreen: 0 none, 1 = the owner's own text, 2.. ready-made */
  banner: number;
  bannerColor: number;
  sideDecal: number;
  rearDecal: number;
  windowTint: number;
  rimStyle: number;
  rimColor: number;
  caliper: number;
  neon: number;
  /** Text of the strip when `banner` is OWN_TEXT, already filtered by cleanBannerText */
  bannerText: string;
}

export type StyleChoiceKey = Exclude<keyof CarStyleFields, 'bannerText'>;

export const DEFAULT_STYLE: Readonly<CarStyleFields> = Object.freeze({
  banner: 0,
  bannerColor: 0,
  sideDecal: 0,
  rearDecal: 0,
  windowTint: 0,
  rimStyle: 0,
  rimColor: 0,
  caliper: 0,
  neon: 0,
  bannerText: '',
});

export interface StyleOption {
  label: string;
  hint: string;
  price: number;
  /** Colour chip in the menu; also the colour of the part */
  color?: string;
}

export const OWN_TEXT = 1;
export const BANNER_TEXT_MAX = 16;

export const BANNERS: readonly StyleOption[] = [
  { label: 'Brak', hint: 'Czysta szyba', price: 0 },
  { label: 'Własny napis', hint: `Do ${BANNER_TEXT_MAX} znaków`, price: 120 },
  { label: 'Bokiem do domu', hint: 'Pasek na szybę', price: 90 },
  { label: 'Hala Team', hint: 'Pasek na szybę', price: 90 },
  { label: 'Ściana wygrała', hint: 'Pasek na szybę', price: 90 },
  { label: 'Dym i syn', hint: 'Pasek na szybę', price: 90 },
];

/** Background (null = letters only) and letters of the strip */
export const BANNER_COLORS: ReadonlyArray<StyleOption & { back: string | null; ink: string }> = [
  { label: 'Czarny', hint: 'Białe litery', price: 0, color: '#0b0d10', back: '#0b0d10', ink: '#ffffff' },
  { label: 'Biały', hint: 'Czarne litery', price: 0, color: '#f4f5f6', back: '#f4f5f6', ink: '#0b0d10' },
  { label: 'Czerwony', hint: 'Białe litery', price: 0, color: '#c8141d', back: '#c8141d', ink: '#ffffff' },
  { label: 'Żółty', hint: 'Czarne litery', price: 0, color: '#ffd21a', back: '#ffd21a', ink: '#0b0d10' },
  { label: 'Fioletowy', hint: 'Limonkowe litery', price: 0, color: '#4b1d8f', back: '#4b1d8f', ink: '#c9ff3d' },
  { label: 'Same litery', hint: 'Białe, bez tła', price: 0, back: null, ink: '#ffffff' },
];

export const SIDE_DECALS: readonly StyleOption[] = [
  { label: 'Brak', hint: 'Czyste szyby', price: 0 },
  { label: 'Sponsorzy', hint: 'Zmyślone firmy, prawdziwa duma', price: 80 },
  { label: 'Numer startowy', hint: 'Trzynastka, bo czemu nie', price: 60 },
  { label: 'Szachownica', hint: 'Dodaje 5 KM w głowie', price: 60 },
];

export const REAR_DECALS: readonly StyleOption[] = [
  { label: 'Brak', hint: 'Czysta szyba', price: 0 },
  { label: 'Nie trąb', hint: '„Nie trąb, kontruję”', price: 50 },
  { label: 'Wynik meczu', hint: 'Ściany kontra kierowca', price: 50 },
  { label: 'Drugie auto', hint: '„Moje drugie auto też nie skręca”', price: 50 },
];

/** Opacity of the glass; the first one is the model's own */
export const WINDOW_TINTS: ReadonlyArray<StyleOption & { opacity: number }> = [
  { label: 'Seryjne', hint: 'Bez folii', price: 0, opacity: 0 },
  { label: 'Lekkie', hint: 'Folia 35%', price: 500, opacity: 0.68 },
  { label: 'Ciemne', hint: 'Folia 15%', price: 650, opacity: 0.85 },
  { label: 'Limo', hint: 'Z zewnątrz nic nie widać', price: 800, opacity: 0.96 },
];

export const RIM_STYLES: readonly StyleOption[] = [
  { label: 'Seryjne', hint: 'Fabryczny wzór', price: 0 },
  { label: 'Pięć ramion', hint: 'Głęboki rant', price: 3200 },
  { label: 'Siatka', hint: 'Krzyżowane ramiona', price: 3900 },
  { label: 'Turbina', hint: 'Prawie pełna tarcza', price: 3600 },
];

export const RIM_COLORS: readonly StyleOption[] = [
  { label: 'Seryjny', hint: 'Srebro albo kolor fabryczny', price: 0 },
  { label: 'Czarny', hint: 'Mat', price: 600, color: '#15171a' },
  { label: 'Biały', hint: 'Do pierwszego klocka', price: 600, color: '#eef0f2' },
  { label: 'Złoty', hint: 'Klasyka z toru', price: 700, color: '#c79a3a' },
  { label: 'Brąz', hint: 'Ciemny metalik', price: 700, color: '#6b4a2e' },
  { label: 'Czerwony', hint: 'Widać z daleka', price: 600, color: '#c21622' },
  { label: 'Limonka', hint: 'Nie zgubisz na placu', price: 600, color: '#8fdc1c' },
];

export const CALIPERS: readonly StyleOption[] = [
  { label: 'Seryjne', hint: 'Bez malowania', price: 0 },
  { label: 'Czerwone', hint: 'Minimum +10 KM', price: 250, color: '#d0101c' },
  { label: 'Żółte', hint: 'Farba żaroodporna', price: 250, color: '#f5c400' },
  { label: 'Niebieskie', hint: 'Farba żaroodporna', price: 250, color: '#1557d6' },
  { label: 'Zielone', hint: 'Farba żaroodporna', price: 250, color: '#39b71f' },
  { label: 'Różowe', hint: 'Farba żaroodporna', price: 250, color: '#ef3f9b' },
];

export const NEONS: readonly StyleOption[] = [
  { label: 'Brak', hint: 'Ciemno pod autem', price: 0 },
  { label: 'Niebieski', hint: 'Rok 2003 dzwonił', price: 700, color: '#1f8bff' },
  { label: 'Fioletowy', hint: 'Świeci pod progami', price: 700, color: '#a02bff' },
  { label: 'Czerwony', hint: 'Świeci pod progami', price: 700, color: '#ff2030' },
  { label: 'Zielony', hint: 'Świeci pod progami', price: 700, color: '#27ff5a' },
  { label: 'Biały', hint: 'Świeci pod progami', price: 700, color: '#dfeaff' },
];

export const STYLE_OPTIONS: Record<StyleChoiceKey, readonly StyleOption[]> = {
  banner: BANNERS,
  bannerColor: BANNER_COLORS,
  sideDecal: SIDE_DECALS,
  rearDecal: REAR_DECALS,
  windowTint: WINDOW_TINTS,
  rimStyle: RIM_STYLES,
  rimColor: RIM_COLORS,
  caliper: CALIPERS,
  neon: NEONS,
};

export const STYLE_KEYS = Object.keys(STYLE_OPTIONS) as StyleChoiceKey[];

/**
 * What a model cannot show. The Trabant is one opaque texture atlas: its glass is painted on, and the
 * rear window already carries a painted sticker.
 */
const UNSUPPORTED: Partial<Record<ObjectKind, readonly StyleChoiceKey[]>> = {
  trabant: ['windowTint', 'rearDecal'],
};

export function styleSupported(kind: ObjectKind, key: StyleChoiceKey): boolean {
  return !UNSUPPORTED[kind]?.includes(key);
}

/** Cars whose factory wheels show calipers; the others get them together with other rims */
const VISIBLE_CALIPERS: readonly ObjectKind[] = ['bmw_e46_compact', 'bmw_e46_coupe'];

export function calipersVisible(kind: ObjectKind, rimStyle: number): boolean {
  return rimStyle > 0 || VISIBLE_CALIPERS.includes(kind);
}

/**
 * Own text for the strip: letters (Polish too), digits and a few signs, upper case, at most
 * BANNER_TEXT_MAX characters. Safe for untrusted input. `typing` keeps a trailing space.
 */
export function cleanBannerText(raw: unknown, typing = false): string {
  if (typeof raw !== 'string') return '';
  const text = raw
    .slice(0, 200)
    .normalize('NFC')
    .toLocaleUpperCase('pl-PL')
    .replace(/[^A-Z0-9ĄĆĘŁŃÓŚŹŻ .,!?&+\-/#%:]/g, '')
    .replace(/ {2,}/g, ' ')
    .replace(/^ /, '')
    .slice(0, BANNER_TEXT_MAX);
  return typing ? text : text.trimEnd();
}

export function carStylePrice(t: CarStyleFields): number {
  return STYLE_KEYS.reduce((sum, key) => sum + (STYLE_OPTIONS[key][t[key]]?.price ?? 0), 0);
}
