import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { isStolen } from '../economy/theft';
import { funds, pay, useWallet, zl } from '../economy/wallet';
import { checkCustomPlate, plateOf } from '../plates/plates';
import { CATALOG, isKartKind, type SceneObject } from '../types';
import { resetMobileDriveInput } from '../utils/mobileControls';
import { acquireUiModal } from '../utils/uiModal';
import type { Office } from './offices';
import { PLATE_PRICE } from './price';
import '../gambling/gambling.css';
import './office.css';

/** Somebody else's car gets no plates of ours, and a kart has none */
const canHavePlates = (o: SceneObject): boolean => CATALOG[o.kind].category === 'car' && !isKartKind(o.kind) && !isStolen(o.id);

interface Props {
  office: Office;
  objects: SceneObject[];
  editObjects: (edit: (prev: SceneObject[]) => SceneObject[]) => SceneObject[];
  onClose: () => void;
}

/** Window 3: a number of one's own for any of the player's cars */
export const PlatePanel: React.FC<Props> = ({ office, objects, editObjects, onClose }) => {
  const wallet = useWallet();
  const cars = useMemo(() => objects.filter(canHavePlates), [objects]);
  const [carId, setCarId] = useState<string | null>(null);
  const [text, setText] = useState('D0 ');
  const [done, setDone] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const car = cars.find((c) => c.id === carId) ?? cars[0];
  const checked = car ? checkCustomPlate(text, car.kind) : null;
  const plate = checked && 'plate' in checked ? checked.plate : null;
  const error = checked && 'error' in checked ? checked.error : null;
  const same = car !== undefined && plate === plateOf(car);
  const poor = wallet.on && funds() < PLATE_PRICE;

  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const release = acquireUiModal();
    if (document.pointerLockElement) document.exitPointerLock?.();
    resetMobileDriveInput();
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      close.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      release();
    };
  }, []);

  const order = (e: React.FormEvent) => {
    e.preventDefault();
    if (!car || !plate || same || !pay(PLATE_PRICE, `Tablice ${plate}`)) return;
    editObjects((prev) => prev.map((o) => (o.id === car.id ? { ...o, plate } : o)));
    setDone(`${car.label}: od teraz ${plate}. Następny!`);
  };

  return createPortal(
    <div className="gamble-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="gamble-panel office-panel" role="dialog" aria-modal="true" aria-label="Tablice indywidualne" tabIndex={-1} ref={panel}>
        <header>
          <h2>Tablice indywidualne<small>{office.name}, {office.address}</small></h2>
          <button type="button" className="gamble-close" onClick={onClose} aria-label="Wyjdź"><X size={20} /></button>
        </header>
        {!car ? <p className="office-empty">Nie masz auta, na które można wydać tablice.</p> : (
          <form onSubmit={order}>
            <label>Auto
              <select value={car.id} onChange={(e) => { setCarId(e.target.value); setDone(null); }}>
                {cars.map((c) => <option key={c.id} value={c.id}>{c.label} ({plateOf(c)})</option>)}
              </select>
            </label>
            <label>Nowy numer
              <input
                value={text} maxLength={9} autoComplete="off" autoCapitalize="characters" spellCheck={false}
                onChange={(e) => { setText(e.target.value); setDone(null); }}
                // The game listens for letters too
                onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); }}
              />
            </label>
            <div className="office-plate" aria-hidden="true"><i>PL</i><b>{plate ?? (text.trim().toUpperCase() || ' ')}</b></div>
            <p className="office-note" role="status">
              {done ?? (same ? 'To auto już ma ten numer.' : error ?? (poor ? `Brakuje pieniędzy: tablice kosztują ${zl(PLATE_PRICE)}.` : 'Numer w porządku. Tablice od ręki.'))}
            </p>
            <button type="submit" className="office-buy" disabled={!plate || same || poor}>
              Zamów tablice{wallet.on && `, ${zl(PLATE_PRICE)}`}
            </button>
          </form>
        )}
      </div>
    </div>,
    document.body
  );
};
