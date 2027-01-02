import { HALL } from '../types';

export type PropertyKind = 'parking' | 'blaszak' | 'hala_mala' | 'hala_duza';

export interface GarageProperty {
  id: string;
  name: string;
  district: string;
  address: string;
  kind: PropertyKind;
  areaM2: number;
  /** Weekly rent in PLN (billed every 7 days from first renter's start). 0 for mall parking spots */
  weeklyRent: number;
  maxCrew: number;
  hasLiftSupport: boolean;
  hasPaintShop: boolean;
  /** Halls include a chill zone and Bogdan's shared bmw_f11_laweta on start */
  hasChillAndBogdan: boolean;
  /** Center X in hall world coordinates */
  x: number;
  /** Center Z in hall world coordinates */
  z: number;
  /** Rotation around Y axis (local -X is the front entrance gate) */
  rotationY: number;
  /** Local Z dimension (width across front wall / gate) */
  width: number;
  /** Local X dimension (depth from front gate to back wall) */
  length: number;
  height: number;
  description: string;
  /** True for the hand-built main Smardzów hall (no procedural shell needed) */
  isMainHall?: boolean;
}

export const isHallKind = (kind: PropertyKind): boolean => kind === 'hala_mala' || kind === 'hala_duza';

export const PROPERTY_KIND_LABEL: Record<PropertyKind, string> = {
  parking: 'Parking CH',
  blaszak: 'Blaszak / Garaż',
  hala_mala: 'Mała hala',
  hala_duza: 'Duża hala',
};

/** Transform a point in property-local space (local -X = out front of gate, +Z = right) into world (x, z) */
export function propertyLocalToWorld(
  p: GarageProperty,
  lx: number,
  lz: number,
): { x: number; z: number } {
  const c = Math.cos(p.rotationY);
  const s = Math.sin(p.rotationY);
  return {
    x: Math.round((p.x + lx * c + lz * s) * 100) / 100,
    z: Math.round((p.z - lx * s + lz * c) * 100) / 100,
  };
}

/** The other way round */
export function worldToPropertyLocal(p: GarageProperty, x: number, z: number): { x: number; z: number } {
  const c = Math.cos(p.rotationY);
  const s = Math.sin(p.rotationY);
  return { x: (x - p.x) * c - (z - p.z) * s, z: (x - p.x) * s + (z - p.z) * c };
}

/** Position `distAhead` metres in front of the property's gate (with optional lateral offset `side`) */
export function propertyFrontSpot(
  p: GarageProperty,
  distAhead: number,
  side = 0,
): { x: number; z: number; rotY: number } {
  if (p.isMainHall) {
    return { x: -distAhead, z: HALL.WIDTH / 2 + side, rotY: 0 };
  }
  const pt = propertyLocalToWorld(p, -p.length / 2 - distAhead, side);
  return { x: pt.x, z: pt.z, rotY: p.rotationY };
}

/**
 * Where a neighbouring building is in the way of the usual places in front of the gate: how far ahead the cars
 * stand instead, and which places beside it (in multiples of 3.2 m) are taken. Measured on the city tiles
 */
const TIGHT_FRONTS: Record<string, { ahead?: number; blocked?: readonly number[] }> = {
  'blaszak-gaj-1': { ahead: 4, blocked: [-1, 0] },
  'blaszak-gaj-2': { ahead: 6 },
  'blaszak-psiepole-1': { blocked: [3, 4] },
  'blaszak-psiepole-2': { ahead: 6 },
  'blaszak-psiepole-3': { ahead: 4 },
  'blaszak-muchobor-1': { blocked: [3, 4] },
  'blaszak-muchobor-2': { blocked: [-3, -2] },
  'hala-smardzow-extra-4': { blocked: [-3, 3] },
  'hala-zerniki-1': { ahead: 3.5, blocked: [-4, -3, 2, 3] },
  'hala-siechnice-2': { ahead: 5 },
  'hala-fabryczna-1': { blocked: [-4] },
  'hala-fabryczna-3': { blocked: [-4, -3] },
  'hala-bielany-2': { blocked: [-4, -3, -2] },
};

