import { useSyncExternalStore } from 'react';
import type { RaceAction, RaceState } from './types';
import type { MapSources } from '../utils/mapMarkers';

interface Snapshot {
  state: RaceState | null;
  error: string | null;
}

// Race telemetry should only update the race overlays, never the planner or Scene.
export function createRaceStore() {
  let snapshot: Snapshot = { state: null, error: null };
  const listeners = new Set<() => void>();
  const update = (next: Snapshot) => {
    snapshot = next;
    listeners.forEach((notify) => notify());
  };
  return {
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    getSnapshot: () => snapshot,
    onRaceState(state: RaceState | null) {
      const error = state && state.id === snapshot.state?.id ? snapshot.error : null;
      update({ state, error });
    },
    onRaceError(error: string | null) {
      update({ ...snapshot, error });
    },
  };
}

export type RaceStore = ReturnType<typeof createRaceStore>;

export interface RaceRoom {
  store: RaceStore;
  isHost: boolean;
  /** Alone, outside a room (soloRace.ts) */
  solo?: boolean;
  localId: string;
  drivingCarId: string | null;
  getLiveCarPose: MapSources['getLiveCarPose'];
  send: (action: RaceAction) => void;
  chooseCar: () => void;
}

export function useRace(store: RaceStore) {
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}
