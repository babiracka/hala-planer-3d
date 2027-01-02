import { lockPointer } from '../utils/mouseFilter';
import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Bus, Lock, Map as MapIcon, Search, Star, TrainFront, TramFront, X } from 'lucide-react';
import { progressVersion, subscribeProgress } from '../discovery/progress';
import { hasGoods } from '../courier/key';
import { isInRound } from '../chameleon/round';
import type { RaceStore } from '../race/RaceStore';
import { usePadHints } from '../utils/gamepad';
import { INTERACT, useInteract } from '../utils/interact';
import type { MapSources } from '../utils/mapMarkers';
import { resetMobileDriveInput } from '../utils/mobileControls';
import { localPlayerPose } from '../utils/playerPresence';
import { getTrackTimerSnapshot } from '../utils/trackTimer';
import { acquireUiModal, isUiModalOpen } from '../utils/uiModal';
import { showCityNotice } from '../city/cityNotice';
import { isStopOpen, lockedCount, matchesStop, nearestPost, PLACES, stopAt, stopColor, STOPS, TRAIN, TRAM, type Stop } from './stops';
import { policeBlock } from '../police/jail';
import { rentTravelBlock } from '../rent/rentStore';
import { teleportBlock } from './teleport';
import { cancelTravel, canOpenTravel, getTravel, setTravel, subscribeTravel, travelTo } from './travel';
import { ActSlot } from '../components/ui/ActSlot';
import './travel.css';
import { isNormalMode } from '../mode/gameMode';
import { WorldAct } from '../interact/WorldAct';
import { ourPlace } from '../interact/places';

const CHECK_MS = 250;
const REACH = 15;
/** Whoever is here already stays a little longer: a car with a trailer is put where there is room for it */
const REACH_KEPT = 24;
/** Standing still, more or less (m/s); a little more keeps the prompt from flickering */
const STILL = 1.2;
const MOVING = 3;
const SHOWN = 60;

interface TravelHudProps {
  active: boolean;
  drivingCarId: string | null;
  passenger: boolean;
  localPeerId: string | null;
  raceStore: RaceStore;
  getLiveCarPose: MapSources['getLiveCarPose'];
  onOpenMap: () => void;
}

const isTyping = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable);

export const StopIcon: React.FC<{ stop: Stop }> = ({ stop }) => {
  const Icon = stop.kind === 0 ? Star : stop.kind === TRAIN ? TrainFront : stop.kind & TRAM ? TramFront : Bus;
  return <i className="travel-icon" style={{ background: stopColor(stop) }}><Icon size={15} /></i>;
};

/** Fast travel: the prompt at a stop, the list of places and the fade on the way */
export const TravelHud: React.FC<TravelHudProps> = React.memo((props) => {
  const { active, localPeerId, onOpenMap } = props;
  const { at, blocked, open, going } = useSyncExternalStore(subscribeTravel, getTravel);
  const padHints = usePadHints();
  const live = useRef(props);
  live.current = props;

  useEffect(() => {
    if (!active) return;
    let last = { x: 0, z: 0, t: 0 };
    const timer = window.setInterval(() => {
      const { drivingCarId, passenger, localPeerId: me, raceStore, getLiveCarPose } = live.current;
      const race = raceStore.getSnapshot().state;
      const racing = (race?.phase === 'countdown' || race?.phase === 'running')
        && race.drivers.some((d) => d.peerId === me && (d.status === 'joined' || d.status === 'racing'));
      const why = isInRound() ? 'W trakcie rundy „Kameleona” nie ma szybkiej podróży' : racing ? 'W trakcie wyścigu nie ma szybkiej podróży' : policeBlock() ?? teleportBlock(drivingCarId, passenger)
        ?? (hasGoods() ? 'Z towarem nie ma szybkiej podróży' : null)
        // Not on the way: that began in the hall
        ?? (getTravel().going ? null : rentTravelBlock());
      const p = localPlayerPose;
      // At the wheel the camera trails the car
      const pose = (drivingCarId && getLiveCarPose(drivingCarId)) || p;
      const t = performance.now();
      const moved = Math.hypot(pose.x - last.x, pose.z - last.z);
      // A jump is no speed
      const speed = moved > 40 ? 0 : (moved / Math.max(1, t - last.t)) * 1000;
      last = { x: pose.x, z: pose.z, t };
      const now = getTravel();
      if (now.going) {
        if (why) {
          cancelTravel();
          showCityNotice(why);
        }
        return;
      }
      // In a round nobody asks for it: the hint would only cover the road
      const playing = racing || isInRound();
      const here = !isNormalMode() && p.valid && !passenger && !playing && speed < (now.at ? MOVING : STILL) ? stopAt(pose.x, pose.z, now.at ? REACH_KEPT : REACH) : null;
      setTravel({ at: here ?? (now.open ? now.at : null), blocked: why, open: now.open && !why });
    }, CHECK_MS);
    return () => {
      window.clearInterval(timer);
      cancelTravel();
    };
  }, [active]);

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'KeyT' || e.repeat || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (isUiModalOpen() || isTyping(e.target) || getTrackTimerSnapshot().phase === 'prompt' || !canOpenTravel()) return;
      // Or the letter ends up in the search field
      e.preventDefault();
      setTravel({ open: true });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active]);

  const eOpens = useInteract('travel', INTERACT.travel, active && at && !blocked && !open && !going
    ? () => { if (canOpenTravel()) setTravel({ open: true }); } : null);

  // Nobody drives in the dark
  const away = going !== null;
  useEffect(() => {
    if (!away) return;
    resetMobileDriveInput();
    return acquireUiModal();
  }, [away]);

  if (!active) return null;
  return (
    <>
      {at && !open && !going && (
        <WorldAct id="travel" at={() => { const p = ourPlace(); return nearestPost(at, p.x, p.z).post; }} icon={at.kind === 0 ? Star : at.kind === TRAIN ? TrainFront : at.kind & TRAM ? TramFront : Bus}
          label={blocked ?? 'Szybka podróż'} title={at.name} disabled={Boolean(blocked)} keyLabel="T" run={() => { if (canOpenTravel() && !isUiModalOpen()) setTravel({ open: true }); }}><ActSlot>
          <button type="button" className="travel-hint" disabled={Boolean(blocked)} onClick={(e) => {
            e.currentTarget.blur();
            if (canOpenTravel() && !isUiModalOpen()) setTravel({ open: true });
          }}>
            <StopIcon stop={at} />
            <span><strong>{at.name}</strong>{blocked ?? 'Szybka podróż'}</span>
            {!blocked && <kbd>{padHints ? '→' : eOpens ? 'E' : 'T'}</kbd>}
          </button>
        </ActSlot></WorldAct>
      )}
      {at && open && <TravelList at={at} localPeerId={localPeerId} onOpenMap={onOpenMap} />}
      <div className={`poznan-fade ${going ? 'on' : ''}`} aria-hidden={!going}>
        {going && <span role="status">W drodze: {going.name}…</span>}
      </div>
    </>
  );
});

