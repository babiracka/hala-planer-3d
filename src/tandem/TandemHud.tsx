import React, { useEffect, useRef, useState } from 'react';
import { Eye, Flag, Ghost, Trophy, Users, X } from 'lucide-react';
import { isInRound } from '../chameleon/round';
import { tandemPrize } from '../economy/rewards';
import { claimRace, earn } from '../economy/wallet';
import { holdEvents } from '../events/hold';
import { useRace, type RaceStore } from '../race/RaceStore';
import { requestTeleport, teleportBlock } from '../travel/teleport';
import type { ObjectKind } from '../types';
import { usePadHints } from '../utils/gamepad';
import { resetMobileDriveInput } from '../utils/mobileControls';
import { rig } from '../utils/trailer';
import { acquireUiModal, isUiModalOpen } from '../utils/uiModal';
import { COURSES, getCourse } from './courses';
import { goToStart } from './drive';
import { CHASE_MAX, driverTotal, LEAD_MAX, leaderOf, scoreTotal } from './engine';
import { offerTandemKey, TANDEM_KEY } from './key';
import { getRecord, noteResult } from './records';
import { act, currentMatch, leaveMatch, mySeat, setTandem, startSolo, useTandem, type TandemView } from './tandemStore';
import type { Fault, Score, TandemState } from './types';
import './tandem.css';

const FAULT: Record<Fault, string> = { spin: 'Obrót', off: 'Wyjazd poza tor', slow: 'Zatrzymanie', lost: 'Brak wyniku' };
const PARTS = { lead: ['Kąt', 'Płynność', 'Linia'], chase: ['Odległość', 'Kąt jak lider', 'Ruch jak lider'] } as const;

const isTyping = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable);
const blur = (e: React.MouseEvent) => { if (e.detail && e.target instanceof Element) e.target.closest('button')?.blur(); };

/** Why we cannot take part in the car we are in, or null */
function carBlock(carId: string | null, kind?: ObjectKind): string | null {
  if (!carId) return 'Najpierw wsiądź za kierownicę';
  if (kind === 'trabant') return 'To auto nie odpala, weź inne';
  if (isInRound()) return 'Trwa runda Kameleona';
  if (rig.exists && rig.hitch === carId) return 'Najpierw odczep przyczepę';
  return teleportBlock(carId, false);
}

/** What the key does now */
type Does = 'menu' | 'join' | 'start' | 'rematch' | null;
function doesNow(v: TandemView, driving: boolean): Does {
  const match = currentMatch(v);
  const seat = mySeat(v);
  if (v.menu || !driving || v.blocked) return null;
  if (match && match.id !== v.closed) {
    if (seat < 0) return match.phase === 'lobby' ? 'join' : null;
    if (match.phase === 'staging') return 'start';
    if (match.phase === 'finished') return 'rematch';
    if (match.phase !== 'lobby') return null;
  }
  return v.near && (!match || match.phase === 'finished' || (match.phase === 'lobby' && match.id === v.closed)) ? 'menu' : null;
}

interface Props {
  /** In the world, no map, workshop or room panel on top */
  active: boolean;
  drivingCarId: string | null;
  carKind?: ObjectKind;
  raceStore: RaceStore;
  localPeerId: string | null;
}

