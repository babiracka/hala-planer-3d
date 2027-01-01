import type { RoofState } from './roof/roof';
import type { PartState } from './assembly/partList';
import type { Fitting } from './installations/fitting';
import type { InstallationRun } from './installations/run';
import type { CustomFlagDesign } from './haliniarstwo/flagData';
import type { BannerId } from './utils/bannerTextures';
import type { RentItem } from './rent/rules';
import type { Circuit, DevicePower } from './planner/power';
import { palletRackSize, type PalletRack } from './planner/palletRack';
import { packTable, type ConvertedCarKind } from './data/packCar';
import type { CarTuning } from './utils/carTuning';

/** 3d and 2d are two views of the same planner, walkthrough is the game */
export type CameraMode = PlanView | 'walkthrough';
export type PlanView = '3d' | '2d';

export type TransformMode = 'translate' | 'rotate';

export type ObjectCategory = 'lift' | 'car' | 'equipment';

export type ObjectKind =
  | 'ravaglioli_kps32'
  | 'mazda_mx5_nb'
  | 'mazda_mx5_na'
  | 'mazda_mx5_na_stock'
  | 'bmw_e46_coupe'
  | 'bmw_e46_compact'
  | 'subaru_forester_mk2'
  | 'nissan_cube'
  | 'bmw_f11_laweta'
  | 'trabant'
  | 'mini_cooper_2000'
  | 'range_rover_p38'
  | 'mazda_rx7_fc'
  | 'nissan_300zx'
  | 'mazda_929_hb'
  | 'lexus_is200'
  | 'honda_nsx'
  | 'gokart_rental'
  | 'gokart_racing'
  | ConvertedCarKind
  | 'workbench'
  | 'tool_cabinet'
  | 'tire_rack'
  | 'tire_rack_tv'
  | 'parts_rack_bay'
  | 'compressor'
  | 'rubber_mat'
  | 'office_desk'
  | 'sofa'
  | 'armchair'
  | 'wheel_coffee_table'
  | 'engine_crane'
  | 'engine_stand'
  | 'workshop_heater'
  | 'halina_tv_station'
  | 'wheel_wall_display'
  | 'halina_banner'
  | 'bhp_lockers'
  | 'milling_machine'
  | 'jdm_poster'
  | 'potted_plant'
  | 'corner_led_lamp'
  | 'wall_tv'
  /** Duct, pipe or cable (its shape is in `run`), or a vent, fan, socket or fuse box (`fitting`) */
  | 'installation'
  /** Part of the rent round (rent/rentItems.ts), never shown as an object */
  | 'rent'
  /** New kinds come last, here and in CATALOG: police cars are sent by their place */
  | 'pallet_rack';

/** Go-karts: one seat, no cabin, no mirrors, no lamps */
export const KART_KINDS: readonly ObjectKind[] = ['gokart_rental', 'gokart_racing'];
export const isKartKind = (kind: ObjectKind | null | undefined): boolean => Boolean(kind) && KART_KINDS.includes(kind!);

export interface CatalogItem {
  kind: ObjectKind;
  name: string;
  shortName: string;
  category: ObjectCategory;
  /** Width along local X axis (meters) */
  width: number;
  /** Length along local Z axis (meters) */
  length: number;
  /** Height along local Y axis (meters) */
  height: number;
  defaultColor: string;
  /** Door opening width per side (meters) for cars */
  doorSwing?: number;
  description: string;
}

/** Along the object's own width (X), length (Z) and height (Y) */
export type Stretch = [width: number, length: number, height: number];

