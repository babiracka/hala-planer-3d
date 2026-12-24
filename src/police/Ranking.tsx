import React, { useSyncExternalStore } from 'react';
import type { RecordBook } from '../utils/speedRecords';

/** The fastest at one place: a speed camera or an average speed check */
export const Ranking: React.FC<{ book: RecordBook; place: number; rows?: number; format?: (kmh: number) => string }> = ({ book, place, rows = 5, format = String }) => {
  useSyncExternalStore(book.subscribe, book.version);
  const list = book.of(place);
  if (!list.length) return <p className="police-empty">Nikt tu jeszcze nie przejechał. Pobij pierwszy rekord.</p>;
  // Our own row always shows, further down too
  const shown = list.map((r, i) => ({ r, nth: i + 1 })).filter(({ r, nth }) => nth <= rows || r.me);
  return (
    <ol className="police-ranking">
      {shown.map(({ r, nth }) => (
        <li key={`${r.me}-${r.name}`} className={r.me ? 'me' : ''}>
          <b>{nth}.</b><span>{r.me ? 'Ty' : r.name}<small>{r.car}</small></span><strong>{format(r.kmh)} km/h</strong>
        </li>
      ))}
    </ol>
  );
};
