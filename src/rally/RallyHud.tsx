import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Undo2, Volume2, VolumeX } from 'lucide-react';
import { showCityNotice } from '../city/cityNotice';
import { driverStart, isRally, RECOVERY_MS, totalMs } from '../race/engine';
import { useRace, type RaceRoom } from '../race/RaceStore';
import type { RaceDriver, RaceState } from '../race/types';
import { teleportBlock } from '../travel/teleport';
import { formatLapTime } from '../utils/trackTimer';
import { isUiModalOpen } from '../utils/uiModal';
import { NoteIcon } from './NoteIcon';
import { callFrom, LINKED, roundGap, type Note } from './notes';
import { stageChallenge } from '../league/challenges';
import { leagueResult } from '../league/league';
import { trailOf } from '../offroad/trails';
import { getRecord, saveRecord, type StageRecord } from './records';
import { placeOnStage, recover, stageRoadOf } from './stageRoad';
import { Service } from './Service';
import { getVoiceState, hush, say, subscribeVoice, toggleVoice } from './voice';
import './rally.css';

const TICK_MS = 100;
/** A call begins this long before its bend (s), within these limits (m) */
const LEAD_S = 5.5;
const LEAD = [70, 230] as const;
const SHOWN = 4;
/** A friend reading them needs to look further ahead */
const SHOWN_PILOT = 5;
const SPLIT_SHOWN_MS = 6000;
/** Off the axis (m) or standing (m/s) for this long: offer the way back to the road */
const OFF_ROAD = 7;
const STILL = 1.5;
const LOST_MS = 2500;

interface Props { room: RaceRoom; seatedCarId: string | null }

/** Everything on screen during a stage besides the standings: pace notes, split times, the way back to the road */
export const RallyHud: React.FC<Props> = ({ room, seatedCarId }) => {
  const { state } = useRace(room.store);
  const timed = state && (isRally(state.route) || trailOf(state.route));
  const me = state && isRally(state.route) ? state.drivers.find((d) => d.carId === seatedCarId) : undefined;
  // Also for whoever has got out before the others are done
  useNewRecord(state, state && timed ? state.drivers.find((d) => d.peerId === room.localId || d.coDriver?.peerId === room.localId) : undefined, room.localId);
  if (!state || !me || state.phase === 'lobby' || (me.status !== 'joined' && me.status !== 'racing')) return null;
  if (state.phase === 'service') return me.peerId === room.localId ? <Service room={room} state={state} me={me} /> : null;
  return <Stage key={`${state.id}/${state.leg}`} room={room} state={state} me={me} />;
};

function useNewRecord(state: RaceState | null, me: RaceDriver | undefined, localId: string): void {
  const saved = useRef('');
  useEffect(() => {
    if (!state || !me || (me.peerId !== localId && me.coDriver?.peerId !== localId) || me.status !== 'finished' || (state.route.legs && state.phase !== 'finished') || saved.current === state.id) return;
    saved.current = state.id;
    const challenge = me.peerId === localId && isRally(state.route) ? stageChallenge(state.route) : null;
    if (challenge) leagueResult(challenge, totalMs(me));
    if (saveRecord(state.route, me)) showCityNotice(`Nowy rekord ${me.coDriver ? 'załogi' : state.route.legs ? 'rajdu' : isRally(state.route) ? 'odcinka' : 'trasy'}: ${formatLapTime(totalMs(me))}`);
  }, [state, me, localId]);
}

interface View { notes: Note[]; to: number; lost: boolean; call: string }

