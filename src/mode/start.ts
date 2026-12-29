import { CATALOG, isKartKind, type SceneObject } from '../types';

/** Bogdan's car pulls the trailer that brings wrecks home. It is his, so it is lent once the level allows it, and never sold */
export const BOGDAN_CAR = 'car-bogdan-f11';
/** The Trabant of the default hall: the one car a career begins with */
const FIRST_CAR = 'car-julek';

const isCar = (o: SceneObject): boolean => CATALOG[o.kind].category === 'car' && !isKartKind(o.kind);

export const withoutFriendsCars = (objects: SceneObject[]): SceneObject[] => objects.filter((o) => !isCar(o));

/** The hall as the normal mode begins: with the equipment, but the cars have to be earned */
export const careerStart = (objects: SceneObject[]): SceneObject[] => objects.flatMap((o) =>
  o.id === FIRST_CAR ? [{ ...o, label: 'Twój Trabant' }] : isCar(o) && o.id !== BOGDAN_CAR ? [] : [o]);
