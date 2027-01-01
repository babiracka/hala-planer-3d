import type { ObjectKind } from '../types';

/**
 * Universal body kit: parts that fit every car (catalogue + per-car mounts, no three.js here).
 * Each part has a variant (0 = none) and a finish, stored flat in CarTuning. Geometry is built from
 * the mounts in bodyKitGeometry.ts, drawn by components/objects/bodyKitRig.ts.
 */

/** Name of the meshes drawn by BodyKitRig */
export const BODY_KIT_MESH_NAME = 'body-kit';

export interface BodyKitFields {
  frontLip: number;
  frontLipFinish: number;
  rearLip: number;
  rearLipFinish: number;
  sideSkirts: number;
  sideSkirtsFinish: number;
  hoodScoop: number;
  hoodScoopFinish: number;
  wing: number;
  wingFinish: number;
  spoiler: number;
  spoilerFinish: number;
  fenders: number;
  fendersFinish: number;
  trim: number;
  trimFinish: number;
}

export type KitPartId = 'frontLip' | 'rearLip' | 'sideSkirts' | 'hoodScoop' | 'wing' | 'spoiler' | 'fenders' | 'trim';
export type KitFinishKey = `${KitPartId}Finish`;
export const kitFinishKey = (id: KitPartId): KitFinishKey => `${id}Finish`;

export const DEFAULT_BODY_KIT: Readonly<BodyKitFields> = Object.freeze({
  frontLip: 0,
  frontLipFinish: 0,
  rearLip: 0,
  rearLipFinish: 0,
  sideSkirts: 0,
  sideSkirtsFinish: 0,
  hoodScoop: 0,
  hoodScoopFinish: 0,
  wing: 0,
  wingFinish: 0,
  spoiler: 0,
  spoilerFinish: 0,
  fenders: 0,
  fendersFinish: 0,
  trim: 0,
  trimFinish: 0,
});

/** Order of the finish values (append only: saved as numbers) */
export const KIT_FINISHES = [
  { label: 'Czarny mat', hint: 'Surowy plastik', price: 0 },
  { label: 'Carbon', hint: 'Lakierowany splot', price: 900 },
  { label: 'Kolor nadwozia', hint: 'Z lakierni, zmienia się z autem', price: 400 },
] as const;

export interface KitVariant {
  label: string;
  hint: string;
  price: number;
  /** Grip gained per (m/s)^2 on each axle, and extra air drag relative to the stock body */
  frontDown: number;
  rearDown: number;
  drag: number;
  /** Made for these cars only: hidden and not fitted on any other */
  only?: readonly ObjectKind[];
  /** Copy of a real aftermarket part: name of its shape in shopKitGeometry.ts */
  shape?: ShopShape;
  /** Fenders: how far they stand out over the tyre, [front, rear] (m); 0 = that axle stays factory */
  swell?: readonly [number, number];
}

/** Shapes built in shopKitGeometry.ts */
export type ShopShape =
  | 'deuce' | 'rsActive' | 'destroy' | 'vary' | 'reGt' | 'bome'
  | 'rb' | 'gv' | 'ap1' | 'mazdaspeed' | 'spats' | 'trd' | 'sportcross' | 'greddy' | 'is200' | 'vertex' | 'tte'
  | 'canards' | 'plus20' | 'plus30' | 'arches' | 'vents' | 'rPack' | 'type2' | 'type3' | 'kgWorks' | 'custom'
  | 'power1' | 'power2' | 'tailPanel' | 'eyelids';

/** First variant of the bumpers and skirts that is a whole drift panel instead of a lip */
export const DRIFT_VARIANT = 4;
/** First variant made for the Mazda MX-5 NB only */
export const NB_VARIANT = 6;
const NB: readonly ObjectKind[] = ['mazda_mx5_nb'];
const NA: readonly ObjectKind[] = ['mazda_mx5_na_stock'];
const NA_NB: readonly ObjectKind[] = [...NA, ...NB];
const IS200: readonly ObjectKind[] = ['lexus_is200'];

/** A real part: [front, rear] downforce in 1e-5 */
const shop = (
  shape: ShopShape,
  label: string,
  hint: string,
  price: number,
  only: readonly ObjectKind[] | undefined,
  [front, rear]: readonly [number, number],
  drag: number,
  more: Pick<KitVariant, 'swell'> = {}
): KitVariant => ({ label, hint, price, frontDown: front * 1e-5, rearDown: rear * 1e-5, drag, only, shape, ...more });

export interface KitPartDef {
  id: KitPartId;
  label: string;
  /** variants[0] = not fitted */
  variants: readonly KitVariant[];
}

const none = (hint: string): KitVariant => ({ label: 'Brak', hint, price: 0, frontDown: 0, rearDown: 0, drag: 0 });