const TravelList: React.FC<{ at: Stop; localPeerId: string | null; onOpenMap: () => void }> = ({ at, localPeerId, onOpenMap }) => {
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState(0);
  const progress = useSyncExternalStore(subscribeProgress, progressVersion);
  const list = useRef<HTMLUListElement>(null);
  const lockedOn = useRef<Element | null>(null);

  const { stops, total } = useMemo(() => {
    const { x, z } = nearestPost(at, localPlayerPose.x, localPlayerPose.z).post;
    const near = STOPS.filter((s) => s !== at && s.kind !== 0 && isStopOpen(s) && matchesStop(s, query))
      .map((s) => ({ stop: s, d: nearestPost(s, x, z).d }))
      .sort((a, b) => a.d - b.d);
    const places = PLACES.filter((s) => s !== at && isStopOpen(s) && matchesStop(s, query)).map((s) => ({ stop: s, d: nearestPost(s, x, z).d }));
    return { stops: [...places, ...near.slice(0, SHOWN)], total: places.length + near.length };
  }, [at, query, progress]);
  const locked = useMemo(lockedCount, [progress]);
  const chosen = Math.min(picked, stops.length - 1);

  const close = () => setTravel({ open: false });
  /** Back to looking around without another click */
  const lockAgain = () => {
    if (lockedOn.current?.isConnected) void lockPointer(lockedOn.current);
  };
  const go = (stop: Stop) => {
    travelTo(stop, localPeerId);
    lockAgain();
  };
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.code];
    if (step) setPicked(Math.max(0, Math.min(stops.length - 1, chosen + step)));
    else if (e.code === 'Enter' || e.code === 'NumpadEnter') {
      // A focused button does its own thing
      if (e.isTrusted && e.target instanceof HTMLButtonElement) return e.stopImmediatePropagation();
      if (stops[chosen]) go(stops[chosen].stop);
    } else if (e.code === 'Escape') close();
    else if (e.code === 'KeyT' && !isTyping(e.target)) { close(); lockAgain(); }
    else {
      if (isTyping(e.target)) e.stopImmediatePropagation();
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
  };

  useEffect(() => {
    const release = acquireUiModal();
    lockedOn.current = document.pointerLockElement;
    if (lockedOn.current) document.exitPointerLock?.();
    resetMobileDriveInput();
    const onKeyDown = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      release();
    };
  }, []);
  useEffect(() => {
    list.current?.querySelector('.picked')?.scrollIntoView({ block: 'nearest' });
  }, [chosen]);

  return (
    <div className="travel-backdrop" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="travel-panel" role="dialog" aria-modal="true" aria-label="Szybka podróż">
        <header>
          <StopIcon stop={at} />
          <div><h2>Szybka podróż</h2><p>{at.name}</p></div>
          <button type="button" className="travel-close" onClick={close} aria-label="Zamknij"><X size={20} /></button>
        </header>
        <div className="travel-tools">
          <label>
            <Search size={16} />
            <input type="search" value={query} placeholder="Szukaj przystanku lub dworca" aria-label="Szukaj przystanku lub dworca"
              // A phone would cover the list with its keyboard
              autoFocus={!window.matchMedia?.('(pointer: coarse)').matches}
              onChange={(e) => { setQuery(e.target.value); setPicked(0); }} />
          </label>
          <button type="button" onClick={() => { setTravel({ open: false, picking: true }); onOpenMap(); }}><MapIcon size={16} />Mapa</button>
        </div>
        <ul ref={list}>
          {stops.map(({ stop, d }, i) => (
            <li key={stop.id}>
              <button type="button" className={i === chosen ? 'picked' : ''} onClick={() => go(stop)}>
                <StopIcon stop={stop} />
                <span><strong>{stop.name}</strong>{stop.area?.name ?? 'Zawsze dostępne'}</span>
                <small>{d < 950 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1).replace('.', ',')} km`}</small>
              </button>
            </li>
          ))}
          {!stops.length && <li className="travel-note">Brak odkrytego przystanku ani dworca o tej nazwie</li>}
          {total > stops.length && <li className="travel-note">I jeszcze {total - stops.length}. Wpisz nazwę, aby je znaleźć</li>}
        </ul>
        {locked > 0 && <footer><Lock size={14} />Nieodkryte przystanki: {locked}. Odwiedź nowe miejsca, aby je odblokować</footer>}
      </div>
    </div>
  );
};
