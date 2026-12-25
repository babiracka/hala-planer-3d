import React from 'react';
import { Gauge } from 'lucide-react';
import { toggleCruise, useCruise } from '../../utils/cruise';

/** Speed the cruise control holds; nothing while it is off */
export const CruiseTag: React.FC = () => {
  const kmh = useCruise();
  return kmh === null ? null : <span className="drive-cruise-tag" title="Tempomat. Hamulec go wyłącza">TEMPOMAT {kmh}</span>;
};

export const CruiseButton: React.FC = () => {
  const on = useCruise() !== null;
  return (
    <button type="button" className={`mobile-hud-btn ${on ? 'active' : ''}`} onClick={toggleCruise} title="Tempomat" aria-label="Tempomat" aria-pressed={on}>
      <Gauge size={16} />
    </button>
  );
};
