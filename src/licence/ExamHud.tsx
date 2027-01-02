import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { GraduationCap, OctagonX } from 'lucide-react';
import { useRace, type RaceStore } from '../race/RaceStore';
import { usePadHints } from '../utils/gamepad';
import { INTERACT, useInteract } from '../utils/interact';
import { isUiModalOpen } from '../utils/uiModal';
import { AI_NAME } from './aiExaminer';
import {
  breakExamOff, EXAM_FEE, EXAMINER_FAULTS, FAULTS, getExamView, isExaminer, noteExaminerFault, pressExaminerBrake, pressExamKey, setExamRacing,
  stepExam, stopExam, subscribeExam, type ExamView, type Fault, type Sheet,
} from './exam';
import { POINTS_LIMIT, useLicence } from './licence';
import { ActSlot } from '../components/ui/ActSlot';
import './licence.css';
import { WorldAct } from '../interact/WorldAct';
import { EXAM_SIGN } from './route';

const BRAKE_KEYS = ['Space', 'KeyS', 'ArrowDown'];
/** Breaking off takes two presses (ms) */
const SURE_MS = 3000;
const PAD_KEYS = ['✚↑', '✚→', '✚↓', '✚←', 'RB'];

const isTyping = (t: EventTarget | null): boolean => {
  const el = t as HTMLElement | null;
  return Boolean(el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable));
};
const metres = (m: number): string => (m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${m} m`);

const FaultList: React.FC<{ faults: Array<[Fault, number]>; brakes: number; empty: string }> = ({ faults, brakes, empty }) => (
  <ul className="exam-faults">
    {!faults.length && <li>{empty}</li>}
    {faults.map(([f, n]) => <li key={f} className="bad"><span>{FAULTS[f].text}</span><strong>{n}×</strong></li>)}
    {brakes > 0 && <li><span>Hamulec egzaminatora</span><strong>{brakes}×</strong></li>}
  </ul>
);

const SheetCard: React.FC<{ sheet: Sheet; closeKey: string }> = ({ sheet, closeKey }) => (
  <section className={`exam-sheet ${sheet.passed ? 'passed' : 'failed'}`} role="status">
    <h3>Arkusz egzaminacyjny</h3>
    <p className="exam-stamp">{sheet.passed ? 'POZYTYWNY' : 'NEGATYWNY'}</p>
    <p>{sheet.reason}</p>
    {sheet.comment && <p className="exam-line">„{sheet.comment}”</p>}
    <dl>
      {sheet.driver && <><dt>Kierowca</dt><dd>{sheet.driver}</dd></>}
      <dt>Egzaminator</dt><dd>{sheet.examiner ?? 'Komputer'}</dd>
    </dl>
    <FaultList faults={sheet.faults} brakes={sheet.brakes} empty="Bez żadnego błędu" />
    {sheet.passed && !sheet.driver && <p className="exam-good">{sheet.restored ? 'Prawo jazdy wraca, punkty karne wyzerowane' : 'Punkty karne wyzerowane'}</p>}
    <button type="button" onClick={pressExamKey}>Zamknij{closeKey && <kbd>{closeKey}</kbd>}</button>
  </section>
);

const ExaminerPanel: React.FC<{ judging: NonNullable<ExamView['judging']>; sure: boolean; onStop: () => void; isMobile: boolean }> = ({ judging, sure, onStop, isMobile }) => {
  const padHints = usePadHints();
  const keys = (key: string, pad: string) => !isMobile && <kbd>{padHints ? pad : key}</kbd>;
  const brake = (on: boolean) => (e: React.PointerEvent) => { e.preventDefault(); pressExaminerBrake(on); };
  return (
    <section className="exam-panel" aria-label="Panel egzaminatora">
      <header><strong>Egzaminujesz: {judging.driver}</strong><span>{metres(judging.left)}</span></header>
      <div className="exam-buttons">
        {EXAMINER_FAULTS.map((f, i) => {
          const n = judging.faults.find(([g]) => g === f)?.[1] ?? 0;
          return (
            <button key={f} type="button" className={n ? 'noted' : ''} onClick={(e) => { e.currentTarget.blur(); noteExaminerFault(f); }}>
              {keys(String(i + 1), PAD_KEYS[i])}<span>{FAULTS[f].text}</span>{n > 0 && <strong>{n}×</strong>}
            </button>
          );
        })}
      </div>
      <div className="exam-pedals">
        <button
          type="button" className={`exam-brake ${judging.braking ? 'on' : ''}`} onPointerDown={brake(true)} onPointerUp={brake(false)}
          onPointerCancel={brake(false)} onPointerLeave={brake(false)} onContextMenu={(e) => e.preventDefault()}
        >HAMULEC {keys('Spacja', 'LT')}</button>
        <button type="button" className="exam-stop" onClick={(e) => { e.currentTarget.blur(); onStop(); }}>
          {sure ? 'Na pewno?' : 'Przerwij egzamin'} {keys('0', 'B')}
        </button>
      </div>
      <p>Drugi raz ten sam błąd kończy egzamin</p>
    </section>
  );
};

interface Props { active: boolean; /** Taking a picture: the test goes on, unseen */ hidden: boolean; isMobile: boolean; raceStore: RaceStore; localPeerId: string | null }

/** The driving test (exam.ts): the offer at the test centre, the driver's card, the examiner's panel and the sheet at the end */
export const ExamHud: React.FC<Props> = ({ active, hidden, isMobile, raceStore, localPeerId }) => {
  const { state } = useRace(raceStore);
  const racer = state?.drivers.find((d) => d.peerId === localPeerId);
  const racing = !!racer && (state!.phase === 'countdown' || state!.phase === 'running') && (racer.status === 'joined' || racer.status === 'racing');
  useEffect(() => { setExamRacing(racing); }, [racing]);

  const view = useSyncExternalStore(subscribeExam, getExamView);
  const { points } = useLicence();
  const padHints = usePadHints();
  const [sure, setSure] = useState(false);
  const sureTimer = useRef(0);
  const stop = useRef(() => {});
  stop.current = () => {
    window.clearTimeout(sureTimer.current);
    if (sure) { breakExamOff(); setSure(false); return; }
    setSure(true);
    sureTimer.current = window.setTimeout(() => setSure(false), SURE_MS);
  };

  useEffect(() => {
    if (!active) return;
    let frame = 0;
    const loop = () => {
      frame = requestAnimationFrame(loop);
      stepExam();
    };
    loop();
    return () => {
      cancelAnimationFrame(frame);
      stopExam();
    };
  }, [active]);

  // Before the game's own listeners: the examiner's keys do nothing else
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (isUiModalOpen() || isTyping(e.target) || e.metaKey || e.ctrlKey) return;
      if (isExaminer()) {
        const fault = /^Digit[1-5]$/.test(e.code) ? EXAMINER_FAULTS[Number(e.code[5]) - 1] : null;
        if (BRAKE_KEYS.includes(e.code)) pressExaminerBrake(true);
        else if (fault) { if (!e.repeat) noteExaminerFault(fault); }
        else if (e.code === 'Digit0') { if (!e.repeat) stop.current(); }
        else return;
      } else if (e.code !== 'Digit4' || e.repeat || !pressExamKey()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const onKeyUp = (e: KeyboardEvent) => { if (BRAKE_KEYS.includes(e.code)) pressExaminerBrake(false); };
    const letGo = () => pressExaminerBrake(false);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', letGo);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', letGo);
    };
  }, [active]);

  const eActs = useInteract('exam', INTERACT.exam, active && !hidden && (view.sheet || view.offer?.ready) ? pressExamKey : null);

  if (!active || hidden) return null;
  const { offer, driving, judging, sheet } = view;
  const key = isMobile ? '' : padHints ? '✚→' : eActs ? 'E' : '4';
  return (
    <>
      {offer && (
        <WorldAct id="exam" at={EXAM_SIGN} icon={GraduationCap} label={offer.ready ? `Zdawaj (${EXAM_FEE} zł)` : 'Egzamin wymaga ruchu ulicznego'} disabled={!offer.ready}
          title={`Egzamin · punkty karne ${points} z ${POINTS_LIMIT}`} run={pressExamKey} keyLabel="E"><ActSlot>
          <div className="fuel-prompt rescue-prompt" role="status">
            <GraduationCap size={18} />
            {!offer.ready
              ? <span>Egzamin wymaga włączonego ruchu ulicznego</span>
              : <span><strong>Egzamin na prawo jazdy</strong> ({EXAM_FEE} zł). Punkty karne: {points} z {POINTS_LIMIT}{key && <>. Naciśnij <kbd>{key}</kbd></>}</span>}
            {offer.ready && isMobile && <button type="button" className="fuel-hold" onClick={pressExamKey}>Zdawaj</button>}
          </div>
        </ActSlot></WorldAct>
      )}
      {driving && (
        <section className={`exam-card ${driving.braked ? 'braked' : ''}`} role="status">
          <h3><GraduationCap size={16} /> Egzamin <span>{driving.task ? 'Plac' : metres(driving.left)}</span></h3>
          {driving.braked && <p className="exam-braking"><OctagonX size={16} /> Egzaminator hamuje!</p>}
          {driving.line && <p className="exam-line">„{driving.line}”</p>}
          <FaultList faults={driving.faults} brakes={driving.brakes} empty="Na razie bez błędów" />
          <p>Egzaminator: {driving.examiner ?? AI_NAME}</p>
          {driving.task && <p className="exam-task">{driving.task}</p>}
          <p>{driving.task ? 'Potem trasa po mieście.' : 'Jedź trasą z GPS.'} Wysiadasz = rezygnujesz</p>
        </section>
      )}
      {judging && <ExaminerPanel judging={judging} sure={sure} onStop={() => stop.current()} isMobile={isMobile} />}
      {sheet && <SheetCard sheet={sheet} closeKey={key} />}
    </>
  );
};