/** Variant numbers are saved in layouts and links: append only */
export const KIT_PARTS: readonly KitPartDef[] = [
  {
    id: 'frontLip',
    label: 'Zderzak przód',
    variants: [
      none('Seryjny zderzak'),
      { label: 'Lip', hint: 'Niska listwa pod zderzak', price: 450, frontDown: 1.5e-5, rearDown: 0, drag: 0 },
      { label: 'Splitter', hint: 'Płaska płyta z bokami', price: 900, frontDown: 4e-5, rearDown: 0, drag: 0.01 },
      { label: 'Splitter + canardy', hint: 'Płyta i lotki na rogach', price: 1500, frontDown: 6e-5, rearDown: 0, drag: 0.025 },
      { label: 'Drift dokładka', hint: 'Pas pod seryjny zderzak', price: 900, frontDown: 3e-5, rearDown: 0, drag: 0.01 },
      { label: 'Drift zderzak', hint: 'Cały, trzy proste wloty', price: 2400, frontDown: 4e-5, rearDown: 0, drag: 0.02 },
      { label: 'Tupperware large', hint: 'Fabryczna dokładka z NB2', price: 950, frontDown: 2e-5, rearDown: 0, drag: 0.005, only: NB },
      { label: 'Garage Vary', hint: 'Cały, szeroki wlot, wywinięty dół', price: 2800, frontDown: 4.5e-5, rearDown: 0, drag: 0.02, only: NB },
      shop('deuce', 'KBD Deuce', 'Cały, trzy kanciaste wloty', 3600, NA, [4, 0], 0.02),
      shop('rsActive', 'RS Active', 'Cały, uśmiech i głębokie kieszenie', 3900, NA, [4, 0], 0.02),
      shop('destroy', 'Destroy or Die', 'Cały, obły, wąski wlot', 2100, NA, [3, 0], 0.015),
      shop('vary', 'Garage Vary T-N', 'Cały, szeroki wlot, zadarte rogi', 3300, NA, [4.5, 0], 0.02),
      shop('rb', 'ByBa RB', 'Głęboka dokładka, ostre rogi', 1150, NA, [3.5, 0], 0.015),
      shop('gv', 'ByBa GV', 'Płaska dokładka z krawędzią', 800, NA_NB, [2.5, 0], 0.005),
      shop('reGt', 'CarbonMiata RE-GT', 'Cały, wielki wlot i kanały', 2800, NB, [6, 0], 0.03),
      shop('bome', 'BOME', 'Cały, owalny wlot, wloty łezki', 2600, NB, [4, 0], 0.02),
      shop('ap1', 'ByBa AP1', 'Dokładka, niska na rogach', 1080, NB, [2.5, 0], 0.01),
      shop('mazdaspeed', 'ByBa Mazdaspeed', 'Gładka dokładka pod zderzak', 1270, NB, [2, 0], 0.005),
      shop('trd', 'ByBa TRD', 'Wysoka dokładka Elegance Sport', 999, IS200, [2.5, 0], 0.01),
      shop('sportcross', 'ByBa Sportcross', 'Cienka dokładka', 1000, IS200, [2, 0], 0.005),
      shop('greddy', 'ByBa Greddy', 'Dokładka z wycięciem środkiem', 990, IS200, [2.5, 0], 0.01),
      shop('is200', 'ByBa zderzak', 'Cały, szeroki wlot, dwa boczne', 1600, IS200, [4, 0], 0.02),
      shop('canards', 'ByBa canardy', 'Lotki na rogi, pasują wszędzie', 670, undefined, [2, 0], 0.015),
    ],
  },
  {
    id: 'rearLip',
    label: 'Zderzak tył',
    variants: [
      none('Seryjny zderzak'),
      { label: 'Lip', hint: 'Niska listwa pod zderzak', price: 450, frontDown: 0, rearDown: 5e-6, drag: 0 },
      { label: 'Dyfuzor', hint: 'Pięć żeber', price: 950, frontDown: 0, rearDown: 1.5e-5, drag: 0 },
      { label: 'Dyfuzor wyścigowy', hint: 'Głęboki, siedem żeber', price: 1700, frontDown: 0, rearDown: 2.5e-5, drag: 0.01 },
      { label: 'Drift dokładka', hint: 'Pas pod seryjny zderzak', price: 850, frontDown: 0, rearDown: 1e-5, drag: 0.005 },
      { label: 'Drift zderzak', hint: 'Cały, wycięcie na wydech', price: 2300, frontDown: 0, rearDown: 2e-5, drag: 0.01 },
      { label: 'Garage Vary', hint: 'Cały, wysokie wycięcie i żebra', price: 2700, frontDown: 0, rearDown: 2.5e-5, drag: 0.01, only: NB },
      shop('deuce', 'KBD Deuce', 'Cały, szeroki dół, wycięcie na wydech', 3400, NA, [0, 2], 0.01),
      shop('destroy', 'Destroy or Die', 'Cały, obły, wycięcie na wydech', 2000, NA, [0, 1.5], 0.01),
      shop('vary', 'Garage Vary T-N', 'Cały, otwarty środek, zadarte rogi', 3200, NA, [0, 2.5], 0.01),
      shop('spats', 'ByBa narożniki', 'Dwie dokładki za kołami', 570, NA, [0, 0.5], 0),
      shop('bome', 'BOME narożniki', 'Dwie wysokie dokładki za kołami', 750, NB, [0, 0.7], 0.005),
      shop('ap1', 'ByBa AP1 narożniki', 'Długie dokładki za kołami', 700, NB, [0, 0.7], 0.005),
      shop('trd', 'ByBa TRD', 'Wysoka dokładka Elegance Sport', 1000, IS200, [0, 1], 0.005),
      shop('vertex', 'ByBa Vertex', 'Prosty pas, łuk na wydech', 990, IS200, [0, 1], 0.005),
      shop('tte', 'ByBa TTE', 'Niska dokładka z przetłoczeniem', 850, IS200, [0, 0.7], 0.005),
    ],
  },
  {
    id: 'sideSkirts',
    label: 'Progi',
    variants: [
      none('Seryjne progi'),
      { label: 'Listwy', hint: 'Dyskretne, pod próg', price: 500, frontDown: 0, rearDown: 0, drag: 0 },
      { label: 'Płetwy', hint: 'Szeroka płyta', price: 850, frontDown: 1e-5, rearDown: 1e-5, drag: 0 },
      { label: 'Płetwy z lotkami', hint: 'Płyta i lotka przed tylnym kołem', price: 1200, frontDown: 1e-5, rearDown: 1e-5, drag: 0.01 },
      { label: 'Drift dokładki', hint: 'Prosty pas od koła do koła', price: 950, frontDown: 1e-5, rearDown: 1e-5, drag: 0.01 },
      { label: 'Drift szerokie', hint: 'Wyższe, szersze ku tyłowi', price: 1500, frontDown: 1e-5, rearDown: 1e-5, drag: 0.01 },
      { label: 'Tupperware small', hint: 'Fabryczne z NB1, małe chlapacze', price: 700, frontDown: 0, rearDown: 0, drag: 0, only: NB },
      { label: 'Tupperware large', hint: 'Fabryczne z NB2, wysokie z tyłu', price: 1100, frontDown: 5e-6, rearDown: 5e-6, drag: 0.005, only: NB },
      { label: 'Garage Vary', hint: 'Wywinięta krawędź, zadarte końce', price: 1700, frontDown: 1e-5, rearDown: 1e-5, drag: 0.01, only: NB },
      shop('deuce', 'KBD Deuce', 'Szerokie, pochylone na zewnątrz', 2200, NA, [1, 1], 0.01),
      shop('destroy', 'Destroy or Die', 'Obłe, wysokie przy kołach', 2000, NA, [0.5, 0.5], 0.005),
      shop('vary', 'Garage Vary T-N', 'Zadarta krawędź przed tylnym kołem', 1900, NA, [1, 1], 0.01),
      shop('rb', 'ByBa RB', 'Płaska płyta pod próg', 555, NA, [1, 1], 0.005),
      shop('gv', 'ByBa przedłużenia', 'Listwy zwężane do przodu', 650, NA_NB, [0.5, 0.5], 0),
      shop('reGt', 'CarbonMiata RE-GT', 'Głębokie, podcięte z przodu', 1900, NB, [1, 1], 0.01),
      shop('bome', 'BOME', 'Z kanałem przed tylnym kołem', 1500, NB, [1, 1], 0.01),
      shop('ap1', 'ByBa AP1', 'Rosną ku tylnemu kołu', 1350, NB, [0.5, 1], 0.005),
      shop('mazdaspeed', 'ByBa Mazdaspeed', 'Wysoka płetwa przed tylnym kołem', 1050, NB, [0.5, 1], 0.005),
      shop('trd', 'ByBa TRD', 'Pełne, Elegance Sport', 1250, IS200, [0.5, 0.5], 0.005),
    ],
  },
  {
    id: 'hoodScoop',
    label: 'Wlot na masce',
    variants: [
      none('Gładka maska'),
      { label: 'Rajdowy', hint: 'Jeden duży, środkiem', price: 700, frontDown: 0, rearDown: 0, drag: 0.01 },
      { label: 'Nozdrza', hint: 'Dwa niskie po bokach', price: 800, frontDown: 0, rearDown: 0, drag: 0.005 },
      { label: 'Cowl', hint: 'Odwrócony, otwarty do szyby', price: 900, frontDown: 0, rearDown: 0, drag: 0.01 },
      shop('vents', 'ByBa z żaluzjami', 'Maska z sześcioma szczelinami', 2100, [...NA, ...IS200], [1, 0], 0.005),
      shop('rsActive', 'RS Active', 'Maska z dwoma garbami', 2400, NA, [0, 0], 0.005),
    ],
  },
  {
    id: 'wing',
    label: 'Skrzydło wyścigowe',
    variants: [
      none('Bez skrzydła'),
      { label: 'GT', hint: 'Jeden płat na wspornikach', price: 1900, frontDown: 0, rearDown: 5.5e-5, drag: 0.06 },
      { label: 'Łabędzia szyja', hint: 'Szersze, wsporniki od góry', price: 2900, frontDown: 0, rearDown: 7e-5, drag: 0.07 },
      { label: 'Dwupłatowe', hint: 'Najwięcej docisku i oporu', price: 3600, frontDown: 0, rearDown: 9e-5, drag: 0.11 },
      shop('power1', 'ByBa 326 Power V1', 'Niskie, szerokie, opadające końce', 1550, undefined, [0, 5], 0.05),
      shop('power2', 'ByBa 326 Power V2', 'Wyższe, płyty boczne', 1500, undefined, [0, 6], 0.065),
    ],
  },
  {
    id: 'spoiler',
    label: 'Spoiler',
    variants: [
      none('Goła krawędź'),
      { label: 'Ducktail', hint: 'Zadarta krawędź', price: 600, frontDown: 0, rearDown: 1.5e-5, drag: 0.01 },
      { label: 'Lotka na klapę', hint: 'Mały płat na nóżkach', price: 750, frontDown: 0, rearDown: 2e-5, drag: 0.015 },
      { label: 'Duży ducktail', hint: 'Wysoki i długi', price: 950, frontDown: 0, rearDown: 2.5e-5, drag: 0.03 },
      shop('rPack', 'ByBa R Pack', 'Niski płat wzdłuż krawędzi', 970, NA, [0, 1.5], 0.01),
      shop('rb', 'ByBa RB ducktail', 'Wysoki, na śrubach', 1050, NA, [0, 3], 0.035),
      shop('type2', 'ByBa Type 2', 'Gładko przechodzi w klapę', 780, NA, [0, 1.2], 0.005),
      shop('type3', 'ByBa Type 3', 'Ostry, otwór na trzecie światło', 780, NA, [0, 1.8], 0.015),
      shop('kgWorks', 'ByBa KG Works', 'Płat nad klapą', 870, NA, [0, 2.2], 0.02),
      shop('custom', 'ByBa ducktail', 'Zadarty, otwór na trzecie światło', 820, NB, [0, 2], 0.02),
    ],
  },
  {
    id: 'fenders',
    label: 'Nadkola',
    variants: [
      none('Seryjne błotniki'),
      { label: 'Nitowane', hint: 'Poszerzenia na nitach', price: 1800, frontDown: 0, rearDown: 0, drag: 0.02 },
      { label: 'Gładkie', hint: 'Szersze, bez nitów', price: 2600, frontDown: 0, rearDown: 0, drag: 0.02 },
      shop('vary', 'Garage Vary T-1', 'Gładkie, +60/70 mm, szczelina', 4600, NA, [0, 0], 0.025, { swell: [0.06, 0.07] }),
      shop('rb', 'ByBa RB', 'Grube łuki na śrubach', 1100, NA, [0, 0], 0.03, { swell: [0.07, 0.08] }),
      shop('plus30', 'ByBa +30 mm', 'Tylko tylne, gładkie', 1290, NA, [0, 0], 0.01, { swell: [0, 0.03] }),
      shop('reGt', 'CarbonMiata RE-GT', 'Gładkie, +30/35 mm, szczelina', 3400, NB, [0, 0], 0.015, { swell: [0.03, 0.035] }),
      shop('arches', 'ByBa 10 części', 'Wąskie łuki na śrubach', 1500, IS200, [0, 0], 0.02, { swell: [0.04, 0.04] }),
      shop('plus20', 'ByBa +20 mm', 'Tylko przednie, gładkie', 1450, IS200, [0, 0], 0.005, { swell: [0.02, 0] }),
    ],
  },
  {
    id: 'trim',
    label: 'Dodatki',
    variants: [
      none('Bez dodatków'),
      shop('tailPanel', 'ByBa panel tylny', 'Gładki panel między lampami', 950, NA, [0, 0], 0),
      shop('eyelids', 'ByBa brewki', 'Nakładki na reflektory', 300, IS200, [0, 0], 0),
    ],
  },
];

