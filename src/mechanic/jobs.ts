import { useMemo, useSyncExternalStore } from 'react';
import { PART_INFO, type CarPart } from '../assembly/partList';
import { isOff, withPart } from '../assembly/state';
import { getBench, setBench } from '../assembly/store';
import { showCityNotice } from '../city/cityNotice';
import { earn, isEconomyOn } from '../economy/wallet';
import { isHoodOpen, setHoodOpen } from '../engineBay/hood';
import { CATALOG, type ObjectKind, type SceneObject } from '../types';

interface Offer {
  client: string;
  kind: ObjectKind;
  symptom: string;
  fault: string;
  target: CarPart;
  removeFirst?: CarPart;
  pay: number;
}

export const OFFERS: readonly Offer[] = [
  { client: 'Ola', kind: 'mazda_mx5_nb', symptom: 'Po rozgrzaniu silnika spod maski leci para.', fault: 'Nieszczelna chłodnica', target: 'radiator', pay: 250 },
  { client: 'Bartek', kind: 'bmw_e46_coupe', symptom: 'Świeci kontrolka ładowania, światła przygasają.', fault: 'Uszkodzony alternator', target: 'alternator', removeFirst: 'belt', pay: 400 },
  { client: 'Marta', kind: 'bmw_e46_compact', symptom: 'Przy hamowaniu coś stuka z przodu po lewej.', fault: 'Zużyty lewy przedni wahacz', target: 'armFL', removeFirst: 'wheelFL', pay: 600 },
  { client: 'Paweł', kind: 'mazda_mx5_na_stock', symptom: 'Po przejechaniu przez próg prawy przód dalej buja.', fault: 'Zużyta prawa przednia kolumna zawieszenia', target: 'strutFR', removeFirst: 'wheelFR', pay: 650 },
];

export interface MechanicJob {
  offer: Offer;
  car: SceneObject;
  phase: 'arrival' | 'repair' | 'departure';
  blocked: string;
  /** Once the faulty part comes off, the part in hand is the supplied replacement. */
  supplied: boolean;
}

// Local only. Keep the customer's car out of saves, the planner and multiplayer.
let current: MechanicJob | null = null;
const listeners = new Set<() => void>();
function update(job: MechanicJob | null): void {
  current = job;
  listeners.forEach((fn) => fn());
}
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const getMechanicJob = (): MechanicJob | null => current;
export const useMechanicJob = (): MechanicJob | null => useSyncExternalStore(subscribe, getMechanicJob);
export const isCustomerCar = (id: string): boolean => current?.car.id === id;

export function mechanicParts(id: string): readonly CarPart[] | undefined {
  if (current?.car.id !== id) return;
  const { target, removeFirst } = current.offer;
  return removeFirst ? [target, removeFirst] : [target];
}

export function useMechanicObjects(objects: SceneObject[]): SceneObject[] {
  const job = useMechanicJob();
  const car = job?.phase === 'repair' ? job.car : null;
  return useMemo(() => car ? [...objects, car] : objects, [objects, car]);
}

export function acceptJob(offer: Offer): void {
  if (current) return;
  const { kind } = offer;
  const suffix = Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
  const car = { id: `mechanic-customer-${suffix}`, kind, label: CATALOG[kind].name, x: 3.45, z: 7.25, rotationY: Math.PI / 2 };
  update({ offer, car, phase: 'arrival', blocked: '', supplied: false });
}

export function setMechanicBlocked(blocked: string): void {
  if (current && current.blocked !== blocked) update({ ...current, blocked });
}
export function markArrived(): void {
  if (current?.phase === 'arrival') update({ ...current, phase: 'repair', blocked: '' });
}
export function markDeparted(): void {
  if (current?.phase === 'departure') update(null);
}

export function changeJobPart(id: string, part: CarPart, bolts: number, x: number, z: number): void {
  if (!current || current.car.id !== id || current.phase !== 'repair' || !mechanicParts(id)?.includes(part)) return;
  const replace = !current.supplied && part === current.offer.target && bolts === -1 && !isOff(current.car, part);
  const car = withPart(current.car, part, bolts, x, z);
  update({ ...current, car, supplied: current.supplied || replace });
  if (replace) showCityNotice(`Masz nową część od klienta: ${PART_INFO[part].name}`);
}

function releaseCar(id: string): void {
  setHoodOpen(id, false);
  const bench = getBench();
  const held = bench.held?.carId === id;
  const job = bench.job?.carId === id;
  const atCar = bench.carId === id;
  setBench({
    ...(held ? { held: null } : {}),
    ...(job ? { job: null } : {}),
    ...(bench.aim?.carId === id ? { aim: null } : {}),
    ...(atCar ? { carId: null, fitted: null } : {}),
    ...(atCar || held || job ? { taking: false, wrench: false } : {}),
  });
}

export function cancelJob(): void {
  if (!current) return;
  const id = current.car.id;
  releaseCar(id);
  update(null);
}

export const readyToReturn = (job: MechanicJob): boolean =>
  job.phase === 'repair' && job.supplied && !job.car.parts && !isHoodOpen(job.car.id);

export function finishJob(): void {
  if (!current || !readyToReturn(current)) return;
  const { offer, car } = current;
  // Leave the payable state before notifying the wallet or bench subscribers.
  update({ ...current, phase: 'departure', blocked: '' });
  releaseCar(car.id);
  if (isEconomyOn()) earn(offer.pay, `Naprawa: ${CATALOG[car.kind].shortName}`);
  else showCityNotice('Auto oddane. Wypłaty są wyłączone w trybie bez ekonomii.');
}
