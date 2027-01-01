import React, { useEffect, useRef, useState } from 'react';
import { ChevronUp, Flag, Undo2 } from 'lucide-react';
import { GATE_RADIUS, isRally, nextTarget, normalizeRoute, splitGates, stageRadius } from './engine';
import { StagePicker } from '../rally/StagePicker';
import { formatLapTime } from '../utils/trackTimer';
import { trailFacts, trailLine, trailOf, TRAILS } from '../offroad/trails';
import { getRecord } from '../rally/records';
import { stageLine } from '../rally/stageRoad';
import { isInMountains } from '../city/bounds';
import { localPlayerPose } from '../utils/playerPresence';
import { metres, modeNames, RacePanel } from './RaceHud';
import { type RaceRoom, useRace } from './RaceStore';
import { stageFacts, STAGES } from './stages';
import type { RacePoint, RaceRoute } from './types';
import { movedWithCircuit } from '../utils/oldCircuit';

export interface MapRace {
  route: RaceRoute;
  target?: RacePoint;
  add?: (p: RacePoint) => void;
}

const SAVES = 'planer_hali_race_routes_v2';
/** Drawn while Tor Poznań stood elsewhere: gates on it move along (oldCircuit.ts) */
const OLD_SAVES = 'planer_hali_race_routes_v1';
/** Marks codes of routes drawn since */
const CODE_VERSION = 2;
const empty: RaceRoute = { mode: 'sprint', name: 'Moja trasa', points: [], laps: 1 };

function updateRoute(raw: unknown): unknown {
  const points = (raw as Partial<RaceRoute> | null)?.points;
  if (!Array.isArray(points)) return raw;
  return { ...(raw as object), points: points.map((p) => (p && movedWithCircuit(p.x, p.z)) ?? p) };
}

function readRoutes(): RaceRoute[] {
  try {
    const now = localStorage.getItem(SAVES);
    const old = JSON.parse(now ?? localStorage.getItem(OLD_SAVES) ?? '[]');
    const raw = now === null && Array.isArray(old) ? old.map(updateRoute) : old;
    return Array.isArray(raw) ? raw.slice(0, 40).map(normalizeRoute).filter((r): r is RaceRoute => !!r) : [];
  } catch {
    return [];
  }
}

function Library({ route, onLoad }: { route: RaceRoute | null; onLoad?: (route: RaceRoute) => void }) {
  const [saved, setSaved] = useState(readRoutes);
  const [message, setMessage] = useState('');
  const [code, setCode] = useState('');
  function save() {
    if (!route) return;
    const updated = [route, ...saved.filter((r) => r.name !== route.name)];
    if (updated.length > 40) return setMessage('Limit 40 tras. Zapisz pod istniejącą nazwą.');
    try {
      localStorage.setItem(SAVES, JSON.stringify(updated));
      setSaved(updated);
      setMessage('Zapisano na tym urządzeniu.');
    } catch {
      setMessage('Zapis lokalny jest niedostępny.');
    }
  }
  async function copy() {
    const data = JSON.stringify({ ...route, v: CODE_VERSION });
    try {
      await navigator.clipboard.writeText(data);
      setMessage('Skopiowano kod trasy.');
    } catch {
      setCode(data);
      setMessage('Zaznacz i skopiuj kod poniżej.');
    }
  }
  function load() {
    try {
      const raw = JSON.parse(code);
      const parsed = normalizeRoute(raw?.v === CODE_VERSION ? raw : updateRoute(raw));
      if (parsed && onLoad) return onLoad(parsed);
    } catch { /* Invalid pasted JSON */ }
    setMessage('Nieprawidłowy kod trasy.');
  }
  return <details className="race-library" onToggle={() => setMessage('')}>
    <summary>{onLoad ? 'Zapisz, wczytaj lub udostępnij' : 'Zapisz lub udostępnij trasę'}</summary>
    {onLoad && !!saved.length && <select aria-label="Wczytaj zapisaną trasę" value=""
      onChange={(e) => onLoad(saved[Number(e.target.value)])}>
      <option value="" disabled>Wczytaj trasę…</option>
      {saved.map((r, i) => <option key={i} value={i}>{r.name} · {modeNames[r.mode]}</option>)}
    </select>}
    <div className="race-row">
      <button disabled={!route} onClick={save} title="Ta sama nazwa zastąpi poprzedni zapis">Zapisz trasę</button>
      <button disabled={!route} onClick={copy}>Kopiuj kod</button>
    </div>
    {(onLoad || code) && <div className="race-row">
      <input aria-label="Kod trasy" placeholder="Wklej kod trasy" value={code} maxLength={8192}
        readOnly={!onLoad} onFocus={(e) => e.target.select()} onChange={(e) => setCode(e.target.value)} />
      {onLoad && <button disabled={!code} onClick={load}>Wczytaj</button>}
    </div>}
    {message && <p role="status">{message}</p>}
  </details>;
}

