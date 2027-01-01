/**
 * Where fast travel goes: the important places the real bus and tram stops and the railway stations
 * (stops.json comes from scripts/city/build-stops.mjs, stations.json from scripts/city/build-stations.mjs; © OpenStreetMap contributors). A new important place is one entry in `PLACES`.
 */
import { areaAt } from '../discovery/areas';
import { isFound } from '../discovery/progress';
import { isKept } from '../city/bounds';
import { KRZYWA_ORIGIN } from '../city/krzywaSite';
import { halinaToWorld } from '../utils/halina';
import { POZNAN_PADDOCK } from '../utils/poznanTrack';
import { mill } from '../city/landmarks/millPlan';
import { ALL_PROPERTIES, getActiveHomePropertyId, propertyFrontSpot } from '../haliniarstwo/properties';
import { isHaliniarstwoOn } from '../haliniarstwo/enabled';
import data from './stops.json';
import stations from './stations.json';

export const BUS = 1;
export const TRAM = 2;
export const TRAIN = 4;

export interface Post {
  x: number;
  z: number;
  shelter: boolean;
}

export interface Stop {
  /** Stays the same for good */
  id: string;
  name: string;
  /** BUS, TRAM or both, TRAIN = a railway station; 0 = an important place */
  kind: number;
  posts: Post[];
  /** The area to discover first; null = open from the start */
  area: { id: string; name: string } | null;
  /** Cars go to the usual places in front of the hall */
  home?: boolean;
  /** Private fast-travel stop belonging to a rented garage/hall (always open to its renter) */
  propertyId?: string;
}

/** Its post stands exactly there, and cars arrive on the hard ground next to it */
const place = (id: string, name: string, x: number, z: number, more?: Partial<Stop>): Stop => ({
  id, name, kind: 0, posts: [{ x, z, shelter: false }], area: null, ...more,
});

/** On the gravel, to the side of the gate: the opening scene leaves the player there on foot, with all the cars 8 km away */
const HALINA_POST = halinaToWorld(-5.6, 42.5);

/** Private fast-travel stops for every blaszak & hall site (always open to whoever rents it) */
export const PROPERTY_STOPS: readonly Stop[] = (isHaliniarstwoOn() ? ALL_PROPERTIES : [])
  .filter((p) => p.kind !== 'parking' && !p.isMainHall)
  .map((p) => {
    // Beside the gate; at Fabryczna #1 the paint container takes the usual side
    const ahead = p.id === 'blaszak-gaj-1' || p.id === 'hala-zerniki-1' ? 4 : 7; // a neighbour stands further out
    const front = propertyFrontSpot(p, ahead, p.width * (p.id === 'hala-fabryczna-1' ? 0.35 : -0.35));
    return place(
      `prop-stop-${p.id}`,
      `Twój garaż: ${p.name}`,
      Math.round(front.x * 10) / 10,
      Math.round(front.z * 10) / 10,
      { propertyId: p.id },
    );
  });

/** Always open. Keep the post within 15 m of where a car can stand, off the racing line */
export const PLACES: readonly Stop[] = [
  place('hall', 'Hala', -14.5, 52, { home: true }),
  place('halina', 'Halina, Karmelkowa', HALINA_POST.x, HALINA_POST.z),
  place('tor-krzywa', 'Tor Krzywa', KRZYWA_ORIGIN.x + 112, KRZYWA_ORIGIN.z + 296),
  place('tor-poznan', 'Tor Poznań', POZNAN_PADDOCK.xMin + 45, POZNAN_PADDOCK.zMin + 190),
  place('mlyn-sulkowice', 'Zlot KSW – Młyn Sułkowice', ...mill(112.6, 48.5)),
  ...PROPERTY_STOPS,
];

export const STOPS: readonly Stop[] = [
  ...PLACES,
  // Before the bus and tram stops: where icons would overlap on the map, the station is the one drawn
  ...(stations as Array<[string, string, number, number]>).flatMap(([id, name, x, z]): Stop[] => {
    const area = isKept(x, z) ? null : areaAt(x, z);
    return area ? [{ id, name, kind: TRAIN, posts: [{ x, z, shelter: false }], area }] : [];
  }),
  ...(data as Array<[string, string, number, number[]]>).flatMap(([id, name, kind, flat]): Stop[] => {
    const posts: Post[] = [];
    for (let i = 0; i < flat.length; i += 3) {
      if (!isKept(flat[i], flat[i + 1])) posts.push({ x: flat[i], z: flat[i + 1], shelter: flat[i + 2] === 1 });
    }
    const area = posts.length ? areaAt(posts[0].x, posts[0].z) : null;
    return area ? [{ id, name, kind, posts, area }] : [];
  }),
];

export const isStopOpen = (s: Stop): boolean => {
  if (s.propertyId) return getActiveHomePropertyId() === s.propertyId;
  return !s.area || isFound(s.area.id);
};
export const stopIcon = (s: Stop): string => (s.kind === 0 ? '★' : s.kind === TRAIN ? '🚆' : s.kind & TRAM ? 'T' : 'A');
export const stopColor = (s: Stop): string => (s.kind === 0 ? '#e0a100' : s.kind === TRAIN ? '#1b7a3d' : s.kind & TRAM ? '#c8102e' : '#1d5fbf');
/** What else one may type to find a station */
const STATION_WORDS = 'dworzec stacja kolejowa pociąg pkp';

export function nearestPost(s: Stop, x: number, z: number): { post: Post; d: number } {
  let post = s.posts[0];
  let d = Infinity;
  for (const p of s.posts) {
    const to = Math.hypot(p.x - x, p.z - z);
    if (to < d) { d = to; post = p; }
  }
  return { post, d };
}

/** The stop one stands at, or null */
export function stopAt(x: number, z: number, reach: number): Stop | null {
  let best: Stop | null = null;
  for (const s of STOPS) {
    if (s.propertyId && !isStopOpen(s)) continue;
    if (Math.abs(s.posts[0].x - x) > 900 || Math.abs(s.posts[0].z - z) > 900) continue;
    const { d } = nearestPost(s, x, z);
    if (d < reach) { reach = d; best = s; }
  }
  return best;
}

/** Lower case, without accents */
export const plain = (s: string): string => s.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[̀-ͯ]/g, '');
const texts = new Map<Stop, string>();
/** Every word typed begins or sits in the name or the district; accents do not matter */
export function matchesStop(s: Stop, query: string): boolean {
  let text = texts.get(s);
  if (!text) texts.set(s, (text = plain(`${s.name} ${s.area?.name ?? ''} ${s.kind === TRAIN ? STATION_WORDS : ''}`)));
  return plain(query).split(/\s+/).every((w) => text!.includes(w));
}

export const lockedCount = (): number => STOPS.reduce((n, s) => n + (s.propertyId || isStopOpen(s) ? 0 : 1), 0);
