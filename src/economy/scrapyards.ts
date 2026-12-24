import type { SolidBox } from '../fuel/stations';
import mapped from './scrapyards.json';

/**
 * Scrapyards that buy catalytic converters: where they are and what is solid there. Real places from OpenStreetMap
 * (scripts/city/build-scrap.mjs), made-up names. A leaf module.
 * Local axes: the front is at +Z.
 */
export interface Scrapyard { id: string; name: string; x: number; z: number; rotY: number }
const OWNERS = ['U Mietka', 'Złom-Pol', 'Rdza i Synowie', 'U Szwagra', 'Kolorowe Metale', 'Żelazny Interes', 'Bez Pytań'];
export const SCRAPYARDS: readonly Scrapyard[] = (mapped as Array<[string, number, number, number]>).map(([id, x, z, rotY]) => (
  // By the number in OpenStreetMap: a yard keeps its name when others are added
  { id, x, z, rotY, name: `Skup złomu ${OWNERS[Number(id.slice(4)) % OWNERS.length]}` }));

/** What stands there: x, z, width, length. Container, hut with the scales, heap, sign */
export const SOLIDS = {
  container: [-2.9, -1, 2.4, 5.4], hut: [2.9, -2.1, 2.6, 2.6], heap: [0, -2.2, 2, 2], sign: [4.2, 2.6, 1.9, 0.3],
} as const;
const REACH = 8;
const SELL_REACH = 9;

const near = (x: number, z: number, r: number): Scrapyard | null => SCRAPYARDS.find((s) => Math.abs(s.x - x) < r && Math.abs(s.z - z) < r) ?? null;

const boxes = new Map<Scrapyard, SolidBox[]>();
const NONE: readonly SolidBox[] = [];
/** Solid things of the yard a car at a point may touch */
export function scrapSolids(x: number, z: number): readonly SolidBox[] {
  const s = near(x, z, REACH + 8);
  if (!s) return NONE;
  let list = boxes.get(s);
  if (!list) {
    const [c, n] = [Math.cos(s.rotY), Math.sin(s.rotY)];
    list = Object.values(SOLIDS).map(([lx, lz, width, length]) => ({ x: s.x + lx * c + lz * n, z: s.z - lx * n + lz * c, rotY: s.rotY, width, length }));
    boxes.set(s, list);
  }
  return list;
}

/** The yard somebody stands at, on foot or in a car */
export const scrapyardAt = (x: number, z: number): Scrapyard | null => {
  const s = near(x, z, SELL_REACH);
  return s && Math.hypot(s.x - x, s.z - z) < SELL_REACH ? s : null;
};
export const nearestScrapyard = (x: number, z: number): Scrapyard =>
  SCRAPYARDS.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a));
/** Where GPS leads: in front of it */
export const scrapyardGoal = (s: Scrapyard): { x: number; z: number; name: string; radius: number } =>
  ({ x: s.x + Math.sin(s.rotY) * 4, z: s.z + Math.cos(s.rotY) * 4, name: s.name, radius: 8 });