export function RaceMap({ room, overlay, center, fit, onClose, editRace }: {
  room: RaceRoom;
  editRace: boolean;
  overlay: React.MutableRefObject<MapRace | null>;
  center: (p: RacePoint) => void;
  /** The whole of it on screen */
  fit: (points: RacePoint[]) => void;
  onClose: () => void;
}) {
  const { state, error } = useRace(room.store);
  // A guest checking the grid must see the road when the host starts the countdown.
  const previousPhase = useRef(state?.phase);
  useEffect(() => {
    if (previousPhase.current === 'lobby' && state?.phase === 'countdown'
      && state.drivers.some((d) => d.peerId === room.localId)) onClose();
    previousPhase.current = state?.phase;
  }, [state, room.localId, onClose]);
  const [draft, setDraft] = useState<RaceRoute>(() => (localPlayerPose.valid && isInMountains(localPlayerPose.x, localPlayerPose.z) ? { ...empty, mode: 'rally' } : empty));
  const [editing, setEditing] = useState(editRace);
  const { mode, points, laps, name } = draft;
  const drag = mode === 'drag';
  const rally = isRally(draft);
  const loop = mode === 'circuit';
  const normalized = normalizeRoute(draft);
  const trail = normalized && trailOf(normalized);
  const record = trail && getRecord(trail.route);
  const full = rally || points.length >= (drag ? 2 : 32);
  const add = ({ x, z }: RacePoint) => {
    if (!full) setDraft({ ...draft, points: [...points, { x, z }] });
  };
  useEffect(() => {
    const me = state?.drivers.find((d) => d.peerId === room.localId);
    if (state) {
      const target = me?.status === 'racing' ? me.dragFinish ?? nextTarget(state.route, me.passed) : state.route.points[0];
      overlay.current = { route: state.route, target };
    } else if (room.isHost && editing) {
      overlay.current = { route: normalized ?? draft, add: full ? undefined : add };
    }
    return () => { overlay.current = null; };
  });
  const load = (route: RaceRoute) => {
    setDraft(route);
    if (isRally(route) || trailOf(route)) fit(route.points);
    else center(route.points[0]);
  };
  if (state) return (
    <aside className="race-card race-map race-active">
      <RacePanel key={state.id + state.phase} race={state} room={room} onClose={onClose} />
      <button onClick={() => center(state.route.points[0])}>Pokaż start</button>
      {!isRally(state.route) && <Library route={state.route} />}
    </aside>
  );
  if (!room.isHost) return null;
  if (!editing) return <div className="race-card race-map">
    <button onClick={() => setEditing(true)}><Flag size={14} /> Zaplanuj wyścig</button>
  </div>;

  const length = normalized?.points.reduce((sum, p, i, all) => {
    if (!i && !loop) return sum;
    const prev = all[i ? i - 1 : all.length - 1];
    return sum + Math.hypot(p.x - prev.x, p.z - prev.z);
  }, 0);
  return (
    <aside className="race-card race-map race-editor">
      <div className="race-row">
        <Flag size={16} /><b>Zaplanuj wyścig</b>
        <span className="race-name">{!rally && <>{points.length} pkt{length ? ' · ' + metres(length * laps) : ''}</>}</span>
        <button aria-label="Zwiń edytor trasy" onClick={() => setEditing(false)}><ChevronUp size={16} /></button>
      </div>
      <div className="race-row race-modes">
        {(Object.keys(modeNames) as RaceRoute['mode'][]).map((m) =>
          <button key={m} aria-pressed={mode === m} disabled={m === 'drag' && !rally && points.length > 2}
            onClick={() => m !== mode && setDraft({ ...((isRally({ mode: m }) || rally) ? empty : draft), mode: m, laps: m === 'circuit' ? 3 : 1 })}>{modeNames[m]}</button>)}
      </div>
      {rally ? <StagePicker key={mode} mode={mode} route={normalized} onPick={load} /> : <><div className="race-row">
        <input aria-label="Nazwa trasy" placeholder="Nazwa trasy" maxLength={48} value={name}
          onFocus={(e) => e.target.select()} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        {loop && <select aria-label="Liczba okrążeń" value={laps}
          onChange={(e) => setDraft({ ...draft, laps: Number(e.target.value) })}>
          {Array.from({ length: 10 }, (_, i) => <option key={i} value={i + 1}>{i + 1} okr.</option>)}
        </select>}
      </div>
      <div className="race-row">
        <select aria-label="Odcinek rajdowy" value={STAGES.find((s) => s.route === draft)?.id ?? ''}
          onChange={(e) => load(STAGES.find((s) => s.id === e.target.value)!.route)}>
          <option value="" disabled>Odcinek rajdowy…</option>
          {STAGES.map((s) => <option key={s.id} value={s.id}>{s.name} · {stageFacts(s)}</option>)}
        </select>
      </div>
      <div className="race-row">
        <select aria-label="Trasa terenowa" value={trail?.id ?? ''} onChange={(e) => load(TRAILS.find((t) => t.id === e.target.value)!.route)}>
          <option value="" disabled>Trasa terenowa…</option>
          {TRAILS.map((t) => <option key={t.id} value={t.id}>{t.name} · {trailFacts(t)}</option>)}
        </select>
      </div>
      {trail && <p>{trail.place}. Błoto, garby i gleba: najlepiej jechać czymś z terenowymi oponami. {record ? `Twój rekord: ${formatLapTime(record.ms)}.` : 'Nie masz tu jeszcze rekordu.'}</p>}
      <p>{!name.trim() ? 'Podaj nazwę trasy.' : !points.length ? 'Wskaż start na mapie. Przeciągnij, aby przesunąć mapę.'
        : drag ? normalized ? 'Meta 402,34 m od każdego auta.' : 'Wskaż kierunek jazdy na mapie.'
        : !normalized && points.length >= (loop ? 3 : 2) ? 'Rozsuń sąsiednie punkty na co najmniej 35 m.'
        : loop ? 'Dodaj co najmniej 2 punkty za startem. Meta na starcie.'
        : 'Dodaj punkty co min. 35 m. Ostatni punkt to meta.'}</p>
      <div className="race-row">
        {!points.length && room.drivingCarId && <button onClick={() => {
          const car = room.getLiveCarPose(room.drivingCarId!);
          if (car) { add(car); center(car); }
        }}>Start przy aucie</button>}
        {!!points.length && <>
          <button onClick={() => setDraft({ ...draft, points: points.slice(0, -1) })}><Undo2 size={14} /> Cofnij</button>
          <button onClick={() => setDraft({ ...draft, points: [] })}>Wyczyść</button>
        </>}
      </div></>}
      <div className="race-row">
        <button className="race-cta" disabled={!normalized || (mode === 'pilot' && room.solo)}
          onClick={() => normalized && room.send({ type: 'create', route: normalized })}>{room.solo ? 'Jadę' : 'Zaproś pokój'}</button>
      </div>
      {error && <p role="alert">{error}</p>}
      {!rally && <Library route={normalized} onLoad={load} />}
    </aside>
  );
}

