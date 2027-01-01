import React, { useEffect, useState } from 'react';
import { MessageCircle, Stamp } from 'lucide-react';
import { ActSlot } from '../components/ui/ActSlot';
import type { SceneObject } from '../types';
import { INTERACT, useInteract } from '../utils/interact';
import { localPlayerPose } from '../utils/playerPresence';
import { deskAt, type Desk, type Office } from './offices';
import { PlatePanel } from './PlatePanel';
import './office.css';

const CHECK_MS = 200;
/** How long somebody's words stay (ms) */
const SAID_MS = 5000;

const WORDS: Record<Exclude<Desk, 'plates'>, readonly string[]> = {
  reception: ['Tablice indywidualne? Okienko numer 3, na wprost.', 'Proszę pobrać numerek. Automat nie działa, ale proszę pobrać.', 'Dowód osobisty, wniosek i tysiąc złotych. Okienko 3.'],
  other: ['To nie u mnie. Proszę do okienka 3.', 'Brakuje załącznika B-7. Którego? Tego, którego nie ma.', 'System nie działa. Od rana. Od wtorku.'],
  closed: ['Nikt się nie odzywa. Słychać czajnik.'],
};

interface Props {
  active: boolean;
  /** On foot, with no car or sofa at hand */
  free: boolean;
  touch: boolean;
  objects: SceneObject[];
  editObjects: (edit: (prev: SceneObject[]) => SceneObject[]) => SceneObject[];
}

/** Talking at the desks of a registration office. Works without the economy too, then the plates are free */
export const OfficeHud: React.FC<Props> = ({ active, free, touch, objects, editObjects }) => {
  const [at, setAt] = useState<{ office: Office; desk: Desk } | null>(null);
  const [inside, setInside] = useState<Office | null>(null);
  const [said, setSaid] = useState<{ text: string; n: number } | null>(null);

  useEffect(() => {
    if (!active || !free) { setAt(null); return; }
    const timer = window.setInterval(() => {
      const next = localPlayerPose.mode === 'walk' ? deskAt(localPlayerPose.x, localPlayerPose.z) : null;
      setAt((old) => (old?.desk === next?.desk && old?.office === next?.office ? old : next));
    }, CHECK_MS);
    return () => window.clearInterval(timer);
  }, [active, free]);
  useEffect(() => {
    if (!said) return;
    const timer = window.setTimeout(() => setSaid(null), SAID_MS);
    return () => window.clearTimeout(timer);
  }, [said]);

  const act = () => {
    if (!at) return;
    if (at.desk === 'plates') { setSaid(null); setInside(at.office); return; }
    const words = WORDS[at.desk];
    setSaid((old) => { const n = (old?.n ?? Math.floor(Math.random() * words.length)) + 1; return { text: words[n % words.length], n }; });
  };
  const eActs = useInteract('office', INTERACT.venue, at && !inside ? act : null);

  return (
    <>
      {at && !inside && (
        <ActSlot>
          {said && <p className="office-said" role="status">{said.text}</p>}
          <button type="button" className="office-act" onClick={(e) => { e.currentTarget.blur(); act(); }}>
            {at.desk === 'plates' ? <><Stamp size={16} /> Tablice indywidualne</> : <><MessageCircle size={16} /> {at.desk === 'reception' ? 'Zapytaj w recepcji' : 'Zapukaj do okienka'}</>}
            {!touch && eActs && <kbd>E</kbd>}
          </button>
        </ActSlot>
      )}
      {inside && <PlatePanel office={inside} objects={objects} editObjects={editObjects} onClose={() => setInside(null)} />}
    </>
  );
};
