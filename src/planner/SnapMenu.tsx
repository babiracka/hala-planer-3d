import React from 'react';
import { SwitchRow } from '../components/ui/SwitchRow';
import { ANGLES, GRIDS, setSnap, useSnap } from './snap';

const gridName = (m: number): string => (m === 0 ? 'Brak' : m < 1 ? `${Math.round(m * 100)} cm` : `${m} m`);

/** Grid, walls and the angle of turning */
export const SnapMenu: React.FC = () => {
  const { grid, walls, objects, angle } = useSnap();
  const row = (label: string, options: readonly number[], value: number, name: (v: number) => string, pick: (v: number) => void) => (
    <div className="snap-row">
      <span>{label}</span>
      <div className="segment" role="group" aria-label={label}>
        {options.map((v) => (
          <button key={v} type="button" className={v === value ? 'active' : ''} aria-pressed={v === value} onClick={(e) => { e.currentTarget.blur(); pick(v); }}>
            {name(v)}
          </button>
        ))}
      </div>
    </div>
  );
  return (
    <div className="snap-menu">
      {row('Siatka', GRIDS, grid, gridName, (v) => setSnap({ grid: v }))}
      {row('Obrót z Shiftem', ANGLES, angle, (v) => `${v}°`, (v) => setSnap({ angle: v }))}
      <SwitchRow label="Przyklejaj do ścian" on={walls} onToggle={() => setSnap({ walls: !walls })} />
      <SwitchRow label="Przyklejaj do innych rzeczy" on={objects} onToggle={() => setSnap({ objects: !objects })} />
      <p>Z wciśniętym <kbd>Alt</kbd> nic nie przyciąga.</p>
    </div>
  );
};