export function drawRace(ctx: CanvasRenderingContext2D, overlay: MapRace, zoom: number,
  at: (x: number, z: number) => [number, number]) {
  const { points, mode } = overlay.route;
  if (!points.length) return;
  // The road itself instead of straight lines across its bends, and only the gates one is timed at
  const rally = isRally(overlay.route);
  const trail = trailOf(overlay.route);
  const timed = rally ? [0, ...splitGates(overlay.route), points.length - 1] : null;
  ctx.save();
  ctx.beginPath();
  (rally ? stageLine(overlay.route) : trail ? trailLine(trail) : points).forEach((p) => ctx.lineTo(...at(p.x, p.z)));
  if (mode === 'circuit') ctx.closePath();
  ctx.strokeStyle = '#172033';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 3;
  ctx.setLineDash([9, 5]);
  ctx.stroke();
  ctx.setLineDash([]);
  points.forEach((point, i) => {
    if (timed && !timed.includes(i)) return;
    const p = i && mode === 'drag' && overlay.target !== points[0] ? overlay.target ?? point : point;
    const [x, y] = at(p.x, p.z);
    const color = !i ? '#6ee7b7' : p === overlay.target ? '#67e8f9' : '#fbbf24';
    ctx.beginPath();
    ctx.arc(x, y, (i ? GATE_RADIUS : stageRadius(overlay.route)) * zoom, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.fillStyle = color + '42';
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 11, 0, Math.PI * 2);
    ctx.fillStyle = '#111827';
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.font = 'bold 12px Barlow, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(!i ? 'S' : i === points.length - 1 && mode !== 'circuit' ? 'M' : timed ? String(timed.indexOf(i)) : String(i), x, y);
  });
  ctx.restore();
}
