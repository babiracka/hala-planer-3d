import { useSyncExternalStore } from 'react';
import type { LucideIcon } from 'lucide-react';
import { useIsMobile } from '../utils/mobileControls';

/** A place in the world. Without `y`: a bit over the ground there (m) */
export interface Place { x: number; z: number; y?: number }
/** A function is asked again several times a second, with `live` every frame */
export type Anchor = Place | (() => Place | null);

export interface Act {
  id: string;
  /** Actions of one object share it, and stand side by side in the order they turned up */
  group: string;
  at: Anchor;
  live?: boolean;
  /** Place among the actions of its object, 0 when left out */
  order?: number;
  icon: LucideIcon;
  label: string;
  /** Name of the object, over its icons */
  title?: string;
  run?: () => void;
  /** Instead of `run`: held down and let go */
  hold?: (down: boolean) => void;
  disabled?: boolean;
  /** 0..1, a ring around the icon */
  progress?: number;
  /** For a computer, where the icons are not in use yet */
  keyLabel?: string;
}

/** One object on the screen. The projector writes to it every frame, React only when the actions change */
export interface Group {
  key: string;
  acts: Act[];
  el: HTMLElement | null;
  place: Place | null;
  askedAt: number;
  /** Height of the ground, and where it was measured */
  ground: number; gx: number; gz: number;
  blocked: boolean; lookedAt: number;
  /** On the screen (px), where it was written last, and how good a target it is */
  x: number; y: number; wx: number; wy: number; scale: number; alpha: number; score: number;
  shown: boolean; visible: boolean; best: boolean;
}

const acts = new Map<string, Act>();
const byKey = new Map<string, Group>();
let groups: readonly Group[] = [];
const listeners = new Set<() => void>();
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

function rebuild(): void {
  const next: Group[] = [];
  byKey.forEach((g) => { g.acts = []; });
  acts.forEach((a) => {
    let g = byKey.get(a.group);
    if (!g) {
      g = {
        key: a.group, acts: [], el: null, place: null, askedAt: -Infinity, ground: 0, gx: NaN, gz: NaN, blocked: false, lookedAt: -Infinity,
        x: 0, y: 0, wx: NaN, wy: NaN, scale: 1, alpha: 1, score: 0, shown: false, visible: false, best: false,
      };
      byKey.set(a.group, g);
    }
    if (!g.acts.length) next.push(g);
    g.acts.push(a);
  });
  byKey.forEach((g, key) => { if (g.acts.length) g.acts.sort((a, b) => (a.order ?? 0) - (b.order ?? 0)); else byKey.delete(key); });
  groups = next;
  listeners.forEach((fn) => fn());
}

export function putAct(a: Act): void { acts.set(a.id, a); rebuild(); }
export function dropAct(id: string): void { if (acts.delete(id)) rebuild(); }
export const getGroups = (): readonly Group[] => groups;
export const hasGroup = (key: string): boolean => byKey.has(key);
export const useGroups = (): readonly Group[] => useSyncExternalStore(subscribe, getGroups);

let layerOn = false;
/** The layer is there to draw them (the 3D view from the player's eyes) */
export function setLayerOn(on: boolean): void {
  if (layerOn === on) return;
  layerOn = on;
  listeners.forEach((fn) => fn());
}

/** The one place that decides who gets icons in the world. For a computer as well: `return true` */
const useIconsWanted = (): boolean => useIsMobile();
/** Icons in the world instead of cards on the screen */
export function useWorldIcons(): boolean {
  const on = useSyncExternalStore(subscribe, () => layerOn);
  return useIconsWanted() && on;
}
