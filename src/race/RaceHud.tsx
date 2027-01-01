import React, { useEffect, useState } from 'react';
import { ArrowUp, ChevronDown, ChevronUp, Flag, Map, Trophy } from 'lucide-react';
import { formatLapTime } from '../utils/trackTimer';
import { driverStart, isRally, nextTarget, splitGates, stageRadius, targetCount, totalMs } from './engine';
import { isNormalMode } from '../mode/gameMode';
import { goToTrail } from '../offroad/goToTrail';
import { trailOf } from '../offroad/trails';
import { StageStart } from '../rally/StagePicker';
import { useRace, type RaceRoom } from './RaceStore';
import type { RaceDriver, RaceRoute, RaceState } from './types';
import './Race.css';

export const modeNames = { sprint: 'Sprint', drag: '¼ mili', circuit: 'Okrążenia', rally: 'Rajd', pilot: 'Pilot' };

export const metres = (distance: number) => distance >= 1000
  ? (distance / 1000).toFixed(2).replace('.', ',') + ' km'
  : Math.round(distance) + ' m';

function routeLabel(route: RaceRoute) {
  return route.mode === 'circuit' ? `${route.laps} okr.` : modeNames[route.mode];
}

/** Rallies: with the times of the stages before */
function driverLabel(driver: RaceDriver, route: RaceRoute) {
  const { splits, penaltyMs } = driver;
  if (isRally(route) && splits) {
    const penalty = penaltyMs ? ` (+${penaltyMs / 1000} s)` : '';
    if (driver.status === 'joined') return totalMs(driver) ? formatLapTime(totalMs(driver)) : 'Czeka na start';
    if (driver.status === 'finished') return formatLapTime(totalMs(driver)) + (route.legs ? '' : penalty);
    if (driver.status === 'racing') return (splits.length ? `M${splits.length} ${formatLapTime(splits[splits.length - 1])}` : 'Na trasie') + penalty;
  }
  switch (driver.status) {
    case 'joined': if (route.mode === 'pilot' && !driver.coDriver) return 'Bez pilota';
      return driver.ready ? 'Gotowy' : metres(driver.distance);
    case 'dnf': return 'Nie ukończył';
    case 'falseStart': return 'Falstart';
    case 'finished': return formatLapTime(driver.timeMs ?? 0);
    case 'racing': return `${driver.passed}/${targetCount(route)} · ${metres(driver.distance)}`;
  }
}

export function RaceRoomButton({ room, onOpen }: { room: RaceRoom; onOpen: () => void }) {
  const { state } = useRace(room.store);
  if (!state && !room.isHost) return <p className="mp-hint">Gospodarz może zaprosić Cię do wyścigu.</p>;
  return (
    <button className="btn-primary full" onClick={onOpen}>
      <Flag size={14} />
      <span className="race-name">
        {!state ? 'Zaplanuj wyścig lub rajd na mapie' : `${state.phase === 'lobby' ? 'Zaproszenie' : 'Wyścig'} · ${state.route.name}`}
      </span>
    </button>
  );
}

function Guidance({ room, race, me }: { room: RaceRoom; race: RaceState; me: RaceDriver }) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const interval = window.setInterval(() => setNow(performance.now()), 50);
    return () => clearInterval(interval);
  }, []);
  const { phase, route } = race;
  const rally = isRally(route);
  const elapsed = now - driverStart(race, me);
  const staged = phase === 'lobby';
  if (staged && me.ready) return <strong className="race-good">Na starcie · czekaj na sygnał</strong>;
  if (phase === 'service') return <strong className="race-good">Serwis · start za {Math.ceil(-elapsed / 1000)} s</strong>;
  if (elapsed < -5000 && !staged) return <strong className="race-good">Twój start za {Math.ceil(-elapsed / 1000)} s · czekaj przed linią</strong>;
  if (phase === 'countdown' || (!staged && elapsed < 1000)) {
    return <strong className={elapsed < 0 ? 'race-count' : 'race-count race-good'}>
      {elapsed < 0 ? `${Math.ceil(-elapsed / 1000)} · Nie ruszaj!` : 'START!'}
    </strong>;
  }
  // The driver of a crew has only the clock: the way is in the co-driver's notes
  if (!staged && route.mode === 'pilot' && me.peerId === room.localId) {
    return <div className="race-row race-guide"><strong>Słuchaj pilota</strong><time>{formatLapTime(elapsed + (me.penaltyMs ?? 0))}</time></div>;
  }
  const car = room.getLiveCarPose(me.carId);
  const target = staged ? route.points[0] : me.dragFinish ?? nextTarget(route, me.passed);
  const angle = car ? car.rotY - Math.atan2(target.x - car.x, target.z - car.z) : null;
  const distance = car ? Math.hypot(target.x - car.x, target.z - car.z) : me.distance;
  const lap = Math.floor(me.passed / route.points.length) + 1;
  const goal = staged ? 'Start' : me.passed + 1 === targetCount(route) ? 'Meta'
    : route.mode === 'circuit' ? `Okr. ${lap}/${route.laps} · ${(me.passed + 1) % route.points.length || 'S'}`
    : rally ? splitGates(route).includes(me.passed + 1) ? 'Międzyczas' : 'Dalej' : `Punkt ${me.passed + 1}`;
  return (
    <div className="race-row race-guide">
      {angle !== null && <ArrowUp size={22} strokeWidth={3} style={{ transform: `rotate(${angle}rad)` }} />}
      <strong>{goal} · {metres(distance)}</strong>
      {!staged && <time>{formatLapTime(elapsed + (me.penaltyMs ?? 0))}</time>}
    </div>
  );
}

