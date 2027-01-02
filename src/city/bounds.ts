/**
 * World limits and the seam between the hand-made hall map (`smardzowSite.ts`) and the city tiles.
 * Leaf module: used by the tile builder, physics, sanitizers and rendering alike.
 */
import { GOKART_TURN, gokartToWorld } from './gokartSite.ts';
import { KRZYWA_ORIGIN, KRZYWA_PLATE } from './krzywaSite.ts';
import { POZNAN_ORIGIN, POZNAN_PLATE } from './poznanSite.ts';

/** What a car or a walker may reach from the hall: Wrocław within its administrative limits plus the way there */
export const CITY_BOUNDS = { X_MIN: -23500, X_MAX: 1600, Z_MIN: -8600, Z_MAX: 19600 } as const;

/**
 * Regions of the world. Each has its tiles and their list (index.json) in a folder of its own, fetched only by those
 * who are near it, on the way there or looking at it on the map. The rectangle only has to hold all its tiles: which
 * ground there is to stand on is up to the list. Rectangles may overlap, and must where one drives from one to another.
 */
export interface WorldArea {
  id: string;
  /** Under public/city/ */
  dir: string;
  X_MIN: number;
  X_MAX: number;
  Z_MIN: number;
  Z_MAX: number;
  /** On the map and on screen */
  name: string;
  /** Where the big map takes a car; without it one can only drive there. `rotY`: facing that way if there is room */
  start?: { readonly x: number; readonly z: number; readonly rotY?: number };
  /** Has a road of its own (road.bin, see mountains.ts) and a far terrain (far.bin) */
  road?: boolean;
  /** Spruces, an open view, no traffic */
  mountains?: boolean;
  /** The ground climbs far from the height of the hall */
  hills?: boolean;
}
const WROCLAW: WorldArea = { id: 'wroclaw', dir: '', name: 'Wrocław', ...CITY_BOUNDS };
/** Góry Sowie: the roads over their passes and the towns between them, 1:1; the start is the junction in Walim */
export const SOWIE: WorldArea = {
  id: 'sowie', dir: 'sowie/', name: 'Góry Sowie', X_MIN: 35500, X_MAX: 53500, Z_MIN: 24000, Z_MAX: 44000,
  start: { x: 38842, z: 42577 }, road: true, mountains: true, hills: true,
};
/** Tor Poznań and a kilometre around it, 155 km from the hall as in reality; the start is its paddock */
export const POZNAN: WorldArea = {
  id: 'poznan', dir: 'poznan/', name: 'Tor Poznań', X_MIN: -155500, X_MAX: -151500, Z_MIN: 23000, Z_MAX: 27500,
  start: { x: POZNAN_ORIGIN.x + 58, z: POZNAN_ORIGIN.z + 65 },
};
const [KART_X, KART_Z] = gokartToWorld([24.4, 20]);
/**
 * GoKart Poznań and the streets around it, in the east of Poznań, within the rectangle of `POZNAN_MIASTO`; the start is the lane
 * of the car park right beside the track
 */
export const GOKART_AREA: WorldArea = {
  id: 'gokart', dir: 'gokart/', name: 'GoKart Poznań', X_MIN: -150500, X_MAX: -148000, Z_MIN: 11500, Z_MAX: 14500,
  start: { x: KART_X, z: KART_Z, rotY: Math.PI - GOKART_TURN },
};
/** Poznań within its administrative limits, around the two before it; the start is Plac Wolności */
export const POZNAN_MIASTO: WorldArea = {
  id: 'poznan-miasto', dir: 'poznan-miasto/', name: 'Poznań', X_MIN: -165500, X_MAX: -138500, Z_MIN: 5500, Z_MAX: 32000,
  start: { x: -152732, z: 16930 },
};
/** The road from Wrocław to Tor Poznań, 1:1. After them in the list: where the rectangles overlap, theirs counts */
export const TRASA: WorldArea = { id: 'trasa', dir: 'trasa/', name: 'Trasa Wrocław – Poznań', X_MIN: -153500, X_MAX: -23000, Z_MIN: 1500, Z_MAX: 45500 };
/** The road from Wrocław to the foot of Góry Sowie, 1:1. After the two it joins, for the same reason */
export const TRASA_SOWIE: WorldArea = { id: 'trasa-sowie', dir: 'trasa-sowie/', name: 'Trasa Wrocław – Góry Sowie', X_MIN: -1000, X_MAX: 36500, Z_MIN: 2000, Z_MAX: 32000, hills: true };
/** Tor Krzywa and a kilometre around it, 98 km from the hall as in reality; the start is its paddock */
export const KRZYWA: WorldArea = {
  id: 'krzywa', dir: 'krzywa/', name: 'Tor Krzywa', X_MIN: -29500, X_MAX: -25500, Z_MIN: 92000, Z_MAX: 96500,
  start: { x: KRZYWA_ORIGIN.x + 110, z: KRZYWA_ORIGIN.z + 288 },
};
/** The way there from Wrocław, most of it the A4, 1:1. After those it leaves and joins, for the same reason */
export const TRASA_KRZYWA: WorldArea = { id: 'trasa-krzywa', dir: 'trasa-krzywa/', name: 'Autostrada A4: Wrocław – Krzywa', X_MIN: -26000, X_MAX: 3000, Z_MIN: 2000, Z_MAX: 93500 };
export const HOME_AREA = WROCLAW;
export const WORLD_AREAS: readonly WorldArea[] = [WROCLAW, SOWIE, POZNAN, GOKART_AREA, POZNAN_MIASTO, TRASA, TRASA_SOWIE, KRZYWA, TRASA_KRZYWA];

