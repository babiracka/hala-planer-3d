import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useModalPanel } from '../economy/useModalPanel';
import { CATALOG, type SceneObject } from '../types';
import { assetUrl } from '../utils/assetUrl';
import { PLACES } from './places';
import { lookAtClue, ownId, searchCircle, useBarns, useClueCount } from './progress';
import { dayText, DONE } from './wreck';

interface Props {
  objects: readonly SceneObject[];
  onClose: () => void;
  /** A car once towed home that is not in this hall */
  onBring: (place: number) => void;
}

/** The clues so far, one at a time: a picture and what somebody says */
export const CluePanel: React.FC<Props> = ({ objects, onClose, onBring }) => {
  const panel = useModalPanel(onClose);
  const barns = useBarns();
  const count = useClueCount();
  // A new clue goes first, then the one we were after, unless that has been found
  const [at, setAt] = useState(() => {
    if (count > barns.seen) return count - 1;
    if (!barns.found[barns.active]) return Math.min(barns.active, count - 1);
    const next = PLACES.findIndex((_, i) => i < count && !barns.found[i]);
    return next < 0 ? barns.active : next;
  });
  useEffect(() => lookAtClue(at), [at]);
  const place = PLACES[at];
  const found = barns.found[at];
  const here = objects.some((o) => o.id === ownId(at));
  const spec = CATALOG[place.kind];
  const done = Object.values(barns.found).filter((f) => f.step >= DONE).length;
  return createPortal(
    <div className="order-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="order-panel barn-panel" role="dialog" aria-modal="true" aria-label="Auta w stodołach" tabIndex={-1} ref={panel}>
        <header>
          <h2>Auta w stodołach</h2>
          <button type="button" className="order-close" onClick={onClose} aria-label="Zamknij"><X size={20} /></button>
        </header>
        <figure>
          <img src={assetUrl(`barns/${at + 1}.jpg`)} alt={`Stodoła, wskazówka ${at + 1}`} width={960} height={540} />
          <figcaption>„{place.says}” <cite>{place.who}</cite></figcaption>
        </figure>
        <article>
          {found ? (
            <p><strong>{spec.name}</strong>: {place.village}, {dayText(found.day)}. {found.step >= DONE ? 'Odbudowany.' : here || found.home ? 'Czeka na dalszy ciąg remontu.' : 'Został w stodole, trzeba po niego wrócić.'}</p>
          ) : (
            <p>{searchCircle() ? 'Na dużej mapie jest już zaznaczona okolica. Im dłużej szukasz, tym jest mniejsza.' : 'Znajdź to miejsce. Jeśli szukanie się przeciągnie, duża mapa podpowie okolicę.'} Jedź z pustą lawetą.</p>
          )}
          {found?.home && !here && <button type="button" onClick={() => onBring(at)}>Postaw go w hali</button>}
        </article>
        <footer className="barn-pages">
          {count > 1 && <button type="button" onClick={() => setAt((at + count - 1) % count)} aria-label="Poprzednia wskazówka"><ChevronLeft size={20} /></button>}
          <span>Wskazówka {at + 1} z {count} · odbudowane {done} z {PLACES.length}</span>
          {count > 1 && <button type="button" onClick={() => setAt((at + 1) % count)} aria-label="Następna wskazówka"><ChevronRight size={20} /></button>}
        </footer>
        {count < PLACES.length && <p className="barn-more">Następna wskazówka: po znalezieniu auta albo za odkrycie kolejnych okolic.</p>}
      </div>
    </div>,
    document.body
  );
};
