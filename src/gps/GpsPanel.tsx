import React, { useState, useSyncExternalStore } from 'react';
import { MapPin, Share2, Volume2, VolumeX, X, Zap } from 'lucide-react';
import { requestTeleport } from '../travel/teleport';
import { getTravel, subscribeTravel } from '../travel/travel';
import { clearGpsGoal, getGpsGoal, gpsCode, parseGpsCode, setGpsGoal, subscribeGps } from './navigation';
import type { Position } from './roads';
import { isGpsVoiceOn, subscribeGpsVoice, toggleGpsVoice } from './voice';

export function GpsPanel({ center, distance, canTeleport, onClose }: {
  center: (p: Position) => void;
  distance: React.RefObject<HTMLSpanElement>;
  /** The host of a room or whoever plays alone, in the walkthrough */
  canTeleport: boolean;
  onClose: () => void;
}) {
  const goal = useSyncExternalStore(subscribeGps, getGpsGoal);
  const { blocked } = useSyncExternalStore(subscribeTravel, getTravel);
  const voice = useSyncExternalStore(subscribeGpsVoice, isGpsVoiceOn);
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

  function teleport() {
    if (!goal) return;
    requestTeleport({ x: goal.x, z: goal.z, onArrive: () => { if (getGpsGoal() === goal) clearGpsGoal(); } });
    onClose();
  }

  return <section className="gps-panel" aria-label="Nawigacja GPS">
    <div>
      {goal ? <>
        <button onClick={() => center(goal)} title="Pokaż cel"><MapPin size={15} />{goal.name}</button>
        <span ref={distance} />
        {canTeleport && <button disabled={blocked !== null} title={blocked ?? 'Przenieś się do celu'} onClick={teleport}>
          <Zap size={15} />Teleportuj
        </button>}
        <button onClick={clearGpsGoal} aria-label="Usuń cel GPS" title="Usuń cel GPS"><X size={15} /></button>
      </> : <strong>GPS · Wybierz miejsce lub wskaż punkt na mapie</strong>}
      <button aria-pressed={voice} aria-label="Głos GPS" title={voice ? 'Wyłącz głos GPS' : 'Włącz głos GPS'} onClick={toggleGpsVoice}>
        {voice ? <Volume2 size={15} /> : <VolumeX size={15} />}
      </button>
      <button aria-expanded={sharing} title="Udostępnij lub wklej pinezkę" onClick={() => {
        setSharing(!sharing); setMessage(''); setCode('');
      }}><Share2 size={15} /> Kod</button>
    </div>
    {canTeleport && goal && blocked && <small>{blocked}</small>}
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