/** Numbers of the variants a car can wear */
export function kitVariantsFor(part: KitPartDef, kind: ObjectKind): number[] {
  return part.variants.flatMap((v, i) => (!v.only || v.only.includes(kind) ? [i] : []));
}

/** Variant really fitted: a part made for another car (its kind was changed, an edited save) counts as none */
export function fittedVariant(kind: ObjectKind, part: KitPartDef, t: BodyKitFields): number {
  const only = part.variants[t[part.id]].only;
  return only && !only.includes(kind) ? 0 : t[part.id];
}

/** True when any part is fitted */
export function hasBodyKit(kind: ObjectKind, t: BodyKitFields): boolean {
  return KIT_PARTS.some((p) => fittedVariant(kind, p, t) > 0);
}

export function bodyKitPrice(kind: ObjectKind, t: BodyKitFields): number {
  let sum = 0;
  for (const p of KIT_PARTS) {
    const v = fittedVariant(kind, p, t);
    if (v > 0) sum += p.variants[v].price + KIT_FINISHES[t[kitFinishKey(p.id)]].price;
  }
  return sum;
}

export interface KitAero {
  frontDown: number;
  rearDown: number;
  /** The part of it made under the car (lips, diffuser, skirts), which depends on the ride height */
  frontUnder: number;
  rearUnder: number;
  /** Multiplier of the car's air drag, 1 = stock */
  drag: number;
}