export interface SceneObject {
  id: string;
  kind: ObjectKind;
  label: string;
  x: number;
  z: number;
  /** Cars parked in the city: about how high (world y), to tell a bridge from the street below. See city/carLevel.ts */
  y?: number;
  /** Rotation around Y axis in radians */
  rotationY: number;
  color?: string;
  /** Custom width along local X axis for configurable racks & workbenches (meters) */
  customWidth?: number;
  /** Custom height for configurable storage racks (meters, 1.4..3.2 m) */
  customHeight?: number;
  /** Equipment only: how many times wider, longer and taller the model is (absent = 1 each) */
  stretch?: Stretch;
  /** The planner does not move, turn or delete it */
  locked?: true;
  /** Number of shelf levels for configurable storage racks (2..8) */
  shelfLevels?: number;
  /** Pallet racks only: their standard sizes (absent = DEFAULT_PALLET_RACK) */
  rack?: PalletRack;
  /** Car workshop modifications (cars only; absent = factory spec). Validate with sanitizeTuning */
  tuning?: CarTuning;
  /** Bogdan's car only: where his trailer is and what it carries (absent = behind him, empty). See trailer.ts */
  trailer?: TrailerState;
  /** Lifts only: height at rest (m, absent = 0). The live one while moving is getLiftHeight(id) in liftMotion.ts */
  liftHeight?: number;
  /** Cars only: litres in the tank (absent = full). The one of the car driven here is in fuel/fuelState.ts */
  fuel?: number;
  /** The kind `installation` has one of these two: a route, or what is put up at its ends */
  run?: InstallationRun;
  fitting?: Fitting;
  /** What it draws and from which circuit (absent = the usual of its kind, from none). Not for cars and routes */
  power?: DevicePower;
  /** Fuse boxes only: the circuits that start there. See planner/power.ts */
  circuits?: Circuit[];
  /** The kind `rent` only: what it is in the rent round */
  rent?: RentItem;
  /** Cars only: the driver has the bailiff after them (rent/BailiffSticker.tsx) */
  bailiff?: true;
  /** Cars from the used-car lot only (absent = none): dealer/past.ts */
  past?: CarPast;
  /** Cars found in a barn only (absent = none): barn/wreck.ts */
  barn?: BarnFind;
  /** Cars with a folding roof only: how it was left (absent = as the car comes): roof/roof.ts */
  roof?: RoofState;
  /** Cars only: parts taken off or not bolted down (absent = whole): assembly/partList.ts */
  parts?: PartState[];
  /** Haliniarstwo: player ID who bought/owns this object (returns to backpack on eviction/move) */
  ownerId?: string;
  /** Haliniarstwo (cars): who is allowed to enter the car ('owner' | 'crew' | 'all') */
  keyAccess?: 'owner' | 'crew' | 'all';
  /** Haliniarstwo: property ID (hall/blaszak/parking) where this object belongs */
  propertyId?: string;
  /** Haliniarstwo (flags): custom garage banner design created in the Garage tab */
  customFlag?: CustomFlagDesign;
  /** Haliniarstwo (flags): motorsport banner texture ID (ebisu, option, hks, bmw_m, mazdaspeed, etc.) */
  bannerId?: BannerId;
}

/** A car found in a barn */
export interface BarnFind {
  /** Index in PLACES of barn/places.ts */
  place: number;
  /** Steps of the rebuild done, of STEPS in barn/wreck.ts. All of them = it drives */
  step: number;
  /** When it was found, days since 1970 */
  day: number;
}

/** Where a bought car comes from. Bits of FAULT in dealer/past.ts */
export interface CarPast {
  /** What is still wrong with it */
  faults: number;
  /** What was wrong with it on the lot, repaired or not */
  history: number;
  /** Price on the lot (zł) */
  paid: number;
}

/** Shared state of the car trailer. Write it only through `withTrailer` */
export interface TrailerState {
  /** Car it is hitched to; null = standing on its own */
  hitch: string | null;
  /** Car strapped down on it */
  load: string | null;
  /** The load faces backwards */
  flip: boolean;
  /** Heading relative to the towing car (rad) */
  angle: number;
  x: number;
  z: number;
  rotY: number;
  /** Index in TRAILERS (utils/trailerTypes.ts), absent = the car trailer */
  type?: number;
  /** Grows with every change: the newest version wins when edits of two players meet */
  rev: number;
}

export interface WallDistances {
  left: number;   // Distance to nearest wall in -X direction
  right: number;  // Distance to nearest wall in +X direction
  top: number;    // Distance to nearest wall in -Z direction
  bottom: number; // Distance to nearest wall in +Z direction
  min: number;
  /** World coordinates for rendering dimension lines on the floor */
  lines: {
    left: [number, number, number, number];   // x1, z1, x2, z2
    right: [number, number, number, number];
    top: [number, number, number, number];
    bottom: [number, number, number, number];
  };
}

