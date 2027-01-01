import { isWreck } from '../barn/wreck';
import { isTestCar } from '../dealer/past';
import { isStolen } from '../economy/theft';
import { isExamCar } from '../licence/exam';
import { isBoughtId } from '../mode/garage';
import { BOGDAN_CAR, FIRST_CAR } from '../mode/start';
import { CATALOG, isKartKind, objectSize, type ObjectKind, type SceneObject } from '../types';
import { boxContact } from '../utils/carContact';
import { parkAwayCarsAtHome } from '../utils/parkHome';
import { poseBehind, resolveTrailer } from '../utils/trailer';
import { TRAILERS } from '../utils/trailerTypes';
import { isHaliniarstwoOn } from './enabled';
import { frontAhead, frontRow, propertyFrontSpot, type GarageProperty } from './properties';
import { getHaliniarstwo, getHomeProperty } from './store';
import { structureContact } from './walls';

/** Our place in the city, null when we live in the main hall or there is no such thing in this mode */
export function cityHome(): GarageProperty | null {
  if (!isHaliniarstwoOn() || !getHaliniarstwo().starterChosen) return null;
  const home = getHomeProperty();
  return home.isMainHall ? null : home;
}

/** At our place in the city, its yard included */
export function isNearHome(x: number, z: number): boolean {
  const home = cityHome();
  return home !== null && Math.hypot(x - home.x, z - home.z) <= Math.max(home.length, home.width) + 30;
}

type Spot = { x: number; z: number; rotY: number };
type Box = Spot & { width: number; length: number };

const overlaps = (a: Box, b: Box): boolean => boxContact(
  a.x, a.z, Math.sin(a.rotY), Math.cos(a.rotY), a.width / 2, a.length / 2,
  b.x, b.z, Math.sin(b.rotY), Math.cos(b.rotY), b.width / 2, b.length / 2,
) !== null;

const inWall = (b: Box): boolean => structureContact(b.x, b.z, b.rotY, b.width, b.length, false) !== null;

/**
 * A free place in front of it, nose to the gate, or a bay beside ours on the car park. Null when all are taken.
 * `kind`: what is to stand there, when it may be longer than an ordinary car
 */
export function homeCarSpot(home: GarageProperty, objects: readonly SceneObject[], kind?: ObjectKind): Spot | null {
  const parking = home.kind === 'parking';
  const spots: Spot[] = parking
    ? [0, 1, -1, 2, -2, 3, -3, 4, -4].map((i) => ({ x: home.x + Math.cos(home.rotationY) * i * 2.6, z: home.z - Math.sin(home.rotationY) * i * 2.6, rotY: home.rotationY }))
    : frontRow(home).map((i) => ({ ...propertyFrontSpot(home, frontAhead(home), i * 3.2), rotY: home.rotationY + Math.PI / 2 }));
  const taken: Box[] = objects.filter((o) => CATALOG[o.kind].category === 'car').map((o) => ({ x: o.x, z: o.z, rotY: o.rotationY, ...objectSize(o) }));
  const trailer = resolveTrailer(objects as SceneObject[]);
  if (trailer) taken.push({ x: trailer.x, z: trailer.z, rotY: trailer.rotY, width: TRAILERS[trailer.type].w, length: TRAILERS[trailer.type].l });
  const size = { width: Math.max(2.1, kind ? CATALOG[kind].width : 0), length: Math.max(5.2, kind ? CATALOG[kind].length : 0) };
  return spots.find((s) => {
    const box = { ...s, ...size };
    return !inWall(box) && taken.every((t) => !overlaps(box, t));
  }) ?? null;
}

/**
 * Bogdan behind the row of cars, beside the gate, nose towards it and the trailer pointing away; on the other side
 * where a paint container is. Where that leaves no room, in the row itself
 */
export function bogdanSpot(home: GarageProperty): Spot {
  // Neighbouring buildings, measured: they leave no room behind the row at these two, and Żerniki #1 only here
  const backs = home.id === 'hala-zerniki-1' || home.id === 'hala-krzyki-3' ? [0] : [5.5, 0];
  const side = home.id === 'hala-zerniki-1' ? 5.4 : 4.6;
  const spots = backs.flatMap((back) => [side, -side].map((s) => ({
    ...propertyFrontSpot(home, frontAhead(home) + back, s), rotY: home.rotationY + (s > 0 ? Math.PI : 0),
  })));
  return spots.find((s) => !inWall({ ...s, width: CATALOG.bmw_f11_laweta.width, length: CATALOG.bmw_f11_laweta.length })
    && !inWall({ ...poseBehind('bmw_f11_laweta', s, 0), width: TRAILERS[0].w, length: TRAILERS[0].l })) ?? spots[0];
}

/** As `parkAwayCarsAtHome`, but whoever lives in the city has their cars there and not in the yard of the main hall */
export function parkCarsAtHome(objects: SceneObject[]): SceneObject[] {
  const parked = parkAwayCarsAtHome(objects);
  const home = cityHome();
  if (!home) return parked;
  const { playerId, ownedCarIds } = getHaliniarstwo();
  const isCar = (o: SceneObject) => CATALOG[o.kind].category === 'car' && !isKartKind(o.kind);
  // Cars from before they had owners: the ids of the bought ones and of the veteran's first tell
  const isOurs = (o: SceneObject) => o.ownerId === playerId
    || (!o.ownerId && (ownedCarIds.includes(o.id) || (isCar(o) && (isBoughtId(o.id) || o.id === FIRST_CAR))))
    || (o.id === BOGDAN_CAR && home.hasChillAndBogdan === true);
  const load = resolveTrailer(objects)?.load;
  const result = parked.map((o, i) => (o !== objects[i] && isNearHome(objects[i].x, objects[i].z) ? objects[i] : o));
  const bring = (i: number): void => {
    const o = result[i];
    if (!o) return;
    const spot = o.id === BOGDAN_CAR ? bogdanSpot(home) : homeCarSpot(home, result, o.kind);
    if (spot) result[i] = { ...o, x: spot.x, z: spot.z, y: undefined, rotationY: spot.rotY };
  };
  result.forEach((o, i) => { if (o !== objects[i] && o.id !== load && isOurs(o)) bring(i); });
  const drivable = (o: SceneObject) => isCar(o) && o.id !== BOGDAN_CAR && o.id !== load && isOurs(o)
    && !isWreck(o) && !isStolen(o.id) && !isTestCar(o.id) && !isExamCar(o.id);
  // Just moved or thrown out, with everything still in the yard of the main hall: one car comes along
  if (!result.some((o) => drivable(o) && isNearHome(o.x, o.z))) {
    const hitch = resolveTrailer(objects)?.hitch;
    const i = result.findIndex((o) => drivable(o) && o.id !== hitch);
    bring(i < 0 ? result.findIndex(drivable) : i);
  }
  return result;
}
