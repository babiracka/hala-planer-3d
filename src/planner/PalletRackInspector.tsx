import React from 'react';
import type { SceneObject } from '../types';
import {
  DEFAULT_PALLET_RACK, MAX_BAYS, maxLevels, planOf, RACK_BEAMS, RACK_DEPTHS, RACK_HEIGHTS, RACK_LOADS, sanitizePalletRack, type PalletRack,
} from './palletRack';

const upTo = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1);
const m = (mm: number, digits = 2): string => (mm / 1000).toFixed(digits).replace('.', ',');
const kg = (v: number): string => `${String(v).replace(/\B(?=(\d{3})+$)/g, '\u00a0')} kg`;

/** The choices of a pallet rack and what comes out of them */
export const PalletRackInspector: React.FC<{ obj: SceneObject; onUpdate: (id: string, change: Partial<SceneObject>) => void }> = ({ obj, onUpdate }) => {
  const rack = obj.rack ?? DEFAULT_PALLET_RACK;
  const plan = planOf(rack);
  const set = (change: Partial<PalletRack>) => onUpdate(obj.id, { rack: sanitizePalletRack({ ...rack, ...change }) });
  const row = (key: 'bays' | 'beam' | 'height' | 'depth' | 'levels' | 'load', name: string, now: string, list: readonly number[], show: (v: number) => string) => (
    <div className="rotation-block" role="group" aria-label={name}>
      <div className="rot-header">
        <span>{name}</span>
        <strong>{now}</strong>
      </div>
      <div className="rot-presets" style={{ gridTemplateColumns: `repeat(${list.length}, 1fr)` }}>
        {list.map((v) => (
          <button key={v} className={rack[key] === v ? 'active' : ''} aria-pressed={rack[key] === v} onClick={() => set({ [key]: v })}>{show(v)}</button>
        ))}
      </div>
    </div>
  );
  return (
    <>
      {row('bays', 'Pola w rzędzie', `razem ${m(plan.width)} m`, upTo(MAX_BAYS), String)}
      {row('beam', 'Belka', `palety na poziomie: ${plan.perLevel}`, RACK_BEAMS, (v) => `${m(v, v % 100 ? 3 : 1)} m`)}
      {row('height', 'Wysokość ramy', `${m(rack.height)} m`, RACK_HEIGHTS, (v) => `${m(v, 1)} m`)}
      {row('depth', 'Głębokość ramy', rack.depth < 1000 ? 'palety bokiem' : 'palety w głąb', RACK_DEPTHS, (v) => `${m(v)} m`)}
      {row('levels', 'Poziomy belek', `co ${m(plan.pitch)} m`, upTo(maxLevels(rack.height)), String)}
      {row('load', 'Najcięższa paleta', kg(rack.load), RACK_LOADS, kg)}
      <label className="turning-toggle-row">
        <input type="checkbox" checked={rack.pallets} onChange={(e) => set({ pallets: e.target.checked })} />
        <span>Palety na regale</span>
      </label>
      <p className="storage-note">
        Miejsca paletowe: {plan.places}, w tym na posadzce: {plan.perLevel * rack.bays}.<br />
        Nośność poziomu: {kg(plan.levelLoad)}, wszystkich poziomów w polu: {kg(plan.bayLoad)}.
        {plan.beamLimits && ` Belka nie uniesie ${plan.perLevel} palet po ${kg(rack.load)}.`}
        {plan.frameLimits && ' Rama nie uniesie kompletu na wszystkich poziomach.'}<br />
        Prześwit między poziomami: {m(plan.clear)} m, belka {plan.beamHeight} mm.<br />
        To wartości do planowania. Liczy się tabliczka producenta na regale.
      </p>
    </>
  );
};
