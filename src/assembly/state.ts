import { hasHen } from '../barn/trabant';
import { ENGINE_IN, isWreck } from '../barn/wreck';
import { isHoodOpen } from '../engineBay/hood';
import { ENGINE_PARTS, partsOf, type EnginePart } from '../engineBay/parts';
import { enginePlace, isRearEngine } from '../engineBay/places';
import { isKartKind, type SceneObject } from '../types';
import { getCarSeats } from '../utils/carSeats';
import { BODY_PARTS, SUSPENSION_PARTS, isEnginePart, isSuspensionPart, isWheel, wheelFor, numberOf, PART_INFO, partAt, type CarPart, type PartState } from './partList';

export { isWheel } from './partList';

/** The step of a barn find's rebuild in which the engine is put together */
const ENGINE_STEP = ENGINE_IN - 1;
export const isEngineStage = (car: SceneObject): boolean => car.barn?.step === ENGINE_STEP;

export const stateOf = (car: SceneObject, part: CarPart): PartState | undefined => {
  const n = numberOf(part);
  return car.parts?.find((e) => e[0] === n);
};
export const isOff = (car: SceneObject, part: CarPart): boolean => stateOf(car, part)?.[1] === -1;
/** Bolts done up; all of them on a part nobody has touched */
export const boltsOf = (car: SceneObject, part: CarPart): number => stateOf(car, part)?.[1] ?? PART_INFO[part].bolts;

/** What can be worked on. Of a wreck only the engine: the rest has its own steps */
export function workParts(car: SceneObject): CarPart[] {
  if (isWreck(car)) return isEngineStage(car) && car.parts ? [...partsOf(car)] : [];
  const seats = getCarSeats(car.kind).length;
  return [...partsOf(car), ...BODY_PARTS.filter((p) => p !== 'seatR' || seats > 1)];
}
export const canBeTakenApart = (car: SceneObject): boolean => !isKartKind(car.kind) && (!isWreck(car) || (isEngineStage(car) && !!car.parts));

const NONE: ReadonlySet<EnginePart> = new Set();
const ALL: ReadonlySet<EnginePart> = new Set(ENGINE_PARTS);
/** For EngineBay. The same set as long as the car does not change */
const missing = new WeakMap<object, ReadonlySet<EnginePart>>();
export function missingEngine(car: SceneObject): ReadonlySet<EnginePart> {
  // A wreck has no engine at all until it is delivered
  if (!car.parts) return hasNoEngine(car) ? ALL : NONE;
  let set = missing.get(car.parts);
  if (!set) {
    set = new Set(car.parts.flatMap(([n, bolts]) => (bolts === -1 && ENGINE_PARTS[n] ? [ENGINE_PARTS[n]] : [])));
    missing.set(car.parts, set);
  }
  return set;
}
const hasNoEngine = (car: SceneObject): boolean => !!car.barn && car.barn.step < ENGINE_IN;
/** What is over the engine: the bonnet, or the lid at the back */
export const lidOf = (car: SceneObject): 'hood' | 'trunk' => {
  const place = enginePlace(car.kind);
  return place && isRearEngine(place) ? 'trunk' : 'hood';
};
export const isLidOff = (car: SceneObject): boolean => isOff(car, lidOf(car)) || hasNoEngine(car);
const lidInTheWay = (car: SceneObject, part: CarPart): string | null =>
  isEnginePart(part) && !isLidOff(car) && !isHoodOpen(car.id) ? `Najpierw otwórz ${PART_INFO[lidOf(car)].what} (Y)` : null;
/** What has to be on before `part`. An engine without one of these (a Wankel has no head) needs what that one stands on */
function needsOf(has: readonly CarPart[], part: CarPart): CarPart[] {
  return (PART_INFO[part].needs ?? []).flatMap((p) => (has.includes(p) ? [p] : needsOf(has, p))).filter((p, i, all) => all.indexOf(p) === i);
}

function wheelInTheWay(car: SceneObject, part: CarPart): string | null {
  if (!isSuspensionPart(part)) return null;
  const wheel = wheelFor(part);
  return isOff(car, wheel) ? null : `Najpierw zdejmij ${PART_INFO[wheel].what}`;
}

/** Why this part cannot be put on now, or null */
export function whyNotFit(car: SceneObject, part: CarPart): string | null {
  if (isSuspensionPart(part)) return wheelInTheWay(car, part);
  if (isWheel(part)) {
    const unfinished = SUSPENSION_PARTS.find((p) => wheelFor(p) === part && stateOf(car, p));
    if (unfinished) return `Najpierw ${isOff(car, unfinished) ? 'załóż' : 'dokręć'} ${PART_INFO[unfinished].what}`;
  }
  const shut = lidInTheWay(car, part);
  if (shut) return shut;
  const has = partsOf(car) as readonly CarPart[];
  const first = needsOf(has, part).filter((p) => isOff(car, p));
  if (first.length) return `Najpierw: ${first.map((p) => PART_INFO[p].name).join(', ')}`;
  if (part === lidOf(car)) {
    const left = partsOf(car).filter((p) => stateOf(car, p));
    if (left.length) return `Najpierw silnik. Zostało: ${left.map((p) => PART_INFO[p].name).join(', ')}`;
  }
  return null;
}
/** Why it cannot come off, or null. `falling`: nobody takes it off, it has worked loose */
export function whyNotTake(car: SceneObject, part: CarPart, falling = false): string | null {
  if (isSuspensionPart(part)) return wheelInTheWay(car, part);
  const shut = falling ? null : lidInTheWay(car, part);
  if (shut) return shut;
  const has = partsOf(car) as readonly CarPart[];
  const on = has.filter((p) => !isOff(car, p) && needsOf(has, p).includes(part));
  return on.length ? `Najpierw zdejmij: ${on.map((p) => PART_INFO[p].name).join(', ')}` : null;
}