/** Parts that work with the air under the car */
const UNDER_PARTS: readonly KitPartId[] = ['frontLip', 'rearLip', 'sideSkirts'];

export function bodyKitAero(kind: ObjectKind, t: BodyKitFields): KitAero {
  const out: KitAero = { frontDown: 0, rearDown: 0, frontUnder: 0, rearUnder: 0, drag: 1 };
  for (const p of KIT_PARTS) {
    const v = p.variants[fittedVariant(kind, p, t)];
    out.frontDown += v.frontDown;
    out.rearDown += v.rearDown;
    if (UNDER_PARTS.includes(p.id)) {
      out.frontUnder += v.frontDown;
      out.rearUnder += v.rearDown;
    }
    out.drag += v.drag;
  }
  return out;
}

/** Top of the downforce curve (m/s): faster than this the grip gain stops growing */
const DOWNFORCE_MAX_SPEED = 50;

/** What the factory body of a sports car gives by itself, in the same units as the parts: [front, rear] */
export const STOCK_DOWNFORCE: Partial<Record<ObjectKind, readonly [number, number]>> = {
  audi_r8: [1.5e-5, 2e-5],
  corvette_c6: [1e-5, 1.5e-5],
  ferrari_512tr: [1e-5, 1.5e-5],
  lamborghini_diablo_vt: [1e-5, 1.5e-5],
  porsche_911_singer: [1e-5, 1.5e-5],
  porsche_911_targa: [1e-5, 1.5e-5],
  toyota_supra: [1e-5, 1.5e-5],
  audi_r8_gt: [1.5e-5, 2e-5],
  lexus_lfa: [1e-5, 1.5e-5],
  mercedes_amg_gtr: [1e-5, 1.5e-5],
  porsche_911_gt3rs_991: [1.5e-5, 2e-5],
  porsche_911_rs30: [1e-5, 1.5e-5],
  shelby_gt350r: [1e-5, 1.5e-5],
};

/** Grip multiplier of an axle at a speed along the car; 1 for a car without downforce */
export function downforceGrip(down: number | undefined, speed: number): number {
  if (!down) return 1;
  const v = Math.min(Math.abs(speed), DOWNFORCE_MAX_SPEED);
  return 1 + down * v * v;
}

// ---------------------------------------------------------------------------
// Mounts
// ---------------------------------------------------------------------------

/** Edge the part is swept along: right half is mirrored. [x, z] from the centre line outwards */
interface EdgeMount {
  /** Height of the panel's lower edge */
  y: number;
  line: ReadonlyArray<readonly [number, number]>;
}

/**
 * Where parts sit on a car, in car space (+Z front, +X left, y = 0 on the ground, metres).
 * Measured on the bodies in public/models with 1 cm depth maps of the sprung body (outline = outermost
 * skin within 7 cm above the lower edge). Changing a GLB or the catalogue size means measuring again.
 */
