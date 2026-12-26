import { useEffect, useState } from 'react';
import { ArrowUp, Check, Eye, Map as MapIcon, VenetianMask } from 'lucide-react';
import { isCourierNear } from '../courier/key';
import { isKukirinNear } from '../kukirin/key';
import { clearGpsGoal, getGpsGoal, setGpsGoal } from '../gps/navigation';
import { metres } from '../race/RaceHud';
import { usePadHints } from '../utils/gamepad';
import type { CarPose } from '../utils/liftOccupancy';
import { getPaintBayCarId } from '../utils/paintContainer';
import { isUiModalOpen } from '../utils/uiModal';
import { limitHere, resetIdling, stepIdling } from './driving';
import { CHAMELEON_KEY, offerChameleonKey } from './key';
import { isChameleon, mineIn, onChameleonError, penaltyLeft, sendChameleon, useChameleonView } from './round';
import { AREAS, allDone } from './rules';
import type { ChameleonResult, ChameleonState, Goal, RoundCar } from './types';
import '../race/Race.css';
import './chameleon.css';

const TICK_MS = 250;
const clock = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

interface Props {
  /** Out of the way: the map, the workshop or the room's panel is open */
  hidden: boolean;
  isMobile: boolean;
  drivingCarId: string | null;
  getLiveCarPose: (carId: string) => CarPose | null;
  bringCar: () => RoundCar | null;
  onOpenMap: () => void;
}

/** In the room's panel */
export function ChameleonRoomButton({ bringCar, onDone }: { bringCar: () => RoundCar | null; onDone: () => void }) {
  const { state } = useChameleonView();
  const inside = mineIn(state) !== null;
  const lobby = !state || state.phase === 'lobby' || state.phase === 'finished';
  return (
    <button type="button" className="btn-primary full" disabled={!lobby && !inside} onClick={() => {
      if (!inside) sendChameleon({ type: 'join', car: bringCar() });
      onDone();
    }}>
      <VenetianMask size={14} />
      <span className="race-name">{!lobby ? 'Kameleon: trwa runda' : inside ? 'Kameleon: na liście' : state ? 'Dołącz do Kameleona' : 'Zagraj w Kameleona'}</span>
    </button>
  );
}

const winner: Record<ChameleonResult['ending'], string> = {
  hit: 'Kameleon złapany!', late: 'Szukający wygrywają', escaped: 'Kameleon wygrywa!', void: 'Runda przerwana',
};
function story(s: ChameleonState, name: string): string {
  const { ending, by } = s.result!;
  const left = s.goals.filter((g) => !g.done).length;
  if (ending === 'hit') return `${by} bezbłędnie wskazuje auto. Kameleon: ${name}.`;
  if (ending === 'escaped') return `${name}: pięć minut w ruchu i trzy adresy.`;
  if (ending === 'late') return `Czas minął, a ${name} nie zalicza wszystkich adresów (zostało: ${left}).`;
  return 'Zabrakło graczy.';
}

function Goals({ goals, me, onPick }: { goals: Goal[]; me: CarPose | null; onPick: (g: Goal) => void }) {
  return (
    <ul className="chameleon-goals">
      {goals.map((g, i) => (
        <li key={g.name}>
          <button type="button" disabled={g.done} title="Prowadź tam" onClick={(e) => { e.currentTarget.blur(); onPick(g); }}>
            {g.done ? <Check size={15} /> : me && <ArrowUp size={15} style={{ transform: `rotate(${me.rotY - Math.atan2(g.x - me.x, g.z - me.z)}rad)` }} />}
            <span className="race-name">{i + 1}. {g.name}</span>
            {!g.done && me && <small>{metres(Math.hypot(g.x - me.x, g.z - me.z))}</small>}
          </button>
        </li>
      ))}
    </ul>
  );
}

const guide = (g: Goal): void => { setGpsGoal({ x: g.x, z: g.z, name: g.name, radius: 12 }); };

