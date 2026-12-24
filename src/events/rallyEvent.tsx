import { showCityNotice } from '../city/cityNotice';
import type { MountainRoad } from '../city/mountainRoad';
import { isEconomyOn } from '../economy/wallet';
import { driveToStart, loadStageRoad } from '../rally/stageRoad';
import { STAGES, stageRoute } from '../rally/stages';
import type { RaceDriver, RaceState } from '../race/types';
import { getTeleport, teleportBlock } from '../travel/teleport';
import { ENV, getEnvUiSnapshot } from '../utils/envState';
import { WEATHER_PRESETS } from '../utils/weather';
import type { EventState, GameEvent } from './types';
import { getEventWorld, isInRoom, isRaceOn, mySlot, nameOf } from './world';

/**
 * A single stage. The event only opens an ordinary rally for the referee (src/race), brings those who signed up to its
 * start and says go when all of them stand there; the race and its prizes are as always. The route carries no hour and no
 * weather, so nothing changes for those who have stayed in the city.
 */

/** Room in the queue behind the start line (rally/stageRoad.ts) */
const QUEUE = 12;
/** To load the mountains and stop behind the line */
const GATHER_S = 150;
/** After that everybody's game has withdrawn whoever is not ready */
const GRACE_S = 12;
const UNREADY_MS = 5000;
const stageName = (p: number): string => { const s = STAGES[p >> 1]; return p & 1 ? s.back : s.name; };

const room = () => getEventWorld().raceRoom;
const race = (): RaceState | null => room()?.store.getSnapshot().state ?? null;
const own = (s: EventState): RaceState | null => { const r = race(); return r && s.race === r.id ? r : null; };
const me = (r: RaceState): RaceDriver | undefined => r.drivers.find((d) => d.peerId === room()?.localId);

// --- the leader ---
let road: MountainRoad | null = null;
let opened = { event: 0, at: 0 };
let startedAt = 0;
const load = (): void => { if (!road) loadStageRoad().then((r) => { road = r; }).catch(() => {}); };

// --- everybody ---
let mine = { race: '', joined: 0, moved: false };
let readyAt = 0;

function goThere(s: EventState, r: RaceState): void {
  const { drivingCarId, getLiveCarPose } = getEventWorld();
  if (mine.race !== r.id) mine = { race: r.id, joined: 0, moved: false };
  if (mine.moved) return;
  const now = performance.now();
  if (!drivingCarId) {
    if (!mine.joined) { mine.joined = -1; showCityNotice('Rajd rusza! Wsiądź za kierownicę'); }
    return;
  }
  if (!me(r)) {
    // Once: whoever then withdraws in the rally's own panel means it
    if (mine.joined <= 0) { mine.joined = now; room()?.send({ type: 'join', id: r.id }); }
    return;
  }
  const car = getLiveCarPose(drivingCarId);
  if (!car || getTeleport()) return;
  const why = teleportBlock(drivingCarId, false);
  if (why) { showCityNotice(why); return; }
  mine.moved = true;
  driveToStart(r.route, car, Math.max(0, s.in.indexOf(mySlot())));
}

/** Whoever did not make it to the line in time would keep all the others waiting. Everybody's own game sees to it */
function withdrawLate(r: RaceState): void {
  const d = me(r);
  const now = performance.now();
  // A lost packet or a slow frame is not a car that is not there
  if (!d || d.ready) { readyAt = now; return; }
  if (now - readyAt < UNREADY_MS) return;
  room()?.send({ type: 'leave', id: r.id });
  showCityNotice('Rajd rusza bez Ciebie: auto nie stało przed linią');
}

export const rallyEvent: GameEvent = {
  name: 'Rajd',
  text: () => 'Jeden odcinek w Górach Sowich na czas. Na start przenosimy razem z autem.',
  detail: (p) => {
    const h = Math.floor(ENV.hour);
    return `${stageName(p)}. Teraz jest ${h}:${String(Math.floor((ENV.hour - h) * 60)).padStart(2, '0')}, ${WEATHER_PRESETS[getEnvUiSnapshot().weather].label.toLowerCase()}`;
  },
  prize: () => (isEconomyOn() ? 'jak w zwykłym rajdzie' : 'czas w tabeli'),
  min: 1,
  max: QUEUE,
  solo: true,
  late: false,
  offerS: 120,
  variants: STAGES.length * 2,
  draw: () => {
    if (isRaceOn() || !room()) return null;
    load();
    return Math.floor(Math.random() * STAGES.length * 2);
  },
  start: (_, now) => { load(); startedAt = now; return { d: [0], until: now + GATHER_S * 1000 }; },
  run: (s, now) => {
    const r = race();
    const send = room()?.send;
    if (!send) return { end: 'cancel' };
    if (!s.race) {
      if (opened.event !== s.id) {
        if (!road) return now - startedAt > 30_000 ? { end: 'cancel' } : null;
        // The results of the last one are still up; one just being driven goes first
        if (r?.phase === 'finished') { send({ type: 'cancel', id: r.id }); return null; }
        if (r) return { end: 'cancel' };
        opened = { event: s.id, at: now };
        send({ type: 'create', route: stageRoute(road, STAGES[s.p >> 1], (s.p & 1) === 1) });
        return null;
      }
      return r?.phase === 'lobby' ? { race: r.id, until: now + GATHER_S * 1000 } : now - opened.at > 10_000 ? { end: 'cancel' } : null;
    }
    // Taken over from a leader who has left
    if (opened.event !== s.id) opened = { event: s.id, at: now };
    // Closed by hand, or driven to the end: the rally's own board has the results
    if (!r || r.id !== s.race) return { end: 'done' };
    if (r.phase !== 'lobby') return r.phase === 'finished' ? { end: 'done' } : { d: [1], until: Infinity };
    const ready = r.drivers.length > 0 && r.drivers.every((d) => d.ready);
    const late = now >= opened.at + GATHER_S * 1000;
    if (ready && (r.drivers.length >= s.in.length || late)) { send({ type: 'start', id: r.id }); return { until: now + 20_000 }; }
    if (now < opened.at + (GATHER_S + GRACE_S) * 1000) return { until: opened.at + (GATHER_S + GRACE_S) * 1000 };
    // Somebody is still there but never ready: the lobby stays, to be started or closed by hand
    if (r.drivers.length) return { end: 'done' };
    send({ type: 'cancel', id: r.id });
    return { end: 'few' };
  },
  abort: (s) => { const r = own(s); if (r?.phase === 'lobby') room()?.send({ type: 'cancel', id: r.id }); },
  play: (s, taking, left) => {
    const r = own(s);
    if (r?.phase !== 'lobby') return;
    if (left >= 0 && left <= GRACE_S) { withdrawLate(r); return; }
    readyAt = performance.now();
    if (taking) goThere(s, r);
  },
  status: (s, left) => {
    const r = own(s);
    if (s.d[0] === 1) return null;
    const ready = r?.drivers.filter((d) => d.ready).length ?? 0;
    const unready = r?.drivers.filter((d) => !d.ready).map((d) => (isInRoom() ? d.nickname : nameOf(0))) ?? [];
    return <><h3>{stageName(s.p)}</h3><p>Zatrzymaj auto przed linią startu. Gotowi: {ready} z {Math.max(ready, s.in.length)}</p>
      {unready.length > 0 && left < 60 && <p>Czekamy jeszcze na: {unready.join(', ')}</p>}</>;
  },
};
