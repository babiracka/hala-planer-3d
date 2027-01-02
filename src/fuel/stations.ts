/**
 * Petrol stations: where they are, what is solid there and where a car fills up. A leaf module without React or three.js.
 * Local axes: cars stand along Z, on both sides of an island with two pumps; the price sign stands at its +Z end.
 */
import { KRZYWA_ORIGIN } from '../city/krzywaSite.ts';
import { boxContact, deeper, type CarContact } from '../utils/carContact.ts';
import { scrapSolids } from '../economy/scrapyards';
import { hospitalSolids } from '../kukirin/hospitals';
import { barnSolids } from '../barn/places';
import { lotSolids } from '../dealer/lot';
import { partyniceSolids } from '../horses/track';
import { policeBlocks } from '../police/stations';
import { ALL_PROPERTIES, propertyFrontSpot } from '../haliniarstwo/properties';
import { isHaliniarstwoOn } from '../haliniarstwo/enabled';
import mapped from './stations.json';

export type Logo = 'pigeon' | 'mushroom' | 'toilet' | 'noughts' | 'breakdown' | 'moth' | 'cactus' | 'horizon' | 'wilted' | 'zenek' | 'spanner' | 'fumes' | 'cork' | 'drop';
export interface Brand {
  name: string;
  color: string;
  price: string;
  /** Drawn in logos.ts */
  logo: Logo;
  /** Of the letters, where white would not show */
  ink?: string;
}
/** All made up */
export const BRANDS = {
  bogdan: { name: 'U Bogdana', color: '#d9480f', price: '6,29', logo: 'spanner' },
  opary: { name: 'Na Oparach', color: '#7048e8', price: '6,66', logo: 'fumes' },
  korek: { name: 'Pod Korek', color: '#e03131', price: '6,49', logo: 'cork' },
  kropla: { name: 'Ostatnia Kropla', color: '#1971c2', price: '6,99', logo: 'drop' },
} satisfies Record<string, Brand>;
/** Buys stolen cars (economy/theft.ts): one station in seven, always the same ones */
const ZENEK: Brand = { name: 'Petro Zenek', color: '#364fc7', price: '6,33', logo: 'zenek' };
/** Jokes about the chains by Polish roads, with names and badges of their own */
const CITY_BRANDS: readonly Brand[] = [
  { name: 'Gołąben', color: '#c92a2a', price: '6,59', logo: 'pigeon' },
  { name: 'Grzybek', color: '#2b8a3e', price: '6,19', logo: 'mushroom' },
  { name: 'Muszla', color: '#fcc419', price: '6,74', logo: 'toilet', ink: '#a51111' },
  { name: 'Kółko i Krzyżyk', color: '#d9480f', price: '6,62', logo: 'noughts' },
  { name: 'Awaria', color: '#a61e4d', price: '6,37', logo: 'breakdown' },
  { name: 'Mól', color: '#5c7c1a', price: '6,44', logo: 'moth' },
  { name: 'Kaktus', color: '#1c3f94', price: '6,55', logo: 'cactus' },
  { name: 'Daleka', color: '#0b7285', price: '6,29', logo: 'horizon' },
  { name: 'Bez Paliwa', color: '#087f5b', price: '7,02', logo: 'wilted' },
];

export interface Station {
  id: string;
  brand: Brand;
  /** Name on the map and for GPS */
  name: string;
  x: number;
  z: number;
  rotY: number;
  /** Local x of each island */
  islands: readonly number[];
  /** One of its own; false under a roof the map has already */
  roof: boolean;
  /** Local x and z of the price sign */
  sign: readonly [x: number, z: number];
}

const small = (id: string, brand: Brand, place: string, x: number, z: number, rotY = 0): Station =>
  ({ id, brand, name: `Stacja ${brand.name}${place && `, ${place}`}`, x, z, rotY, islands: [0], roof: true, sign: [0, 6.2] });

/** Real places from OpenStreetMap, made by scripts/city/build-fuel.mjs */
const real = (mapped as Array<[string, number, number, number, number[], number, [number, number]]>).map(
  ([id, x, z, rotY, islands, roof, sign]): Station => {
    // By the number in OpenStreetMap: a station keeps its name when others are added
    const n = Number(id.slice(4));
    const brand = n % 7 === 5 ? ZENEK : CITY_BRANDS[Math.floor(n / 7) % CITY_BRANDS.length];
    return { id, brand, name: `Stacja ${brand.name}`, x, z, rotY, islands, roof: roof === 1, sign };
  });

