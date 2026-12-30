import { useSyncExternalStore } from 'react';
import { areaAt } from '../discovery/areas';
import { stationGoal } from '../fuel/stations';
import { getGpsGoal, setGpsGoal, type GpsGoal } from '../gps/navigation';
import { isPoliceOn } from '../police/policeSettings';
import { getPoliceView } from '../police/policeStore';
import { isTrafficOn } from '../traffic/trafficSettings';
import { trafficCarsOf, wantTrafficCar, whereIsTrafficCar } from '../traffic/trafficSim';
import { CATALOG, type ObjectKind, type SceneObject } from '../types';
import { showCityNotice } from '../city/cityNotice';
import { isCarDamaged } from '../utils/carDamage';
import { fencePrice, fenceState, fenceWorth, isStolen, KINDS, modelsOf, nearestFence, orderedKind, roundPrice } from './theft';
import { modeKey } from '../mode/gameMode';

/**
 * Orders from the fence: one certain car of the traffic, where it was seen last, a deadline and a condition. The
 * traffic runs by a timetable (traffic/trafficSim.ts), so the car really is out there and nothing has to be sent.
 * Any other car of that model will do as well. Kept in this browser, like the wallet.
 */
export type Condition = 'clean' | 'fast' | 'quiet';
export const CONDITIONS: Record<Condition, { name: string; text: string; factor: number; minutes: number }> = {
  clean: { name: 'bez rysy', text: 'Ani jednego wgniecenia. Szpachlę Zenek pozna', factor: 1.15, minutes: 25 },
  fast: { name: '10 minut', text: 'Klient czeka: dziesięć minut od przyjęcia i ani chwili dłużej', factor: 1.3, minutes: 10 },
  quiet: { name: 'bez ogona', text: 'Najpierw zgub policję, potem przyjeżdżaj', factor: 1, minutes: 25 },
};
export interface Offer { kind: ObjectKind; key: number; color: number; condition: Condition; pay: number; area: string }
export interface Order extends Offer {
  /** Date.now() */
  until: number;
  /** The car that got a dent on the way: a repair does not bring it back */
  dented: string;
}
/** What the HUD shows of the active one */
export interface OrderView { order: Order | null; /** Where to look, or the way to the fence */ x: number; z: number; metres: number; have: boolean; left: number }

const KEY = modeKey('planer_hali_zlecenie_v1');
/** Well above the price of the same car without an order. The car of the hour pays double, but comes without a hint where it is */
const BASE = 1500;
const FACTOR = 1.5;
const OFFERS_MS = 5 * 60_000;
/** How far away a car may be (m): never in sight yet, and one in a hurry closer */
const NEAREST = 700;
const FAR: Record<Condition, number> = { clean: 4500, fast: 2200, quiet: 4500 };
/** The fence hears of the car this often; closer than this it is followed all the time */
const SEEN_EVERY_MS = 15_000;
const CLOSE = 400;
/** A new route costs a while: not for a few metres */
const GPS_STEP = 120;
/** Colours of the traffic (traffic/trafficModels.ts) */
const COLOR_NAMES = ['srebrny', 'biały', 'szary', 'grafitowy', 'czarny', 'bordowy', 'granatowy', 'zielony', 'beżowy', 'miedziany'];
export const colorName = (o: Pick<Offer, 'color'>): string => COLOR_NAMES[o.color] ?? '';