export const TandemHud: React.FC<Props> = ({ active, drivingCarId, carKind, raceStore, localPeerId }) => {
  const view = useTandem();
  const { error, menu } = view;
  const pad = usePadHints();
  const { state: race } = useRace(raceStore);
  const racing = !!race && race.phase !== 'finished' && race.drivers.some((d) => d.peerId === localPeerId);
  useEffect(() => setTandem({ blocked: racing }), [racing]);

  const match = currentMatch(view);
  const seat = mySeat(view);
  const does = active ? doesNow(view, drivingCarId !== null) : null;
  useEffect(() => { offerTandemKey(does !== null); return () => offerTandemKey(false); }, [does]);
  useEffect(() => {
    if (!error) return;
    const timer = window.setTimeout(() => setTandem({ error: null }), 5000);
    return () => window.clearTimeout(timer);
  }, [error]);
  usePrize(match, seat);
  const taken = seat >= 0 && match?.phase !== 'lobby' && match?.phase !== 'finished';
  useEffect(() => (taken ? holdEvents('Drift w parze') : undefined), [taken]);

  const press = (what: Does) => {
    if (what === 'menu') return setTandem({ menu: true });
    if (what === 'start') return goToStart();
    const why = carBlock(drivingCarId, carKind);
    if (why) return setTandem({ error: why });
    if (match && (what === 'join' || what === 'rematch')) act({ type: what, id: match.id });
  };
  const keys = useRef<() => void>(() => {});
  keys.current = () => press(does);
  useEffect(() => {
    if (!does) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== TANDEM_KEY || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isUiModalOpen() || isTyping(e.target)) return;
      keys.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [does]);

  if (!active && !menu) return null;
  const kbd = <kbd>{pad ? '✚→' : '7'}</kbd>;
  const place = match && getCourse(match.place);
  const shown = match && place && match.id !== view.closed;
  return (
    <>
      {menu && <Menu carId={drivingCarId} carKind={carKind} near={view.near} inRoom={view.me !== null} />}
      {error && <div className="ghost-message" role="alert">{error}</div>}
      {active && does === 'menu' && (
        <button type="button" className="travel-hint tandem-hint" onClick={(e) => { blur(e); press('menu'); }}>
          <i className="travel-icon"><Users size={15} /></i>
          <span><strong>Drift w parze</strong>{getCourse(view.near!)?.name}, {getCourse(view.near!)?.where}</span>
          {kbd}
        </button>
      )}
      {active && shown && seat >= 0 && <Live match={match} seat={seat} view={view} />}
      {active && shown && !(seat >= 0 && (match.phase === 'running' || match.phase === 'countdown')) && (
        <aside className="race-card race-hud tandem-card" aria-label="Drift w parze" onClick={blur}>
          <div className="race-row">
            {match.phase === 'finished' ? <Trophy size={15} /> : match.solo ? <Ghost size={15} /> : <Users size={15} />}
            <b>Drift w parze</b><span className="race-name">{place.name}</span>
            <button type="button" aria-label={seat >= 0 && match.phase !== 'finished' ? 'Zrezygnuj' : 'Zamknij'} onClick={leaveMatch}><X size={15} /></button>
          </div>
          <Body match={match} seat={seat} />
          <div className="race-row race-actions">
            {does === 'join' && <button type="button" className="race-cta" onClick={() => press('join')}><Flag size={14} /> Dołącz {kbd}</button>}
            {does === 'start' && <button type="button" onClick={() => press('start')}>Ustaw mnie na starcie {kbd}</button>}
            {does === 'rematch' && <button type="button" className="race-cta" onClick={() => press('rematch')}>{match.solo ? 'Jeszcze raz' : 'Rewanż'} {kbd}</button>}
            {seat < 0 && match.phase !== 'finished' && (
              <button type="button" onClick={() => requestTeleport({ x: place.watch.x, z: place.watch.z, places: () => [place.watch] }, 'Jedziesz na trybunę…')}><Eye size={14} /> Obejrzyj z bliska</button>
            )}
          </div>
        </aside>
      )}
    </>
  );
};

/** On the road there are two numbers and nothing else, besides the signal and what points have just been taken for */
const Live: React.FC<{ match: TandemState; seat: number; view: TandemView }> = ({ match, seat, view }) => {
  const [now, setNow] = useState(() => performance.now());
  const driving = match.phase === 'running' || match.phase === 'countdown';
  useEffect(() => {
    if (!driving) return;
    const timer = window.setInterval(() => setNow(performance.now()), 100);
    return () => window.clearInterval(timer);
  }, [driving]);
  if (!driving) return null;
  const left = match.at - now;
  const leads = leaderOf(match.run) === seat;
  if (left > -900) {
    return (
      <div className="tandem-count" role="status">
        <strong>{left > 0 ? Math.ceil(left / 1000) : 'START'}</strong>
        <span>{leads ? 'Prowadzisz: szeroki kąt, płynnie, po żółtych strefach' : 'Gonisz: trzymaj się blisko i rób to samo co lider'}</span>
      </div>
    );
  }
  const run = match.runs[match.run];
  const done = leads ? run?.lead : run?.chase;
  if (done) return <div className="tandem-count" role="status"><strong className="small">{done.fault ? `${FAULT[done.fault]}: 0 pkt` : `${scoreTotal(done)} pkt`}</strong></div>;
  return (
    <div className="tandem-live" aria-label="Odległość i kąt">
      <div className={view.gap !== null && view.gap <= 4 ? 'good' : ''}><strong>{view.gap === null ? '–' : view.gap.toFixed(1).replace('.', ',')}<small> m</small></strong><span>odległość</span></div>
      <div className={view.slip >= 25 ? 'good' : ''}><strong>{view.slip}<small>°</small></strong><span>kąt</span></div>
      {view.note && <mark role="status">{view.note}</mark>}
    </div>
  );
};