/** Where 15 m in front of the gate is a building: measured clear of halls, containers and gate approaches */
const STATION_SPOTS: Record<string, [number, number]> = { 'hala-krzyki-1': [-6752, 612], 'hala-bielany-1': [-1418, 7140] };

/** One fuel station per non-main large hall territory (`hala_duza`), just like Smardzów */
const LARGE_HALL_STATIONS: readonly Station[] = (() => {
  const seenDistrict = new Set<string>(['Smardzów']);
  const out: Station[] = [];
  for (const p of isHaliniarstwoOn() ? ALL_PROPERTIES : []) {
    if (p.kind !== 'hala_duza' || p.isMainHall) continue;
    if (seenDistrict.has(p.district)) continue;
    seenDistrict.add(p.district);
    const front = propertyFrontSpot(p, 15, p.width * 0.55);
    const [x, z] = STATION_SPOTS[p.id] ?? [front.x, front.z];
    out.push(
      small(
        `hala-fuel-${p.id}`,
        BRANDS.bogdan,
        p.district,
        Math.round(x * 10) / 10,
        Math.round(z * 10) / 10,
      ),
    );
  }
  return out;
})();

export const STATIONS: readonly Station[] = [
  // The yard west of the hall, clear of Bogdan's way out and of the places cars return to
  small('hala', BRANDS.bogdan, 'przy hali', -32, 55),
  // The far end of the paddock, away from the entry chute and the way in
  small('krzywa', BRANDS.opary, 'Tor Krzywa', KRZYWA_ORIGIN.x + 81, KRZYWA_ORIGIN.z + 287),
  // Behind the pit building, off the way in and the arrival places
  small('poznan', BRANDS.korek, 'Tor Poznań', -153657.8, 25199.6),
  // The first level meadow by the road above Walim, 280 m from the start
  small('walim', BRANDS.kropla, 'Walim', 38838.7, 42295.2, 3.087),
  ...LARGE_HALL_STATIONS,
  ...real,
];

export const ISLAND = { width: 1, length: 5.4 } as const;
export const SIGN = { width: 1.7, depth: 0.35 } as const;
/** From the middle of an island to the middle of a car next to it */
const BAY = 2.1;
const REACH = 32;
const CELL = 64;

const cells = new Map<string, Station[]>();
for (const s of STATIONS) {
  for (let i = Math.floor((s.x - REACH) / CELL); i <= Math.floor((s.x + REACH) / CELL); i++) {
    for (let j = Math.floor((s.z - REACH) / CELL); j <= Math.floor((s.z + REACH) / CELL); j++) {
      const key = `${i},${j}`;
      cells.set(key, [...(cells.get(key) ?? []), s]);
    }
  }
}
const NONE: readonly Station[] = [];
/** Stations that may have a part near a point */
export const stationsAt = (x: number, z: number): readonly Station[] => cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? NONE;

export interface SolidBox { x: number; z: number; rotY: number; width: number; length: number }
const solids = new Map<Station, SolidBox[]>();
const place = (s: Station, lx: number, lz: number): { x: number; z: number } => {
  const [c, n] = [Math.cos(s.rotY), Math.sin(s.rotY)];
  return { x: s.x + lx * c + lz * n, z: s.z - lx * n + lz * c };
};
/** Islands with pumps and roof posts, and the sign */
export function stationSolids(s: Station): readonly SolidBox[] {
  let boxes = solids.get(s);
  if (!boxes) {
    boxes = s.islands.map((lx) => ({ ...place(s, lx, 0), rotY: s.rotY, width: ISLAND.width, length: ISLAND.length }));
    boxes.push({ ...place(s, ...s.sign), rotY: s.rotY, width: SIGN.width, length: SIGN.depth });
    solids.set(s, boxes);
  }
  return boxes;
}

