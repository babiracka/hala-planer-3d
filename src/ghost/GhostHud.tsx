import { isDeadTrabant } from '../barn/trabant';
import React, { useEffect, useRef, useState } from 'react';
import { Flag, Ghost, RotateCcw, Send, X } from 'lucide-react';
import { CATALOG, isKartKind, type SceneObject } from '../types';
import { showCityNotice } from '../city/cityNotice';
import { policeBlock } from '../police/jail';
import { usePadHints } from '../utils/gamepad';
import { INTERACT, useInteract } from '../utils/interact';
import { detectMobileDevice, resetMobileDriveInput } from '../utils/mobileControls';
import { acquireUiModal, isUiModalOpen } from '../utils/uiModal';
import type { GhostRun } from './format';
import { endChallenge, getGhostView, ghostAction, ghostDriver, readChallengeLink, setGhostView, useGhostView } from './ghostStore';
import { gapText, getPlace, resultText } from './places';
import './ghost.css';

/** A run that nobody raced against offers its link for so long (ms) */
const OFFER_MS = 14_000;
const MESSAGE_MS = 6000;

const isTyping = (el: EventTarget | null): boolean =>
  el instanceof HTMLElement && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable);

/** The phone's own list of apps, or the clipboard */
async function send(run: GhostRun, url: string): Promise<void> {
  if (detectMobileDevice() && navigator.share) {
    try {
      await navigator.share({ title: 'Pobij mnie!', text: `${getPlace(run.place)?.name}: ${resultText(run.place, run.timeMs)}. Pobij mnie!`, url });
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    setGhostView({ message: 'Link do wyzwania skopiowany. Wklej go znajomym' });
  } catch {
    // Last resort, as for the link with the layout
    window.prompt('Skopiuj link do wyzwania:', url);
  }
}

interface Props {
  /** In the world, not in the planner */
  active: boolean;
  /** Not while coming back after a refresh */
  ready: boolean;
  cars: readonly SceneObject[];
  drivingCarId: string | null;
  nickname: string;
  onDrive: (carId: string) => void;
}

export const GhostHud: React.FC<Props> = ({ active, ready, cars, drivingCarId, nickname, onDrive }) => {
  const { challenge, asked, going, running, gap, result, message } = useGhostView();
  const padHints = usePadHints();
  useEffect(() => { ghostDriver.nick = nickname.trim().slice(0, 20) || 'Gracz'; }, [nickname]);

  useEffect(() => {
    const read = () => void readChallengeLink();
    read();
    // A link pasted into a tab with the game already in it does not reload the page
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setGhostView({ message: null }), MESSAGE_MS);
    return () => window.clearTimeout(timer);
  }, [message]);
  // `run` and not `result`, which is replaced once its link is ready
  const offered = result && result.gap === null ? result.run : null;
  useEffect(() => {
    if (!offered) return;
    const timer = window.setTimeout(() => { if (getGhostView().result?.run === offered) setGhostView({ result: null }); }, OFFER_MS);
    return () => window.clearTimeout(timer);
  }, [offered]);
  // The car could not be taken (somebody drives it, it stands on a lift): the game has said why
  useEffect(() => {
    if (!going) return;
    const timer = window.setTimeout(() => { if (getGhostView().going) setGhostView({ going: null, asked: true }); }, 4000);
    return () => window.clearTimeout(timer);
  }, [going]);

  const drive = (carId: string) => {
    const why = policeBlock();
    if (why) return showCityNotice(why);
    setGhostView({ asked: false, going: carId, result: null });
    if (carId !== drivingCarId) onDrive(carId);
  };
  const again = () => (drivingCarId ? drive(drivingCarId) : setGhostView({ asked: true, result: null }));
  const sendResult = () => {
    if (!result?.url) return;
    void send(result.run, result.url);
    if (result.gap === null) setGhostView({ result: null });
  };

  const act = () => {
    const action = ghostAction();
    if (action === 'send') sendResult();
    else if (action === 'again') again();
  };
  // Only over a result: a challenge waiting for its start stays on the screen for as long as it takes
  const eActs = useInteract('ghost', INTERACT.ghost, active && !asked && !going && drivingCarId && result ? act : null);

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (!active || e.repeat || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isUiModalOpen() || isTyping(e.target)) return;
    // A focused button does its own thing
    if (e.code === 'Enter' && !(e.isTrusted && e.target instanceof HTMLButtonElement)) {
      act();
    } else if (e.code === 'KeyN' && result) setGhostView({ result: null });
  };
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const yes = <kbd>{padHints ? '✚↑' : eActs ? 'E' : 'Enter'}</kbd>;
  const close = result && (
    <button type="button" className="ghost-close" onClick={() => setGhostView({ result: null })} aria-label="Zamknij" title="Zamknij (N)"><X size={16} /></button>
  );
  const sendButton = (label: string, key: boolean) => (
    <button type="button" className={key ? 'btn-emerald small' : 'btn-secondary small'} disabled={!result?.url} onClick={sendResult}>
      <Send size={14} /><span>{label}</span>{key && yes}
    </button>
  );
  const againButton = (label: string, key: boolean) => (
    <button type="button" className={key ? 'btn-emerald small' : 'btn-secondary small'} onClick={again}>
      <RotateCcw size={14} /><span>{label}</span>{key && yes}
    </button>
  );

  return (
    <>
      {asked && ready && challenge && <Question run={challenge} cars={cars} drivingCarId={drivingCarId} onStart={drive} />}
      {message && <div className="ghost-message" role="status">{message}</div>}
      {active && !asked && (result || (challenge && !going)) && (
        <section className={`ghost-card ${running && !result ? 'racing' : ''}`} aria-label="Wyzwanie z linku">
          {result ? (
            <>
              <h3><Flag size={15} /> {getPlace(result.run.place)?.name}{close}</h3>
              <p role="status">
                {result.gap === null ? 'Twój czas: ' : result.gap < 0 ? `Wygrana o ${gapText(result.gap).slice(1)}! Ty: ` : `Przegrana o ${gapText(result.gap).slice(1)}. Ty: `}
                <strong>{resultText(result.run.place, result.run.timeMs)}</strong>
              </p>
              <div className="ghost-buttons">
                {result.gap === null ? sendButton('Wyślij wyzwanie', true)
                  : result.gap < 0 ? <>{sendButton('Odeślij', true)}{againButton('Jeszcze raz', false)}</>
                    : againButton('Jeszcze raz', true)}
              </div>
            </>
          ) : challenge && (
            <>
              <h3>
                <Ghost size={15} /> {challenge.nick}: {resultText(challenge.place, challenge.timeMs)}
                <button type="button" className="ghost-close" onClick={endChallenge} aria-label="Zakończ wyzwanie" title="Zakończ wyzwanie"><X size={16} /></button>
              </h3>
              {running ? (
                <strong className={`ghost-gap ${gap === null ? '' : gap <= 0 ? 'ahead' : 'behind'}`} title="Różnica czasu do ducha">{gap === null ? '–' : gapText(gap)}</strong>
              ) : (
                <>
                  <p>Duch rusza, gdy przekroczysz linię startu</p>
                  <div className="ghost-buttons">{againButton('Na start', true)}</div>
                </>
              )}
            </>
          )}
        </section>
      )}
    </>
  );
};

