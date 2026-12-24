import React from 'react';
import { X } from 'lucide-react';
import { EVENTS } from './catalog';
import { clock } from './EventHud';
import {
  amIn, answerEvent, cancelEvent, canEnter, defOf, secondsLeft, setAuto, startBlock, startEvent, useEvents,
} from './events';
import { heldBy } from './hold';
import { isInRoom, isLeader } from './world';
import '../police/police.css';
import '../speedzone/zones.css';
import './events.css';

/** On the big map: what is on, and for the leader of the room the list to start one from */
export const MapEvents: React.FC<{ onClose: () => void; onStarted: () => void }> = ({ onClose, onStarted }) => {
  const { ev, auto } = useEvents();
  const leader = isLeader();
  const held = heldBy();
  const left = secondsLeft();
  return (
    <section className="police-map-card zone-card" aria-label="Wydarzenia">
      <header><strong>Wydarzenia</strong><button type="button" onClick={onClose} aria-label="Zamknij"><X size={16} /></button></header>
      {held && !ev && <p>Teraz gracie w tryb „{held}”. Wydarzenia wrócą, gdy się skończy.</p>}
      {ev ? (
        <>
          <p><strong>{defOf(ev).name}</strong>{ev.phase === 'offer' ? `, start za ${clock(Math.max(0, left))}` : ev.phase === 'run' ? ', trwa' : ', koniec'}. {defOf(ev).text(ev.p)}</p>
          {defOf(ev).detail && <p>{defOf(ev).detail!(ev.p)}</p>}
          <div className="event-buttons">
            {amIn(ev) ? ev.phase !== 'result' && <button type="button" onClick={() => answerEvent(false)}>Wypisz się</button>
              : canEnter(ev) ? <button type="button" className="event-yes" onClick={() => { answerEvent(true); onStarted(); }}>{ev.phase === 'run' ? 'Dołącz' : 'Biorę udział'}</button>
              : <p>Zapisy są już zamknięte.</p>}
            {leader && ev.phase !== 'result' && <button type="button" onClick={cancelEvent}>Odwołaj</button>}
          </div>
        </>
      ) : !held && (
        <>
          <p>{isInRoom() ? 'Co jakiś czas gra sama zaprasza cały pokój do wspólnej zabawy. Kto nie chce, jedzie dalej.'
            : 'W pokoju ze znajomymi gra sama ogłasza wspólne zabawy. Gdy jeździsz bez ekipy, czasem zaproponuje rajd.'}</p>
          <ul className="zone-list">
            {EVENTS.map((def, i) => {
              const block = startBlock(i);
              return (
                <li key={def.name}>
                  <button type="button" disabled={!leader || block !== null} onClick={() => { startEvent(i); onStarted(); }}>
                    <span>{def.name}<small>{def.text(0)}</small>{leader && block && <small>{block}</small>}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {!leader && <p>Zacząć od razu może prowadzący pokój.</p>}
        </>
      )}
      {leader && <label className="event-auto"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Ogłaszaj wydarzenia automatycznie</label>}
    </section>
  );
};