/** Measured on site. X runs from the gate wall into the hall, Z from the left wall (seen from the gate) to the right one */
export const HALL = {
  LENGTH: 23.23,
  WIDTH: 14.7,
  HEIGHT: 3.7,
  /** The building outside is deeper: it is flush with its neighbours, the rest is behind our back wall */
  SHELL_LENGTH: 24.0,
  CORRIDOR_Z_MIN: 5.78,
  CORRIDOR_Z_MAX: 8.8,
  /** The gate ends 0.5 m before the wall of the office */
  GATE_Z_MIN: 5.9,
  GATE_Z_MAX: 8.9,
  GATE_HEIGHT: 3.0,
  LINTEL_Y_MIN: 2.7,
  LINTEL_Y_MAX: 3.7,
  WALL_THICKNESS: 0.4,
  /** Biuro (3.55 × 5.15 m inside): right side when entering through the gate. These two are where its walls start */
  OFFICE_X_MAX: 3.55,
  OFFICE_Z_MIN: 9.4,
  OFFICE_WALL: 0.15,
  OFFICE_DOOR: { xMin: 2.44, xMax: 3.34 },
  /** WC: behind the 1.8 m wide passage between Biuro and partition 1 */
  WC_X_MIN: 3.55,
  WC_X_MAX: 5.52,
  WC_Z_MIN: 12.7,
  WC_DOOR: { xMin: 4.0, xMax: 4.9 },
  /** Each wall was measured on its own, so the ways through (gapMin..gapMax) differ by a few cm */
  PARTITIONS: [
    { xMin: 5.52, xMax: 5.92, gapMin: 5.84, gapMax: 8.84 },
    { xMin: 11.42, xMax: 11.82, gapMin: 5.74, gapMax: 8.8 },
    { xMin: 17.33, xMax: 17.73, gapMin: 5.78, gapMax: 8.8 },
  ],
  BAYS: [
    { id: 'BOKS 1', xMin: 5.92, xMax: 11.42, zMin: 0, zMax: 5.78 },
    { id: 'BOKS 2', xMin: 11.82, xMax: 17.33, zMin: 0, zMax: 5.78 },
    { id: 'BOKS 3', xMin: 17.73, xMax: 23.23, zMin: 0, zMax: 5.78 },
    { id: 'BOKS 4', xMin: 5.92, xMax: 11.42, zMin: 8.8, zMax: 14.7 },
    { id: 'BOKS 5', xMin: 11.82, xMax: 17.33, zMin: 8.8, zMax: 14.7 },
    { id: 'BOKS 6', xMin: 17.73, xMax: 23.23, zMin: 8.8, zMax: 14.7 },
  ],
} as const;

/** Ravaglioli KPS 306 C3, from the drawing in its manual (0472-M001-5, page 15) */
export const LIFT_SPECS = {
  TOTAL_WIDTH: 3.15,
  COLUMN_CLEARANCE: 2.5,
  DRIVE_THROUGH: 2.442,
  COLUMN_HEIGHT: 2.69,
  COLUMN_WIDTH: (3.15 - 2.5) / 2, // 0.325 m
  /** How far the wheels leave the floor: the pads go up to 2.055 m and meet the sills 0.215 m above it */
  MAX_LIFT_HEIGHT: 1.84,
  SAFE_CEILING_MARGIN: 0.2, // 20 cm
} as const;

export const RACK_SPECS = {
  MIN_HEIGHT: 1.4,
  MAX_HEIGHT: 3.2,
  DEFAULT_HEIGHT: 2.2,
  MIN_LEVELS: 2,
  MAX_LEVELS: 8,
  DEFAULT_LEVELS: 4,
} as const;

export const WIDTH_SPECS = {
  MIN_WIDTH: 0.8,
  MAX_WIDTH: 4.0,
} as const;

export const STRETCH_SPECS = { MIN: 0.1, MAX: 5 } as const;

/** Cars and lifts stay in their real size: driving, wheels and lifting are worked out for it. Pallet racks come in standard sizes only */
export const isResizableKind = (kind: ObjectKind): boolean => CATALOG[kind].category === 'equipment' && kind !== 'installation' && kind !== 'rent' && kind !== 'pallet_rack';

const NO_STRETCH: Stretch = [1, 1, 1];

/** undefined: the model's own size. One number is an old save, with the same scale on every side */
export function sanitizeStretch(kind: ObjectKind, raw: unknown): Stretch | undefined {
  const all = typeof raw === 'number' ? [raw, raw, raw] : raw;
  if (!isResizableKind(kind) || !Array.isArray(all) || all.length !== 3) return undefined;
  if (!all.every((v) => typeof v === 'number' && Number.isFinite(v))) return undefined;
  const s = all.map((v: number) => Math.round(Math.max(STRETCH_SPECS.MIN, Math.min(STRETCH_SPECS.MAX, v)) * 1e4) / 1e4) as Stretch;
  return s.every((v) => v === 1) ? undefined : s;
}

type Sized = Pick<SceneObject, 'kind' | 'customWidth' | 'customHeight' | 'stretch' | 'rack'>;

/** What hangs grows around this height above the floor (m), the rest from the floor up */
export const HANG_HEIGHT = 1.6;

/** Height of what hangs on a wall, from its lower to its upper edge (m); CATALOG has the upper edge above the floor */
const HUNG_HEIGHT: Partial<Record<ObjectKind, number>> = { jdm_poster: 1.34, halina_banner: 1.52, wheel_wall_display: 1.04 };