/** How far in front of the gate the cars and Bogdan wait (m) */
export const frontAhead = (p: GarageProperty): number => TIGHT_FRONTS[p.id]?.ahead ?? 7.2;

/** Places in a row beside the gate (in multiples of 3.2 m from its middle): the way in stays open */
export const frontRow = (p: GarageProperty): number[] =>
  [1, -1, 2, -2, 3, -3, 4, -4].filter((i) => !TIGHT_FRONTS[p.id]?.blocked?.includes(i));

/** Where somebody on foot arrives at their place: before the gate, or before the bays on a car park */
export function walkFront(p: GarageProperty): { x: number; z: number } {
  if (p.kind === 'parking') return { x: p.x + Math.sin(p.rotationY) * 5.6, z: p.z + Math.cos(p.rotationY) * 5.6 };
  return propertyFrontSpot(p, p.isMainHall ? 5.5 : Math.min(5.5, frontAhead(p)), 0);
}

/** 5 big shopping mall parking lots across Wrocław (verified inside 9,300–30,000 m² AREA.parking polygons) */
export const MALL_PARKINGS: readonly GarageProperty[] = [
  {
    id: 'parking-borek',
    name: 'Parking CH Borek',
    district: 'Borek / Krzyki',
    address: 'al. Hallera 52',
    kind: 'parking',
    areaM2: 14,
    weeklyRent: 0,
    maxCrew: 1,
    hasLiftSupport: false,
    hasPaintShop: false,
    hasChillAndBogdan: false,
    x: -6242.26,
    z: 5153.6,
    rotationY: -1.9723,
    width: 14,
    length: 10,
    height: 0.2,
    description: 'Startowe miejsce postojowe pod CH Borek. Dłubanie na lewarku pod chmurką, zero czynszu.',
  },
  {
    id: 'parking-bielany',
    name: 'Parking Aleja Bielany',
    district: 'Bielany Wrocławskie',
    address: 'ul. Czekoladowa 7',
    kind: 'parking',
    areaM2: 14,
    weeklyRent: 0,
    maxCrew: 1,
    hasLiftSupport: false,
    hasPaintShop: false,
    hasChillAndBogdan: false,
    x: -2260.4,
    z: 6770.46,
    rotationY: 3.2861,
    width: 14,
    length: 10,
    height: 0.2,
    description: 'Ogromny plac pod Aleją Bielany blisko A4. Idealny na nocne spoty i start kariery.',
  },
  {
    id: 'parking-korona',
    name: 'Parking CH Korona',
    district: 'Psie Pole / Kowale',
    address: 'ul. Bolesława Krzywoustego 126',
    kind: 'parking',
    areaM2: 14,
    weeklyRent: 0,
    maxCrew: 1,
    hasLiftSupport: false,
    hasPaintShop: false,
    hasChillAndBogdan: false,
    x: -12426.64,
    z: -541.23,
    rotationY: -2.8516,
    width: 14,
    length: 10,
    height: 0.2,
    description: 'Północno-wschodni spot pod Koroną. Darmowe miejsce na start.',
  },
  {
    id: 'parking-magnolia',
    name: 'Parking Magnolia Park',
    district: 'Popowice / Legnicka',
    address: 'ul. Legnicka 58',
    kind: 'parking',
    areaM2: 14,
    weeklyRent: 0,
    maxCrew: 1,
    hasLiftSupport: false,
    hasPaintShop: false,
    hasChillAndBogdan: false,
    x: -9398.01,
    z: 6237.16,
    rotationY: -0.6679,
    width: 14,
    length: 10,
    height: 0.2,
    description: 'Kultowy parking pod Magnolią przy Legnickiej. Darmowe miejsce postojowe.',
  },
  {
    id: 'parking-factory',
    name: 'Parking Factory Park',
    district: 'Muchobór / Graniczna',
    address: 'ul. Graniczna 2 (Wrocław Fashion Outlet)',
    kind: 'parking',
    areaM2: 14,
    weeklyRent: 0,
    maxCrew: 1,
    hasLiftSupport: false,
    hasPaintShop: false,
    hasChillAndBogdan: false,
    x: -8348.1,
    z: 9323.58,
    rotationY: 1.4381,
    width: 14,
    length: 10,
    height: 0.2,
    description: 'Spory parking przy Factory Park / Granicznej. Blisko lotniska i AOW.',
  },
];