export interface BodyKitMount {
  front: EdgeMount;
  rear: EdgeMount;
  /** Sill between the arches, rear to front */
  sill: EdgeMount;
  /** Trailing edge of the boot lid or roof: [x, y, z, y of the panel `tailDepth` further forward] */
  tail: ReadonlyArray<readonly [number, number, number, number]>;
  tailDepth: number;
  /** The trailing edge is the roof's (estates, hatches), so parts extend back instead of standing up */
  roof: boolean;
  hood: {
    /** y = a + b*q + c*q^2 + d*x^2 + e*x^2*q, q = z - z0 */
    z0: number;
    fit: readonly [number, number, number, number, number];
    /** Middle of the scoops along the car */
    z: number;
    /** Half width / length / height of the central scoop */
    scoop: readonly [number, number, number];
    /** x of the twin nostrils */
    nostrilX: number;
  };
  /** Seam where a replacement bumper meets the body: [x from the centre line, y]. Default: 27 cm above the edge */
  seamFront?: ReadonlyArray<readonly [number, number]>;
  seamRear?: ReadonlyArray<readonly [number, number]>;
  /** Side of the car the big exhaust of a drift bumper comes out on */
  exhaustX?: number;
  /** Half width of a tow bar in the middle of the rear bumper: drift bumpers let it stick out */
  towBar?: number;
  /** Windows painted on an opaque body, for stickers: [a0, a1, y0, y1], a = |x| in front, z on the side */
  paintedGlass?: { front: readonly [number, number, number, number]; side: readonly [number, number, number, number] };
  /** Racing wing: strut foot (x, y, z), height of the blade above it, blade offset backwards, blade span */
  wing: { x: number; y: number; z: number; height: number; back: number; span: number };
}

const E46: BodyKitMount = {
  front: { y: 0.175, line: [[0, 2.127], [0.15, 2.116], [0.3, 2.088], [0.45, 2.044], [0.6, 1.981], [0.7, 1.909], [0.798, 1.759]] },
  rear: { y: 0.26, line: [[0, -2.122], [0.25, -2.112], [0.4, -2.094], [0.55, -2.046], [0.7, -1.984], [0.75, -1.955], [0.796, -1.905], [0.844, -1.705]] },
  sill: { y: 0.185, line: [[0.857, -0.934], [0.856, -0.684], [0.875, 0.166], [0.868, 0.566], [0.85, 0.866], [0.852, 0.966]] },
  tail: [[0, 1.034, -2.02, 1.039], [0.2, 1.03, -2.012, 1.035], [0.4, 1.022, -1.998, 1.026], [0.5, 1.016, -1.988, 1.02], [0.6, 1.008, -1.97, 1.012]],
  tailDepth: 0.075,
  roof: false,
  hood: { z0: 1.475, fit: [0.8659, -0.1739, -0.076, -0.16, -0.109], z: 1.42, scoop: [0.2, 0.4, 0.07], nostrilX: 0.32 },
  seamFront: [[0, 0.5]],
  seamRear: [[0, 0.6]],
  exhaustX: 0.45,
  wing: { x: 0.42, y: 1.02, z: -1.955, height: 0.27, back: 0.08, span: 1.42 },
};

/** The coupe is the compact's model stretched to its own catalogue size */
function scaleMount(m: BodyKitMount, sx: number, sy: number, sz: number): BodyKitMount {
  const edge = (e: EdgeMount): EdgeMount => ({ y: e.y * sy, line: e.line.map(([x, z]) => [x * sx, z * sz] as const) });
  const [a, b, c, d, e] = m.hood.fit;
  return {
    front: edge(m.front),
    rear: edge(m.rear),
    sill: edge(m.sill),
    tail: m.tail.map(([x, y, z, f]) => [x * sx, y * sy, z * sz, f * sy] as const),
    tailDepth: m.tailDepth * sz,
    roof: m.roof,
    seamFront: m.seamFront?.map(([x, y]) => [x * sx, y * sy] as const),
    seamRear: m.seamRear?.map(([x, y]) => [x * sx, y * sy] as const),
    exhaustX: m.exhaustX === undefined ? undefined : m.exhaustX * sx,
    towBar: m.towBar === undefined ? undefined : m.towBar * sx,
    paintedGlass: m.paintedGlass,
    hood: {
      ...m.hood,
      z0: m.hood.z0 * sz,
      z: m.hood.z * sz,
      fit: [a * sy, (b * sy) / sz, (c * sy) / (sz * sz), (d * sy) / (sx * sx), (e * sy) / (sx * sx * sz)],
    },
    wing: { ...m.wing, x: m.wing.x * sx, y: m.wing.y * sy, z: m.wing.z * sz },
  };
}

