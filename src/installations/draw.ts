import { useSyncExternalStore } from 'react';
import type { SceneObject } from '../types';
import { FITTINGS, isHole, type FittingPose } from './fitting';
import { clampHeight, MAX_POINTS, pathTo, RUN_TYPES, samePoint, worldPoints, type RunLayer, type RunPoint } from './run';

/** The route being drawn in the planner and what the panel is set to. Nothing here is saved or shared */
interface DrawState {
  drawing: boolean;
  /** Index in FITTINGS of what a click puts up, null = nothing. Never together with `drawing` */
  placing: number | null;
  placingHeight: number;
  /** Of a hole (m) */
  placingSize: { w: number; h: number };
  /** The route that is being made longer, null = a new one */
  extends: string | null;
  type: number;
  size: number;
  height: number;
  /** Straight angles only */
  square: boolean;
  /** Points in the world, heights above the floor */
  points: RunPoint[];
  hidden: Record<RunLayer, boolean>;
}

let state: DrawState = {
  drawing: false,
  placing: null,
  placingHeight: 0,
  placingSize: { w: 0, h: 0 },
  extends: null,
  type: 0,
  size: 2,
  height: RUN_TYPES[0].height,
  square: true,
  points: [],
  hidden: { vent: false, cable: false, air: false },
};
const listeners = new Set<() => void>();

function set(patch: Partial<DrawState>): void {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export const getDraw = (): DrawState => state;
export const useDraw = (): DrawState => useSyncExternalStore(subscribe, getDraw);
/** Clicks in the hall draw a route or put something up, instead of selecting */
export const useDrawing = (): boolean => useSyncExternalStore(subscribe, () => state.drawing || state.placing !== null);
export const useLayerHidden = (layer: RunLayer): boolean => useSyncExternalStore(subscribe, () => state.hidden[layer]);

export interface FinishedRun {
  extends: string | null;
  type: number;
  size: number;
  points: RunPoint[];
}

let onFinished: ((run: FinishedRun) => void) | null = null;

/** The planner takes finished routes over */
export function onRunFinished(cb: (run: FinishedRun) => void): () => void {
  onFinished = cb;
  return () => {
    if (onFinished === cb) onFinished = null;
  };
}

export function chooseType(type: number): void {
  const t = RUN_TYPES[type];
  // Drawing on with another kind keeps the height: the ends should meet
  set({ type, size: Math.min(state.size, t.sizes.length - 1), ...(state.points.length ? {} : { height: t.height }) });
}
export const chooseSize = (size: number): void => set({ size });
export const setDrawHeight = (height: number): void => set({ height: clampHeight(height) });
export const setSquare = (square: boolean): void => set({ square });
export const toggleLayer = (layer: RunLayer): void => set({ hidden: { ...state.hidden, [layer]: !state.hidden[layer] } });

export function startDrawing(): void {
  set({ drawing: true, placing: null, extends: null, points: [], hidden: { ...state.hidden, [RUN_TYPES[state.type].layer]: false } });
}

export function startPlacing(type: number, size?: { w: number; h: number }): void {
  const { height, layer, w, h } = FITTINGS[type];
  set({ drawing: false, extends: null, points: [], placing: type, placingHeight: height, placingSize: size ?? { w, h }, hidden: { ...state.hidden, [layer]: false } });
}
export const setPlacingHeight = (y: number): void => set({ placingHeight: clampHeight(y) });
export const setPlacingSize = (placingSize: { w: number; h: number }): void => set({ placingSize });

let onPlaced: ((type: number, pose: FittingPose) => void) | null = null;

/** The planner takes over what is put up */
export function onFittingPlaced(cb: (type: number, pose: FittingPose) => void): () => void {
  onPlaced = cb;
  return () => {
    if (onPlaced === cb) onPlaced = null;
  };
}

/** The next click puts up another one */
export function placeFitting(pose: FittingPose): void {
  if (state.placing !== null) onPlaced?.(state.placing, { ...pose, ...(isHole({ type: state.placing }) ? state.placingSize : {}) });
}

let onDrill: ((runId: string) => void) | null = null;

/** The planner makes holes where a route goes through walls */
export function onHolesWanted(cb: (runId: string) => void): () => void {
  onDrill = cb;
  return () => {
    if (onDrill === cb) onDrill = null;
  };
}
export const drillWalls = (runId: string): void => onDrill?.(runId);

/** Goes on from the last point of a route */
export function extendRun(obj: SceneObject): void {
  if (!obj.run) return;
  const points = worldPoints(obj);
  set({ drawing: true, placing: null, extends: obj.id, type: obj.run.type, size: obj.run.size, height: points[points.length - 1][1], points });
}

/** A click. On the last point again: the route is done */
export function addPoint(to: RunPoint): void {
  const last = state.points[state.points.length - 1];
  if (!last) return set({ points: [to] });
  if (samePoint(last, to)) return finishDrawing();
  const points = [...state.points, ...pathTo(last, to, state.square)];
  if (points.length <= MAX_POINTS) set({ points, height: to[1] });
}

export function undoPoint(): void {
  const points = state.points.slice(0, -1);
  set({ points, ...(points.length ? { height: points[points.length - 1][1] } : {}) });
}

export function cancelDrawing(): void {
  if (state.drawing || state.placing !== null) set({ drawing: false, placing: null, extends: null, points: [] });
}

export function finishDrawing(): void {
  const { drawing, extends: id, type, size, points } = state;
  if (!drawing) return;
  cancelDrawing();
  if (points.length >= 2) onFinished?.({ extends: id, type, size, points });
}
