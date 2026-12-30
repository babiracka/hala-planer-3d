import { isPoliceRacing } from '../police/police';
import { leagueResult } from '../league/league';
import { isInTandem } from '../tandem/tandemStore';
import { getKartTimer, KART_COURSES, subscribeKartTimer } from '../utils/kartTimer';
import { getPoznanTimer, subscribePoznanTimer } from '../utils/poznanTimer';
import { POZNAN_LAP_LENGTH } from '../utils/poznanTrack';
import { KRZYWA_LAP_LENGTH } from '../utils/raceTrack';
import { getTrackTimerSnapshot, subscribeTrackTimer } from '../utils/trackTimer';
import { LAP_RECORD, lapPrize } from './rewards';
import { earn } from './wallet';
import { modeKey } from '../mode/gameMode';

/** Timed laps pay by their length, and a beaten record pays extra. A race or a drift in a pair has a prize of its own */
function payLap(name: string, metres: number, record: boolean): void {
  if (isPoliceRacing() || isInTandem()) return;
  earn(lapPrize(metres) + (record ? LAP_RECORD : 0), record ? `Rekord okrążenia: ${name}` : `Okrążenie: ${name}`);
}

/** The clock of Tor Krzywa forgets its record with the page: without this one every visit could beat it again */
const KRZYWA_KEY = modeKey('planer_hali_krzywa_rekord_v1');
function beatsKrzywa(ms: number): boolean {
  let best = 0;
  try { best = Number(localStorage.getItem(KRZYWA_KEY)) || 0; } catch { /* private mode */ }
  if (best > 0 && ms >= best) return false;
  try { localStorage.setItem(KRZYWA_KEY, String(Math.round(ms))); } catch { return false; }
  return best > 0;
}

/** Calls `done` for every finished lap; `before` is the record from before it */
function watch(
  subscribe: (fn: () => void) => () => void, read: () => { lastLapMs: number | null; recordMs: number | null },
  done: (ms: number, before: number | null) => void,
): () => void {
  let { lastLapMs: last, recordMs: record } = read();
  return subscribe(() => {
    const now = read();
    const [oldLast, oldRecord] = [last, record];
    last = now.lastLapMs;
    record = now.recordMs;
    if (last !== null && last !== oldLast) done(last, oldRecord);
  });
}
const beats = (ms: number, before: number | null): boolean => before !== null && ms < before;

export function watchLaps(): () => void {
  const stops = [
    watch(subscribeTrackTimer, getTrackTimerSnapshot, (ms) => {
      leagueResult('lap:krzywa', ms);
      payLap('Tor Krzywa', KRZYWA_LAP_LENGTH, beatsKrzywa(ms));
    }),
    watch(subscribePoznanTimer, getPoznanTimer, (ms, before) => {
      leagueResult('lap:poznan', ms);
      payLap('Tor Poznań', POZNAN_LAP_LENGTH, beats(ms, before));
    }),
    watch(subscribeKartTimer, getKartTimer, (ms, before) => {
      const { track } = getKartTimer();
      if (!track) return;
      leagueResult(`kart:${track}`, ms);
      payLap(KART_COURSES[track].name, KART_COURSES[track].lap.length, beats(ms, before));
    }),
  ];
  return () => stops.forEach((stop) => stop());
}