function read(): Order | null {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Order | null;
    return o && KINDS.includes(o.kind) && o.condition in CONDITIONS && [o.key, o.color, o.pay, o.until].every(Number.isFinite) ? o : null;
  } catch { return null; }
}
let order = read();
let view: OrderView = { order, x: 0, z: 0, metres: 0, have: false, left: 0 };
wantTrafficCar(order?.key ?? null);
const listeners = new Set<() => void>();
export const hasOrder = (): boolean => order !== null;
export const useOrder = (): OrderView => useSyncExternalStore(
  (fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
  () => view
);
function show(next: Partial<OrderView>): void {
  if ((Object.keys(next) as Array<keyof OrderView>).every((k) => next[k] === view[k])) return;
  view = { ...view, ...next };
  listeners.forEach((fn) => fn());
}
function setOrder(next: Order | null): void {
  order = next;
  wantTrafficCar(next?.key ?? null);
  try {
    if (next) localStorage.setItem(KEY, JSON.stringify(next));
    else localStorage.removeItem(KEY);
  } catch { /* for this session only */ }
  show(next ? { order: next } : { order: null, have: false });
}

// --- What is on offer ---------------------------------------------------------------------------

const shuffled = <T>(list: readonly T[]): T[] => list.map((v) => [Math.random(), v] as const).sort((a, b) => a[0] - b[0]).map(([, v]) => v);
const areaName = (x: number, z: number): string => areaAt(x, z)?.name ?? 'okolice Wrocławia';

/** A car of this kind that is about, not in sight, and near enough; the nearest one if they are all further away */
function findCar(kind: ObjectKind, x: number, z: number, far: number): { key: number; color: number; x: number; z: number } | null {
  const found = trafficCarsOf(modelsOf(kind)).flatMap((c) => {
    const at = whereIsTrafficCar(c.key);
    const d = at ? Math.hypot(at.x - x, at.z - z) : 0;
    return at && d > NEAREST ? [{ ...c, ...at, d }] : [];
  });
  const near = found.filter((c) => c.d < far);
  if (near.length) return near[Math.floor(Math.random() * near.length)];
  return found.sort((a, b) => a.d - b.d)[0] ?? null;
}

let offers: Offer[] = [];
let offeredAt = -Infinity;
/** Up to three, different every few minutes. None without traffic */
export function getOffers(x: number, z: number): Offer[] {
  if (!isTrafficOn()) return [];
  if (offers.length && Date.now() - offeredAt < OFFERS_MS) return offers;
  offers = [];
  // One cheap, one better, one dear
  const kinds = KINDS.filter((k) => k !== orderedKind()).sort((a, b) => fenceWorth(a) - fenceWorth(b));
  const third = Math.ceil(kinds.length / 3);
  const conditions = shuffled<Condition>(isPoliceOn() ? ['clean', 'fast', 'quiet'] : ['clean', 'fast', 'clean']);
  conditions.forEach((condition, i) => {
    for (const kind of shuffled(kinds.slice(i * third, (i + 1) * third))) {
      const car = findCar(kind, x, z, FAR[condition]);
      if (!car) continue;
      const pay = roundPrice((BASE + fenceWorth(kind) * FACTOR) * CONDITIONS[condition].factor);
      offers.push({ kind, key: car.key, color: car.color, condition, pay, area: areaName(car.x, car.z) });
      return;
    }
  });
  offeredAt = Date.now();
  return offers;
}

export function acceptOrder(offer: Offer): void {
  setOrder({ ...offer, until: Date.now() + CONDITIONS[offer.condition].minutes * 60_000, dented: '' });
  offers = [];
  leading = null;
  seenAt = -Infinity;
}
export const dropOrder = (): void => { setOrder(null); };

// --- Under way ----------------------------------------------------------------------------------

let seenAt = -Infinity;
/** The goal we set in GPS. Another one, or none, was the player's choice: then we leave it alone */
let leading: GpsGoal | null = null;

function lead(goal: GpsGoal): void {
  if (leading && getGpsGoal() !== leading) return;
  if (leading && leading.name === goal.name && Math.hypot(leading.x - goal.x, leading.z - goal.z) < GPS_STEP) return;
  if (setGpsGoal(goal)) leading = getGpsGoal();
}

/** A few times a second. `driving`: the car we are at the wheel of */
export function stepOrder(x: number, z: number, driving: SceneObject | null): void {
  if (!order) return;
  const left = Math.ceil((order.until - Date.now()) / 1000);
  if (left <= 0) {
    setOrder(null);
    showCityNotice('Po czasie. Zenek znalazł kogoś szybszego');
    return;
  }
  const have = driving !== null && isStolen(driving.id) && driving.kind === order.kind;
  if (have) {
    if (order.condition === 'clean' && order.dented !== driving.id && isCarDamaged(driving.id)) {
      setOrder({ ...order, dented: driving.id });
      showCityNotice('Jest wgniecenie. Za to auto Zenek da już tylko zwykłą cenę');
    }
    if (!view.have) leading = null;
    const goal = stationGoal(nearestFence(x, z));
    lead(goal);
    show({ have, left, x: goal.x, z: goal.z, metres: Math.round(Math.hypot(goal.x - x, goal.z - z) / 10) * 10 });
    return;
  }
  if (view.have) { leading = null; seenAt = -Infinity; }
  let at = whereIsTrafficCar(order.key);
  if (!at) {
    // Wrecked, or somebody else was faster
    const other = findCar(order.kind, x, z, FAR[order.condition]);
    if (!other) { show({ have, left }); return; }
    setOrder({ ...order, key: other.key, color: other.color, area: areaName(other.x, other.z) });
    showCityNotice(`Tamten przepadł. Drugi taki: ${order.area}`);
    seenAt = -Infinity;
    at = other;
  }
  const now = performance.now();
  if (now - seenAt > SEEN_EVERY_MS) {
    seenAt = now;
    const area = areaName(at.x, at.z);
    if (area !== order.area) setOrder({ ...order, area });
    // Radius 0: it drives on, so we are never there
    lead({ ...at, name: `Zlecenie: ${CATALOG[order.kind].shortName}`, radius: 0 });
    show({ x: at.x, z: at.z });
  } else if (Math.hypot(at.x - x, at.z - z) < CLOSE) show({ x: at.x, z: at.z });
  show({ have, left, metres: Math.round(Math.hypot(view.x - x, view.z - z) / 10) * 10 });
}

/** Where the car was seen last, for the maps; null = nobody looks for one, or we have it */
export const soughtCar = (): { x: number; z: number; name: string } | null =>
  order && !view.have && seenAt > -Infinity ? { x: view.x, z: view.z, name: CATALOG[order.kind].shortName } : null;

// --- Delivery -----------------------------------------------------------------------------------

export interface Quote { price: number; ordered: boolean; /** What is still wrong with it, when it is the car of the order */ missing: string }
/** What the fence gives for this stolen car right now */
export function quote(car: SceneObject): Quote {
  const usual = fencePrice(car);
  if (!order || order.kind !== car.kind || order.until < Date.now()) return { price: usual, ordered: false, missing: '' };
  if (order.condition === 'clean' && (order.dented === car.id || isCarDamaged(car.id))) return { price: usual, ordered: false, missing: 'miało być bez rysy' };
  if (order.condition === 'quiet' && getPoliceView().stars > 0) return { price: usual, ordered: false, missing: `zgub policję, a dostaniesz ${order.pay.toLocaleString('pl-PL')} zł` };
  return { price: Math.max(usual, roundPrice(order.pay * fenceState(car.id))), ordered: true, missing: '' };
}
/** The car is sold at this quote */
export function closeOrder(q: Quote): void { if (q.ordered) setOrder(null); }
