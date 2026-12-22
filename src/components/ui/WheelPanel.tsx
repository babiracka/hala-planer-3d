import React, { useEffect, useRef, useState } from 'react';
import { ShipWheel, X } from 'lucide-react';
import { setCalibrating, startPolling } from '../../utils/gamepad';
import { acquireUiModal } from '../../utils/uiModal';
import {
  forgetWheel,
  MIN_TURN,
  saveWheel,
  setWheelTurn,
  useWheelStatus,
  WHEEL_CONTROLS,
  WheelCapture,
  WheelControl,
  WheelDraft,
  wheelRaw,
} from '../../utils/wheel';
import './WheelPanel.css';

const STEPS: Record<WheelControl, { text: string; required?: boolean }> = {
  steerLeft: { text: 'Skręć do końca w lewo i wróć na środek', required: true },
  steerRight: { text: 'Skręć do końca w prawo i wróć na środek', required: true },
  throttle: { text: 'Wciśnij gaz do końca i puść', required: true },
  brake: { text: 'Wciśnij hamulec do końca i puść', required: true },
  clutch: { text: 'Wciśnij sprzęgło do końca i puść' },
  shiftUp: { text: 'Łopatka: bieg w górę' },
  shiftDown: { text: 'Łopatka: bieg w dół' },
  handbrake: { text: 'Hamulec ręczny (przycisk lub dźwignia)' },
  exit: { text: 'Przycisk: wsiadanie i wysiadanie' },
  camera: { text: 'Przycisk: zmiana kamery' },
};

/** Live bars, written straight to the DOM: no React render per frame */
const Preview: React.FC<{ turn: number }> = ({ turn }) => {
  const steer = useRef<HTMLSpanElement>(null);
  const gas = useRef<HTMLSpanElement>(null);
  const brake = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const s = Math.max(-1, Math.min(1, wheelRaw.steer / turn));
      if (steer.current) steer.current.style.left = `${50 + s * 48}%`;
      if (gas.current) gas.current.style.width = `${wheelRaw.throttle * 100}%`;
      if (brake.current) brake.current.style.width = `${wheelRaw.brake * 100}%`;
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [turn]);
  return (
    <div className="wheel-preview">
      <span>Skręt</span>
      <div className="wheel-bar"><span ref={steer} className="wheel-bar-pin" /></div>
      <span>Gaz</span>
      <div className="wheel-bar"><span ref={gas} className="wheel-bar-fill gas" /></div>
      <span>Hamulec</span>
      <div className="wheel-bar"><span ref={brake} className="wheel-bar-fill brake" /></div>
    </div>
  );
};

const Calibration: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const [step, setStep] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const draft = useRef<WheelDraft>({});
  const control = WHEEL_CONTROLS[step];

  useEffect(() => {
    setCalibrating(true);
    return () => setCalibrating(false);
  }, []);

  const next = () => {
    if (step + 1 < WHEEL_CONTROLS.length) return setStep(step + 1);
    saveWheel(draft.current);
    startPolling();
    onDone();
  };
  const nextRef = useRef(next);
  nextRef.current = next;

  useEffect(() => {
    delete draft.current[control];
    const capture = new WheelCapture(control, draft.current);
    let raf = 0;
    const watch = () => {
      const found = capture.poll(performance.now());
      if (found) {
        draft.current[control] = found;
        nextRef.current();
        return;
      }
      raf = requestAnimationFrame(watch);
    };
    raf = requestAnimationFrame(watch);
    return () => cancelAnimationFrame(raf);
  }, [control, attempt]);

  return (
    <>
      <div className="wheel-step" aria-live="polite">
        <small>Krok {step + 1} z {WHEEL_CONTROLS.length}</small>
        <strong>{STEPS[control].text}</strong>
      </div>
      <div className="wheel-row">
        <button className="btn-secondary small" disabled={step === 0} onClick={() => setStep(step - 1)}>Wstecz</button>
        <button className="btn-secondary small" onClick={() => setAttempt(attempt + 1)}>Powtórz krok</button>
        {!STEPS[control].required && <button className="btn-secondary small" onClick={next}>Pomiń</button>}
      </div>
    </>
  );
};

const WheelDialog: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { calibrated, turn } = useWheelStatus();
  const [calibrating, setCalibratingStep] = useState(false);

  useEffect(() => {
    document.exitPointerLock?.();
    return acquireUiModal();
  }, []);
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const percent = Math.round(turn * 100);
  return (
    <div className="wheel-panel" role="dialog" aria-label="Ustawienia kierownicy">
      <div className="wheel-head">
        <strong>Kierownica</strong>
        <button className="icon-btn" onClick={onClose} title="Zamknij (Esc)" aria-label="Zamknij"><X size={15} /></button>
      </div>
      {calibrating ? (
        <Calibration onDone={() => setCalibratingStep(false)} />
      ) : (
        <>
          {calibrated ? (
            <>
              <Preview turn={turn} />
              <label className="wheel-turn">
                <span>Pełny skręt po {percent}% obrotu</span>
                <input
                  type="range"
                  min={MIN_TURN * 100}
                  max={100}
                  step={5}
                  value={percent}
                  onChange={(e) => setWheelTurn(Number(e.target.value) / 100)}
                />
                <small>Mniej = czulej. Kierownica 900°: {Math.round((turn * 900) / 2)}° w każdą stronę.</small>
              </label>
            </>
          ) : (
            <p>Obróć kierownicą i wciśnij raz każdy pedał. Potem ustaw ją prosto, puść pedały i zacznij.</p>
          )}
          <div className="wheel-row">
            <button className={calibrated ? 'btn-secondary small' : 'btn-emerald small'} onClick={() => setCalibratingStep(true)}>
              {calibrated ? 'Skalibruj ponownie' : 'Zacznij kalibrację'}
            </button>
            {calibrated && <button className="btn-secondary small" onClick={forgetWheel}>Usuń</button>}
          </div>
        </>
      )}
    </div>
  );
};

/** Steering wheel button (only while one is plugged in) with calibration and sensitivity */
export const WheelPanel: React.FC = React.memo(() => {
  const { present, calibrated } = useWheelStatus();
  const [open, setOpen] = useState(false);
  const close = React.useCallback(() => setOpen(false), []);
  useEffect(() => {
    if (!present) setOpen(false);
  }, [present]);
  if (!present) return null;
  return (
    <>
      <button className={`wheel-pill ${calibrated ? '' : 'todo'}`} onClick={() => setOpen(true)} title="Ustawienia kierownicy">
        <ShipWheel size={13} />
        <span>{calibrated ? 'Kierownica' : 'Kierownica: ustaw'}</span>
      </button>
      {open && <WheelDialog onClose={close} />}
    </>
  );
});
