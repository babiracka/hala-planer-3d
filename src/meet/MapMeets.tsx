import React from 'react';
import { X } from 'lucide-react';
import { LOTS, type Lot } from './lots';
import { startMeet, useInRoom, useMeet } from './meet';
import '../police/police.css';
import '../speedzone/zones.css';

/** On the big map: the car parks to choose from */
export const MapMeets: React.FC<{ from: { x: number; z: number } | null; onShow: (lot: Lot) => void; onClose: () => void; onStarted: () => void }> = ({ from, onShow, onClose, onStarted }) => {
  const inRoom = useInRoom();
  const meet = useMeet();
  return (
    <section className="police-map-card zone-card" aria-label="Czwartkowy spot">
      <header><strong>Czwartkowy spot</strong><button type="button" onClick={onClose} aria-label="Zamknij"><X size={16} /></button></header>
      {!inRoom ? (
        <p>Na spot potrzebna jest ekipa. Wejdź do pokoju ze znajomymi albo stwórz własny, a potem wróć tu po parking.</p>
      ) : meet ? (
        <p>Spot już trwa: {LOTS[meet.lot].name}. Następny można zwołać, gdy się skończy.</p>
      ) : (
        <>
          <p>Wybierz parking. Cały pokój dostanie powiadomienie i cel w GPS.</p>
          <ul className="zone-list">
            {LOTS.map((lot, i) => (
              <li key={lot.name}>
                <button type="button" onMouseEnter={() => onShow(lot)} onFocus={() => onShow(lot)} onClick={() => { startMeet(i); onStarted(); }}>
                  <span>{lot.name}{lot.note && <small>{lot.note}</small>}{from && <small>{(Math.hypot(lot.x - from.x, lot.z - from.z) / 1000).toFixed(1).replace('.', ',')} km stąd</small>}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
};
