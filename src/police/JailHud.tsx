import React, { useEffect, useState } from 'react';
import { CarFront, Lock } from 'lucide-react';
import { acquireUiModal } from '../utils/uiModal';
import { localPlayerPose } from '../utils/playerPresence';
import { endJail, useJail } from './jail';

/** This far from the station nobody needs to be told the way any more (m) */
const GONE = 60;

/** After the arrest: black on the way, the time left in the cell, then where the car is */
export const JailHud: React.FC<{ active: boolean; seated: boolean }> = ({ active, seated }) => {
  const { phase, station, left, car } = useJail();
  const [fade, setFade] = useState(false);
  useEffect(() => {
    if (phase === 'ride') return acquireUiModal();
    if (phase !== 'cell') return;
    setFade(true);
    const timer = window.setTimeout(() => setFade(false), 900);
    return () => window.clearTimeout(timer);
  }, [phase]);
  useEffect(() => {
    if (phase !== 'free' || !station) return;
    if (seated) { endJail(); return; }
    const timer = window.setInterval(() => {
      if (Math.hypot(localPlayerPose.x - station.x, localPlayerPose.z - station.z) > GONE) endJail();
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase, station, seated]);
  if (!active || phase === 'off') return null;

  return (
    <>
      {phase === 'ride' ? <div className="jail-ride" role="status"><p>{station?.name}</p></div> : fade && <div className="jail-ride out" />}
      {phase === 'cell' && (
        <div className="jail-note" role="status"><Lock size={18} /><span><strong>Wypuszczą cię za {left} s</strong><small>{station?.name}</small></span></div>
      )}
      {phase === 'free' && (
        <div className="jail-note" role="status">
          <CarFront size={18} />
          <span><strong>Jesteś wolny</strong><small>{car ? 'Odbierz auto z parkingu, drzwi w głównej sali po lewej' : 'Wyjście jest w głównej sali'}</small></span>
        </div>
      )}
    </>
  );
};