const Body: React.FC<{ match: TandemState; seat: number }> = ({ match, seat }) => {
  const { phase, drivers, run, runs, solo } = match;
  const leader = drivers[leaderOf(run)];
  const chaser = drivers[1 - leaderOf(run)];
  if (phase === 'lobby') {
    return seat >= 0 ? <p>Czekasz na drugą osobę. Zaproszenie widzą wszyscy w pokoju, dołącza się zza kierownicy.</p>
      : <p><b>{drivers[0].nickname}</b> szuka pary. Jeden prowadzi, drugi trzyma się jak najbliżej, potem zamiana.</p>;
  }
  const round = run >= 2 ? `Dogrywka, przejazd ${(run % 2) + 1} z 2` : `Przejazd ${(run % 2) + 1} z 2`;
  if (phase === 'staging' || phase === 'countdown' || phase === 'running') {
    return (
      <>
        <strong className="race-good">{round}</strong>
        <p>Prowadzi: <b>{leader.nickname}</b>. Goni: <b>{chaser.nickname}</b>.</p>
        {phase === 'staging' && (seat >= 0
          ? <p>{drivers[seat].ready ? `Czekasz, aż stanie ${drivers[1 - seat].nickname}.` : `Stań w ${leaderOf(run) === seat ? 'żółtym' : 'niebieskim'} polu przodem do trasy.`}</p>
          : <p>Ustawiają się na starcie.</p>)}
        {run > 0 && !solo && <Totals match={match} />}
      </>
    );
  }
  const last = runs.length - 1;
  return (
    <>
      {phase === 'finished' && <Outcome match={match} seat={seat} />}
      {phase === 'break' && <strong className="race-good">{run % 2 === 1 ? 'Remis! Zaraz dogrywka' : 'Zaraz zamiana ról'}</strong>}
      {!solo && <Totals match={match} />}
      {(phase === 'finished' ? [last - 1, last] : [last]).filter((i) => i >= 0 && (runs[i].lead || runs[i].chase)).map((i) => (
        <section className="tandem-run" key={i}>
          <Points score={runs[i].lead} who={drivers[leaderOf(i)].nickname} role="lead" />
          <Points score={runs[i].chase} who={drivers[1 - leaderOf(i)].nickname} role="chase" />
        </section>
      ))}
    </>
  );
};

const Points: React.FC<{ score: Score | null; who: string; role: 'lead' | 'chase' }> = ({ score, who, role }) => {
  if (!score) return null;
  const max = role === 'lead' ? LEAD_MAX : CHASE_MAX;
  return (
    <div>
      <h4><span>{who} · {role === 'lead' ? 'prowadzenie' : 'pogoń'}</span><b>{scoreTotal(score)}</b></h4>
      {score.fault ? <p className="bad">{FAULT[score.fault]}: przejazd za 0</p> : (
        <ul>
          {PARTS[role].map((name, i) => <li key={name}><span>{name}</span><i><b style={{ width: `${(score.parts[i] / max[i]) * 100}%` }} /></i><em>{score.parts[i]}/{max[i]}</em></li>)}
          {score.penalty > 0 && <li className="bad"><span>{role === 'lead' ? 'Celowe hamowanie' : 'Uderzenia w lidera'}</span><i /><em>−{score.penalty}</em></li>}
        </ul>
      )}
    </div>
  );
};

const Totals: React.FC<{ match: TandemState }> = ({ match }) => (
  <ol className="race-ranking">
    {match.drivers.map((d, i) => <li key={d.peerId} className={match.winner === i ? 'race-good' : ''}><span className="race-name">{d.nickname}</span><b>{driverTotal(match, i)} pkt</b></li>)}
  </ol>
);

const Outcome: React.FC<{ match: TandemState; seat: number }> = ({ match, seat }) => {
  const { winner, drivers, quit, solo, runs } = match;
  if (solo) {
    const fault = runs[0]?.lead?.fault;
    if (fault && runs.length === 1) return <p className="bad">Zerowy przejazd nie zostawia ducha do gonienia. Spróbuj jeszcze raz.</p>;
    const { pair, solo: best, chase } = getRecord(match.place);
    return <strong className="race-good">{solo === 'chase' ? `Pogoń: ${driverTotal(match, 0)} pkt (rekord ${chase})` : `Razem ${driverTotal(match, 0)}/200 pkt (rekord ${best}${pair ? `, w parze ${pair}` : ''})`}</strong>;
  }
  const left = quit && drivers.find((d) => d.peerId === quit)?.nickname;
  if (winner === null || winner < 0) return <strong className="race-good">Remis</strong>;
  return <strong className="race-good">{winner === seat ? 'Wygrywasz!' : `Wygrywa ${drivers[winner].nickname}`}{left && ` (${left} odpada)`}</strong>;
};

