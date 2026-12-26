import React, { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { CATALOG, SceneObject } from '../../types';
import {
  getPaintBayCarId,
  getPaintBayRepairedCarId,
  getPaintPreview,
  requestPaintMist,
  setPaintPreview,
  subscribePaintBay,
} from '../../utils/paintContainer';
import { patchTuning } from '../../utils/carTuning';
import { usePadHints } from '../../utils/gamepad';
import { PAINT_FINISHES, PaintFinish } from '../../utils/paintFinish';
import { useManualGearbox } from '../../utils/gearboxSettings';
import { getPoliceView } from '../../police/policeStore';
import { isUiModalOpen } from '../../utils/uiModal';
import { colorName, sameColor, useWanted } from '../../police/memory';
import './PaintShopPanel.css';

const PAINT_COLORS = [
  { hex: '#c9252d', name: 'Czerwień rajdowa' },
  { hex: '#e8630a', name: 'Pomarańcz' },
  { hex: '#f2c200', name: 'Żółć' },
  { hex: '#8cd17d', name: 'Miętowa zieleń' },
  { hex: '#1f6b3a', name: 'Zieleń brytyjska' },
  { hex: '#0e9aa7', name: 'Turkus' },
  { hex: '#1e5296', name: 'Niebieski' },
  { hex: '#5b2a86', name: 'Fiolet' },
  { hex: '#d9468f', name: 'Róż' },
  { hex: '#f1f4f8', name: 'Biel' },
  { hex: '#8b939c', name: 'Srebrny' },
  { hex: '#111318', name: 'Czerń' },
];

/** Keys 1–9 and 0 pick the first ten colours, Z / X step through all of them, I steps through the finishes */
const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

interface Props {
  /** The car we are driving */
  car: SceneObject;
  isMobile: boolean;
  onUpdateObject: (id: string, patch: Partial<SceneObject>) => void;
}

/** Colour and finish menu shown while our car stands in the paint container */
export const PaintShopPanel: React.FC<Props> = ({ car, isMobile, onUpdateObject }) => {
  const bayCarId = useSyncExternalStore(subscribePaintBay, getPaintBayCarId);
  const open = bayCarId === car.id;
  const repaired = useSyncExternalStore(subscribePaintBay, getPaintBayRepairedCarId) === car.id;
  const preview = useSyncExternalStore(subscribePaintBay, getPaintPreview);
  const savedColor = car.color ?? CATALOG[car.kind].defaultColor;
  const savedFinish: PaintFinish = car.tuning?.paintFinish ?? 0;
  const current = preview?.color ?? savedColor;
  const finish = preview?.finish ?? savedFinish;
  const lookedFor = useWanted(car);
  const changed = current !== savedColor || finish !== savedFinish;
  const padHints = usePadHints();
  const manualGearbox = useManualGearbox();
  const pickerRef = useRef<HTMLInputElement>(null);

  /** Try a paint on: only this client sees it until it is confirmed */
  const tryOn = useCallback(
    (color: string, nextFinish: PaintFinish) => setPaintPreview({ carId: car.id, color, finish: nextFinish }),
    [car.id]
  );

  const confirm = useCallback(() => {
    if (!changed) return;
    onUpdateObject(car.id, { color: current, tuning: patchTuning(car.tuning, { paintFinish: finish }, car.id) });
    setPaintPreview(null);
    requestPaintMist(current);
  }, [changed, car.id, car.tuning, current, finish, onUpdateObject]);

  // Switching to the planner or leaving the car also drops an unconfirmed paint
  useEffect(() => () => setPaintPreview(null), [car.id]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || isUiModalOpen()) return;
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      // The answers to the police are digits too
      if (getPoliceView().talk) return;
      if (e.code === 'KeyI') {
        e.preventDefault();
        tryOn(current, ((finish + 1) % PAINT_FINISHES.length) as PaintFinish);
        return;
      }
      if (e.code === 'Enter') {
        e.preventDefault();
        confirm();
        return;
      }
      let idx = DIGITS.indexOf(e.key);
      if (e.code === 'KeyZ' || e.code === 'KeyX') {
        const at = PAINT_COLORS.findIndex((c) => c.hex === current);
        const dir = e.code === 'KeyX' ? 1 : -1;
        idx = at < 0 ? (dir > 0 ? 0 : PAINT_COLORS.length - 1) : (at + dir + PAINT_COLORS.length) % PAINT_COLORS.length;
      }
      if (idx < 0) return;
      e.preventDefault();
      // Elsewhere the digits give back a test car, move furniture or join a tandem
      if (e.code.startsWith('Digit')) e.stopImmediatePropagation();
      tryOn(PAINT_COLORS[idx].hex, finish);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, current, finish, tryOn, confirm]);

  // A focused colour input counts as typing and would block the driving keys
  useEffect(() => {
    const input = pickerRef.current;
    if (!open || !input) return;
    const release = () => input.blur();
    input.addEventListener('change', release);
    window.addEventListener('keydown', release, true);
    return () => {
      input.removeEventListener('change', release);
      window.removeEventListener('keydown', release, true);
    };
  }, [open]);

  const notice = repaired && (
    <div className="paint-shop-notice" role="status">
      Auto naprawione
    </div>
  );
  if (!open) return notice || null;

  return (
    <>
      {notice}
      <div className={`paint-shop ${isMobile ? 'is-mobile' : ''}`} role="dialog" aria-label="Lakiernia">
        <div className="paint-shop-head">
          <strong>Lakiernia</strong>
          <span>{car.label}</span>
        </div>
        {lookedFor && (
          <div className="paint-shop-wanted" role="status">
            {current === savedColor
              ? `Policja szuka tego auta. Każdy kolor inny niż ${colorName(lookedFor.color)} kończy sprawę.`
              : sameColor(current, lookedFor.color) ? 'Za podobny do starego, policja dalej pozna auto.' : 'Tego koloru policja nie szuka.'}
          </div>
        )}
        <div className="paint-shop-swatches">
          {PAINT_COLORS.map((c) => (
            <button
              key={c.hex}
              type="button"
              className={`paint-shop-swatch ${c.hex === current ? 'is-active' : ''}`}
              style={{ backgroundColor: c.hex }}
              title={c.name}
              aria-label={c.name}
              aria-pressed={c.hex === current}
              // Keep focus off the button, or Space (handbrake) would press it again
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => tryOn(c.hex, finish)}
            />
          ))}
          <label className="paint-shop-custom" title="Własny kolor">
            <span>Własny</span>
            <input ref={pickerRef} type="color" value={current} onChange={(e) => tryOn(e.target.value, finish)} />
          </label>
        </div>
        <div className="paint-shop-finishes" role="group" aria-label="Rodzaj lakieru">
          {PAINT_FINISHES.map((f, i) => (
            <button
              key={f.label}
              type="button"
              className={`paint-shop-finish ${i === finish ? 'is-active' : ''}`}
              title={f.hint}
              aria-pressed={i === finish}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => tryOn(current, i as PaintFinish)}
            >
              <span className={`paint-shop-sample is-finish-${i}`} style={{ '--paint': current } as React.CSSProperties} />
              {f.label}
            </button>
          ))}
        </div>
        <div className="paint-shop-hint">{PAINT_FINISHES[finish].hint}</div>
        <div className="paint-shop-actions">
          <button
            type="button"
            className="paint-shop-confirm"
            disabled={!changed}
            onMouseDown={(e) => e.preventDefault()}
            onClick={confirm}
          >
            {changed ? 'Lakieruj' : 'Tak jest teraz'}
          </button>
          {changed && (
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setPaintPreview(null)}>
              Cofnij
            </button>
          )}
        </div>
        {changed && <div className="paint-shop-hint">Podgląd. Wyjazd bez lakierowania zostawia stary lakier.</div>}
        {!isMobile && (
          <div className="paint-shop-keys">
            {padHints ? (
              <>
                <kbd>✚←</kbd>/<kbd>✚→</kbd> poprzedni / następny kolor · <kbd>✚↑</kbd> rodzaj lakieru ·{' '}
                <kbd>✚↓</kbd> lakieruj · <kbd>X</kbd> kamera
                {manualGearbox && (
                  <>
                    {' '}· <kbd>LT</kbd> wyjazd tyłem
                  </>
                )}
              </>
            ) : (
              <>
                <kbd>1</kbd>–<kbd>0</kbd> kolor · <kbd>Z</kbd>/<kbd>X</kbd> poprzedni / następny · <kbd>I</kbd> rodzaj lakieru ·{' '}
                <kbd>Enter</kbd> lakieruj · <kbd>C</kbd> kamera · <kbd>Esc</kbd> mysz
                {manualGearbox && (
                  <>
                    {' '}· <kbd>S</kbd> wyjazd tyłem
                  </>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </>
  );
};