/** Do two rotated rectangles overlap? */
function overlap(ax: number, az: number, aRot: number, aw: number, al: number, b: SolidBox): boolean {
  const [dx, dz, turn] = [b.x - ax, b.z - az, b.rotY - aRot];
  const [c, s] = [Math.abs(Math.cos(turn)), Math.abs(Math.sin(turn))];
  const [hw, hl, bw, bl] = [aw / 2, al / 2, b.width / 2, b.length / 2];
  const [ca, sa, cb, sb] = [Math.cos(aRot), Math.sin(aRot), Math.cos(b.rotY), Math.sin(b.rotY)];
  return (
    Math.abs(dx * ca - dz * sa) < hw + bw * c + bl * s && Math.abs(dx * sa + dz * ca) < hl + bw * s + bl * c &&
    Math.abs(dx * cb - dz * sb) < bw + hw * c + hl * s && Math.abs(dx * sb + dz * cb) < bl + hw * s + hl * c
  );
}

/** Does a car (or anything rectangular) stand in a pump, the sign, a scrapyard, an emergency ward, a police station or on the used-car lot? */
export function stationHits(x: number, z: number, rotY: number, width: number, length: number): boolean {
  for (const s of stationsAt(x, z)) for (const b of stationSolids(s)) if (overlap(x, z, rotY, width, length, b)) return true;
  const hit = (b: SolidBox): boolean => overlap(x, z, rotY, width, length, b);
  return scrapSolids(x, z).some(hit) || hospitalSolids(x, z).some(hit) || policeBlocks(x, z).some(hit) || lotSolids(x, z).some(hit) || partyniceSolids(x, z).some(hit) || barnSolids(x, z).some(hit);
}

/** Deepest contact of a car with the pumps, signs, scrapyards, emergency wards, police stations, the used-car lot and barns */
export function stationContact(x: number, z: number, rotY: number, width: number, length: number): CarContact | null {
  let best: CarContact | null = null;
  const touch = (b: SolidBox): void => {
    best = deeper(best, boxContact(x, z, Math.sin(rotY), Math.cos(rotY), width / 2, length / 2, b.x, b.z, Math.sin(b.rotY), Math.cos(b.rotY), b.width / 2, b.length / 2));
  };
  for (const s of stationsAt(x, z)) stationSolids(s).forEach(touch);
  scrapSolids(x, z).forEach(touch);
  hospitalSolids(x, z).forEach(touch);
  policeBlocks(x, z).forEach(touch);
  lotSolids(x, z).forEach(touch);
  partyniceSolids(x, z).forEach(touch);
  barnSolids(x, z).forEach(touch);
  return best;
}

/** The station whose pump reaches a car standing at a point */
export function pumpAt(x: number, z: number): Station | null {
  for (const s of stationsAt(x, z)) {
    const [dx, dz, c, n] = [x - s.x, z - s.z, Math.cos(s.rotY), Math.sin(s.rotY)];
    const [lx, lz] = [dx * c - dz * n, dx * n + dz * c];
    if (Math.abs(lz) < 4 && s.islands.some((i) => Math.abs(lx - i) < BAY + 1.4)) return s;
  }
  return null;
}

export function nearestStation(x: number, z: number, among: readonly Station[] = STATIONS): Station {
  return among.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a));
}

/** The pump nearest to a point, and the cash machine under the sign: where their icons stand */
export function pumpPlace(s: Station, x: number, z: number): { x: number; z: number } {
  const lx = (x - s.x) * Math.cos(s.rotY) - (z - s.z) * Math.sin(s.rotY);
  return place(s, s.islands.reduce((a, b) => (Math.abs(b - lx) < Math.abs(a - lx) ? b : a)), 0);
}
export const atmPlace = (s: Station): { x: number; z: number } => place(s, ...s.sign);

/** Is somebody at the cash machine under the price sign, or in a car at a pump? */
export function atmAt(x: number, z: number): Station | null {
  for (const s of stationsAt(x, z)) {
    const sign = place(s, ...s.sign);
    if (Math.hypot(sign.x - x, sign.z - z) < ATM_REACH) return s;
  }
  return pumpAt(x, z);
}
const ATM_REACH = 5;

export const litrePrice = (s: Station): number => Number(s.brand.price.replace(',', '.'));

/** Where GPS leads: the place next to the pump, not the pump */
export const stationGoal = (s: Station): { x: number; z: number; name: string; radius: number } =>
  ({ ...place(s, s.islands[s.islands.length - 1] + BAY, 0), name: s.name, radius: 6 });
