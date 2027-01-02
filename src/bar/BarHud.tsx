import React, { useEffect, useState } from 'react';
import { Beer } from 'lucide-react';
import { setBarNear } from '../economy/moneyKey';
import { usePadHints } from '../utils/gamepad';
import { INTERACT, useInteract } from '../utils/interact';
import { localPlayerPose } from '../utils/playerPresence';
import { isUiModalOpen } from '../utils/uiModal';
import { BarPanel } from './BarPanel';
import { barAt, type Bar } from './places';
import { ActSlot } from '../components/ui/ActSlot';
import './bar.css';
import { WorldAct } from '../interact/WorldAct';

const CHECK_MS = 200;

/** The way into a bar. Works without the economy too, only not for money */
export const BarHud: React.FC<{ active: boolean; /** On foot, with no car or sofa at hand */ free: boolean; touch: boolean }> = ({ active, free, touch }) => {
  const pad = usePadHints();
  const [near, setNear] = useState<Bar | null>(null);
  const [inside, setInside] = useState<Bar | null>(null);

  useEffect(() => {
    if (!active || !free) { setNear(null); return; }
    const timer = window.setInterval(() => setNear(barAt(localPlayerPose.x, localPlayerPose.z)), CHECK_MS);
    return () => window.clearInterval(timer);
  }, [active, free]);
  useEffect(() => {
    if (!near) return;
    setBarNear(true);
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Digit4' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isUiModalOpen()) return;
      const el = e.target as HTMLElement | null;
      if (el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable)) return;
      setInside(near);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      setBarNear(false);
    };
  }, [near]);
  const eEnters = useInteract('bar', INTERACT.venue, near && !inside ? () => setInside(near) : null);

  return (
    <>
      {near && !inside && (
        <WorldAct id="bar" at={{ x: near.x, z: near.z }} icon={Beer} label="Wejdź" title={`Bar ${near.name}`} run={() => setInside(near)} keyLabel="E"><ActSlot>
          <button type="button" className="bar-enter" onClick={(e) => { e.currentTarget.blur(); setInside(near); }}>
            <Beer size={16} /> Wejdź: Bar {near.name} {!touch && <kbd>{pad ? '✚→' : eEnters ? 'E' : '4'}</kbd>}
          </button>
        </ActSlot></WorldAct>
      )}
      {inside && <BarPanel bar={inside} touch={touch} onClose={() => setInside(null)} />}
    </>
  );
};