/** Once for each match, a reload shows the results again */
function usePrize(match: TandemState | null, seat: number): void {
  useEffect(() => {
    if (match?.phase !== 'finished' || seat < 0) return;
    const total = driverTotal(match, seat);
    if (match.solo === 'both') noteResult(match.place, 'solo', total);
    // An extra round would beat every record of two runs
    else if (!match.solo && match.runs.length === 2) noteResult(match.place, 'pair', total);
    const sum = tandemPrize(match, seat, total);
    if (sum > 0 && claimRace(`tandem:${match.id}`)) earn(sum, 'Drift w parze');
  }, [match, seat]);
}

/** In the panel of the room: from there one can go to a course from anywhere */
export const TandemRoomButton: React.FC<{ onDone: () => void }> = ({ onDone }) => (
  <button type="button" className="btn-secondary full" onClick={() => { onDone(); setTandem({ menu: true }); }}>
    <Users size={14} /><span>Drift w parze</span>
  </button>
);

const Menu: React.FC<{ carId: string | null; carKind?: ObjectKind; near: string | null; inRoom: boolean }> = ({ carId, carKind, near, inRoom }) => {
  const { room } = useTandem();
  const [place, setPlace] = useState(near ?? COURSES[0].id);
  const [row, setRow] = useState(0);
  const record = getRecord(place);
  const why = carBlock(carId, carKind);
  const close = () => setTandem({ menu: false });
  const busy = room !== null && room.phase !== 'finished' && !(room.phase === 'lobby' && mySeat() === 0);
  const options: Array<{ name: string; about: string; icon: React.ReactNode; go: () => void }> = [
    ...(inRoom && !busy ? [{ name: 'Zaproś do pary', about: 'dwa przejazdy z zamianą ról', icon: <Users size={16} />, go: () => { act({ type: 'create', place }); setTandem({ closed: null }); close(); } }] : []),
    { name: 'Sam', about: 'prowadzisz, a potem gonisz własnego ducha', icon: <Flag size={16} />, go: () => void startSolo(place, 'both') },
    ...(record.ghost ? [{ name: 'Goń najlepszego ducha', about: `Twój przejazd za ${record.lead} pkt`, icon: <Ghost size={16} />, go: () => void startSolo(place, 'chase') }] : []),
  ];
  const chosen = Math.min(row, options.length - 1);
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    const at = COURSES.findIndex((c) => c.id === place);
    if (e.code === 'ArrowDown' || e.code === 'ArrowUp') setRow((chosen + (e.code === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
    else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') setPlace(COURSES[(at + (e.code === 'ArrowRight' ? 1 : -1) + COURSES.length) % COURSES.length].id);
    else if (e.code === 'Escape' || e.code === TANDEM_KEY) close();
    else if (e.code === 'Enter' || e.code === 'NumpadEnter') {
      // A focused button does its own thing
      if (e.isTrusted && e.target instanceof HTMLButtonElement) return e.stopImmediatePropagation();
      if (!why && !e.repeat) options[chosen].go();
    } else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  useEffect(() => {
    const release = acquireUiModal();
    if (document.pointerLockElement) document.exitPointerLock?.();
    resetMobileDriveInput();
    const onKey = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', onKey, true);
    return () => { window.removeEventListener('keydown', onKey, true); release(); };
  }, []);
  return (
    <div className="ghost-backdrop" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="ghost-question tandem-menu" role="dialog" aria-modal="true" aria-label="Drift w parze">
        <h2>Drift w parze<button type="button" className="ghost-close" onClick={close} aria-label="Zamknij"><X size={18} /></button></h2>
        <p>Lider zbiera punkty za kąt, płynność i jazdę po żółtych strefach. Goniący za to, jak blisko i podobnie jedzie. Obrót albo wyjazd poza tor zeruje przejazd.</p>
        <div className="tandem-places">
          {COURSES.map((c) => (
            <button type="button" key={c.id} aria-pressed={c.id === place} onClick={() => setPlace(c.id)}><strong>{c.name}</strong><small>{c.where}</small></button>
          ))}
        </div>
        <div className="tandem-options">
          {options.map((o, i) => (
            <button type="button" key={o.name} className={i === chosen ? 'on' : ''} disabled={why !== null} onClick={o.go}>
              {o.icon}<span><strong>{o.name}</strong><small>{o.about}</small></span>
            </button>
          ))}
        </div>
        {why ? <p className="bad">{why}</p> : record.lead + record.chase > 0 && (
          <p>Rekordy: prowadzenie {record.lead}, pogoń {record.chase}{record.solo > 0 && `, sam ${record.solo}`}{record.pair > 0 && `, w parze ${record.pair}`}</p>
        )}
      </div>
    </div>
  );
};