/** Distance (m) from a region's rectangle, 0 in it */
export const areaDistance = (a: WorldArea, x: number, z: number): number =>
  Math.hypot(Math.max(a.X_MIN - x, 0, x - a.X_MAX), Math.max(a.Z_MIN - z, 0, z - a.Z_MAX));
export const isInArea = (a: WorldArea, x: number, z: number): boolean => x > a.X_MIN && x < a.X_MAX && z > a.Z_MIN && z < a.Z_MAX;

export function areaAt(x: number, z: number): WorldArea | null {
  for (let i = 0; i < WORLD_AREAS.length; i++) if (isInArea(WORLD_AREAS[i], x, z)) return WORLD_AREAS[i];
  return null;
}

export const isInMountains = (x: number, z: number): boolean => areaAt(x, z)?.mountains === true;

export const isInHills = (x: number, z: number): boolean => areaAt(x, z)?.hills === true;

/** How far (m) inside a region with an open view a point lies, 0 outside */
export function mountainDepth(x: number, z: number): number {
  const a = areaAt(x, z);
  return a?.mountains ? Math.min(x - a.X_MIN, a.X_MAX - x, z - a.Z_MIN, a.Z_MAX - z) : 0;
}

/** Nearest place at least `pad` from the edge of a region */
export function clampToWorld(x: number, z: number, pad = 0): [x: number, z: number] {
  let best = Infinity;
  let at: [number, number] = [x, z];
  for (const a of WORLD_AREAS) {
    const cx = Math.max(a.X_MIN + pad, Math.min(a.X_MAX - pad, x));
    const cz = Math.max(a.Z_MIN + pad, Math.min(a.Z_MAX - pad, z));
    const d = Math.hypot(cx - x, cz - z);
    if (d < best) { best = d; at = [cx, cz]; }
  }
  return at;
}

/** The hand-made map keeps these rectangles to itself; city tiles are cut out along them */
export const SITE_RECTS: ReadonlyArray<readonly [number, number, number, number]> = [
  [-215, -450, 235, 250], // x0, z0, x1, z1: estate, road and the field across it with the kart track
  [60, 250, 235, 318], // the rest of the field
];

/** Everything the tiles leave out: the hall's own map and Tor Krzywa. Tor Poznań lies on its tiles */
export const KEPT_RECTS = [...SITE_RECTS, KRZYWA_PLATE];
export const isKept = (x: number, z: number): boolean => isOnSite(x, z) || isInKrzywa(x, z);
const within = (r: readonly [number, number, number, number], x: number, z: number): boolean => x >= r[0] && x <= r[2] && z >= r[1] && z <= r[3];
/** Ground of exactly height 0 away from the hall: on one of the circuits. Only the viaduct of Tor Poznań is above it */
export const isLevel = (x: number, z: number): boolean => within(POZNAN_PLATE, x, z) || isInKrzywa(x, z);
export const isInKrzywa = (x: number, z: number): boolean => within(KRZYWA_PLATE, x, z);

export function isOnSite(x: number, z: number): boolean {
  for (let i = 0; i < SITE_RECTS.length; i++) {
    const r = SITE_RECTS[i];
    if (x >= r[0] && x <= r[2] && z >= r[1] && z <= r[3]) return true;
  }
  return false;
}

export function isInWorld(x: number, z: number): boolean {
  return areaAt(x, z) !== null;
}

/** Distance (m) from the hall's own map, 0 on it: the ground around it is levelled (scripts/city/heights.mjs) */
export function siteDistance(x: number, z: number): number {
  let best = Infinity;
  for (const [x0, z0, x1, z1] of SITE_RECTS) best = Math.min(best, Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)));
  return best;
}
