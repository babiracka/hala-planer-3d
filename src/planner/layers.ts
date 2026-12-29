import { useSyncExternalStore } from 'react';
import { CATALOG, type SceneObject } from '../types';
import { fittingType, isHole } from '../installations/fitting';
import { runType } from '../installations/run';
import { CATALOG_GROUPS } from './catalog';

/** Parts of the plan that can be hidden in the planner. In the game everything is there */
export const LAYERS = [
  ['car', 'Auta'], ['workshop', 'Warsztat'], ['furniture', 'Meble i dekoracje'],
  ['vent', 'Wentylacja'], ['cable', 'Prąd i sieć'], ['air', 'Powietrze'],
] as const;
export type Layer = (typeof LAYERS)[number][0];

const WORKSHOP = CATALOG_GROUPS.find((g) => g.icon === 'workshop')!.kinds;

/** null: always there, e.g. a hole in a wall */
export function layerOf(obj: SceneObject): Layer | null {
  if (obj.run) return runType(obj.run).layer;
  if (obj.fitting) return isHole(obj.fitting) ? null : fittingType(obj.fitting).layer;
  if (obj.kind === 'rent' || obj.kind === 'installation') return null;
  if (CATALOG[obj.kind].category === 'car') return 'car';
  return CATALOG[obj.kind].category === 'lift' || WORKSHOP.includes(obj.kind) ? 'workshop' : 'furniture';
}

const KEY = 'planer_hali_layers';
let hidden: ReadonlySet<Layer> = load();
const listeners = new Set<() => void>();

function load(): ReadonlySet<Layer> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return new Set(Array.isArray(raw) ? LAYERS.map(([id]) => id).filter((id) => raw.includes(id)) : []);
  } catch {
    return new Set();
  }
}

export function setLayerShown(layer: Layer, shown: boolean): void {
  if (hidden.has(layer) !== shown) return;
  const next = new Set(hidden);
  if (shown) next.delete(layer);
  else next.add(layer);
  hidden = next;
  try {
    localStorage.setItem(KEY, JSON.stringify([...next]));
  } catch { /* until the page is closed */ }
  listeners.forEach((l) => l());
}

export const useHiddenLayers = (): ReadonlySet<Layer> =>
  useSyncExternalStore((l) => {
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, () => hidden);

export const isHidden = (obj: SceneObject): boolean => {
  const layer = layerOf(obj);
  return layer !== null && hidden.has(layer);
};

/** What was just selected or placed must be seen */
export function revealLayerOf(obj: SceneObject): void {
  const layer = layerOf(obj);
  if (layer) setLayerShown(layer, true);
}
