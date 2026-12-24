import { registerMapPlace } from '../utils/mapLayers';
import { localPlayerPose } from '../utils/playerPresence';

/**
 * Bars where Wrocław has them, each with pool tables and dartboards in reality too (OpenStreetMap, the venues' own
 * pages and wroclaw.pl, December 2026); names made up. Each point lies on an outer wall of that building in the city
 * tiles, local +Z looks away from it. The three metres in front were clear of streets, trees and other houses.
 */
export interface Bar { id: string; name: string; address: string; x: number; z: number; rotY: number }
export const BARS: readonly Bar[] = [
  { id: 'grunwaldzki', name: 'Krzywy Kij', address: 'pl. Grunwaldzki 12', x: -8982.97, z: 1365.6, rotY: 0.477 },
  { id: 'szewska', name: 'Ósma Bila', address: 'Szewska 5', x: -8582.47, z: 2945.5, rotY: -0.252 },
  { id: 'komandorska', name: 'Tępa Lotka', address: 'Komandorska 147', x: -6876.47, z: 3450.73, rotY: 2.75 },
  { id: 'sky-tower', name: 'Podwójna Dwudziestka', address: 'Sky Tower, Powstańców Śląskich 95', x: -7055.03, z: 3792.8, rotY: -2.141 },
];

const REACH = 4;
const inFront = (b: Bar, d: number) => ({ x: b.x + Math.sin(b.rotY) * d, z: b.z + Math.cos(b.rotY) * d });

/** The bar whose door one stands at, on foot */
export function barAt(x: number, z: number): Bar | null {
  if (localPlayerPose.mode !== 'walk') return null;
  return BARS.find((b) => {
    const door = inFront(b, 1.5);
    return Math.hypot(door.x - x, door.z - z) < REACH;
  }) ?? null;
}

export const nearestBar = (x: number, z: number): Bar =>
  BARS.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a));
export const barGoal = (b: Bar) => ({ ...inFront(b, 3), name: `Bar ${b.name}`, radius: 12 });

export function registerBars(): void {
  for (const b of BARS) {
    const { x, z, name } = barGoal(b);
    registerMapPlace({ id: `bar-${b.id}`, name, x, z, icon: 'bar' });
  }
}
