import type { ObjectKind, SceneObject } from '../types';
import { DAMAGE_PART_IDS, getCarDamage, PartStatus, repairCar, setCarDamageStatus } from '../utils/carDamage';
import { friendsWrecks } from './net';
import { PLACES, wreckSpot } from './places';
import { getBarns, isOpen, ownId } from './progress';
import { ENGINE_IN, findId } from './wreck';

/** Wrecks that still stand in their barns: nobody has found them, so they are not in the layout. One to a barn, ours first */
export interface Out { id: string; place: number; tag: string; step: number }

/** Drawn only this near (m) */
const NEAR = 450;
let out: readonly Out[] = [];
const listeners = new Set<() => void>();
export const getOut = (): readonly Out[] => out;
export function subscribeOut(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** Ours, wherever they are. One that was lost on the way to the hall is back in its barn, as far as it had been rebuilt */
export function ownOut(objects: readonly SceneObject[]): Out[] {
  const { found, tag } = getBarns();
  return PLACES.flatMap((_, place) => {
    const id = ownId(place);
    const step = found[place]?.step ?? 0;
    return isOpen(place) && !found[place]?.home && !objects.some((o) => o.id === id) ? [{ id, place, tag, step }] : [];
  });
}

export function updateOut(objects: readonly SceneObject[], x: number, z: number): void {
  const place = PLACES.findIndex((p) => Math.hypot(p.x - x, p.z - z) < NEAR);
  let here: Out | undefined;
  if (place >= 0) {
    const spot = wreckSpot(PLACES[place]);
    const taken = objects.some((o) => Math.hypot(o.x - spot.x, o.z - spot.z) < 6);
    const friends = (): Out[] => friendsWrecks().map((f) => ({ ...f, id: findId(f.place, f.tag) }));
    if (!taken) here = [...ownOut(objects), ...friends()].find((o) => o.place === place && !objects.some((c) => c.id === o.id));
  }
  const now = out[0];
  if (now?.id === here?.id && now?.step === here?.step) return;
  out = here ? [here] : [];
  listeners.forEach((fn) => fn());
}

const HOOD = DAMAGE_PART_IDS.indexOf('hood');
/** Cars we have taken the bonnet off here, to give it back with the engine */
const bare = new Set<string>();
/** No engine, no bonnet. That lives with the damage, which everybody works out from the layout alone */
export function takeOffHood(id: string, kind: ObjectKind, step: number): void {
  if (step >= ENGINE_IN) {
    if (bare.delete(id)) repairCar(id);
    return;
  }
  bare.add(id);
  const state = getCarDamage(id, kind);
  if (state.status[HOOD] === PartStatus.Detached) return;
  const status = state.status.slice();
  status[HOOD] = PartStatus.Detached;
  setCarDamageStatus(id, kind, status);
}