export function ChameleonHud({ hidden, isMobile, drivingCarId, getLiveCarPose, bringCar, onOpenMap }: Props) {
  const { state, error } = useChameleonView();
  const padHints = usePadHints();
  const [, setTick] = useState(0);
  const [idle, setIdle] = useState<'fine' | 'warn' | 'idle'>('fine');
  const [limit, setLimit] = useState<number | null>(null);
  const [sure, setSure] = useState(false);
  const [dismissed, setDismissed] = useState(0);
  const me = mineIn(state);
  const hiding = isChameleon(state) && me !== null;
  const running = state?.phase === 'running' && me !== null;
  const huntAt = state?.huntAt ?? 0;
  const pose = drivingCarId ? getLiveCarPose(drivingCarId) : null;

  useEffect(() => {
    if (!state) return;
    const timer = window.setInterval(() => setTick((n) => n + 1), TICK_MS);
    return () => window.clearInterval(timer);
  }, [state === null]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setSure(false); }, [state?.phase]);
  useEffect(() => {
    if (!sure) return;
    const timer = window.setTimeout(() => setSure(false), 3000);
    return () => window.clearTimeout(timer);
  }, [sure]);
  useEffect(() => {
    if (!error) return;
    const timer = window.setTimeout(() => onChameleonError(''), 5000);
    return () => window.clearTimeout(timer);
  }, [error]);

  // The chameleon: is it driving like anybody else?
  useEffect(() => {
    if (!running || !hiding || !drivingCarId) return;
    resetIdling();
    let last = performance.now();
    let told = 0;
    const timer = window.setInterval(() => {
      const now = performance.now();
      const at = getLiveCarPose(drivingCarId);
      // The head start is for finding a place among the others
      if (now < huntAt) resetIdling();
      if (at) {
        const next = stepIdling(at.x, at.z, at.rotY, Math.min(1, (now - last) / 1000));
        setIdle(next);
        setLimit(limitHere(at.x, at.z, at.rotY));
        if (next === 'idle' && now - told > 2000) { told = now; sendChameleon({ type: 'idle' }); }
      }
      last = now;
    }, 500);
    return () => { window.clearInterval(timer); setIdle('fine'); };
  }, [running, hiding, drivingCarId, huntAt, getLiveCarPose]);

  // The way to the nearest address that is left
  const left = hiding && (state?.phase === 'prepare' || running) ? state!.goals.filter((g) => !g.done) : [];
  const names = left.map((g) => g.name).join('|');
  useEffect(() => {
    if (!names) return;
    const from = (drivingCarId && getLiveCarPose(drivingCarId)) || { x: me!.start[0], z: me!.start[1] };
    guide(left.reduce((a, b) => (Math.hypot(a.x - from.x, a.z - from.z) < Math.hypot(b.x - from.x, b.z - from.z) ? a : b)));
    return () => { if (names.split('|').includes(getGpsGoal()?.name ?? '')) clearGpsGoal(); };
    // Only when one of them is done
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [names]);

  const waiting = state?.phase === 'lobby' || state?.phase === 'finished';
  const offer = !!state && waiting && !hidden && (me != null || dismissed !== state.round);
  const main = () => sendChameleon(me ? { type: 'start' } : { type: 'join', car: bringCar() });
  useEffect(() => {
    offerChameleonKey(offer);
    if (!offer) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      // What lies right at our feet has the same key and goes first
      if (isKukirinNear() || isCourierNear()) return;
      // In the paint shop digits pick a colour
      if (drivingCarId && getPaintBayCarId() === drivingCarId) return;
      if (e.code !== CHAMELEON_KEY || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isUiModalOpen() || (el && ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return;
      main();
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); offerChameleonKey(false); };
  });

  if (!state || hidden || (!me && (!waiting || dismissed === state.round))) return null;
  const now = performance.now();
  const name = state.players.find((p) => p.peerId === state.chameleon)?.nickname ?? 'kameleon';
  const key = !isMobile && <kbd>{padHints ? '✚→' : '6'}</kbd>;
  const leave = () => { if (me) sendChameleon({ type: 'leave' }); setDismissed(state.round); };
  const done = state.goals.filter((g) => g.done).length;

  if (state.phase === 'lobby') return (
    <section className="race-card race-hud chameleon" aria-label="Kameleon">
      <div className="race-row"><VenetianMask size={18} /><strong className="race-name">Kameleon</strong><small>{state.players.length} os.</small></div>
      <p className="chameleon-rules">Jedna osoba udaje zwykłego kierowcę w ruchu Wrocławia. Reszta ma ją rozpoznać po stylu jazdy i stuknąć.</p>
      <p>{state.players.map((p) => p.nickname).join(', ')}</p>
      {error && <p role="alert">{error}</p>}
      <div className="race-row race-actions">
        <button type="button" className="race-cta" disabled={me !== null && state.players.length < 2} onClick={main}>
          {!me ? 'Dołącz' : state.players.length < 2 ? 'Czekam na drugą osobę' : 'Start'} {key}
        </button>
        <button type="button" onClick={leave}>{me ? 'Rezygnuję' : 'Nie teraz'}</button>
      </div>
    </section>
  );

  if (state.phase === 'finished') {
    const { closest } = state.result!;
    return (
      <section className="race-card race-hud chameleon" aria-label="Wynik rundy">
        <strong className="race-count race-good">{winner[state.result!.ending]}</strong>
        <p>{story(state, name)}</p>
        {closest && <p><Eye size={13} /> Najbliżej, nie wiedząc o tym: <strong>{closest.nickname}</strong>, {metres(closest.distance)}</p>}
        {state.players.some((p) => p.mistakes > 0) && (
          <p>Pomyłki: {state.players.filter((p) => p.mistakes > 0).map((p) => `${p.nickname} ${p.mistakes}×`).join(', ')}</p>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="race-row race-actions">
          <button type="button" className="race-cta" onClick={main}>{me ? 'Rewanż' : 'Dołącz'} {key}</button>
          {me && <button type="button" onClick={onOpenMap}><MapIcon size={14} /> Trasa</button>}
          <button type="button" onClick={leave}>{me ? 'Wracam do siebie' : 'Zamknij'}</button>
        </div>
      </section>
    );
  }

  const start = state.huntAt - now;
  const penalty = penaltyLeft();
  return (
    <section className={`race-card race-hud chameleon ${hiding ? 'hiding' : ''}`} aria-label="Runda kameleona">
      <div className="race-row">
        <VenetianMask size={18} />
        <strong className="race-name">{hiding ? 'Jesteś kameleonem' : `Znajdź: ${name}`}</strong>
        {running && <time>{clock(state.endAt - Math.max(now, state.huntAt))}</time>}
      </div>
      {state.phase === 'prepare' && <p>Rejon: {AREAS[state.area].name}. Czekam na wszystkich…</p>}
      {running && start > 0 && <strong className="race-count">{hiding ? `Wmieszaj się! ${Math.ceil(start / 1000)}` : `Ruszasz za ${Math.ceil(start / 1000)}`}</strong>}
      {hiding ? (
        <>
          <Goals goals={state.goals} me={pose} onPick={guide} />
          {allDone(state.goals) && <p className="race-good">Adresy zaliczone. Wytrwaj do końca czasu.</p>}
          {limit !== null && <p>Ruch jedzie tu do {limit} km/h</p>}
          {idle !== 'fine' && <p role="alert">{idle === 'warn' ? 'Ruszaj: tak długi postój cię zdradzi' : 'Stoisz bez powodu: szukający widzą twój rejon'}</p>}
          {state.hint?.why === 'away' && <p role="alert">To już poza rejonem: wracaj w okrąg na mapie</p>}
        </>
      ) : (
        <>
          {penalty > 0 && <strong className="race-count chameleon-bad">Pomyłka: stoisz {Math.ceil(penalty / 1000)} s</strong>}
          {running && start <= 0 && <p>Stuknij podejrzane auto wyraźnie, nie otarciem. Pomyłka to mandat i postój.</p>}
          {running && <p className={done ? 'race-good' : ''}>Kameleon zaliczył adresy: {done} z {state.goals.length}</p>}
          {state.hint && <p role="alert">{state.hint.why === 'idle' ? 'Kameleon gdzieś stoi' : 'Kameleon wyjechał z rejonu'}: czerwony okrąg na mapie{pose && `, ${metres(Math.hypot(state.hint.x - pose.x, state.hint.z - pose.z))} stąd`}</p>}
        </>
      )}
      <div className="race-row race-actions">
        <button type="button" onClick={onOpenMap}><MapIcon size={14} /> Mapa</button>
        <button type="button" onClick={() => { if (sure) leave(); else setSure(true); }}>{sure ? 'Na pewno?' : 'Opuść rundę'}</button>
      </div>
    </section>
  );
}
