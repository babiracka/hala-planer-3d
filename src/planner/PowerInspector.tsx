import React, { useMemo } from 'react';
import type { SceneObject } from '../types';
import { canHavePower, hallPower, isFuseBox, MAX_WATTS, powerOf, withPower } from './power';
import { BoxCircuits, CircuitSelect, LoadLine, NumField, type UpdateObject } from './PowerPanel';

/** The part of the inspector about electricity: what the object draws, or the circuits of a fuse box */
export const PowerInspector: React.FC<{ obj: SceneObject; objects: SceneObject[]; onUpdate: UpdateObject }> = ({ obj, objects, onUpdate }) => {
  const isBox = isFuseBox(obj);
  const shown = isBox || canHavePower(obj);
  const power = useMemo(() => (shown ? hallPower(objects) : null), [shown, objects]);
  if (!power) return null;
  const { w, phases, circuit } = powerOf(obj);
  const load = power.circuits.find((c) => c.circuit.id === circuit);
  return (
    <div className="power-section">
      <div className="wall-dist-title">Prąd</div>
      {isBox ? <BoxCircuits box={obj} objects={objects} power={power} onUpdate={onUpdate} /> : (
        <>
          <label className="run-field">
            <span>Moc, W</span>
            <NumField key={obj.id} value={w} min={0} max={MAX_WATTS} step={100} label="Moc w watach" onValue={(v) => onUpdate(obj.id, withPower(obj, { w: v }))} />
          </label>
          <div className="run-field">
            <span>Zasilanie</span>
            <div className="segment" role="group" aria-label="Liczba faz">
              {([1, 3] as const).map((n) => (
                <button key={n} type="button" className={phases === n ? 'active' : ''} aria-pressed={phases === n} onClick={() => onUpdate(obj.id, withPower(obj, { phases: n }))}>
                  {n === 1 ? '1 faza' : '3 fazy'}
                </button>
              ))}
            </div>
          </div>
          <label className="run-field">
            <span>Obwód</span>
            <CircuitSelect obj={obj} power={power} onUpdate={onUpdate} />
          </label>
          {power.circuits.length === 0 && <p className="storage-note">Obwody dodasz w zakładce Lista, Prąd.</p>}
          {load && <LoadLine load={load} />}
        </>
      )}
    </div>
  );
};
