import { useSyncExternalStore } from 'react';
import { showCityNotice } from '../city/cityNotice';
import { COURIER_BONUS, courierPay } from '../economy/rewards';
import { earn, isEconomyOn, subscribeWallet, zl } from '../economy/wallet';
import { clearGpsGoal, getGpsGoal, setGpsGoal, type GpsGoal } from '../gps/navigation';
import { onArrest, reportDeal } from '../police/police';
import { isTrafficOn } from '../traffic/trafficSettings';
import { BUS, STOPS } from '../travel/stops';
import { registerMapPlace } from '../utils/mapLayers';
import { setGoods } from './key';

/**
 * Courier runs: mephedrone from a dealer in Nadodrze to a few customers around Wrocław, each with a time limit. The
 * dealer waits at another stop of the district after every run. Bus stops, because a car always gets to one. Only ours:
 * nobody else in the room sees it, and like the scooter riders it lasts for as long as the page is open.
 */
const HOME = 'wroclaw/nadodrze';
export interface Place { name: string; area: string; areaId: string; x: number; z: number }
const PLACES: readonly Place[] = STOPS.flatMap((s) => (s.kind & BUS && s.area?.id.startsWith('wroclaw/')
  ? [{ name: s.name, area: s.area.name, areaId: s.area.id, x: s.posts[0].x, z: s.posts[0].z }] : []));
const DEALERS = PLACES.filter((p) => p.areaId === HOME);
const CUSTOMERS = PLACES.filter((p) => p.areaId !== HOME);

const [FEWEST, MOST] = [3, 5];
/** From one customer to the next, in a straight line (m) */
const [NEAREST, FARTHEST] = [1200, 4500];
/** Streets are longer than the straight line; the pace is that of a brisk drive (m/s), and stopping takes a while (s) */
const [DETOUR, PACE, STOP_S] = [1.35, 14, 45];
/** How often somebody at the window calls the police */
const SNITCH = 0.25;
const GOAL_RADIUS = 12;

export interface Run {
  drops: readonly Place[];
  /** The one we are on the way to */
  at: number;
  /** performance.now() until which this customer pays in full, and how much */
  until: number;
  pay: number;
  allInTime: boolean;
}
export interface CourierView { dealer: Place; run: Run | null }

const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];
const between = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

let view: CourierView = { dealer: pick(DEALERS), run: null };
const listeners = new Set<() => void>();
export const getCourier = (): CourierView => view;
export const useCourier = (): CourierView => useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, getCourier);

/** The dealer is on the map while there is a run to take from him */
let unmark: (() => void) | null = null;
function mark(): void {
  unmark?.();
  unmark = isEconomyOn() && !view.run
    ? registerMapPlace({ id: 'kurs-nadodrze', name: 'Kurs z Nadodrza', x: view.dealer.x, z: view.dealer.z, icon: 'pin' }) : null;
}
export function registerCourier(): void {
  mark();
  subscribeWallet(() => { if (isEconomyOn() === (unmark === null)) mark(); });
}
function set(next: Partial<CourierView>): void {
  view = { ...view, ...next };
  setGoods(view.run !== null);
  mark();
  listeners.forEach((fn) => fn());
}

export const target = (): Place => (view.run ? view.run.drops[view.run.at] : view.dealer);
/** The next customer, or the dealer */
export const courierGoal = (): GpsGoal => {
  const { x, z, name } = target();
  return { x, z, name: `${view.run ? 'Klient' : 'Towar'}: ${name}`, radius: GOAL_RADIUS };
};
export const secondsLeft = (run: Run): number => Math.max(0, Math.ceil((run.until - performance.now()) / 1000));
/** Late is not lost: such a customer pays half */
export const payNow = (run: Run): number => (secondsLeft(run) > 0 ? run.pay : Math.round(run.pay / 20) * 10);

/** Each in another district, and near enough to the one before */
function drawDrops(from: Place): Place[] {
  const drops: Place[] = [];
  const count = FEWEST + Math.floor(Math.random() * (MOST - FEWEST + 1));
  for (let last = from; drops.length < count; last = drops[drops.length - 1]) {
    const left = CUSTOMERS.filter((p) => between(p, last) > NEAREST && !drops.some((d) => d.areaId === p.areaId));
    const near = left.filter((p) => between(p, last) < FARTHEST);
    drops.push(near.length ? pick(near) : left.reduce((a, b) => (between(b, last) < between(a, last) ? b : a)));
  }
  return drops;
}
function leg(from: Place, to: Place): Pick<Run, 'until' | 'pay'> {
  const metres = between(from, to);
  return { until: performance.now() + (STOP_S + (metres * DETOUR) / PACE) * 1000, pay: courierPay(metres) };
}

export function takeGoods(): void {
  if (view.run) return;
  const drops = drawDrops(view.dealer);
  set({ run: { drops, at: 0, allInTime: true, ...leg(view.dealer, drops[0]) } });
  setGpsGoal(courierGoal());
  showCityNotice(`Masz mefedron, porcji: ${drops.length}. Pierwszy klient: ${drops[0].name}`);
}

function finish(): void {
  if (getGpsGoal()?.name === courierGoal().name) clearGpsGoal();
  set({ run: null, dealer: pick(DEALERS.filter((d) => d !== view.dealer)) });
}
export function dropRun(): void {
  if (!view.run) return;
  finish();
  showCityNotice('Towar w studzience. Handlarz czeka już gdzie indziej');
}

export function handOver(): void {
  const { run } = view;
  if (!run) return;
  const here = run.drops[run.at];
  const inTime = secondsLeft(run) > 0;
  const allInTime = run.allInTime && inTime;
  earn(payNow(run), `Mefedron: ${here.name}${inTime ? '' : ', po czasie'}`);
  if (run.at + 1 < run.drops.length) {
    const next = run.drops[run.at + 1];
    set({ run: { ...run, at: run.at + 1, allInTime, ...leg(here, next) } });
    setGpsGoal(courierGoal());
    showCityNotice(`Następny klient: ${next.name}`);
  } else {
    if (allInTime) earn(COURIER_BONUS, 'Kurs z Nadodrza: wszyscy na czas');
    finish();
    showCityNotice(`Towar rozwieziony${allInTime ? `, premia ${zl(COURIER_BONUS)}` : ''}. Po następny: ${view.dealer.name}`);
  }
  if (isTrafficOn()) reportDeal(SNITCH);
}

onArrest(() => {
  if (!view.run) return;
  finish();
  showCityNotice('Policja zabrała mefedron. Kurs przepadł');
});

if (import.meta.env.DEV) (window as unknown as { __courier?: unknown }).__courier = { get: getCourier, take: takeGoods, give: handOver, drop: dropRun };
