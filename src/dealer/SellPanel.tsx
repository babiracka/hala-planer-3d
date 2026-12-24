import React from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useModalPanel } from '../economy/useModalPanel';
import { useWallet, zl } from '../economy/wallet';
import { CATALOG, type SceneObject } from '../types';
import { LOT } from './lot';
import { bidFor } from './selling';

/** What the lot gives for the car we came in. It is gone for good, so it asks */
export const SellPanel: React.FC<{ car: SceneObject; onClose: () => void; onSell: (price: number) => void }> = ({ car, onClose, onSell }) => {
  const panel = useModalPanel(onClose);
  const { on } = useWallet();
  const { price, reasons } = bidFor(car);
  return createPortal(
    <div className="order-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="order-panel dealer-panel" role="dialog" aria-modal="true" aria-label="Sprzedaż auta" tabIndex={-1} ref={panel}>
        <header>
          <h2>{LOT.name} skupuje</h2>
          <button type="button" className="order-close" onClick={onClose} aria-label="Zamknij"><X size={20} /></button>
        </header>
        <article>
          <h3>{car.label || CATALOG[car.kind].name} <b>{on ? zl(price) : 'za uścisk dłoni'}</b></h3>
          {reasons.length > 0 ? <ul className="dealer-faults">{reasons.map((r) => <li key={r}>{r}</li>)}</ul> : <p>„Panie, igła. Sam bym jeździł.”</p>}
          <p>Auto zniknie z hali na dobre.</p>
          <div className="dealer-checks">
            <button type="button" onClick={onClose}>Zostaje u mnie</button>
            <button type="button" className="order-drop" onClick={() => onSell(price)}>{on ? `Sprzedaj za ${zl(price)}` : 'Oddaj auto'}</button>
          </div>
        </article>
      </div>
    </div>,
    document.body
  );
};
