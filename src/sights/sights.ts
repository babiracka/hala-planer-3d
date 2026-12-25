import { useSyncExternalStore } from 'react';
import type { LandmarkId } from '../city/landmarks/model';
import { ARENA, OLYMPIC, SEDESOWCE } from '../city/landmarks/plans';
import { REDZIN } from '../city/landmarks/redzinPlan';
import type { GpsGoal } from '../gps/navigation';

/** Sights to visit. A new one needs a model in city/landmarks. Progress is stored by `id` */
export interface Sight {
  id: LandmarkId;
  name: string;
  fact: string;
  /** Middle of what the camera shows, how far it reaches around and how high it is (m) */
  x: number;
  z: number;
  r: number;
  h: number;
  /** How far around the picture on the map reaches, a little over `r` when left out (m) */
  cut?: number;
}

export const SIGHTS: readonly Sight[] = [
  { id: 'townHall', name: 'Ratusz', x: -8738, z: 3076, r: 32, h: 66, fact: 'Budowano go ponad 250 lat. W podziemiach karmi Piwnica Świdnicka, jedna z najstarszych restauracji w Europie.' },
  { id: 'cathedral', name: 'Katedra na Ostrowie Tumskim', x: -9302, z: 2092, r: 50, h: 97, fact: 'Wieże mają po 98 metrów. Na taras widokowy jednej z nich wjeżdża winda.' },
  { id: 'university', name: 'Uniwersytet Wrocławski', x: -9230, z: 2978, r: 84, h: 50, fact: 'Barokowy gmach jezuitów. W środku jest Aula Leopoldyńska, a nad dachem Wieża Matematyczna.' },
  { id: 'elizabeth', name: 'Kościół św. Elżbiety', x: -8958, z: 3207, r: 42, h: 91, fact: 'Wieża ma ponad 90 metrów, a kiedyś była jeszcze wyższa. Jej dawny hełm runął w 1529 roku.' },
  { id: 'centennial', name: 'Hala Stulecia i Iglica', x: -8608, z: -62, r: 118, h: 96, fact: 'W 1913 roku miała największą żelbetową kopułę na świecie. Od 2006 roku jest na liście UNESCO.' },
  { id: 'grunwaldzki', name: 'Most Grunwaldzki', x: -8796.5, z: 1644, r: 70, h: 14, fact: 'Otwarty w 1910 roku jako Most Cesarski. Jezdnia wisi na stalowych taśmach, a nie na linach.' },
  { id: 'redzinski', name: 'Most Rędziński', x: REDZIN.x, z: REDZIN.z, r: 170, h: 122, cut: 400, fact: 'Cały most wisi na jednym pylonie. Ma on 122 metry i jest najwyższy w Polsce.' },
  { id: 'skyTower', name: 'Sky Tower', x: -7030, z: 3895, r: 105, h: 219, fact: 'Wieżowiec ma 212 metrów. Z punktu widokowego na 49. piętrze przy dobrej pogodzie widać góry.' },
  { id: 'station', name: 'Dworzec Główny', x: -7540, z: 2690, r: 95, h: 27, cut: 250, fact: 'Otwarty w 1857 roku. Z wieżyczkami i blankami wygląda bardziej na zamek niż na stację.' },
  { id: 'olympic', name: 'Stadion Olimpijski', x: OLYMPIC.x, z: OLYMPIC.z, r: 125, h: 67, fact: 'Igrzysk tu nie było, ale projekt stadionu zdobył brąz w olimpijskim konkursie sztuki w 1932 roku.' },
  { id: 'arena', name: 'Stadion Wrocław', x: ARENA.x, z: ARENA.z, r: 155, h: 41, fact: 'Otwarty w 2011 roku, przed Euro 2012. Elewacja z siatki świeci po zmroku.' },
  { id: 'sedesowce', name: 'Sedesowce', x: SEDESOWCE.x, z: SEDESOWCE.z, r: 118, h: 59, fact: 'Osiedle projektu Jadwigi Grabowskiej-Hawrylak. Przezwisko wzięło się od kształtu balkonów.' },
  { id: 'renoma', name: 'Renoma', x: -8070, z: 3067, r: 78, h: 31, fact: 'Dom towarowy Wertheim z 1930 roku. Z elewacji patrzą na ulicę ceramiczne głowy.' },
  { id: 'nfm', name: 'Narodowe Forum Muzyki', x: -8432, z: 3454, r: 56, h: 29, fact: 'Otwarte w 2015 roku. Elewacja ma przypominać drewno instrumentu.' },
];
/** Offered from this far outside of `r` */
const REACH = 50;
export const sightById = (id: string): Sight | undefined => SIGHTS.find((s) => s.id === id);
export const sightGoal = (s: Sight): GpsGoal => ({ x: s.x, z: s.z, name: isSeen(s.id) ? s.name : 'Zabytek do odkrycia', radius: s.r + REACH - 10 });

export function sightNear(x: number, z: number): Sight | null {
  let best: Sight | null = null;
  let near = Infinity;
  for (const s of SIGHTS) {
    const d = Math.hypot(s.x - x, s.z - z) - s.r;
    if (d < REACH && d < near) { near = d; best = s; }
  }
  return best;
}

const KEY = 'planer_hali_zabytki_v1';
function read(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string') : [];
  } catch { return []; }
}
// Ids this version doesn't know are kept, so that an older tab loses nothing
let seen = new Set(read());
const listeners = new Set<() => void>();

export const isSeen = (id: string): boolean => seen.has(id);
export const seenCount = (): number => SIGHTS.reduce((n, s) => n + (seen.has(s.id) ? 1 : 0), 0);
export function markSeen(id: string): void {
  // Another tab may have found some meanwhile
  seen = new Set([...seen, ...read(), id]);
  try { localStorage.setItem(KEY, JSON.stringify([...seen])); } catch { /* for this visit only */ }
  listeners.forEach((fn) => fn());
}
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const useSeenCount = (): number => useSyncExternalStore(subscribe, seenCount);