/** The first car to suggest: the one we sit in, the ghost's own model, or anything that drives */
function suggest(run: GhostRun, cars: readonly SceneObject[], drivingCarId: string | null): number {
  const kart = isKartKind(run.kind);
  const tests: Array<(o: SceneObject) => boolean> = [
    (o) => o.id === drivingCarId, (o) => o.kind === run.kind, (o) => isKartKind(o.kind) === kart && o.kind !== 'bmw_f11_laweta',
  ];
  for (const test of tests) {
    const i = cars.findIndex(test);
    if (i >= 0) return i;
  }
  return 0;
}

const Question: React.FC<{
  run: GhostRun; cars: readonly SceneObject[]; drivingCarId: string | null; onStart: (carId: string) => void;
}> = ({ run, cars: all, drivingCarId, onStart }) => {
  // A dead Trabant never leaves its place
  const cars = all.filter((o) => !isDeadTrabant(o));
  const [picked, setPicked] = useState(() => cars[suggest(run, cars, drivingCarId)]?.id);
  const chosen = Math.max(0, cars.findIndex((o) => o.id === picked));
  const start = () => { if (cars[chosen]) onStart(cars[chosen].id); };

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.code];
    if (step) setPicked(cars[(chosen + step + cars.length) % cars.length]?.id);
    else if (e.code === 'Enter' || e.code === 'NumpadEnter') {
      if (e.isTrusted && e.target instanceof HTMLButtonElement) return e.stopImmediatePropagation();
      start();
    } else if (e.code === 'Escape') endChallenge();
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  useEffect(() => {
    const release = acquireUiModal();
    if (document.pointerLockElement) document.exitPointerLock?.();
    resetMobileDriveInput();
    const onKeyDown = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      release();
    };
  }, []);

  return (
    <div className="ghost-backdrop">
      <div className="ghost-question" role="dialog" aria-modal="true" aria-label="Wyzwanie">
        <Ghost size={34} />
        <h2>{run.nick} wykręcił {resultText(run.place, run.timeMs)}. Pobijesz?</h2>
        <p>{getPlace(run.place)?.name} · {CATALOG[run.kind].name}</p>
        <label>
          Twoje auto
          <select value={cars[chosen]?.id ?? ''} onChange={(e) => setPicked(e.target.value)}>
            {cars.map((o) => <option key={o.id} value={o.id}>{o.label} · {CATALOG[o.kind].name}</option>)}
          </select>
        </label>
        <div className="ghost-buttons">
          <button type="button" className="btn-secondary" onClick={endChallenge}>Nie teraz</button>
          <button type="button" className="btn-emerald" disabled={!cars.length} onClick={start}><Flag size={15} /><span>Ścigaj się</span></button>
        </div>
      </div>
    </div>
  );
};
