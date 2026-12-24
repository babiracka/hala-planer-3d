import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, X } from 'lucide-react';
import { useModalPanel } from '../economy/useModalPanel';
import { funds, isEconomyOn, pay, zl } from '../economy/wallet';
import { CATALOG, type SceneObject } from '../types';
import { PLACES } from './places';
import { dayText, STEPS } from './wreck';

/** The spanner's pointer: this long from one end to the other (s), and the share of the bar that counts */
const SWEEP_S = 1.15;
const GREEN = 0.2;

interface Props {
  car: SceneObject;
  onStep: () => void;
  onClose: () => void;
  showToast: (text: string) => void;
}

/** The next step of a rebuild: what it costs, and something to do with one button */
export const RebuildPanel: React.FC<Props> = ({ car, onStep, onClose, showToast }) => {
  const panel = useModalPanel(onClose);
  const go = useRef<HTMLButtonElement>(null);
  const pointer = useRef<HTMLElement>(null);
  const { place, day, step } = car.barn!;
  const job = STEPS[step];
  const [busy, setBusy] = useState(false);
  const [hits, setHits] = useState(0);
  const [green, setGreen] = useState(0.4);
  const [missed, setMissed] = useState(false);
  const since = useRef(0);
  const where = (): number => {
    const t = ((performance.now() - since.current) / 1000 / SWEEP_S) % 2;
    return t < 1 ? t : 2 - t;
  };

  // A friend may have done it meanwhile
  useEffect(() => { setBusy(false); setHits(0); }, [step]);
  useEffect(() => { go.current?.focus(); }, [step, busy]);
  useEffect(() => {
    if (!busy || job.game !== 'aim') return;
    let frame = 0;
    const move = () => {
      if (pointer.current) pointer.current.style.left = `${where() * 100}%`;
      frame = requestAnimationFrame(move);
    };
    move();
    return () => cancelAnimationFrame(frame);
  }, [busy, job.game]);

  const begin = (): void => {
    if (funds() < job.price) return showToast('Za mało pieniędzy na części');
    since.current = performance.now();
    setHits(0);
    setMissed(false);
    setBusy(true);
  };
  const act = (): void => {
    if (job.game === 'aim') {
      const off = Math.abs(where() - green);
      setMissed(off > GREEN / 2);
      if (off > GREEN / 2) return;
      setGreen(0.15 + Math.random() * 0.7);
    }
    if (hits + 1 < job.goal) return setHits(hits + 1);
    if (!pay(job.price, `Remont: ${job.name.toLowerCase()}`)) { setBusy(false); return showToast('Za mało pieniędzy na części'); }
    setBusy(false);
    setHits(0);
    onStep();
  };

  return createPortal(
    <div className="order-backdrop barn-clear" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="order-panel barn-panel" role="dialog" aria-modal="true" aria-label="Odbudowa" tabIndex={-1} ref={panel}>
        <header>
          <h2>{CATALOG[car.kind].name}</h2>
          <button type="button" className="order-close" onClick={onClose} aria-label="Zamknij"><X size={20} /></button>
        </header>
        <ol className="barn-steps">
          {STEPS.map((s, i) => <li key={s.name} className={i < step ? 'done' : i === step ? 'now' : ''}>{i < step && <Check size={14} />}{s.name}</li>)}
        </ol>
        <article>
          <h3>{job.name} <b>{isEconomyOn() ? zl(job.price) : 'gratis'}</b></h3>
          <p>{job.about}</p>
          {!busy ? <button type="button" ref={go} onClick={begin}>{isEconomyOn() ? 'Kup części i do roboty' : 'Do roboty'}</button> : (
            <>
              {job.game === 'aim' ? (
                <div className={`barn-bar ${missed ? 'missed' : ''}`}>
                  <span style={{ left: `${(green - GREEN / 2) * 100}%`, width: `${GREEN * 100}%` }} />
                  <i ref={pointer} />
                </div>
              ) : <div className="barn-bar"><span style={{ left: 0, width: `${(hits / job.goal) * 100}%` }} /></div>}
              <button type="button" ref={go} className="barn-do" onClick={act}>{job.verb}{job.game === 'aim' && ` ${hits + 1}/${job.goal}`}</button>
              <p className="barn-how">{job.game === 'aim' ? 'Naciśnij, gdy wskaźnik jest na zielonym.' : 'Naciskaj szybko, aż pasek się zapełni.'}</p>
            </>
          )}
        </article>
        <footer>Znaleziony: {PLACES[place].village}, {dayText(day)}</footer>
      </div>
    </div>,
    document.body
  );
};