interface RealBuildingSpec {
  wx: number;
  wz: number;
  length: number;
  width: number;
  area: number;
  rotY: number;
  /** Weekly rent, where it is not the one of the whole group: half of that is fixed, half goes with the area */
  rent?: number;
}

function makeBuildings(
  prefix: string,
  title: string,
  district: string,
  address: string,
  kind: 'blaszak' | 'hala_mala' | 'hala_duza',
  weeklyRent: number,
  maxCrew: number,
  desc: string,
  specs: readonly RealBuildingSpec[],
): GarageProperty[] {
  const isHall = isHallKind(kind);
  const isBig = kind === 'hala_duza';
  return specs.map((b, i) => ({
    id: `${kind === 'blaszak' ? 'blaszak' : 'hala'}-${prefix}-${i + 1}`,
    name: `${title} #${i + 1}`,
    district,
    address: `${address}, boks ${i + 1}`,
    kind,
    areaM2: b.area,
    weeklyRent: b.rent ?? weeklyRent,
    maxCrew,
    hasLiftSupport: isHall,
    hasPaintShop: isHall,
    hasChillAndBogdan: isHall,
    x: b.wx,
    z: b.wz,
    rotationY: b.rotY,
    length: b.length,
    width: b.width,
    height: isBig ? 4.4 : isHall ? 3.8 : 2.8,
    description: isHall ? `${desc} W cenie brama, strefa chill i wspólna laweta Bogdana.` : desc,
  }));
}