export function RacePanel({ room, race, onOpen, onClose }: {
  room: RaceRoom;
  race: RaceState;
  onOpen?: () => void;
  onClose?: () => void;
}) {
  const { drivers, route, phase, id } = race;
  const driver = drivers.find((d) => d.peerId === room.localId);
  const reading = drivers.find((d) => d.coDriver?.peerId === room.localId);
  const me = driver ?? reading;
  const { error } = useRace(room.store);
  const lobby = phase === 'lobby';
  const finished = phase === 'finished';
  const active = me && (me.status === 'joined' || me.status === 'racing');
  const [folded, setFolded] = useState(false);
  const ready = drivers.filter((d) => d.ready).length;
  const trail = trailOf(route);
  const heading = finished ? 'Wyniki' : lobby ? me ? `Gotowi ${ready}/${drivers.length}` : 'Zaproszenie'
    : active && isRally(route) ? route.legs ? `Etap ${race.leg! + 1}/${route.legs.length}` : modeNames[route.mode]
    : active ? `P${drivers.indexOf(me) + 1}/${drivers.length}` : 'Wyścig';
  return (
    <>
      <div className="race-row">
        {finished ? <Trophy size={15} /> : <Flag size={15} />}
        <b>{heading}</b>
        <span className="race-name" title={route.name}>{routeLabel(route)} · {route.name}</span>
        {onOpen && <button aria-label="Pokaż trasę na mapie" onClick={onOpen}><Map size={15} /></button>}
        <button aria-expanded={!folded} aria-label={folded ? 'Rozwiń wyścig' : 'Zwiń wyścig'} onClick={() => setFolded(!folded)}>
          {folded ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
        </button>
      </div>
      {active && <Guidance room={room} race={race} me={me} />}
      {me && !active && <strong className="race-good">{me.status === 'finished' && (me.coDriver ? 'Wasz czas · ' : 'Twój czas · ')}{driverLabel(me, route)}</strong>}
      {!folded && <>
        {lobby && reading && <p>Jesteś pilotem. Tylko Ty zobaczysz mapę i notatki: czytaj je kierowcy z wyprzedzeniem. Włącz mikrofon w panelu pokoju.</p>}
        {lobby && !reading && route.mode === 'pilot' && <p>Znajomy wsiada do Twojego auta jako pasażer i czyta zakręty. Ty nie masz mapy ani notatek.</p>}
        {lobby && !me?.ready && !reading && <p>{isRally(route)
          ? `Zatrzymaj auto przed linią startu (do ${stageRadius(route)} m). Startujecie co 15 s, najbliższy linii pierwszy.`
          : `Zatrzymaj auto do ${stageRadius(route)} m od startu. Rusz na sygnał START.`}</p>}
        {((phase === 'service' && active) || (lobby && !me?.ready)) && isRally(route) && <StageStart room={room} route={route} onGo={onClose} />}
        {lobby && !me?.ready && trail && room.drivingCarId && <button onClick={() => { goToTrail(trail, room.drivingCarId); onClose?.(); }}>{isNormalMode() ? 'Prowadź na start trasy' : 'Jedź na start trasy'}</button>}
        {drivers.length > 0 && <ol className="race-ranking">
          {drivers.map((d, i) => <li key={d.peerId} className={me === d ? 'race-good' : ''}>
            <span>{i + 1}</span>
            <span className="race-name">{d.nickname}{d.coDriver && ` + ${d.coDriver.nickname}`}{me === d && !room.solo && (reading ? ' (Wy)' : ' (Ty)')}</span>
            <b>{driverLabel(d, route)}</b>
          </li>)}
        </ol>}
        <div className="race-row race-actions">
          {lobby && !me && (room.drivingCarId
            ? <button className="race-cta" onClick={() => room.send({ type: 'join', id })}>Dołącz</button>
            : <button className="race-cta" onClick={room.chooseCar}>Wybierz auto</button>)}
          {room.isHost && lobby && <button className="race-cta" disabled={!ready || ready !== drivers.length}
            onClick={() => { room.send({ type: 'start', id }); onClose?.(); }}>Start</button>}
          {room.isHost && finished && <button className="race-cta" onClick={() => room.send({ type: 'rematch', id })}>Rewanż</button>}
          {active && driver && (lobby || onClose) && <button onClick={() => room.send({ type: 'leave', id })}>{lobby ? 'Wypisz się' : 'Wycofaj się'}</button>}
          {room.isHost && (onClose || finished) && <button onClick={() => room.send({ type: 'cancel', id })}>
            {finished ? 'Zamknij wyniki' : 'Anuluj wyścig'}
          </button>}
        </div>
        {error && <p role="alert">{error}</p>}
      </>}
    </>
  );
}

export function RaceHud({ room, onOpen }: { room: RaceRoom; onOpen: () => void }) {
  const { state } = useRace(room.store);
  if (!state) return null;
  const mine = state.phase !== 'finished' && state.drivers.some((d) => d.peerId === room.localId || d.coDriver?.peerId === room.localId);
  return (
    <aside className={`race-card race-hud ${mine ? 'mine' : ''}`} aria-label="Wyścig w pokoju"
      onClick={(event) => {
        if (event.detail && event.target instanceof Element) event.target.closest('button')?.blur();
      }}>
      <RacePanel key={state.id + state.phase} race={state} room={room} onOpen={onOpen} />
    </aside>
  );
}
