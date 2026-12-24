import React from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { CATALOG } from '../types';
import { localPlayerPose } from '../utils/playerPresence';
import { acceptOrder, colorName, CONDITIONS, dropOrder, getOffers, useOrder } from './orders';
import { useModalPanel } from './useModalPanel';
import { zl } from './wallet';

export const clock = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** What Zenek needs today, or the one we work on */
export const OrderPanel: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const panel = useModalPanel(onClose);
  const { order, left } = useOrder();
  const offers = order ? [] : getOffers(localPlayerPose.x, localPlayerPose.z);
  return createPortal(
    <div className="order-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="order-panel" role="dialog" aria-modal="true" aria-label="Zlecenia Zenka" tabIndex={-1} ref={panel}>
        <header>
          <h2>Zlecenia Zenka</h2>
          <button type="button" className="order-close" onClick={onClose} aria-label="Zamknij"><X size={20} /></button>
        </header>
        {order ? (
          <article>
            <h3>{CATALOG[order.kind].name}</h3>
            <p>Kolor: {colorName(order)}. Ostatnio: {order.area}. Zostało {clock(left)}.</p>
            <p><strong>{CONDITIONS[order.condition].name}</strong>: {CONDITIONS[order.condition].text}.</p>
            <button type="button" className="order-drop" onClick={dropOrder}>Zrezygnuj</button>
          </article>
        ) : offers.length ? offers.map((o) => (
          <article key={o.key}>
            <h3>{CATALOG[o.kind].name} <b>{zl(o.pay)}</b></h3>
            <p>Kolor: {colorName(o)}. Ostatnio: {o.area}. Masz {CONDITIONS[o.condition].minutes} min.</p>
            <p><strong>{CONDITIONS[o.condition].name}</strong>: {CONDITIONS[o.condition].text}.</p>
            <button type="button" onClick={() => { acceptOrder(o); onClose(); }}>Biorę to</button>
          </article>
        )) : <p className="order-none">Nic na dziś. Bez ruchu ulicznego nie ma czego kraść, a jeśli jest włączony, zajrzyj za chwilę.</p>}
        <footer>Inne auto tego samego modelu też się nada. Kolor nie ma znaczenia.</footer>
      </div>
    </div>,
    document.body
  );
};
