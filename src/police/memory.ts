import { useSyncExternalStore } from 'react';
import { showCityNotice } from '../city/cityNotice';
import { areaAt } from '../discovery/areas';
import { CATALOG, type ObjectKind, type SceneObject } from '../types';
import { DRIFT_VARIANT } from '../utils/bodyKit';
import { DAMAGE_PART_IDS, PartStatus, peekCarDamage, type DamagePartId } from '../utils/carDamage';
import { isTrafficOn, subscribeTraffic } from '../traffic/trafficSettings';
import { isPoliceOn, subscribePolice } from './policeSettings';
import { OFFENCES, type OffenceKind } from './fines';
import type { Fine } from './policeStore';
import { modeKey } from '../mode/gameMode';

/**
 * What the police remembers of a car that got away: the model, the colour and what stands out on it, never whose it
 * is. Another colour ends it at once. Kept on this device only. The looking itself is in police.ts.
 */

/** Playing time until it is forgotten (s) */
const LIFE = 20 * 60;
/** What a witness told them: 12 hours of the accelerated day, in which 24 h take 20 minutes (s) */
const REPORT_LIFE = 10 * 60;
/** They look hardest this near the place it got away (m), and hardly from the second one on */
const NEAR = 1500;
const FAR = 7000;
const FAR_SHARE = 0.5;
/** To make a car out right after the escape and near the place (s), and for each thing changed on it since */
const TIME = 4.5;
const PER_CHANGE = 1.5;
const MOST_CHANGES = 3;
/** Colours nearer than this are the same one to a policeman (OKLab) */
const SAME = 0.1;
const KEPT = 4;

/** Something that catches the eye on a car. Saved by name */
const MARKS: ReadonlyArray<readonly [id: string, text: string]> = [
  ['frontBumper', 'brak przedniego zderzaka'], ['rearBumper', 'brak tylnego zderzaka'], ['hood', 'brak maski'], ['trunk', 'brak klapy'],
  ['door', 'brak drzwi'], ['wing', 'skrzydło'], ['spoiler', 'duży spoiler'], ['fenders', 'poszerzone nadkola'],
  ['bumpers', 'zderzaki do driftu'], ['scoop', 'wlot na masce'], ['decal', 'naklejki'], ['neon', 'neon'],
];

export interface Look { kind: ObjectKind; color: string; marks: string[]; /** Only to notice that this very car got another colour */ carId: string }
export interface Wanted extends Look {
  x: number;
  z: number;
  place: string;
  /** Seconds left */
  left: number;
  /** What it got away with: still to be paid when it is found */
  fines: Array<[OffenceKind, Fine]>;
  /** Described by a witness: the patrols look out for it more often */
  reported?: boolean;
}

const colorOf = (car: SceneObject): string => car.color ?? CATALOG[car.kind].defaultColor;

function marksOf(car: SceneObject): string[] {
  const out = new Set<string>();
  const status = peekCarDamage(car.id)?.status;
  const gone = (id: DamagePartId): boolean => status?.[DAMAGE_PART_IDS.indexOf(id)] === PartStatus.Detached;
  for (const id of ['frontBumper', 'rearBumper', 'hood', 'trunk'] as const) if (gone(id)) out.add(id);
  if (gone('doorL') || gone('doorR')) out.add('door');
  const t = car.tuning;
  if (t) {
    if (t.wing) out.add('wing');
    if (t.spoiler === 3) out.add('spoiler');
    if (t.fenders) out.add('fenders');
    if (t.frontLip >= DRIFT_VARIANT || t.rearLip >= DRIFT_VARIANT) out.add('bumpers');
    if (t.hoodScoop) out.add('scoop');
    if (t.sideDecal || t.banner) out.add('decal');
    if (t.neon) out.add('neon');
  }
  return [...out];
}
export const lookOf = (car: SceneObject): Look => ({ kind: car.kind, color: colorOf(car), marks: marksOf(car), carId: car.id });

// --- colours ------------------------------------------------------------------------------------

/** OKLab: distances in it are about what the eye sees */
function lab(hex: string): [number, number, number] {
  const n = parseInt(hex.length === 4 ? hex.slice(1).replace(/./g, '$&$&') : hex.slice(1), 16) || 0;
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((v) => ((v / 255 + 0.055) / 1.055) ** 2.4);
  const l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0515 * b);
  const m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b);
  const s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b);
  return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s];
}
export function sameColor(a: string, b: string): boolean {
  const [p, q] = [lab(a), lab(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < SAME;
}
const HUES: ReadonlyArray<readonly [to: number, name: string]> = [
  [15, 'różowy'], [38, 'czerwony'], [70, 'pomarańczowy'], [115, 'żółty'], [175, 'zielony'], [230, 'turkusowy'], [285, 'niebieski'], [335, 'fioletowy'], [360, 'różowy'],
];
export function colorName(hex: string): string {
  const [l, a, b] = lab(hex);
  if (Math.hypot(a, b) < 0.035) return l > 0.9 ? 'biały' : l > 0.62 ? 'srebrny' : l > 0.32 ? 'szary' : 'czarny';
  const hue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  return hue > 38 && hue <= 90 && l < 0.55 ? 'brązowy' : HUES.find(([to]) => hue <= to)![1];
}

// --- the list -----------------------------------------------------------------------------------

const KEY = modeKey('planer_hali_poszukiwane_v1');
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
function read(): Wanted[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as Wanted[];
    return raw.filter((w) => w.kind in CATALOG && typeof w.color === 'string' && typeof w.carId === 'string' && typeof w.place === 'string'
      && num(w.x) && num(w.z) && num(w.left) && Array.isArray(w.marks) && Array.isArray(w.fines)
      && w.fines.every(([kind, f]) => (kind === 'speed' || kind in OFFENCES) && typeof f.text === 'string' && num(f.amount) && num(f.points))).slice(0, KEPT);
  } catch { return []; }
}
let list: readonly Wanted[] = read();
const listeners = new Set<() => void>();
const save = (): void => { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* for this session only */ } };
function set(next: readonly Wanted[]): void {
  list = next;
  save();
  listeners.forEach((fn) => fn());
}
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

