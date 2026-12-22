import React, { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { CATALOG, SceneObject } from '../../types';
import {
  getPaintBayCarId,
  getPaintBayRepairedCarId,
  requestPaintMist,
  subscribePaintBay,
} from '../../utils/paintContainer';
import { usePadHints } from '../../utils/gamepad';
import { useManualGearbox } from '../../utils/gearboxSettings';
import { isUiModalOpen } from '../../utils/uiModal';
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

/** Keys 1–9 and 0 pick the first ten colours, Z / X step through all of them */
const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

interface Props {
  /** The car we are driving */
  car: SceneObject;
  isMobile: boolean;
  onUpdateObject: (id: string, patch: Partial<SceneObject>) => void;
}

/** Colour menu shown while our car stands in the paint container */
export const PaintShopPanel: React.FC<Props> = ({ car, isMobile, onUpdateObject }) => {
  const bayCarId = useSyncExternalStore(subscribePaintBay, getPaintBayCarId);
  const open = bayCarId === car.id;
  const repaired = useSyncExternalStore(subscribePaintBay, getPaintBayRepairedCarId) === car.id;
  const current = car.color ?? CATALOG[car.kind].defaultColor;
  const padHints = usePadHints();
  const manualGearbox = useManualGearbox();
  const pickerRef = useRef<HTMLInputElement>(null);

  const paint = useCallback(
    (color: string) => {
      onUpdateObject(car.id, { color });
      requestPaintMist(color);
    },
    [car.id, onUpdateObject]
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || isUiModalOpen()) return;
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      let idx = DIGITS.indexOf(e.key);
      if (e.code === 'KeyZ' || e.code === 'KeyX') {
        const at = PAINT_COLORS.findIndex((c) => c.hex === current);
        const dir = e.code === 'KeyX' ? 1 : -1;
        idx = at < 0 ? (dir > 0 ? 0 : PAINT_COLORS.length - 1) : (at + dir + PAINT_COLORS.length) % PAINT_COLORS.length;
      }
      if (idx < 0) return;
      e.preventDefault();
      paint(PAINT_COLORS[idx].hex);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, current, paint]);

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
              onClick={() => paint(c.hex)}
            />
          ))}
          <label className="paint-shop-custom" title="Własny kolor">
            <span>Własny</span>
            <input ref={pickerRef} type="color" value={current} onChange={(e) => paint(e.target.value)} />
          </label>
        </div>
        {!isMobile && (
          <div className="paint-shop-keys">
            {padHints ? (
              <>
                <kbd>✚←</kbd>/<kbd>✚→</kbd> poprzedni / następny kolor
                {manualGearbox && (
                  <>
                    {' '}· <kbd>LT</kbd> wyjazd tyłem
                  </>
                )}
              </>
            ) : (
              <>
                <kbd>1</kbd>–<kbd>0</kbd> kolor · <kbd>Z</kbd>/<kbd>X</kbd> poprzedni / następny · <kbd>Esc</kbd> mysz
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
