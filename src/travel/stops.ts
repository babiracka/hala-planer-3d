/**
 * Where fast travel goes: the important places and the real bus and tram stops (stops.json comes from
 * scripts/city/build-stops.mjs, © OpenStreetMap contributors). A new important place is one entry in `PLACES`.
 */
import { areaAt } from '../discovery/areas';
import { isFound } from '../discovery/progress';
import { isKept } from '../city/bounds';
import { POZNAN_PADDOCK } from '../utils/poznanTrack';
import data from './stops.json';

export const BUS = 1;
export const TRAM = 2;

export interface Post {
  x: number;
  z: number;
  shelter: boolean;
}

export interface Stop {
  /** Stays the same for good */
  id: string;
  name: string;
  /** BUS, TRAM or both; 0 = an important place */
  kind: number;
  posts: Post[];
  /** The area to discover first; null = open from the start */
  area: { id: string; name: string } | null;
  /** Cars go to the usual places in front of the hall */
  home?: boolean;
}

/** Its post stands exactly there, and cars arrive on the hard ground next to it */
const place = (id: string, name: string, x: number, z: number, more?: Partial<Stop>): Stop => ({
  id, name, kind: 0, posts: [{ x, z, shelter: false }], area: null, ...more,
});

/** Always open. Keep the post within 15 m of where a car can stand, off the racing line */
export const PLACES: readonly Stop[] = [
  place('hall', 'Hala', -14.5, 52, { home: true }),
  place('tor-krzywa', 'Tor Krzywa', 112, 296),
  place('tor-poznan', 'Tor Poznań', POZNAN_PADDOCK.xMin + 45, POZNAN_PADDOCK.zMin + 190),
];

export const STOPS: readonly Stop[] = [
  ...PLACES,
  ...(data as Array<[string, string, number, number[]]>).flatMap(([id, name, kind, flat]): Stop[] => {
    const posts: Post[] = [];
    for (let i = 0; i < flat.length; i += 3) {
      if (!isKept(flat[i], flat[i + 1])) posts.push({ x: flat[i], z: flat[i + 1], shelter: flat[i + 2] === 1 });
    }
    const area = posts.length ? areaAt(posts[0].x, posts[0].z) : null;
    return area ? [{ id, name, kind, posts, area }] : [];
  }),
];

export const isStopOpen = (s: Stop): boolean => !s.area || isFound(s.area.id);
export const stopIcon = (s: Stop): string => (s.kind === 0 ? '★' : s.kind & TRAM ? 'T' : 'A');
export const stopColor = (s: Stop): string => (s.kind === 0 ? '#e0a100' : s.kind & TRAM ? '#c8102e' : '#1d5fbf');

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
    if (Math.abs(s.posts[0].x - x) > 900 || Math.abs(s.posts[0].z - z) > 900) continue;
    const { d } = nearestPost(s, x, z);
    if (d < reach) { reach = d; best = s; }
  }
  return best;
}

const plain = (s: string): string => s.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[̀-ͯ]/g, '');
const texts = new Map<Stop, string>();
/** Every word typed begins or sits in the name or the district; accents do not matter */
export function matchesStop(s: Stop, query: string): boolean {
  let text = texts.get(s);
  if (!text) texts.set(s, (text = plain(`${s.name} ${s.area?.name ?? ''}`)));
  return plain(query).split(/\s+/).every((w) => text!.includes(w));
}

export const lockedCount = (): number => STOPS.reduce((n, s) => n + (isStopOpen(s) ? 0 : 1), 0);
