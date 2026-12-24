import { useEffect, useSyncExternalStore } from 'react';
import { showCityNotice } from '../city/cityNotice';
import { useRace, type RaceRoom, type RaceStore } from '../race/RaceStore';
import type { RaceState } from '../race/types';
import { getEnvUiSnapshot, setEnvSettings, type EnvSettings } from '../utils/envState';

const underWay = (s: RaceState | null): s is RaceState => !!s && (s.phase === 'countdown' || s.phase === 'running');

/** Driving with a friend reading the notes: no map for us, from the signal to the finish. Changes twice in a race */
export function useBlindDriver(store: RaceStore, peerId: string | null): boolean {
  return useSyncExternalStore(store.subscribe, () => {
    const { state } = store.getSnapshot();
    return underWay(state) && state.route.mode === 'pilot'
      && state.drivers.some((d) => d.peerId === peerId && (d.status === 'joined' || d.status === 'racing'));
  });
}
export const sayNoMap = (): void => showCityNotice('Mapę ma pilot. Zapytaj go o drogę');

/** The host's game brings the time of day of the stage, and afterwards what was there before */
export const StageEnv: React.FC<{ room: RaceRoom }> = ({ room }) => {
  const { state } = useRace(room.store);
  const hour = room.isHost && state && state.phase !== 'finished' ? state.route.hour : undefined;
  useEffect(() => {
    if (hour === undefined) return;
    const before: EnvSettings = getEnvUiSnapshot().settings;
    setEnvSettings({ timeMode: 'manual', hour });
    return () => setEnvSettings(before);
  }, [hour]);
  return null;
};
