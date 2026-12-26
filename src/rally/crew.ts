import { useEffect, useSyncExternalStore } from 'react';
import { showCityNotice } from '../city/cityNotice';
import { useRace, type RaceRoom, type RaceStore } from '../race/RaceStore';
import type { RaceState } from '../race/types';
import { setRallyCar } from './wear';
import { flushEnvSettings, getEnvUiSnapshot, setEnvSettings, type EnvSettings } from '../utils/envState';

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

/** What a stage changes outside the race itself. The host's game brings the time of day and the weather, and afterwards what was there before */
export const StageEnv: React.FC<{ room: RaceRoom }> = ({ room }) => {
  const { state } = useRace(room.store);
  const on = room.isHost && state && state.phase !== 'finished' ? state : null;
  const leg = on?.route.legs?.[on.leg ?? 0];
  const hour = leg?.hour ?? on?.route.hour;
  const weather = leg?.weather;
  const touched = hour !== undefined;
  useEffect(() => {
    if (!touched) return;
    const before: EnvSettings = getEnvUiSnapshot().settings;
    // Closing the tab must not leave the stage's hour and weather in the saved settings
    const onPageHide = (): void => { setEnvSettings(before); flushEnvSettings(); };
    window.addEventListener('pagehide', onPageHide);
    return () => { window.removeEventListener('pagehide', onPageHide); setEnvSettings(before); };
  }, [touched]);
  useEffect(() => {
    if (hour !== undefined) setEnvSettings({ timeMode: 'manual', hour, ...(weather && { weather }) });
  }, [hour, weather]);

  // From the first signal to the end only the service repairs our car
  const mine = state?.route.legs && state.phase !== 'lobby' && state.phase !== 'finished'
    ? state.drivers.find((d) => d.peerId === room.localId && d.status !== 'dnf')?.carId ?? null : null;
  useEffect(() => {
    setRallyCar(mine);
    return () => setRallyCar(null);
  }, [mine]);
  return null;
};