export const BODY_KIT_MOUNTS: Partial<Record<ObjectKind, BodyKitMount>> = {
  mazda_mx5_nb: {
    front: { y: 0.22, line: [[0, 1.928], [0.3, 1.91], [0.4, 1.894], [0.45, 1.873], [0.65, 1.753], [0.732, 1.653], [0.783, 1.553]] },
    rear: { y: 0.335, line: [[0, -1.965], [0.35, -1.95], [0.5, -1.908], [0.6, -1.856], [0.65, -1.808], [0.735, -1.658], [0.773, -1.558], [0.795, -1.458]] },
    sill: { y: 0.21, line: [[0.838, -0.732], [0.823, -0.332], [0.823, 0.818]] },
    tail: [[0, 0.879, -1.87, 0.874], [0.15, 0.87, -1.87, 0.871], [0.3, 0.857, -1.85, 0.866], [0.4, 0.851, -1.81, 0.862], [0.5, 0.848, -1.75, 0.861], [0.6, 0.847, -1.68, 0.862]],
    tailDepth: 0.13,
    roof: false,
    hood: { z0: 1.375, fit: [0.7842, -0.2131, -0.2588, -0.0655, 0.0042], z: 1.3, scoop: [0.19, 0.38, 0.065], nostrilX: 0.33 },
    seamFront: [[0, 0.505]],
    seamRear: [[0, 0.565]],
    exhaustX: -0.47,
    wing: { x: 0.38, y: 0.862, z: -1.62, height: 0.3, back: 0.14, span: 1.36 },
  },
  mazda_mx5_na_stock: {
    front: { y: 0.21, line: [[0, 1.867], [0.1, 1.864], [0.25, 1.85], [0.4, 1.836], [0.5, 1.789], [0.6, 1.702], [0.65, 1.647], [0.7, 1.577]] },
    rear: { y: 0.29, line: [[0, -1.947], [0.25, -1.929], [0.4, -1.903], [0.5, -1.875], [0.6, -1.825], [0.65, -1.761], [0.7, -1.64], [0.74, -1.503]] },
    sill: { y: 0.18, line: [[0.767, -0.7], [0.762, -0.5], [0.762, 0], [0.773, 0.5], [0.776, 0.75]] },
    tail: [[0, 0.824, -1.84, 0.843], [0.15, 0.821, -1.83, 0.84], [0.3, 0.81, -1.81, 0.832], [0.4, 0.799, -1.8, 0.826], [0.5, 0.794, -1.75, 0.821], [0.6, 0.776, -1.7, 0.81]],
    tailDepth: 0.13,
    roof: false,
    hood: { z0: 1.3, fit: [0.7765, -0.2014, -0.1569, -0.0835, 0.1438], z: 1.25, scoop: [0.19, 0.38, 0.065], nostrilX: 0.33 },
    seamFront: [[0, 0.5]],
    seamRear: [[0, 0.56]],
    exhaustX: -0.489,
    wing: { x: 0.38, y: 0.83, z: -1.6, height: 0.3, back: 0.14, span: 1.36 },
  },
  bmw_e46_compact: E46,
  bmw_e46_coupe: scaleMount(E46, 4.49 / 4.26, 1.37 / 1.41, 4.49 / 4.26),
  subaru_forester_mk2: {
    front: { y: 0.34, line: [[0, 2.17], [0.4, 2.168], [0.55, 2.146], [0.65, 2.104], [0.7, 2.076], [0.75, 2.024], [0.778, 1.974], [0.84, 1.724]] },
    rear: { y: 0.4, line: [[0, -2.221], [0.45, -2.207], [0.55, -2.191], [0.65, -2.158], [0.75, -2.091], [0.794, -2.041], [0.824, -1.941], [0.849, -1.741], [0.855, -1.591]] },
    sill: { y: 0.285, line: [[0.823, -0.791], [0.822, 0.509], [0.823, 0.88]] },
    tail: [[0, 1.543, -1.83, 1.561], [0.2, 1.541, -1.83, 1.559], [0.4, 1.539, -1.82, 1.555], [0.5, 1.526, -1.82, 1.553]],
    tailDepth: 0.13,
    roof: true,
    // Bigger scoop than elsewhere: it covers the factory one
    hood: { z0: 1.5, fit: [1.0018, -0.1493, -0.0082, -0.1349, -0.0037], z: 1.3, scoop: [0.36, 0.56, 0.1], nostrilX: 0.5 },
    seamFront: [[0, 0.62], [0.45, 0.62], [0.7, 0.66]],
    seamRear: [[0, 0.6], [0.45, 0.6], [0.65, 0.66]],
    exhaustX: 0.4,
    wing: { x: 0.36, y: 1.556, z: -1.7, height: 0.16, back: 0.12, span: 1.4 },
  },
  nissan_cube: {
    front: { y: 0.23, line: [[0, 1.984], [0.4, 1.972], [0.5, 1.956], [0.6, 1.913], [0.7, 1.828], [0.805, 1.628], [0.81, 1.578]] },
    rear: { y: 0.305, line: [[0, -1.956], [0.3, -1.962], [0.5, -1.951], [0.6, -1.931], [0.65, -1.911], [0.7, -1.871], [0.799, -1.721]] },
    sill: { y: 0.21, line: [[0.799, -0.907], [0.794, 0.793]] },
    tail: [[0, 1.642, -1.7, 1.647], [0.3, 1.64, -1.7, 1.646], [0.45, 1.636, -1.69, 1.642], [0.55, 1.628, -1.67, 1.638], [0.6, 1.625, -1.64, 1.633]],
    tailDepth: 0.13,
    roof: true,
    hood: { z0: 1.435, fit: [1.0438, -0.1723, -0.0668, -0.0675, -0.0594], z: 1.42, scoop: [0.22, 0.36, 0.065], nostrilX: 0.36 },
    seamFront: [[0, 0.66]],
    seamRear: [[0, 0.585]],
    exhaustX: -0.42,
    wing: { x: 0.36, y: 1.644, z: -1.58, height: 0.16, back: 0.12, span: 1.36 },
  },
  bmw_f11_laweta: {
    front: { y: 0.265, line: [[0, 2.411], [0.3, 2.404], [0.45, 2.386], [0.65, 2.328], [0.75, 2.274], [0.8, 2.228], [0.859, 2.128], [0.888, 2.028]] },
    rear: { y: 0.35, line: [[0, -2.446], [0.3, -2.433], [0.55, -2.39], [0.6, -2.375], [0.7, -2.31], [0.75, -2.259], [0.803, -2.159], [0.854, -1.959], [0.889, -1.759]] },
    sill: { y: 0.235, line: [[0.916, -0.927], [0.902, 0.723], [0.903, 0.923], [0.912, 1.173]] },
    tail: [[0, 1.432, -1.935, 1.448], [0.2, 1.426, -1.93, 1.443], [0.35, 1.41, -1.91, 1.429], [0.45, 1.392, -1.89, 1.415], [0.55, 1.359, -1.85, 1.385]],
    tailDepth: 0.13,
    roof: true,
    hood: { z0: 1.66, fit: [0.9831, -0.1434, -0.0732, -0.0648, -0.0066], z: 1.6, scoop: [0.22, 0.44, 0.07], nostrilX: 0.38 },
    seamFront: [[0, 0.565], [0.45, 0.565], [0.7, 0.62]],
    seamRear: [[0, 0.605]],
    exhaustX: 0.56,
    wing: { x: 0.36, y: 1.422, z: -1.8, height: 0.17, back: 0.14, span: 1.46 },
  },
  trabant: {
    // The jerrycans hang in front of the bumper, the tow ball behind it: both stay outside the outline
    front: { y: 0.28, line: [[0, 1.72], [0.2, 1.72], [0.25, 1.703], [0.45, 1.68], [0.7, 1.669], [0.75, 1.645], [0.766, 1.595], [0.756, 1.445]] },
    rear: { y: 0.33, line: [[0, -1.648], [0.314, -1.63], [0.737, -1.58], [0.752, -1.53], [0.75, -1.48], [0.732, -1.38], [0.715, -1.18]] },
    sill: { y: 0.215, line: [[0.723, -0.51], [0.723, 0.79]] },
    tail: [[0, 1.3, -1.35, 1.315], [0.15, 1.294, -1.35, 1.306], [0.3, 1.278, -1.33, 1.289], [0.4, 1.26, -1.32, 1.269], [0.5, 1.239, -1.3, 1.246]],
    tailDepth: 0.13,
    roof: true,
    hood: { z0: 1.2, fit: [0.8653, -0.1795, -0.1969, -0.1673, 0.0681], z: 1.2, scoop: [0.18, 0.36, 0.06], nostrilX: 0.28 },
    seamFront: [[0, 0.375]],
    seamRear: [[0, 0.43]],
    exhaustX: 0.4,
    towBar: 0.1,
    paintedGlass: { front: [0, 0.56, 0.98, 1.225], side: [-1.25, -0.55, 0.92, 1.25] },
    wing: { x: 0.34, y: 1.276, z: -1.27, height: 0.17, back: 0.14, span: 1.24 },
  },
  mini_cooper_2000: {
    front: { y: 0.195, line: [[0, 1.762], [0.15, 1.762], [0.45, 1.713], [0.65, 1.642], [0.7, 1.612], [0.735, 1.58]] },
    rear: { y: 0.25, line: [[0, -1.8], [0.1, -1.795], [0.4, -1.769], [0.6, -1.731], [0.75, -1.674], [0.755, -1.62]] },
    sill: { y: 0.175, line: [[0.786, -0.889], [0.774, -0.789], [0.784, 0.211], [0.776, 0.661], [0.794, 0.811]] },
    tail: [[0, 1.343, -1.43, 1.35], [0.2, 1.341, -1.42, 1.347], [0.35, 1.327, -1.4, 1.34], [0.45, 1.3, -1.385, 1.322]],
    tailDepth: 0.13,
    roof: true,
    hood: { z0: 1.25, fit: [0.8423, -0.1798, -0.1164, -0.1504, -0.128], z: 1.24, scoop: [0.18, 0.34, 0.065], nostrilX: 0.29 },
    seamFront: [[0, 0.455], [0.4, 0.455], [0.65, 0.5]],
    seamRear: [[0, 0.51]],
    exhaustX: 0,
    wing: { x: 0.32, y: 1.336, z: -1.33, height: 0.16, back: 0.12, span: 1.28 },
  },
  range_rover_p38: {
    front: { y: 0.37, line: [[0, 2.33], [0.287, 2.325], [0.526, 2.315], [0.736, 2.3], [0.788, 2.294], [0.888, 2.237], [0.938, 2.157], [0.949, 2.09]] },
    rear: { y: 0.43, line: [[0, -2.33], [0.339, -2.327], [0.63, -2.321], [0.775, -2.316], [0.891, -2.277], [0.948, -2.208], [0.968, -2.12]] },
    sill: { y: 0.41, line: [[0.895, -0.718], [0.897, 0.2], [0.892, 1.027]] },
    tail: [[0, 1.742, -1.856, 1.782], [0.2, 1.742, -1.856, 1.782], [0.4, 1.74, -1.856, 1.778], [0.55, 1.737, -1.856, 1.771], [0.62, 1.733, -1.856, 1.765]],
    tailDepth: 0.13,
    seamFront: [[0, 0.75]],
    seamRear: [[0, 0.68]],
    exhaustX: -0.55,
    towBar: 0.06,
    roof: true,
    hood: { z0: 1.55, fit: [1.1392, -0.0686, -0.0485, 0, 0], z: 1.5, scoop: [0.24, 0.42, 0.07], nostrilX: 0.38 },
    wing: { x: 0.4, y: 1.778, z: -1.68, height: 0.18, back: 0.12, span: 1.5 },
  },
  mazda_rx7_fc: {
    front: { y: 0.24, line: [[0, 2.129], [0.248, 2.123], [0.492, 2.079], [0.633, 2.008], [0.722, 1.904], [0.764, 1.752], [0.784, 1.635]] },
    rear: { y: 0.3, line: [[0, -2.137], [0.25, -2.135], [0.497, -2.116], [0.643, -2.075], [0.738, -2.011], [0.796, -1.854], [0.798, -1.735]] },
    sill: { y: 0.2, line: [[0.776, -0.764], [0.755, 0], [0.768, 0.883]] },
    tail: [[0, 0.917, -2.03, 0.929], [0.2, 0.915, -2.03, 0.927], [0.4, 0.911, -2.03, 0.922], [0.55, 0.9, -2.03, 0.916], [0.65, 0.852, -2.03, 0.911]],
    tailDepth: 0.12,
    roof: false,
    // Covers the factory scoop
    hood: { z0: 1.35, fit: [0.8235, -0.1654, -0.0994, -0.0445, 0.0536], z: 1.36, scoop: [0.25, 0.42, 0.09], nostrilX: 0.42 },
    seamFront: [[0, 0.505]],
    seamRear: [[0, 0.635]],
    exhaustX: 0.5,
    wing: { x: 0.42, y: 0.915, z: -1.94, height: 0.27, back: 0.12, span: 1.4 },
  },
  nissan_300zx: {
    front: { y: 0.23, line: [[0, 2.129], [0.247, 2.115], [0.491, 2.05], [0.634, 1.962], [0.726, 1.862], [0.826, 1.608], [0.837, 1.489]] },
    rear: { y: 0.29, line: [[0, -2.125], [0.249, -2.121], [0.495, -2.091], [0.64, -2.046], [0.737, -1.989], [0.842, -1.808], [0.854, -1.692]] },
    sill: { y: 0.19, line: [[0.823, -0.841], [0.798, 0], [0.812, 0.821]] },
    // Over the blade of the factory spoiler
    tail: [[0, 1.012, -2.0, 1.01], [0.2, 1.011, -2.0, 1.009], [0.4, 1.007, -1.99, 1.005], [0.55, 0.997, -1.97, 0.998], [0.65, 0.96, -1.95, 0.965]],
    tailDepth: 0.1,
    roof: false,
    hood: { z0: 1.35, fit: [0.8208, -0.1874, -0.188, -0.0561, 0.0571], z: 1.3, scoop: [0.2, 0.4, 0.07], nostrilX: 0.34 },
    seamFront: [[0, 0.468]],
    seamRear: [[0, 0.61]],
    exhaustX: 0.5,
    wing: { x: 0.45, y: 0.93, z: -1.9, height: 0.3, back: 0.14, span: 1.5 },
  },
  mazda_929_hb: {
    front: { y: 0.27, line: [[0, 2.231], [0.249, 2.228], [0.496, 2.206], [0.642, 2.169], [0.737, 2.117], [0.779, 2.063], [0.795, 1.952]] },
    rear: { y: 0.33, line: [[0, -2.248], [0.25, -2.247], [0.5, -2.233], [0.649, -2.205], [0.747, -2.16], [0.792, -2.108], [0.808, -1.992]] },
    sill: { y: 0.22, line: [[0.793, -0.805], [0.787, 0], [0.789, 1.03]] },
    tail: [[0, 0.925, -2.13, 0.931], [0.2, 0.924, -2.13, 0.93], [0.4, 0.921, -2.13, 0.927], [0.55, 0.918, -2.13, 0.923], [0.65, 0.914, -2.13, 0.92]],
    tailDepth: 0.14,
    roof: false,
    hood: { z0: 1.475, fit: [0.8595, -0.0921, -0.0449, -0.0596, -0.0005], z: 1.42, scoop: [0.25, 0.42, 0.08], nostrilX: 0.4 },
    seamFront: [[0, 0.575]],
    seamRear: [[0, 0.61]],
    exhaustX: 0.5,
    wing: { x: 0.46, y: 0.92, z: -1.98, height: 0.26, back: 0.12, span: 1.42 },
  },
  // Over the lips and sills of the TTE kit the model wears; the tail is the edge of its boot spoiler
  lexus_is200: {
    front: { y: 0.14, line: [[0, 2.245], [0.25, 2.23], [0.4, 2.209], [0.5, 2.19], [0.6, 2.161], [0.7, 2.097], [0.75, 2.049], [0.8, 1.96], [0.83, 1.857]] },
    rear: { y: 0.205, line: [[0, -2.225], [0.25, -2.222], [0.4, -2.212], [0.5, -2.201], [0.6, -2.175], [0.65, -2.15], [0.7, -2.1], [0.75, -1.96], [0.8, -1.665]] },
    sill: { y: 0.11, line: [[0.825, -0.75], [0.827, 0], [0.832, 0.6], [0.843, 1.0]] },
    tail: [[0, 0.969, -2.2, 0.943], [0.2, 0.966, -2.18, 0.937], [0.4, 0.954, -2.16, 0.931], [0.55, 0.926, -2.1, 0.93], [0.62, 0.905, -2.06, 0.925]],
    tailDepth: 0.13,
    roof: false,
    seamFront: [[0, 0.445]],
    seamRear: [[0, 0.53]],
    exhaustX: -0.534,
    hood: { z0: 1.475, fit: [0.8187, -0.1882, -0.1136, -0.1392, -0.0784], z: 1.4, scoop: [0.22, 0.42, 0.07], nostrilX: 0.34 },
    wing: { x: 0.42, y: 0.942, z: -1.98, height: 0.26, back: 0.12, span: 1.5 },
  },
  honda_nsx: {
    front: { y: 0.2, line: [[0, 2.124], [0.25, 2.11], [0.5, 2.077], [0.65, 2.01], [0.75, 1.913], [0.82, 1.716], [0.84, 1.6]] },
    rear: { y: 0.28, line: [[0, -2.161], [0.25, -2.118], [0.5, -2.114], [0.65, -2.109], [0.75, -2.078], [0.82, -1.906], [0.85, -1.7]] },
    sill: { y: 0.145, line: [[0.857, -0.8], [0.851, 0], [0.838, 0.85]] },
    // Over the blade of the factory spoiler
    tail: [[0, 0.913, -2.07, 0.916], [0.2, 0.913, -2.07, 0.916], [0.4, 0.911, -2.07, 0.914], [0.55, 0.908, -2.07, 0.911], [0.65, 0.893, -2.06, 0.898]],
    tailDepth: 0.1,
    roof: false,
    hood: { z0: 1.5, fit: [0.6971, -0.2058, -0.1712, 0.0078, -0.0671], z: 1.45, scoop: [0.2, 0.36, 0.06], nostrilX: 0.32 },
    seamFront: [[0, 0.47]],
    seamRear: [[0, 0.58]],
    exhaustX: 0.546,
    wing: { x: 0.5, y: 0.908, z: -1.96, height: 0.26, back: 0.12, span: 1.5 },
  },
};

/** Blade top + endplates above the blade centre line */
const WING_TOP = 0.09;

/** How far the fitted wing or roof spoiler sticks out above the car's own height (m), for the lift ceiling check */
export function bodyKitExtraHeight(kind: ObjectKind, height: number, t: BodyKitFields): number {
  const m = BODY_KIT_MOUNTS[kind];
  if (!m) return 0;
  let top = height;
  if (t.wing > 0) top = Math.max(top, m.wing.y + m.wing.height + WING_TOP);
  if (t.spoiler > 0) top = Math.max(top, m.tail[0][1] + 0.12);
  return top - height;
}
