/**
 * What a player's character looks like. Saved on the account and sent in the room as a short text: the number of the
 * chosen option for every part, in the order of `PARTS`, joined with dots ("0.3.1…").
 *
 * Old saves hold only these numbers: `PARTS`, the options and the colours may only get longer at the end. Zeros
 * everywhere (and an empty text) are the figure from before the editor.
 */

/** Colours the room gives to players who did not choose one (playerColors.ts). Its length must not change either */
export const PLAYER_PALETTE = [
  '#e4572e', // vermilion
  '#2e86de', // blue
  '#f4c20d', // yellow
  '#17a589', // teal
  '#8e44ad', // purple
  '#ef6fa8', // pink
  '#6ab04c', // green
  '#ff8f1f', // orange
  '#1b2a6b', // navy
  '#9b5d3a', // brown
  '#3fc1e0', // cyan
  '#8c1c2f', // burgundy
  '#c5d86d', // lime
  '#5d6d7e', // slate
  '#c9a6e8', // lilac
  '#f2e3c6', // cream
] as const;

/** Colours of a garment to choose from; in a look 0 stands for "not chosen", so the first one is 1 */
const CLOTH = [...PLAYER_PALETTE, '#1f2226', '#f4f5f3', '#8d939b'] as const;
const CLOTH_NAMES = [
  'Ceglasty', 'Niebieski', 'Żółty', 'Morski', 'Fioletowy', 'Różowy', 'Zielony', 'Pomarańczowy', 'Granatowy', 'Brązowy',
  'Błękitny', 'Bordowy', 'Limonkowy', 'Stalowy', 'Liliowy', 'Kremowy', 'Czarny', 'Biały', 'Szary',
];

const SKIN = ['#e5ae87', '#f3cdb2', '#d39c70', '#b57d55', '#8f5e3d', '#6b442c', '#4b3022'];
const HAIR = ['#4a3526', '#17130f', '#8a6239', '#d9b36a', '#a8482a', '#8b8f94', '#e9e6df', '#e46aa5', '#3a78d8', '#4caf5c'];
const TROUSERS = ['#2f3640', '#3d5a86', '#17191c', '#8c7a5a', '#5a6340', '#8d939b', '#7a2430', '#e8e6e0'];
const SHOES = ['#22252a', '#6b452b', '#eceae4', '#c8372d', '#2e6fd0', '#f4c20d'];

export const PARTS = [
  'skin', 'hair', 'hairColor', 'beard', 'glasses', 'hat', 'hatColor', 'top', 'topColor', 'bottom', 'bottomColor', 'shoeColor', 'build',
] as const;
export type Part = (typeof PARTS)[number];
export type Look = Record<Part, number>;

interface Choice {
  label: string;
  /** Names of the options; how many there are decides what a look may hold */
  names: readonly string[];
  /** A swatch for every option; null = decided by something else */
  colors?: ReadonlyArray<string | null>;
}

export const CHOICES: Record<Part, Choice> = {
  skin: { label: 'Skóra', names: ['Ciepła', 'Jasna', 'Opalona', 'Śniada', 'Brązowa', 'Ciemnobrązowa', 'Bardzo ciemna'], colors: SKIN },
  hair: { label: 'Fryzura', names: ['Krótkie', 'Bez włosów', 'Długie', 'Kucyk', 'Irokez', 'Afro'] },
  hairColor: {
    label: 'Kolor włosów', colors: HAIR,
    names: ['Brązowe', 'Czarne', 'Ciemny blond', 'Blond', 'Rude', 'Siwe', 'Białe', 'Różowe', 'Niebieskie', 'Zielone'],
  },
  beard: { label: 'Zarost', names: ['Brak', 'Wąsy', 'Bródka', 'Broda'] },
  glasses: { label: 'Okulary', names: ['Brak', 'Zwykłe', 'Przeciwsłoneczne'] },
  hat: { label: 'Nakrycie głowy', names: ['Czapka z daszkiem', 'Brak', 'Daszkiem do tyłu', 'Zimowa', 'Kask', 'Kapelusz'] },
  hatColor: { label: 'Kolor nakrycia głowy', names: ['Jak góra', ...CLOTH_NAMES], colors: [null, ...CLOTH] },
  top: { label: 'Góra', names: ['Kurtka', 'Bluza z kapturem', 'Koszulka', 'Kamizelka odblaskowa'] },
  topColor: { label: 'Kolor góry', names: ['Dobiera pokój', ...CLOTH_NAMES], colors: [null, ...CLOTH] },
  bottom: { label: 'Dół', names: ['Spodnie', 'Krótkie spodenki', 'Dres z paskami'] },
  bottomColor: {
    label: 'Kolor dołu', colors: TROUSERS,
    names: ['Grafitowy', 'Jeans', 'Czarny', 'Khaki', 'Oliwkowy', 'Szary', 'Bordowy', 'Jasny'],
  },
  shoeColor: { label: 'Buty', names: ['Czarne', 'Brązowe', 'Białe', 'Czerwone', 'Niebieskie', 'Żółte'], colors: SHOES },
  build: { label: 'Sylwetka', names: ['Zwykła', 'Szczupła', 'Masywna', 'Z brzuszkiem'] },
};

/** From a save or the network: whatever is not a known option becomes the first one */
export function readLook(raw: unknown): Look {
  const numbers = typeof raw === 'string' ? raw.slice(0, 64).split('.').map(Number) : [];
  const look = {} as Look;
  PARTS.forEach((part, i) => {
    const n = numbers[i];
    look[part] = Number.isInteger(n) && n > 0 && n < CHOICES[part].names.length ? n : 0;
  });
  return look;
}

export const writeLook = (look: Look): string => PARTS.map((part) => look[part]).join('.');

/** '' for the default look: nothing to send or keep */
export function cleanLook(raw: unknown): string {
  const look = readLook(raw);
  return PARTS.some((part) => look[part] > 0) ? writeLook(look) : '';
}

/** The colour the player has chosen for the top, which also marks them in lists and the chat; null = the room's */
export const chosenColor = (look: unknown): string | null => CHOICES.topColor.colors![readLook(look).topColor];

export const colorOf = (look: Look, part: Part): string | null => CHOICES[part].colors?.[look[part]] ?? null;

export function randomLook(): Look {
  const look = {} as Look;
  for (const part of PARTS) look[part] = Math.floor(Math.random() * CHOICES[part].names.length);
  return look;
}
