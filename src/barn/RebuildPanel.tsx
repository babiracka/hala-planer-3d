import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, X } from 'lucide-react';
import { useModalPanel } from '../economy/useModalPanel';
import { funds, isEconomyOn, pay, zl } from '../economy/wallet';
import { CATALOG, type SceneObject } from '../types';
import { isEngineStage, workLeft } from '../assembly/state';
import { setBench } from '../assembly/store';
import { AimBar, type AimBarHandle } from './AimBar';
import { PLACES } from './places';
import { dayText, STEPS } from './wreck';

interface Props {
  car: SceneObject;
  onStep: () => void;
  /** The engine is paid for and comes in pieces: putting it together (assembly/) finishes that step */
  onEngine: () => void;
  onClose: () => void;
  showToast: (text: string) => void;
}

/** The next step of a rebuild: what it costs, and something to do with one button */
export const RebuildPanel: React.FC<Props> = ({ car, onStep, onEngine, onClose, showToast }) => {
  const panel = useModalPanel(onClose);
  const go = useRef<HTMLButtonElement>(null);
  const bar = useRef<AimBarHandle>(null);
  const { place, day, step } = car.barn!;
  const job = STEPS[step];
  const [busy, setBusy] = useState(false);
  const [hits, setHits] = useState(0);
  const engine = isEngineStage(car);
  const left = engine && car.parts ? workLeft(car) : null;

  // A friend may have done it meanwhile
  useEffect(() => { setBusy(false); setHits(0); }, [step]);
  useEffect(() => { go.current?.focus(); }, [step, busy]);

  const begin = (): void => {
    if (funds() < job.price) return showToast('Za mało pieniędzy na części');
    if (engine) {
      if (pay(job.price, 'Remont: silnik')) onEngine();
      return;
    }
    setHits(0);
    setBusy(true);
  };
  const act = (): void => {
    if (job.game === 'aim' && !bar.current?.hit()) return;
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
          <p>{engine ? 'Silnik po remoncie przyjeżdża w częściach. Złóż go sam: blok, tłoki, głowica i cała reszta.' : job.about}</p>
          {left ? (
            <>
              {left.off && <p>Brakuje: {left.off}</p>}
              {left.loose && <p>Luźne: {left.loose}</p>}
              <button type="button" ref={go} onClick={() => { setBench({ wrench: true }); onClose(); }}>Weź klucz i składaj</button>
            </>
          ) : !busy ? <button type="button" ref={go} onClick={begin}>{isEconomyOn() ? 'Kup części i do roboty' : 'Do roboty'}</button> : (
            <>
              {job.game === 'aim' ? <AimBar ref={bar} /> : <div className="barn-bar"><span style={{ left: 0, width: `${(hits / job.goal) * 100}%` }} /></div>}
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
