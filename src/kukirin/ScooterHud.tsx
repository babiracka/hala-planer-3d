import React, { useEffect, useRef, useState } from 'react';
import { Zap } from 'lucide-react';
import { onArrest } from '../police/police';
import { usePadHints } from '../utils/gamepad';
import { useScooterKey } from '../utils/interact';
import { localPlayerPose } from '../utils/playerPresence';
import { findScooter, getOffScooter, takeScooter } from './riders';
import { getScooter, useScooting } from './scooting';
import { ActSlot } from '../components/ui/ActSlot';
import './kukirin.css';

const CHECK_MS = 100;
/** An arm's length and a jump: they do not stand still (m) */
const REACH = 3;

interface Props {
  active: boolean;
  /** Taking a photo */
  hidden: boolean;
  /** Not in a car and not sitting anywhere */
  onFoot: boolean;
  /** A car or the sofa is within reach: F is for that, unless we ride */
  atHand: boolean;
  touch: boolean;
}

/** Taking a scooter from its rider, or one that lies about, and getting off it */
export const ScooterHud: React.FC<Props> = ({ active, hidden, onFoot, atHand, touch }) => {
  const pad = usePadHints();
  const riding = useScooting();
  const can = active && onFoot;
  const [near, setNear] = useState<'rider' | 'lying' | null>(null);
  const speed = useRef<HTMLSpanElement>(null);

  useEffect(() => { if (!can) getOffScooter(); }, [can]);
  useEffect(() => () => getOffScooter(), []);
  useEffect(() => {
    if (!can) { setNear(null); return; }
    const timer = window.setInterval(() => {
      const mine = getScooter();
      if (speed.current && mine) speed.current.textContent = `${Math.round(Math.abs(mine.speed) * 3.6)} km/h`;
      const found = mine || localPlayerPose.mode !== 'walk' ? null : findScooter(localPlayerPose.x, localPlayerPose.z, REACH);
      setNear(found && (found.fallen ? 'lying' : 'rider'));
    }, CHECK_MS);
    return () => window.clearInterval(timer);
  }, [can]);

  const act = () => {
    if (riding) { getOffScooter(); return; }
    const found = findScooter(localPlayerPose.x, localPlayerPose.z, REACH);
    if (found) takeScooter(found, localPlayerPose.x, localPlayerPose.z);
    setNear(null);
  };
  const on = can && !hidden && (riding || near !== null);
  const hasKey = on && (riding || !atHand);
  useScooterKey(hasKey ? act : null);
  if (!on) return null;
  return (
    <ActSlot>
      <button type="button" className="kuki-act kuki-scooter" onClick={(e) => { e.currentTarget.blur(); act(); }}>
        <Zap size={16} />
        {riding ? <>Zsiądź z Kukirina <span ref={speed}>0 km/h</span></> : near === 'rider' ? 'Zabierz mu Kukirina' : 'Wsiądź na Kukirina'}
        {!touch && hasKey && <kbd>{pad ? 'Y' : 'F'}</kbd>}
      </button>
    </ActSlot>
  );
};

onArrest(getOffScooter);
