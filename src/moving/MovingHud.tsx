import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Check, Hand, Package, PackageCheck, PackageOpen, X } from 'lucide-react';
import { useWallet, zl } from '../economy/wallet';
import { getTramView } from '../tramrace/tramStore';
import { usePadHints } from '../utils/gamepad';
import { INTERACT, useInteract } from '../utils/interact';
import { resetMobileDriveInput } from '../utils/mobileControls';
import { acquireUiModal, isUiModalOpen } from '../utils/uiModal';
import { TRAILERS } from '../utils/trailerTypes';
import { ActSlot } from '../components/ui/ActSlot';
import {
  cancelMoving, closeResult, doMovingAction, movingPlace, payText, repack, startMoving, stepMoving, toggleStrap, useMoving, type MovingView, type Result,
} from './moving';
import './moving.css';
import { WorldAct } from '../interact/WorldAct';

const STEP_MS = 120;
const RESULT_MS = 16_000;
const km = (m: number): string => `${(m / 1000).toFixed(1).replace('.', ',')} km`;
const gripText = (g: number): string => (g < 0.88 ? 'chybotliwe' : g < 1.15 ? 'tak sobie' : 'stoi pewnie');

const PackPanel: React.FC<{ pack: NonNullable<MovingView['packing']>; touch: boolean; onTrailer: (type: number) => void }> = ({ pack, touch, onTrailer }) => {
  const { on } = useWallet();
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const release = acquireUiModal();
    if (document.pointerLockElement) document.exitPointerLock?.();
    resetMobileDriveInput();
    panel.current?.querySelector<HTMLButtonElement>('.moving-items button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.code];
      const focused = document.activeElement;
      if (e.code === 'Escape') cancelMoving();
      else if (step) {
        const all = [...(panel.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
        const at = all.indexOf(focused as HTMLButtonElement);
        all[at < 0 ? 0 : (at + step + all.length) % all.length]?.focus();
      } else if (e.code === 'Enter' && !e.isTrusted) {
        // The pad's A: a real Enter clicks by itself
        if (focused instanceof HTMLButtonElement && panel.current?.contains(focused)) focused.click();
      } else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      release();
    };
  }, []);
  return createPortal(
    <div className="moving-pack" role="dialog" aria-modal="true" aria-label="Przeprowadzka" ref={panel}>
      <header>
        <h2>Przeprowadzka: {pack.to}</h2>
        <p>{km(pack.metres)} w linii prostej{on && <> · do <strong>{zl(pack.pay)}</strong>, jeśli wszystko dojedzie całe</>}</p>
      </header>
      <div className="moving-trailers" role="group" aria-label="Przyczepa">
        {TRAILERS.map((t, i) => (
          <button key={t.name} type="button" aria-pressed={i === pack.trailer} onClick={() => {
            if (i === pack.trailer) return;
            onTrailer(i);
            repack(i);
          }}>{t.name}</button>
        ))}
      </div>
      <p>{TRAILERS[pack.trailer].about[0].toUpperCase() + TRAILERS[pack.trailer].about.slice(1)}{on && <> · stawka {Math.round(TRAILERS[pack.trailer].pay * 100)}%</>}</p>
      <p className="moving-straps">Wybierz, co przypinasz. Wolne pasy: <strong>{pack.left} z {pack.straps}</strong></p>
      <div className="moving-items">
        {pack.items.map((it, i) => (
          <button key={i} type="button" aria-pressed={it.strapped} aria-disabled={!it.strapped && pack.left === 0} onClick={() => toggleStrap(i)}>
            <span>{it.name}<small>{gripText(it.grip)}</small></span>
            {it.strapped && <em><Check size={15} /> pas</em>}
          </button>
        ))}
      </div>
      <footer>
        <button type="button" className="moving-go" onClick={startMoving}>Ruszamy</button>
        <button type="button" onClick={cancelMoving}>Bez zlecenia</button>
      </footer>
      {!touch && <p className="moving-keys">Strzałki wybierają, Enter zatwierdza</p>}
    </div>,
    document.body
  );
};