const Stage: React.FC<{ room: RaceRoom; state: RaceState; me: RaceDriver }> = ({ room, state, me }) => {
  const { route } = state;
  const driving = me.peerId === room.localId;
  const pilot = route.mode === 'pilot';
  const reading = me.coDriver?.peerId === room.localId;
  const live = useRef({ room, state, me });
  live.current = { room, state, me };
  const [view, setView] = useState<View | null>(null);
  const [record] = useState(() => (route.legs ? null : getRecord(route)));
  const voice = useSyncExternalStore(subscribeVoice, getVoiceState);

  useEffect(() => {
    let next = 0;
    let way = NaN;
    let speed = 0;
    let fineAt = performance.now();
    let before = performance.now();
    const timer = window.setInterval(() => {
      const { room: r, state: s, me: driver } = live.current;
      const stage = stageRoadOf(s.route);
      const car = r.getLiveCarPose(driver.carId);
      if (!stage || !car) return;
      const { notes } = stage;
      const now = performance.now();
      const place = placeOnStage(stage, car);
      const moved = place.way - way;
      // Put back on the road, or just arrived: begin with what lies ahead
      if (!(Math.abs(moved) < 30)) next = notes.findIndex((n) => n.at > place.way);
      else speed += (Math.max(0, (moved / (now - before)) * 1000) - speed) * 0.25;
      if (next < 0) next = notes.length;
      way = place.way;
      before = now;

      const racing = driver.status === 'racing' && now > driverStart(s, driver) + 5000;
      if (!racing || (place.off < OFF_ROAD && speed > STILL)) fineAt = now;

      while (next < notes.length && notes[next].at < way - 5) next++;
      const lead = Math.max(LEAD[0], Math.min(LEAD[1], speed * LEAD_S));
      if (next < notes.length && notes[next].at - way < lead) {
        const call = callFrom(notes, next);
        if (s.route.mode !== 'pilot') say(call.text);
        next += call.count;
      }
      const first = notes.findIndex((n) => n.end > way);
      const ahead = first < 0 ? [] : notes.slice(first, first + (s.route.mode === 'pilot' ? SHOWN_PILOT : SHOWN));
      setView({ notes: ahead, to: ahead.length ? Math.max(0, ahead[0].at - way) : Math.max(0, stage.path.length - way), lost: now - fineAt > LOST_MS, call: first < 0 ? 'meta' : callFrom(notes, first).text });
    }, TICK_MS);
    return () => {
      window.clearInterval(timer);
      hush();
    };
  }, []);

  const goBack = () => {
    const car = live.current.room.getLiveCarPose(me.carId);
    const why = teleportBlock(me.carId, false);
    if (why) showCityNotice(why);
    else if (car) recover(route, car);
  };
  const lost = driving && view?.lost;
  useEffect(() => {
    if (!lost) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'KeyY' || e.repeat || isUiModalOpen() || e.target instanceof HTMLInputElement) return;
      goBack();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div className="rally-hud">
      {view && (!pilot || reading) && <Notes view={view} />}
      {view && reading && <p className="rally-read"><small>Czytaj</small> {view.call}</p>}
      <SplitTime state={state} me={me} record={record} />
      {!pilot && <button type="button" className="rally-voice" disabled={voice === 'none'}
        title={voice === 'none' ? 'Przeglądarka nie ma polskiego głosu: patrz na ikony' : voice === 'on' ? 'Wyłącz głos pilota' : 'Włącz głos pilota'}
        onClick={(e) => { e.currentTarget.blur(); toggleVoice(); }}>
        {voice === 'on' ? <Volume2 size={15} /> : <VolumeX size={15} />}
      </button>}
      {lost && (
        <button type="button" className="rally-back" onClick={(e) => { e.currentTarget.blur(); goBack(); }}>
          <Undo2 size={15} /> Wróć na drogę (+{RECOVERY_MS / 1000} s) <kbd>Y</kbd>
        </button>
      )}
    </div>
  );
};

/** The next note large with the way to it, those after it small */
export const Notes: React.FC<{ view: View }> = ({ view: { notes, to } }) => (
  <ol className="rally-notes" aria-hidden="true">
    {!notes.length && <li className="rally-finish"><b>META</b><small>{Math.round(to / 10) * 10} m</small></li>}
    {notes.map((n, i) => (
      <li key={n.at} className={i ? '' : 'rally-next'}>
        <NoteIcon note={n} size={i ? 34 : 62} />
        <b>{n.dir && n.grade ? n.grade : ''}</b>
        <small>
          {i === 0 ? (to > 5 ? `${Math.round(to / 10) * 10} m` : 'teraz') : notes[i - 1].gap < LINKED ? 'zaraz' : `+${roundGap(notes[i - 1].gap)}`}
          {n.dir !== 0 && !n.grade && <em className="rally-tight">agrafka</em>}{n.long && <em>długi</em>}{n.change > 0 && <em className="rally-tight">zacieśnia</em>}{n.change < 0 && <em>otwiera</em>}{n.crest && <em>szczyt</em>}
        </small>
      </li>
    ))}
  </ol>
);

/** For a while after every split: the time, and how it compares with the best of the others or our own record */
const SplitTime: React.FC<{ state: RaceState; me: RaceDriver; record: StageRecord | null }> = ({ state, me, record }) => {
  const count = me.splits?.length ?? 0;
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!count) return;
    setShown(count);
    const timer = window.setTimeout(() => setShown(0), SPLIT_SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [count]);
  const time = shown ? me.splits?.[shown - 1] : undefined;
  if (!time) return null;
  const rivals = state.drivers.filter((d) => d !== me).map((d) => d.splits?.[shown - 1]).filter((t): t is number => t !== undefined);
  const best = rivals.length ? Math.min(...rivals) : record?.splits[shown - 1];
  const diff = best === undefined ? null : (time - best) / 1000;
  return (
    <p className="rally-split" role="status">
      Międzyczas {shown} <b>{formatLapTime(time)}</b>
      {diff !== null && <b className={diff <= 0 ? 'rally-up' : 'rally-down'}>{diff > 0 ? '+' : '−'}{Math.abs(diff).toFixed(2).replace('.', ',')} s</b>}
      {diff !== null && <small>{rivals.length ? 'do najlepszego' : 'do rekordu'}</small>}
    </p>
  );
};
