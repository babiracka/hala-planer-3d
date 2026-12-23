import React, { useState, useSyncExternalStore } from 'react';
import { MapPin, Share2, X, Zap } from 'lucide-react';
import { clearGpsGoal, getGpsGoal, gpsCode, parseGpsCode, setGpsGoal, subscribeGps } from './navigation';
import type { Position } from './roads';
import { requestTeleport } from './teleport';

/** For the host of a room; `blocked` = why not now */
export interface TeleportOption { blocked: string | null }

export function GpsPanel({ center, distance, teleport, onClose }: {
  center: (p: Position) => void;
  distance: React.RefObject<HTMLSpanElement>;
  teleport: TeleportOption | null;
  onClose: () => void;
}) {
  const goal = useSyncExternalStore(subscribeGps, getGpsGoal);
  const [sharing, setSharing] = useState(false);
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');

  async function copy(p: Position) {
    const text = gpsCode(p);
    setCode(text);
    try {
      await navigator.clipboard.writeText(text);
      setMessage('Skopiowano. Wklej kod na czacie.');
    } catch {
      setMessage('Zaznacz i skopiuj kod z pola.');
    }
  }

  return <section className="gps-panel" aria-label="Nawigacja GPS">
    <div>
      {goal ? <>
        <button onClick={() => center(goal)} title="Pokaż cel"><MapPin size={15} />{goal.name}</button>
        <span ref={distance} />
        {teleport && <button disabled={teleport.blocked !== null} title={teleport.blocked ?? 'Przenieś się do celu'}
          onClick={() => { requestTeleport(goal); onClose(); }}><Zap size={15} />Teleportuj</button>}
        {teleport?.blocked && <small>{teleport.blocked}</small>}
        <button onClick={clearGpsGoal} aria-label="Usuń cel GPS" title="Usuń cel GPS"><X size={15} /></button>
      </> : <strong>GPS · Wybierz miejsce lub wskaż punkt na mapie</strong>}
      <button aria-expanded={sharing} title="Udostępnij lub wklej pinezkę" onClick={() => {
        setSharing(!sharing); setMessage(''); setCode('');
      }}><Share2 size={15} /> Kod</button>
    </div>
    {sharing && <>
      <form onSubmit={(e) => {
        e.preventDefault();
        const point = parseGpsCode(code);
        if (!point) return setMessage('Wklej kod GPS z obszaru gry.');
        setGpsGoal(point);
        center(point);
        setSharing(false);
      }}>
        {goal && <button type="button" onClick={() => copy(goal)}>Kopiuj cel</button>}
        <input aria-label="Kod GPS" value={code} maxLength={60} placeholder="Wklej kod GPS"
          onFocus={(e) => e.target.select()} onChange={(e) => { setMessage(''); setCode(e.target.value); }} />
        <button disabled={!code}>Ustaw</button>
      </form>
      {message && <small role="status">{message}</small>}
    </>}
  </section>;
}