/** Smardzów: main hall + 4 real existing estate warehouses converted into enterable halls with gates */
const SMARDZOW_HALLS: GarageProperty[] = [
  {
    id: 'hala-smardzow-main',
    name: 'Hala w Smardzowie (Główna)',
    district: 'Smardzów',
    address: 'Smardzów, Baza #1',
    kind: 'hala_duza',
    areaM2: 341,
    weeklyRent: 1_900,
    maxCrew: 8,
    hasLiftSupport: true,
    hasPaintShop: true,
    hasChillAndBogdan: true,
    x: HALL.LENGTH / 2,
    z: HALL.WIDTH / 2,
    rotationY: 0,
    width: HALL.WIDTH,
    length: HALL.LENGTH,
    height: HALL.HEIGHT,
    description: 'Kultowa główna hala w Smardzowie: 6 boksów, biuro, brama, podnośniki, lakiernia, stacja i laweta Bogdana.',
    isMainHall: true,
  },
  // Converted from real SITE_BUILDINGS in src/utils/smardzowSite.ts (Hala warsztatowa A, B, C & Hala przy parkingu)
  {
    id: 'hala-smardzow-extra-1',
    name: 'Hala Smardzów Warsztatowa A',
    district: 'Smardzów',
    address: 'Smardzów, teren bazy (płn.-zach.)',
    kind: 'hala_mala',
    areaM2: 245,
    weeklyRent: 1_250,
    maxCrew: 4,
    hasLiftSupport: true,
    hasPaintShop: true,
    hasChillAndBogdan: true,
    x: -149.85,
    z: 128.7,
    rotationY: Math.PI / 2, // gate faces -Z toward the central concrete lane
    length: 28.0,
    width: 13.7,
    height: 4.4,
    description: 'Istniejąca hala warsztatowa A na terenie bazy w Smardzowie. Pełna brama, strefa chill i laweta Bogdana.',
  },
  {
    id: 'hala-smardzow-extra-2',
    name: 'Hala Smardzów Warsztatowa B',
    district: 'Smardzów',
    address: 'Smardzów, teren bazy (środek)',
    kind: 'hala_mala',
    areaM2: 220,
    weeklyRent: 1_150,
    maxCrew: 4,
    hasLiftSupport: true,
    hasPaintShop: true,
    hasChillAndBogdan: true,
    x: -127.7,
    z: 127.45,
    rotationY: Math.PI / 2,
    length: 26.0,
    width: 9.8,
    height: 4.2,
    description: 'Istniejąca hala warsztatowa B w Smardzowie z bramą segmentową, strefą chill i wspólną lawetą Bogdana.',
  },
  {
    id: 'hala-smardzow-extra-3',
    name: 'Hala Smardzów Warsztatowa C',
    district: 'Smardzów',
    address: 'Smardzów, teren bazy (południe)',
    kind: 'hala_duza',
    areaM2: 340,
    weeklyRent: 1_850,
    maxCrew: 8,
    hasLiftSupport: true,
    hasPaintShop: true,
    hasChillAndBogdan: true,
    x: -94.3,
    z: 118.05,
    rotationY: Math.PI / 2,
    length: 30.0,
    width: 13.2,
    height: 4.6,
    description: 'Duża hala warsztatowa C w Smardzowie z bramą, lakiernią, strefą chill i wspólną lawetą Bogdana.',
  },
  {
    id: 'hala-smardzow-extra-4',
    name: 'Hala Smardzów Zachodnia',
    district: 'Smardzów',
    address: 'Smardzów, przy parkingu zachodnim',
    kind: 'hala_duza',
    areaM2: 410,
    weeklyRent: 2_100,
    maxCrew: 8,
    hasLiftSupport: true,
    hasPaintShop: true,
    hasChillAndBogdan: true,
    x: -73.1,
    z: 199.8,
    rotationY: Math.PI / 2,
    length: 30.0,
    width: 18.2,
    height: 4.8,
    description: 'Największa hala przy zachodnim parkingu w Smardzowie: szeroka brama, lakiernia, strefa chill i laweta Bogdana.',
  },
];