/** It runs without these, only badly */
const SPARE: readonly EnginePart[] = ['camCover', 'turbo', 'exhaust'];
const names = (parts: readonly CarPart[]): string => parts.map((p) => PART_INFO[p].name).join(', ');
const offOf = (car: SceneObject, wanted: (part: CarPart) => boolean): CarPart[] =>
  car.parts?.flatMap(([n, bolts]) => { const p = partAt(n); return bolts === -1 && p && wanted(p) && !(isEnginePart(p) && hasHen(car)) ? [p] : []; }) ?? [];
const starts = (car: SceneObject): boolean => offOf(car, (p) => isEnginePart(p) && !SPARE.includes(p)).length === 0;
/** Asked every frame by the driving loop: a whole car costs nothing */
export const isEngineApart = (car: SceneObject): boolean => car.parts !== undefined && !starts(car);
export const isWheelOff = (car: SceneObject): boolean => car.parts?.some(([n, bolts]) => {
  const part = partAt(n);
  return !!part && (isSuspensionPart(part) || (isWheel(part) && bolts === -1));
}) ?? false;

/** Why nobody drives off in it, or null */
export function whyNoDrive(car: SceneObject | null | undefined): string | null {
  if (!car?.parts) return null;
  const wheels = offOf(car, isWheel);
  if (wheels.length) return `Auto nie pojedzie. Brakuje: ${names(wheels)}`;
  const unfinished = SUSPENSION_PARTS.find((p) => stateOf(car, p));
  if (unfinished) return `Auto nie pojedzie. ${isOff(car, unfinished) ? 'Załóż' : 'Dokręć'} ${PART_INFO[unfinished].what}`;
  const engine = offOf(car, (p) => isEnginePart(p) && !SPARE.includes(p));
  if (engine.length) return `Auto nie odpali. Brakuje: ${names(engine)}`;
  return isOff(car, 'seatL') ? 'Nie ma na czym usiąść. Brakuje: fotel kierowcy' : null;
}
/** What is missing and what is loose, for the screen */
export function workLeft(car: SceneObject, engineToo = true): { off: string; loose: string } {
  const wanted = (p: CarPart): boolean => engineToo || !isEnginePart(p);
  const loose = car.parts?.flatMap(([n, bolts]) => { const p = partAt(n); return bolts >= 0 && p && wanted(p) ? [p] : []; }) ?? [];
  return { off: names(offOf(car, wanted)), loose: names(loose) };
}

/** The engine on its way: parts done up, of all it has, and null while nobody has touched it */
export function engineProgress(car: SceneObject): { done: number; all: number } | null {
  const all = partsOf(car);
  const open = all.filter((p) => stateOf(car, p)).length;
  return open ? { done: all.length - open, all: all.length } : null;
}
/** What to do next on an engine in pieces: a loose part first, then whatever can go on. `taking`: somebody is still taking it apart */
export function nextPart(car: SceneObject, taking: boolean): EnginePart | null {
  if (!car.parts || (taking && missingEngine(car).size < partsOf(car).length)) return null;
  const open = partsOf(car).filter((p) => stateOf(car, p));
  return open.find((p) => !isOff(car, p)) ?? open.find((p) => !whyNotFit(car, p)) ?? null;
}

/** The car with one part changed. The last bolt of a wreck's engine finishes that step of the rebuild */
export function withPart(car: SceneObject, part: CarPart, bolts: number, x = 0, z = 0): SceneObject {
  if (isWreck(car) && !canBeTakenApart(car)) return car;
  const n = numberOf(part);
  const parts = (car.parts ?? []).filter((e) => e[0] !== n);
  if (bolts < PART_INFO[part].bolts) parts.push([n, bolts, x, z]);
  parts.sort((a, b) => a[0] - b[0]);
  const next: SceneObject = { ...car, parts };
  if (parts.length) return next;
  delete next.parts;
  if (isEngineStage(car)) next.barn = { ...car.barn!, step: ENGINE_IN };
  return next;
}

const cm = (v: number): number => Math.round(v * 100) / 100;
/** A new engine in pieces, laid out on the floor on both sides of the car */
export function withEngineDelivered(car: SceneObject, width: number): SceneObject {
  const list = partsOf(car);
  // Electric: nothing to put together
  if (!list.length) return { ...car, barn: { ...car.barn!, step: ENGINE_IN } };
  const [sin, cos] = [Math.sin(car.rotationY), Math.cos(car.rotationY)];
  return {
    ...car,
    parts: list.map((p, i): PartState => {
      const side = (i % 2 ? 1 : -1) * (width / 2 + 0.75);
      const along = 2.1 - Math.floor(i / 2) * 0.72;
      return [numberOf(p), -1, cm(car.x + side * cos + along * sin), cm(car.z - side * sin + along * cos)];
    }).sort((a, b) => a[0] - b[0]),
  };
}
