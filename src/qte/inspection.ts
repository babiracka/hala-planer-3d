import { showCityNotice } from '../city/cityNotice';
import { lonLatToHall } from '../city/geo';
import { funds, pay, zl } from '../economy/wallet';
import { pumpAt, STATIONS, stationsAt, type Station } from '../fuel/stations';
import { hash } from '../police/posts';
import { isPoliceOn } from '../police/policeSettings';
import type { SceneObject } from '../types';
import { PAPERS, papersOf, setPapers } from '../utils/carDamage';
import { localPlayerPose } from '../utils/playerPresence';
import { playBeat, playHit } from './beatSound';
import { faultsOf } from './faults';
import { arrowAt, RhythmTrack, type Arrow, type Verdict } from './rhythm';

/**
 * Getting the papers of a car back. The inspector by the hall calls out what to do to the beat of the other games,
 * and wants a car without faults. Another one, at a different petrol station every hour, does not look at the car:
 * with him the same game is haggling, and his stamp makes the police look away once.
 */

const ORDERS = 16;
const PASS = 11;
const FEE = 98;
const BRIBE = 800;
const PER_FAULT = 150;
/** Taken off the bribe by every hit */
const HAGGLE = 0.03;
const HOUR = 3_600_000;
const REFUSAL_MS = 12_000;
/** The driving loop has stopped telling us about the car (ms) */
const SILENT_MS = 500;
const STILL = 0.4;

const HONEST = 'hala';
/** Petro Zenek has a business of his own (economy/theft.ts) */
const HIDEOUTS = STATIONS.filter((s) => /^\D*\d+$/.test(s.id) && s.brand.name !== 'Petro Zenek' && Math.hypot(s.x, s.z) < 25_000);
/** The same for everybody */
const hideout = (): Station => HIDEOUTS[Math.floor(hash(Math.floor(Date.now() / HOUR), 77) * HIDEOUTS.length)];

const CENTRE = lonLatToHall(17.03, 51.11);
const NORTH = lonLatToHall(17.03, 51.12);
const EAST = lonLatToHall(17.04, 51.11);
export function hideoutHint(): string {
  const s = hideout();
  const along = (to: [number, number]): number => (s.x - CENTRE[0]) * (to[0] - CENTRE[0]) + (s.z - CENTRE[1]) * (to[1] - CENTRE[1]);
  return `Szwagier stoi teraz na stacji ${s.brand.name}, ${along(NORTH) > 0 ? 'północny' : 'południowy'} ${along(EAST) > 0 ? 'wschód' : 'zachód'} Wrocławia. On się nie czepia`;
}

let car: { object: SceneObject; x: number; z: number; rotY: number; width: number; length: number; speed: number; at: number } | null = null;
/** Every frame at the wheel */
export function noteInspectedCar(object: SceneObject, x: number, z: number, rotY: number, { width, length }: { width: number; length: number }, speed: number): void {
  if (car) Object.assign(car, { object, x, z, rotY, width, length, speed, at: performance.now() });
  else car = { object, x, z, rotY, width, length, speed, at: performance.now() };
}

/** The car we drive; `at`: when the driving loop last said so */
export const drivenCar = () => car;

interface Game { object: SceneObject; crooked: boolean; price: number; done: number; hits: number }
let game: Game | null = null;
let track: RhythmTrack | null = null;
let lastBeat = -Infinity;
let feedback: { text: string; good: boolean; at: number } | null = null;
let refusal: { faults: string[]; hint: string; until: number } | null = null;
let greeted = 0;