const matches = (w: Wanted, car: SceneObject): boolean => w.kind === car.kind && sameColor(w.color, colorOf(car));
/** Do they look for a car like this one? */
export const wantedAs = (car: SceneObject | null | undefined): Wanted | null => (car && list.find((w) => matches(w, car))) || null;
/** The police needs the traffic: with either of them off nobody looks for anybody */
export function useWatched(): boolean {
  const police = useSyncExternalStore(subscribePolice, isPoliceOn);
  return useSyncExternalStore(subscribeTraffic, isTrafficOn) && police;
}
export function useWanted(car: SceneObject | null | undefined): Wanted | null {
  useSyncExternalStore(subscribe, () => list);
  return useWatched() ? wantedAs(car) : null;
}

/** It got away. The same look again only starts anew */
export function remember(look: Look, x: number, z: number, fines: Array<[OffenceKind, Fine]>): void {
  const rest = list.filter((w) => !(w.kind === look.kind && sameColor(w.color, look.color)));
  set([{ ...look, x: Math.round(x), z: Math.round(z), place: areaAt(x, z)?.name ?? '', left: LIFE, fines }, ...rest].slice(0, KEPT));
}
/** A witness described it. What they knew of the same look already still counts */
export function rememberReport(look: Look, x: number, z: number, fines: Array<[OffenceKind, Fine]>): void {
  const old = list.find((w) => w.kind === look.kind && sameColor(w.color, look.color));
  const rest = list.filter((w) => w !== old);
  const owed = [...new Map([...(old?.fines ?? []), ...fines])];
  set([{ ...look, x: Math.round(x), z: Math.round(z), place: areaAt(x, z)?.name ?? '', left: Math.max(old?.left ?? 0, REPORT_LIFE), fines: owed, reported: true }, ...rest].slice(0, KEPT));
}
/** After an arrest the matter is closed */
export const forgetAll = (): void => { if (list.length) set([]); };

/** Our car as it is now: with another colour nobody looks for it any more */
export function noteColor(car: SceneObject): void {
  const rest = list.filter((w) => w.carId !== car.id || w.kind !== car.kind || sameColor(w.color, colorOf(car)));
  if (rest.length === list.length) return;
  set(rest);
  if (!wantedAs(car)) showCityNotice('Nowy kolor. Policja już nie szuka tego auta');
}

/** One more second of the game */
export function ageMemory(car: SceneObject | null): void {
  if (!list.length) return;
  const known = wantedAs(car);
  const minutes = list.map((w) => Math.ceil(w.left / 60));
  list.forEach((w) => { w.left--; });
  if (list.every((w, i) => w.left > 0 && Math.ceil(w.left / 60) === minutes[i])) return;
  // A new list, or nobody would notice
  set(list.filter((w) => w.left > 0));
  if (known && !wantedAs(car)) showCityNotice('Policja zapomniała o twoim aucie');
}

/** How long a patrol has to look at the car here before it knows it (s) */
export function timeToKnow(w: Wanted, car: SceneObject, x: number, z: number): number {
  const far = Math.max(0, Math.min(1, (Math.hypot(x - w.x, z - w.z) - NEAR) / (FAR - NEAR)));
  const strength = (0.5 + (0.5 * w.left) / LIFE) * (1 - far * (1 - FAR_SHARE));
  const marks = marksOf(car);
  const changes = marks.filter((m) => !w.marks.includes(m)).length + w.marks.filter((m) => !marks.includes(m)).length;
  return (TIME + PER_CHANGE * Math.min(MOST_CHANGES, changes)) / strength;
}

/** "czerwony lakier, skrzydło" */
export const describe = (w: Wanted): string =>
  [`${colorName(w.color)} lakier`, ...MARKS.filter(([id]) => w.marks.includes(id)).slice(0, 2).map(([, text]) => text)].join(', ');
/** The worst of what it got away with */
export const reasonOf = (w: Wanted): string => w.fines.map(([, f]) => f).sort((a, b) => b.amount - a.amount)[0]?.text ?? 'Ucieczka przed policją';
