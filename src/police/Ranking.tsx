import React, { useSyncExternalStore } from 'react';
import { recordsOf, recordsVersion, subscribeRecords } from './radars';

/** The fastest passes of one speed camera */
export const Ranking: React.FC<{ radar: number; rows?: number }> = ({ radar, rows = 5 }) => {
  useSyncExternalStore(subscribeRecords, recordsVersion);
  const list = recordsOf(radar);
  if (!list.length) return <p className="police-empty">Nikt tu jeszcze nie przejechał. Pobij pierwszy rekord.</p>;
  // Our own row always shows, further down too
  const shown = list.map((r, i) => ({ r, place: i + 1 })).filter(({ r, place }) => place <= rows || r.me);
  return (
    <ol className="police-ranking">
      {shown.map(({ r, place }) => (
        <li key={`${r.me}-${r.name}`} className={r.me ? 'me' : ''}>
          <b>{place}.</b><span>{r.me ? 'Ty' : r.name}<small>{r.car}</small></span><strong>{r.kmh} km/h</strong>
        </li>
      ))}
    </ol>
  );
};
