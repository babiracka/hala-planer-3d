import { BOGDAN_CAR } from '../mode/start';
import { CATALOG, type SceneObject } from '../types';
import { parkAwayCarsAtHome } from '../utils/parkHome';
import { isHaliniarstwoOn } from './enabled';
import { propertyFrontSpot, type GarageProperty } from './properties';
import { getHaliniarstwo, getHomeProperty } from './store';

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

/** A free place in front of it, or a bay beside ours on the car park */
export function homeCarSpot(home: GarageProperty, objects: readonly SceneObject[]): { x: number; z: number; rotY: number } {
  const spots = [0, 1, -1, 2, -2, 3, -3, 4, -4].map((i) => (home.kind === 'parking'
    ? { x: home.x + Math.cos(home.rotationY) * i * 2.6, z: home.z - Math.sin(home.rotationY) * i * 2.6, rotY: home.rotationY }
    : propertyFrontSpot(home, 7.2, i * 3.2)));
  const cars = objects.filter((o) => CATALOG[o.kind].category === 'car');
  return spots.find((s) => cars.every((o) => Math.hypot(o.x - s.x, o.z - s.z) > 2.3)) ?? spots[0];
}

/** As `parkAwayCarsAtHome`, but whoever lives in the city has their cars there and not in the yard of the main hall */
export function parkCarsAtHome(objects: SceneObject[]): SceneObject[] {
  const parked = parkAwayCarsAtHome(objects);
  const home = cityHome();
  if (!home) return parked;
  const { playerId, ownedCarIds } = getHaliniarstwo();
  const isOurs = (o: SceneObject) => o.ownerId === playerId || (!o.ownerId && ownedCarIds.includes(o.id)) || (o.id === BOGDAN_CAR && home.hasChillAndBogdan === true);
  const result = parked.map((o, i) => (o !== objects[i] && isNearHome(objects[i].x, objects[i].z) ? objects[i] : o));
  result.forEach((o, i) => {
    if (o === objects[i] || !isOurs(o)) return;
    const { x, z, rotY } = homeCarSpot(home, result);
    result[i] = { ...o, x, z, y: undefined, rotationY: rotY };
  });
  return result;
}