/** Size of the model before stretching (m) */
function nativeSize(o: Sized): Stretch {
  if (o.kind === 'pallet_rack') return palletRackSize(o.rack);
  const spec = CATALOG[o.kind];
  const width = o.customWidth ?? spec.width;
  return [width, spec.length, o.kind === 'wall_tv' ? (width * 9) / 16 : HUNG_HEIGHT[o.kind] ?? o.customHeight ?? spec.height];
}

/** Width, length and height of the thing itself (m) */
export function modelSize(o: Sized): Stretch {
  const s = o.stretch ?? NO_STRETCH;
  return nativeSize(o).map((v, i) => v * s[i]) as Stretch;
}

/** Size of an object as it stands in the hall (m); the height is that of its top above the floor */
export function objectSize(o: Sized): { width: number; length: number; height: number } {
  const [width, length, height] = modelSize(o);
  const top = o.kind === 'wall_tv' ? HANG_HEIGHT + height / 2
    : isWallKind(o.kind) ? HANG_HEIGHT + (CATALOG[o.kind].height - HANG_HEIGHT) * (o.stretch?.[2] ?? 1)
      : height;
  return { width, length, height: top };
}

/** From the smallest to the biggest a side can be made (m): 0 width, 1 length, 2 height */
export function sideLimits(o: Sized, side: number): [number, number] {
  const native = nativeSize(o)[side];
  return [Math.ceil(native * STRETCH_SPECS.MIN * 100) / 100, Math.floor(native * STRETCH_SPECS.MAX * 100) / 100];
}

/** The change that gives one side this many metres and leaves the others */
export function withSide(o: Sized, side: number, metres: number): Pick<SceneObject, 'stretch'> {
  const stretch = [...(o.stretch ?? NO_STRETCH)] as Stretch;
  stretch[side] = metres / nativeSize(o)[side];
  return { stretch: sanitizeStretch(o.kind, stretch) };
}

/** The label with the sizes written in it ("Stół 2,0×0,8") replaced by the real ones, once they were changed */
export function shownLabel(o: Sized & Pick<SceneObject, 'label'>): string {
  if (!o.stretch && o.customWidth === undefined && o.customHeight === undefined) return o.label;
  const spec = CATALOG[o.kind];
  const native = [spec.width, spec.length, spec.height];
  const now = modelSize(o);
  return o.label.replace(/\d+(?:[.,]\d+)?(?:\s*[×x]\s*\d+(?:[.,]\d+)?)+/, (text) => {
    // Which side each number tells: people write them in any order
    const free = [0, 1, 2];
    const sides = text.split(/[×x]/).map((n) => {
      const at = free.findIndex((side) => Math.abs(native[side] - parseFloat(n.replace(',', '.'))) < 0.051);
      return at < 0 ? -1 : free.splice(at, 1)[0];
    });
    if (sides.includes(-1)) return text;
    return sides.map((side) => String(Math.round(now[side] * 100) / 100).replace('.', ',')).join('×');
  });
}

export function isRackKind(kind: ObjectKind): boolean {
  return kind === 'tire_rack' || kind === 'tire_rack_tv' || kind === 'parts_rack_bay';
}

export function isWidthConfigurableKind(kind: ObjectKind): boolean {
  return isRackKind(kind) || kind === 'workbench' || kind === 'wall_tv';
}

/** Hangs on a wall, with its back to -Z. In the planner it catches the nearest one */
export const isWallKind = (kind: ObjectKind): boolean =>
  kind === 'wall_tv' || kind === 'jdm_poster' || kind === 'halina_banner' || kind === 'wheel_wall_display';