type Who = 'honest' | 'crooked';
export interface InspectionView {
  offer: Who | null;
  game: { crooked: boolean; order: Arrow | null; hits: number; pass: number; price: string; discount: number } | null;
  refusal: { faults: string[]; hint: string } | null;
}
let view: InspectionView = { offer: null, game: null, refusal: null };
const listeners = new Set<() => void>();
export const getInspectionView = (): InspectionView => view;
export function subscribeInspection(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
/** The car stands still meanwhile */
export const isInInspection = (): boolean => game !== null;
export const getInspectionTrack = (): RhythmTrack | null => track;
export const getInspectionFeedback = () => feedback;

/** Only for those who need one: a car with its papers and no faults has no business here */
function offerHere(): Who | null {
  if (!car || game || !isPoliceOn() || car.speed > STILL) return null;
  const at = pumpAt(car.x, car.z);
  if (!at) return null;
  const who = at.id === HONEST ? 'honest' : at === hideout() ? 'crooked' : null;
  if (!who) return null;
  const papers = papersOf(car.object.id);
  if (papers === PAPERS.stamped) return null;
  return papers === PAPERS.taken || faultsOf(car.object).length ? who : null;
}

export function startInspection(): boolean {
  const who = offerHere();
  if (!who || !car) return false;
  const { object } = car;
  const faults = faultsOf(object);
  if (who === 'honest' && faults.length) {
    refusal = { faults, hint: hideoutHint(), until: performance.now() + REFUSAL_MS };
    return true;
  }
  const price = who === 'honest' ? FEE : BRIBE + PER_FAULT * faults.length;
  if (funds() < price) {
    showCityNotice(`Diagnosta chce ${zl(price)}, masz ${zl(funds())}`);
    return true;
  }
  refusal = null;
  game = { object, crooked: who === 'crooked', price, done: 0, hits: 0 };
  track = new RhythmTrack(Math.floor(Math.random() * 2 ** 31), 0, performance.now());
  lastBeat = -Infinity;
  feedback = null;
  return true;
}
export function stopInspection(): void {
  game = null;
  track = null;
}

const priceNow = (g: Game): number => (g.crooked ? Math.round((g.price * (1 - HAGGLE * g.hits)) / 10) * 10 : g.price);

function finish(g: Game): void {
  const { object, crooked, hits } = g;
  stopInspection();
  if (!crooked && hits < PASS) {
    showCityNotice(`Tylko ${hits} z ${ORDERS}. Jeszcze raz, od początku!`);
    return;
  }
  if (!pay(priceNow(g), crooked ? 'Diagnosta, bez paragonu' : 'Przegląd techniczny')) return;
  setPapers(object.id, object.kind, crooked ? PAPERS.stamped : PAPERS.ok);
  showCityNotice(crooked ? `Jest pieczątka za ${zl(priceNow(g))}. Nie widzieliśmy się` : 'Przegląd zaliczony! Dowód wraca');
}

function settle(verdict: Verdict): void {
  if (!game) return;
  const good = verdict !== 'miss';
  feedback = { text: verdict === 'perfect' ? 'IDEALNIE!' : good ? 'Dobrze' : 'Pudło', good, at: performance.now() };
  playHit(good);
  game.done++;
  if (good) game.hits++;
  if (game.done >= ORDERS) finish(game);
}
export function pressInspectionArrow(arrow: Arrow): void {
  const hit = track?.press(arrow, performance.now());
  if (hit) settle(hit.verdict);
}

/** The next arrow is what he calls out */
function nextOrder(now: number): Arrow | null {
  if (!track) return null;
  const from = Math.max(0, Math.floor(track.beatAt(now)));
  for (let beat = from; beat < from + 12; beat++) {
    const arrow = track.isSettled(beat) ? null : arrowAt(track.seed, track.who, beat);
    if (arrow !== null) return arrow;
  }
  return null;
}

/** Once per frame of the overlay */
export function stepInspection(): void {
  const now = performance.now();
  if (car && (now - car.at > SILENT_MS || localPlayerPose.mode !== 'drive')) car = null;
  if (game && car?.object.id !== game.object.id) stopInspection();
  if (refusal && (now > refusal.until || !car || !pumpAt(car.x, car.z))) refusal = null;
  if (track) {
    track.step(now, () => settle('miss'));
    const beat = Math.floor(track?.beatAt(now) ?? lastBeat);
    if (beat > lastBeat) { lastBeat = beat; playBeat(beat); }
  }
  const offer = refusal ? null : offerHere();
  if (car && greeted !== Math.floor(Date.now() / HOUR) && isPoliceOn() && papersOf(car.object.id) === PAPERS.taken && stationsAt(car.x, car.z).includes(hideout())) {
    greeted = Math.floor(Date.now() / HOUR);
    showCityNotice('Ktoś kiwa zza dystrybutora…');
  }
  const next: InspectionView = {
    offer,
    game: game && {
      crooked: game.crooked, order: nextOrder(now), hits: game.hits, pass: PASS, price: zl(priceNow(game)), discount: Math.round(HAGGLE * game.hits * 100),
    },
    refusal: refusal && { faults: refusal.faults, hint: refusal.hint },
  };
  if (JSON.stringify(next) === JSON.stringify(view)) return;
  view = next;
  listeners.forEach((fn) => fn());
}

if (import.meta.env.DEV) {
  (window as unknown as Record<string, unknown>).__inspection = { view: getInspectionView, hideout, hint: hideoutHint, state: () => ({ car, game, track }), start: startInspection };
}
