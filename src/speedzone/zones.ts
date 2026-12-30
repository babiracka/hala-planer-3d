import { makeRecordBook } from '../utils/speedRecords';
import data from './zones.json';
import { modeKey } from '../mode/gameMode';

/** Average speed checks where they really are (scripts/city/build-speed-zones.mjs), one direction each */
export interface SpeedZone {
  id: number;
  name: string;
  road: string;
  limit: number;
  /** Average km/h for one, two and three stars */
  stars: readonly number[];
  /** Along the lane, from the first camera to the last, and metres from the start at each point */
  x: number[]; z: number[]; at: number[];
  length: number;
}

export const ZONES: readonly SpeedZone[] = (data as unknown as Array<[string, string, number, number[], number[]]>).map(([name, road, limit, stars, pts], id) => {
  const x = pts.filter((_, i) => i % 2 === 0);
  const z = pts.filter((_, i) => i % 2 === 1);
  const at = [0];
  for (let i = 1; i < x.length; i++) at.push(at[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]));
  return { id, name, road, limit, stars, x, z, at, length: at[at.length - 1] };
});

export const zoneRecords = makeRecordBook(modeKey('planer_hali_strefy_v1'), ZONES.length);

export const starsFor = (zone: SpeedZone, kmh: number | null): number => (kmh === null ? 0 : zone.stars.filter((s) => kmh >= s).length);
export const avgText = (kmh: number): string => kmh.toLocaleString('pl-PL', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const kmText = (metres: number): string => `${(metres / 1000).toLocaleString('pl-PL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;

/** Heading of the lane at its first or last camera */
export function headingAt(zone: SpeedZone, end: boolean): number {
  const i = end ? zone.x.length - 2 : 0;
  return Math.atan2(zone.x[i + 1] - zone.x[i], zone.z[i + 1] - zone.z[i]);
}