export const CATALOG: Record<ObjectKind, CatalogItem> = {
  ravaglioli_kps32: {
    kind: 'ravaglioli_kps32',
    name: 'Podnośnik Ravaglioli KPS 306 C3',
    shortName: 'Ravaglioli KPS 306 C3',
    category: 'lift',
    width: 3.15,
    length: 1.49,
    height: 2.69,
    defaultColor: '#1d5fa7',
    description: 'Dwukolumnowy elektromechaniczny (dolna rama, bez górnej belki), udźwig 3200 kg, szer. 3,15 m, przejazd 2,44 m, wys. 2,69 m',
  },
  mazda_mx5_nb: {
    kind: 'mazda_mx5_nb',
    name: 'Mazda MX-5 NB',
    shortName: 'MX-5 NB',
    category: 'car',
    width: 1.68,
    length: 3.95,
    height: 1.23,
    defaultColor: '#c4ccd4',
    doorSwing: 0.8,
    description: '3,95 × 1,68 × 1,23 m • Srebrna / Mach Green • Drzwi +0,8 m/str.',
  },
  mazda_mx5_na: {
    kind: 'mazda_mx5_na',
    name: 'Mazda MX-5 NA Aliny',
    shortName: 'MX-5 NA Aliny',
    category: 'car',
    width: 1.68,
    // The model's own length: it is drawn 1:1 (see GLB_CAR_CONFIGS). The aerial sticks out above the height
    length: 3.893,
    height: 1.17,
    defaultColor: '#14161b',
    doorSwing: 0.8,
    description: '3,89 × 1,68 × 1,17 m • Czarna, zderzak HKS, progi Bomex, srebrne おもしろい, koła Advan SA3R • Klawisz 1: pop-upy',
  },
  mazda_mx5_na_stock: {
    kind: 'mazda_mx5_na_stock',
    name: 'Mazda MX-5 NA',
    shortName: 'MX-5 NA',
    category: 'car',
    width: 1.679,
    length: 3.952,
    height: 1.193,
    defaultColor: '#b0151c',
    doorSwing: 0.8,
    description: '3,95 × 1,68 × 1,19 m • Seryjna, czerwona, 1.8 R4 • Klawisz 1: podnoszone lampy • Drzwi +0,8 m/str.',
  },
  bmw_e46_coupe: {
    kind: 'bmw_e46_coupe',
    name: 'BMW E46 Cabrio / Coupe',
    shortName: 'E46 Coupe',
    category: 'car',
    width: 1.76,
    length: 4.49,
    height: 1.37,
    defaultColor: '#6d747c',
    doorSwing: 0.9,
    description: '4,49 × 1,76 × 1,37 m • Stahl-grau • Drzwi +0,9 m/str.',
  },
  bmw_e46_compact: {
    kind: 'bmw_e46_compact',
    name: 'BMW E46 Compact',
    shortName: 'E46 Compact',
    category: 'car',
    width: 1.75,
    length: 4.26,
    height: 1.41,
    defaultColor: '#1e5296',
    doorSwing: 0.9,
    description: '4,26 × 1,75 × 1,41 m • Topasblau / Velvetblau • Drzwi +0,9 m/str.',
  },
  subaru_forester_mk2: {
    kind: 'subaru_forester_mk2',
    name: 'Subaru Forester MK2',
    shortName: 'Forester MK2',
    category: 'car',
    width: 1.73,
    length: 4.45,
    height: 1.59,
    defaultColor: '#c2cad2',
    doorSwing: 0.8,
    description: '4,45 × 1,73 × 1,59 m • Srebrny • Drzwi +0,8 m/str.',
  },
  nissan_cube: {
    kind: 'nissan_cube',
    name: 'Nissan Cube',
    shortName: 'Nissan Cube',
    category: 'car',
    width: 1.69,
    length: 3.98,
    height: 1.65,
    defaultColor: '#f1f4f8',
    doorSwing: 0.8,
    description: '3,98 × 1,69 × 1,65 m • Biały • Drzwi +0,8 m/str.',
  },
  bmw_f11_laweta: {
    kind: 'bmw_f11_laweta',
    name: 'BMW F11 + Laweta (Bogdan)',
    shortName: 'Bogdan',
    category: 'car',
    width: 1.92,
    length: 4.92,
    height: 1.54,
    defaultColor: '#111318',
    doorSwing: 0.85,
    description: '4,92 × 1,92 × 1,54 m • Czarne BMW F11 z przegubową lawetą na Tor Krzywa',
  },
  trabant: {
    kind: 'trabant',
    name: 'Trabant 601',
    shortName: 'Trabant 601',
    category: 'car',
    width: 1.51,
    length: 3.56,
    height: 1.62,
    defaultColor: '#8cd17d',
    doorSwing: 0.8,
    description: '3,56 × 1,51 × 1,62 m (z bagażnikiem) • Jasnozielony • Drzwi +0,8 m/str.',
  },
  mini_cooper_2000: {
    kind: 'mini_cooper_2000',
    name: 'Mini Cooper',
    shortName: 'Mini Cooper',
    category: 'car',
    width: 1.69,
    length: 3.63,
    height: 1.42,
    defaultColor: '#16181d',
    doorSwing: 0.8,
    description: '3,63 × 1,69 × 1,42 m • Czarne Mini Cooper • Drzwi +0,8 m/str.',
  },
  range_rover_p38: {
    kind: 'range_rover_p38',
    name: 'Range Rover P38 2.5 TDS',
    shortName: 'P38',
    category: 'car',
    width: 1.89,
    length: 4.713,
    height: 1.817,
    defaultColor: '#17465f',
    doorSwing: 0.9,
    description: '4,71 × 1,89 × 1,82 m • Niebieski • Drzwi +0,9 m/str.',
  },
  mazda_rx7_fc: {
    kind: 'mazda_rx7_fc',
    name: 'Mazda RX-7 FC Turbo II',
    shortName: 'RX-7 FC',
    category: 'car',
    width: 1.69,
    length: 4.31,
    height: 1.26,
    defaultColor: '#a3161c',
    doorSwing: 0.9,
    description: '4,31 × 1,69 × 1,26 m • Czerwona, Wankel 13B turbo, podnoszone lampy • Drzwi +0,9 m/str.',
  },
  gokart_rental: {
    kind: 'gokart_rental',
    name: 'Gokart halowy 9 KM',
    shortName: 'Gokart halowy',
    category: 'car',
    width: 1.4,
    length: 2,
    height: 0.648,
    defaultColor: '#1f5fd0',
    description: '2,00 × 1,40 × 0,65 m • Z wypożyczalni, 9 KM, ok. 70 km/h • Zderzak dookoła',
  },
  gokart_racing: {
    kind: 'gokart_racing',
    name: 'Gokart wyścigowy 125',
    shortName: 'Gokart 125',
    category: 'car',
    width: 1.395,
    length: 1.841,
    height: 0.648,
    defaultColor: '#d3202a',
    description: '1,84 × 1,40 × 0,65 m • Dwusuw 125, 6 biegów, 45 KM, ok. 120 km/h',
  },
  nissan_300zx: {
    kind: 'nissan_300zx',
    name: 'Nissan 300ZX Twin Turbo (Z32)',
    shortName: '300ZX Z32',
    category: 'car',
    width: 1.79,
    length: 4.31,
    height: 1.25,
    defaultColor: '#d9a514',
    doorSwing: 0.95,
    description: '4,31 × 1,79 × 1,25 m • Żółta perła, V6 biturbo • Drzwi +0,95 m/str.',
  },
  mazda_929_hb: {
    kind: 'mazda_929_hb',
    name: 'Mazda 929 Coupe 2.0i (HB)',
    shortName: '929 HB Coupe',
    category: 'car',
    width: 1.69,
    length: 4.64,
    height: 1.355,
    defaultColor: '#dcdad2',
    doorSwing: 0.95,
    description: '4,64 × 1,69 × 1,36 m • Kremowa biel, wysuwane lampy • Drzwi +0,95 m/str.',
  },
  lexus_is200: {
    kind: 'lexus_is200',
    name: 'Lexus IS200 TTE',
    shortName: 'IS200',
    category: 'car',
    width: 1.767,
    length: 4.521,
    height: 1.335,
    defaultColor: '#a9b0b7',
    doorSwing: 0.85,
    description: '4,52 × 1,77 × 1,34 m • Pakiet TTE, 19 cali • Drzwi +0,85 m/str.',
  },
  honda_nsx: {
    kind: 'honda_nsx',
    name: 'Honda NSX (NA1, 1991)',
    shortName: 'NSX',
    category: 'car',
    width: 1.79,
    length: 4.41,
    height: 1.162,
    defaultColor: '#b3121b',
    doorSwing: 0.95,
    description: '4,41 × 1,79 × 1,16 m • Czerwona, V6 VTEC za fotelami, podnoszone lampy • Drzwi +0,95 m/str.',
  },
  ...packTable((c, kind): CatalogItem => ({
    kind, name: c.name, shortName: c.short, category: 'car', width: c.width, length: c.length, height: c.height, defaultColor: c.color, doorSwing: 0.95,
    description: `${[c.length, c.width, c.height].map((v) => v.toFixed(2).replace('.', ',')).join(' × ')} m • ${c.hp} KM • Drzwi +0,95 m/str.`,
  })),
  workbench: {
    kind: 'workbench',
    name: 'Stół warsztatowy ze ścianką',
    shortName: 'Stół 2,0×0,8',
    category: 'equipment',
    width: 2.0,
    length: 0.8,
    height: 1.95,
    defaultColor: '#b9412c',
    description: '2,00 × 0,80 × 1,95 m • Blat drewniany, imadło + ścianka narzędziowa',
  },
  tool_cabinet: {
    kind: 'tool_cabinet',
    name: 'Szafka narzędziowa',
    shortName: 'Szafka narz.',
    category: 'equipment',
    width: 0.78,
    length: 0.5,
    height: 0.95,
    defaultColor: '#c9332b',
    description: '0,78 × 0,50 × 0,95 m • Wózek warsztatowy z szufladami',
  },
  tire_rack: {
    kind: 'tire_rack',
    name: 'Regał na opony / części (2,0 m)',
    shortName: 'Regał 2,0×0,6',
    category: 'equipment',
    width: 2.0,
    length: 0.6,
    height: 2.2,
    defaultColor: '#365880',
    description: '2,00 × 0,60 × 2,20 m • Regał magazynowy z oponami',
  },
  tire_rack_tv: {
    kind: 'tire_rack_tv',
    name: 'Regał ze ścianką TV (2,0 m)',
    shortName: 'Regał + TV',
    category: 'equipment',
    width: 2.0,
    length: 0.6,
    height: 2.2,
    defaultColor: '#365880',
    description: '2,00 × 0,60 × 2,20 m • Regał z zabudowaną ścianką i telewizorem 65"',
  },
  parts_rack_bay: {
    kind: 'parts_rack_bay',
    name: 'Regał na części boksowy (1,6 m)',
    shortName: 'Regał 1,6×0,6',
    category: 'equipment',
    width: 1.6,
    length: 0.6,
    height: 2.2,
    defaultColor: '#3b628f',
    description: '1,60 × 0,60 × 2,20 m • Regał na części dla najemcy boksu',
  },
  compressor: {
    kind: 'compressor',
    name: 'Kompresor warsztatowy',
    shortName: 'Kompresor',
    category: 'equipment',
    width: 1.1,
    length: 0.5,
    height: 0.95,
    defaultColor: '#2563a8',
    description: '1,10 × 0,50 × 0,95 m • Zbiornik 150 L',
  },
  rubber_mat: {
    kind: 'rubber_mat',
    name: 'Wykładzina gumowa (boks)',
    shortName: 'Wykładzina gum.',
    category: 'equipment',
    width: 5.34,
    length: 5.68,
    height: 0.015,
    defaultColor: '#2b3038',
    description: '5,34 × 5,68 m • Antypoślizgowa mata gumowa / PVC na podłogę boksu',
  },
  office_desk: {
    kind: 'office_desk',
    name: 'Biurko biurowe',
    shortName: 'Biurko',
    category: 'equipment',
    width: 1.4,
    length: 0.7,
    height: 0.75,
    defaultColor: '#c59c6d',
    description: '1,40 × 0,70 × 0,75 m • Blat dębowy, monitor i fotel obrotowy',
  },
  sofa: {
    kind: 'sofa',
    name: 'Kanapa narożna (strefa chill)',
    shortName: 'Kanapa 3×2',
    category: 'equipment',
    width: 2.0,
    length: 3.0,
    height: 0.85,
    defaultColor: '#475569',
    description: '3,00 × 2,00 × 0,85 m • Narożnik warsztatowy ze stolikiem',
  },
  bhp_lockers: {
    kind: 'bhp_lockers',
    name: 'Szafki BHP (ubraniowe)',
    shortName: 'Szafki BHP',
    category: 'equipment',
    width: 1.6,
    length: 0.5,
    height: 1.85,
    defaultColor: '#2563eb',
    description: '1,60 × 0,50 × 1,85 m • Zestaw 4 metalowych szafek BHP na ubrania robocze',
  },
  milling_machine: {
    kind: 'milling_machine',
    name: 'Frezarka CNC (zabudowana)',
    shortName: 'Frezarka CNC',
    category: 'equipment',
    width: 2.0,
    length: 1.0,
    height: 2.0,
    defaultColor: '#c89e64',
    description: '2,00 × 1,00 × 2,00 m • Zabudowana frezarka CNC z oknami z plexi i sterownikiem',
  },
  jdm_poster: {
    kind: 'jdm_poster',
    name: 'Plakat JDM (ramka ścienna)',
    shortName: 'Plakat JDM',
    category: 'equipment',
    width: 0.9,
    length: 0.08,
    height: 2.35,
    defaultColor: '#ef4444',
    description: '0,90 × 0,08 × 1,30 m (wys. zawieszenia 1,05–2,35 m) • Plakat JDM w czarnej ramie',
  },
  potted_plant: {
    kind: 'potted_plant',
    name: 'Roślina w doniczce (Monstera)',
    shortName: 'Roślina',
    category: 'equipment',
    width: 0.65,
    length: 0.65,
    height: 1.45,
    defaultColor: '#2d6a4f',
    description: '0,65 × 0,65 × 1,45 m • Dekoracyjna roślina doniczkowa do biura lub strefy chill',
  },
  corner_led_lamp: {
    kind: 'corner_led_lamp',
    name: 'Lampa narożna LED (RGB)',
    shortName: 'Lampa LED',
    category: 'equipment',
    width: 0.38,
    length: 0.38,
    height: 1.55,
    defaultColor: '#ff6b35',
    description: '0,38 × 0,38 × 1,55 m • Narożna lampa podłogowa LED z regulacją koloru światła',
  },
  armchair: {
    kind: 'armchair',
    name: 'Fotel (strefa chill)',
    shortName: 'Fotel',
    category: 'equipment',
    width: 0.92,
    length: 0.88,
    height: 0.84,
    defaultColor: '#2563eb',
    description: '0,92 × 0,88 × 0,84 m • Wygodny fotel tapicerowany do strefy chill',
  },
  wheel_coffee_table: {
    kind: 'wheel_coffee_table',
    name: 'Stolik kawowy z felg',
    shortName: 'Stolik z felg',
    category: 'equipment',
    width: 0.78,
    length: 0.78,
    height: 0.52,
    defaultColor: '#cbd5e1',
    description: '0,78 × 0,78 × 0,52 m • Stos felg aluminiowych ze szklanym blatem',
  },
  engine_crane: {
    kind: 'engine_crane',
    name: 'Żuraw hydrauliczny do silnika',
    shortName: 'Żuraw silnika',
    category: 'equipment',
    width: 1.02,
    length: 1.62,
    height: 1.85,
    defaultColor: '#ea580c',
    description: '1,02 × 1,62 × 1,85 m • Pomarańczowy żuraw warsztatowy 2T na kółkach',
  },
  engine_stand: {
    kind: 'engine_stand',
    name: 'Stojak z silnikiem',
    shortName: 'Stojak z siln.',
    category: 'equipment',
    width: 0.82,
    length: 0.95,
    height: 1.15,
    defaultColor: '#eab308',
    description: '0,82 × 0,95 × 1,15 m • Żółty stojak montażowy z zawieszonym silnikiem',
  },
  workshop_heater: {
    kind: 'workshop_heater',
    name: 'Nagrzewnica warsztatowa z kominem',
    shortName: 'Nagrzewnica',
    category: 'equipment',
    width: 0.72,
    length: 0.85,
    height: 3.1,
    defaultColor: '#475569',
    description: '0,72 × 0,85 × 3,10 m • Piec/nagrzewnica warsztatowa z rurą kominową',
  },
  halina_tv_station: {
    kind: 'halina_tv_station',
    name: 'Stacja TV + mikrofalówka (chill)',
    shortName: 'TV + mikrof.',
    category: 'equipment',
    width: 1.35,
    length: 0.55,
    height: 2.05,
    defaultColor: '#1e293b',
    description: '1,35 × 0,55 × 2,05 m • Szafka z mikrofalówką, TV na ścianie i gaśnice',
  },
  wheel_wall_display: {
    kind: 'wheel_wall_display',
    name: 'Ścianka felg + półka z pucharami',
    shortName: 'Felgi + puchary',
    category: 'equipment',
    width: 2.6,
    length: 0.38,
    height: 2.35,
    defaultColor: '#cbd5e1',
    description: '2,60 × 0,38 × 2,35 m • Rząd 5 felg aluminiowych i półka z pucharami i kierownicą',
  },
  halina_banner: {
    kind: 'halina_banner',
    name: 'Flaga / baner JDM pionowy',
    shortName: 'Baner JDM',
    category: 'equipment',
    width: 0.85,
    length: 0.06,
    height: 2.55,
    defaultColor: '#ef4444',
    description: '0,85 × 0,06 × 2,55 m • Pionowa flaga motoryzacyjna (Option / Ebisu / Japfest / HKS)',
  },
  wall_tv: {
    kind: 'wall_tv',
    name: 'Telewizor na ścianę',
    shortName: 'Telewizor',
    category: 'equipment',
    width: 1.22,
    length: 0.08,
    height: 1.95,
    defaultColor: '#0f172a',
    description: '55 cali (od 36 do 85) • Wisi na uchwycie, środek ekranu 1,60 m nad podłogą',
  },
  installation: {
    kind: 'installation',
    name: 'Instalacja',
    shortName: 'Instalacja',
    category: 'equipment',
    width: 0.3,
    length: 0.3,
    height: 0.05,
    defaultColor: '#b9c2cb',
    description: 'Kanał wentylacyjny, rura albo przewód',
  },
  rent: {
    kind: 'rent',
    name: 'Czynsz',
    shortName: 'Czynsz',
    category: 'equipment',
    width: 0.01,
    length: 0.01,
    height: 0.01,
    defaultColor: '#475569',
    description: '',
  },
  pallet_rack: {
    kind: 'pallet_rack',
    name: 'Regał paletowy',
    shortName: 'Regał paletowy',
    category: 'equipment',
    // Of DEFAULT_PALLET_RACK: 2.7 m beams and two uprights, with goods on the top level
    width: 2.872,
    length: 1.1,
    height: 3.544,
    defaultColor: '#1f4f96',
    description: 'Belki 2,7 m, rama 3,0 × 1,1 m • Na palety EUR, od 1 do 4 pól w rzędzie, wymiary z typoszeregu',
  },
};
