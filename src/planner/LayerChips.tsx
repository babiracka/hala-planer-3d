import React from 'react';
import { LAYERS, setLayerShown, useHiddenLayers } from './layers';
import './planner.css';

export const LayerChips: React.FC = () => {
  const hidden = useHiddenLayers();
  return (
    <div className="layer-chips" role="group" aria-label="Warstwy planu">
      <span>Warstwy planu</span>
      {LAYERS.map(([id, label]) => (
        <button key={id} type="button" className={hidden.has(id) ? '' : 'active'} aria-pressed={!hidden.has(id)} onClick={() => setLayerShown(id, hidden.has(id))}>{label}</button>
      ))}
    </div>
  );
};
