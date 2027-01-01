import { CATALOG, isKartKind, type SceneObject } from '../types';

/** Bogdan's car pulls the trailer that brings wrecks home. It is his, so it is lent once the level allows it, and never sold */
export const BOGDAN_CAR = 'car-bogdan-f11';
/** The one car a career begins with. Not the Trabant of the default hall: that one never starts (barn/trabant.ts) */
export const FIRST_CAR = 'car-podgrzebacz-cube';

const isCar = (o: SceneObject): boolean => CATALOG[o.kind].category === 'car' && !isKartKind(o.kind);

export const withoutFriendsCars = (objects: SceneObject[]): SceneObject[] => objects.filter((o) => !isCar(o));

/** The hall as the normal mode begins: with the equipment, but the cars have to be earned. `choice`: the first car is picked at the mall instead */
export const careerStart = (objects: SceneObject[], choice = false): SceneObject[] => objects.flatMap((o) =>
  o.id === FIRST_CAR && !choice ? [{ ...o, label: 'Twój Cube' }] : isCar(o) && o.id !== BOGDAN_CAR ? [] : [o]);