const stateOf = (falls: number | null): string => (falls === null ? 'zgubiony' : falls === 0 ? 'cały' : falls === 1 ? 'obity' : `obity ×${falls}`);
const ResultCard: React.FC<{ result: Result; keyLabel: string | null }> = ({ result, keyLabel }) => {
  useEffect(() => {
    const timer = window.setTimeout(closeResult, RESULT_MS);
    return () => window.clearTimeout(timer);
  }, [result]);
  return (
    <section className="moving-result" role="status">
      <h2>Rozładowane: {result.to.name}</h2>
      <ul>
        {result.rows.map(({ name, falls }) => (
          <li key={name}><span>{name}</span><b className={falls === null ? 'lost' : falls ? 'bruised' : ''}>{stateOf(falls)}</b></li>
        ))}
      </ul>
      <p>{payText(result)}</p>
      <button type="button" onClick={closeResult}>Zamknij {keyLabel && <kbd>{keyLabel}</kbd>}</button>
    </section>
  );
};

/** The offer by the trailer, the packing list, how the load is doing, and the bill */
export const MovingHud: React.FC<{ active: boolean; touch: boolean; onTrailer: (type: number) => void }> = ({ active, touch, onTrailer }) => {
  const { action, packing, job, result } = useMoving();
  const pad = usePadHints();
  const keyLabel = touch ? null : pad ? '✚→' : '5';

  // Far from the furniture the offer stays on the screen all the way: E is for what is at hand
  const eActs = useInteract('moving', INTERACT.carry, active && action?.near && !packing && !result ? doMovingAction : null);

  // Not in the frame loop: a hidden tab has to go on telling the others what there is
  useEffect(() => {
    const timer = window.setInterval(stepMoving, STEP_MS);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Digit5' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isUiModalOpen()) return;
      const el = e.target as HTMLElement | null;
      if (el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable)) return;
      // The same key gives up a race against a tram: a friend's furniture waits until it is over (the button works)
      if (getTramView().run) return;
      if (result) closeResult();
      else doMovingAction();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, result]);

  if (!active) return null;
  if (packing) return <PackPanel pack={packing} touch={touch} onTrailer={onTrailer} />;
  if (result) return <ResultCard result={result} keyLabel={keyLabel} />;
  if (!job && !action) return null;
  return (
    <ActSlot>
      <div className="moving-hud">
        {job && (
          <div className="moving-job">
            <PackageOpen size={16} aria-hidden />
            <span><strong>{job.to}</strong> na przyczepie {job.deck}/{job.all}
              {job.road > 0 && <b className="lost"> · na drodze {job.road}</b>}
              {job.carried > 0 && <> · niesione {job.carried}</>}
            </span>
            {job.shaky && <span className={`moving-shaky ${job.loose >= 65 ? 'bad' : ''}`}>{job.shaky}: luz {job.loose}%</span>}
            {job.mine && <button type="button" className="moving-quit" aria-label="Porzuć zlecenie" title="Porzuć zlecenie" onClick={cancelMoving}><X size={14} /></button>}
          </div>
        )}
        {action && (
          <WorldAct id="moving" at={action.near ? movingPlace : null} icon={action.id === 'take' ? Hand : action.id === 'finish' ? PackageCheck : Package} label={action.text} run={doMovingAction} keyLabel={keyLabel ?? undefined}><button type="button" className={`moving-do ${action.near ? '' : 'far'}`} onClick={(e) => { e.currentTarget.blur(); doMovingAction(); }}>
            {action.text} {keyLabel && <kbd>{eActs && !pad ? 'E' : keyLabel}</kbd>}
          </button></WorldAct>
        )}
      </div>
    </ActSlot>
  );
};