/** Complete catalog of all rentable & starting properties mapped onto REAL existing OSM buildings */
export const ALL_PROPERTIES: readonly GarageProperty[] = [
  ...MALL_PARKINGS,
  ...SMARDZOW_HALLS,

  // Real BUILDING.garage footprints across Wrocław osiedla
  ...makeBuildings('brochow', 'Blaszak Brochów', 'Brochów', 'ul. Centralna', 'blaszak', 120, 1, 'Istniejący garaż osiedlowy na Brochowie z bramą wjazdową.', [
    { wx: -3421.1, wz: -238.4, length: 5.4, width: 5.1, area: 28, rotY: 1.342 },
    { wx: -3540.8, wz: -313.5, length: 8.9, width: 5.3, area: 47, rotY: -1.878 },
    { wx: -3579.4, wz: -319.3, length: 6.4, width: 3.8, area: 24, rotY: 2.936 },
  ]),
  ...makeBuildings('tarnogaj', 'Blaszak Tarnogaj', 'Tarnogaj', 'ul. Armii Krajowej', 'blaszak', 140, 1, 'Garaż między zabudową na Tarnogaju z otwieraną bramą.', [
    { wx: -6111.9, wz: 1426.2, length: 8.4, width: 8.2, area: 69, rotY: 0 },
    { wx: -6130.7, wz: 1418.2, length: 5.7, width: 4.6, area: 26, rotY: 0.028 },
    { wx: -6108.1, wz: 1490.3, length: 9.7, width: 4.7, area: 45, rotY: -1.525 },
  ]),
  ...makeBuildings('nadodrze', 'Garaż Nadodrze', 'Nadodrze / Kleczków', 'ul. Trzebnicka', 'blaszak', 280, 2, 'Murowany garaż w podwórku na Nadodrzu — wejdą 2 auta i regały.', [
    { wx: -10741.7, wz: 2709.0, length: 7.4, width: 5.9, area: 44, rotY: 1.465 },
    { wx: -10707.3, wz: 2772.8, length: 6.8, width: 4.4, area: 30, rotY: -1.722 },
  ]),
  ...makeBuildings('psiepole', 'Blaszak Psie Pole', 'Psie Pole / Zakrzów', 'ul. Bierutowska', 'blaszak', 350, 2, 'Garaż dla 2 osób na Psim Polu blisko trasy wylotowej.', [
    { wx: -13278.4, wz: -3157.0, length: 5.7, width: 5.7, area: 33, rotY: 1.909 },
    { wx: -13200.1, wz: -3007.4, length: 5.9, width: 4.3, area: 25, rotY: 1.407 },
    { wx: -13510.6, wz: -2943.6, length: 6.4, width: 6.1, area: 39, rotY: -0.184 },
  ]),
  ...makeBuildings('muchobor', 'Blaszak Muchobór', 'Muchobór Mały', 'ul. Szkocka', 'blaszak', 160, 1, 'Solidny garaż na zachodzie miasta blisko Magnolii i Factory.', [
    { wx: -8192.9, wz: 7507.5, length: 5.0, width: 4.1, area: 20, rotY: -1.183 },
    { wx: -8180.7, wz: 7519.7, length: 6.4, width: 3.3, area: 21, rotY: 1.957 },
  ]),
  ...makeBuildings('gaj', 'Garaż Gaj', 'Krzyki / Gaj', 'ul. Świeradowska', 'blaszak', 240, 2, 'Garaż osiedlowy na Gaju — dobra baza przed pierwszą halą.', [
    { wx: -5335.5, wz: 2819.3, length: 9.1, width: 6.3, area: 58, rotY: -0.056 },
    { wx: -5315.9, wz: 2870.8, length: 6.9, width: 5.6, area: 39, rotY: 3.055 },
  ]),

  // Real industrial/commercial buildings across Wrocław for small & big halls. Each rectangle is the largest one
  // that fits inside its building on the map, not the box around it: many of them are L-shaped or skewed
  ...makeBuildings('zerniki', 'Hala Żerniki', 'Żerniki / Muchobór Wielki', 'ul. Żernicka', 'hala_mala', 1_050, 4, 'Istniejąca hala na zachodnich obrzeżach, dobry dojazd i brama.', [
    { wx: -9402.9, wz: 10308.9, length: 11.8, width: 7.8, area: 92, rotY: 1.678 },
    { wx: -8256.8, wz: 9558.1, length: 24.0, width: 10.1, area: 242, rotY: -1.669 },
    { wx: -8271.6, wz: 9505.5, length: 10.1, width: 10.0, area: 101, rotY: 1.471 },
  ]),
  ...makeBuildings('kowale', 'Warsztat Kowale', 'Kowale / Swojczyce', 'ul. Kowalska', 'hala_mala', 1_200, 4, 'Prawdziwa hala warsztatowa na Kowalach z siłą i bramą z poziomu 0.', [
    { wx: -10612.1, wz: -2079.5, length: 26.1, width: 12.0, area: 314, rotY: 0.273 },
    { wx: -10582.7, wz: -1897.7, length: 24.9, width: 12.5, area: 310, rotY: -0.895 },
    { wx: -10659.6, wz: -1770.3, length: 13.2, width: 10.3, area: 136, rotY: 0.656 },
  ]),
  ...makeBuildings('siechnice', 'Hala Siechnice', 'Siechnice / Radwanice', 'ul. Opolska', 'hala_mala', 1_250, 4, 'Przestronna hala przemysłowa w Siechnicach, dobry plac manewrowy.', [
    { wx: -1018.8, wz: -5385.0, length: 18.6, width: 12.4, area: 230, rotY: 2.732 },
    { wx: -1003.6, wz: -5481.2, length: 18.4, width: 8.8, area: 162, rotY: 2.793 },
    { wx: -1199.8, wz: -5409.4, length: 14.0, width: 9.5, area: 133, rotY: 0.142, rent: 1_050 },
  ]),
  ...makeBuildings('fabryczna', 'Hala Fabryczna', 'Fabryczna / Gądów', 'ul. Robotnicza', 'hala_duza', 2_400, 8, 'Duża hala przemysłowa przy Robotniczej z lakiernią i stacją paliw na terenie.', [
    { wx: -8958.0, wz: 5697.1, length: 20.5, width: 7.5, area: 154, rotY: -1.46, rent: 1_500 },
    { wx: -8766.6, wz: 5754.6, length: 28.0, width: 13.5, area: 378, rotY: 0.279, rent: 1_950 },
    { wx: -8757.4, wz: 5449.8, length: 28.0, width: 7.5, area: 210, rotY: -0.277, rent: 1_650 },
  ]),
  ...makeBuildings('krzyki', 'Duży Warsztat Krzyki', 'Krzyki / Księże', 'ul. Krakowska', 'hala_duza', 3_400, 10, 'Prestiżowa duża hala przy Krakowskiej z lakiernią i stacją paliw.', [
    // Shorter than its building at the gate end: #2 would stand 4 m in front of the gate
    { wx: -6782.2, wz: 605.4, length: 22.0, width: 18.0, area: 396, rotY: 2.315, rent: 2_850 },
    { wx: -6758.2, wz: 631.3, length: 28.0, width: 18.0, area: 504, rotY: 2.319, rent: 3_150 },
    { wx: -6928.1, wz: 686.0, length: 16.0, width: 18.0, area: 288, rotY: -2.416, rent: 2_500 },
  ]),
  ...makeBuildings('bielany', 'Hala Bielany', 'Bielany Wrocławskie', 'ul. Logistyczna', 'hala_duza', 4_000, 10, 'Potężna hala na Bielanach przy A4 z lakiernią i stacją paliw na terenie.', [
    { wx: -1396.1, wz: 7136.9, length: 22.0, width: 11.9, area: 262, rotY: -0.245, rent: 3_200 },
    { wx: -1473.5, wz: 7120.6, length: 28.0, width: 8.5, area: 238, rotY: 0.781, rent: 3_100 },
    { wx: -1516.9, wz: 7443.0, length: 21.0, width: 17.5, area: 368, rotY: 3.133, rent: 3_700 },
  ]),
];

export function propertyById(id: string | null | undefined): GarageProperty | undefined {
  if (!id) return undefined;
  return ALL_PROPERTIES.find((p) => p.id === id);
}

export function nearestProperty(x: number, z: number, maxDist = 28): { property: GarageProperty; dist: number } | null {
  let best: GarageProperty | null = null;
  let bestDist = maxDist;
  for (const p of ALL_PROPERTIES) {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < bestDist) {
      bestDist = d;
      best = p;
    }
  }
  return best ? { property: best, dist: bestDist } : null;
}

export function randomMallParking(): GarageProperty {
  return MALL_PARKINGS[Math.floor(Math.random() * MALL_PARKINGS.length)];
}

/** Leaf bridge so travel/stops.ts can check the rented property without circularly importing store.ts */
let activeHomePropertyId = '';
export const getActiveHomePropertyId = (): string => activeHomePropertyId;
export const setActiveHomePropertyId = (id: string): void => { activeHomePropertyId = id; };
