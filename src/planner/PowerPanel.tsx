import React, { useMemo, useState } from 'react';
import { AlertTriangle, Pencil, Plus, Trash2 } from 'lucide-react';
import { startPlacing } from '../installations/draw';
import { FITTINGS } from '../installations/fitting';
import { shownLabel, type SceneObject } from '../types';
import {
  addCircuit, breakerName, BREAKERS, cableSizes, circuitName, CURVES, hallPower, hasRoom, isFuseBox, MIN_FACTOR, powerOf, VOLTS, withCircuit, withPower,
  type Circuit, type CircuitLoad, type HallPower,
} from './power';
import './planner.css';
import './power.css';

export type UpdateObject = (id: string, patch: Partial<SceneObject>) => void;

const number = (v: number, digits = 1): string => v.toLocaleString('pl-PL', { maximumFractionDigits: digits });
export const watts = (w: number): string => (w >= 1000 ? `${number(w / 1000, 2)} kW` : `${number(w)} W`);

/** Half-typed numbers stay in the field; an empty or wrong one leaves the value as it was */
export const NumField: React.FC<{ value: number; min: number; max: number; step: number; label: string; onValue: (v: number) => void }> = ({ value, min, max, step, label, onValue }) => {
  const [text, setText] = useState<string | null>(null);
  return (
    <input
      type="number" min={min} max={max} step={step} inputMode="decimal" aria-label={label}
      value={text ?? value}
      onChange={(e) => {
        setText(e.target.value);
        const v = parseFloat(e.target.value);
        if (v >= min && v <= max) onValue(v);
      }}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      onBlur={() => {
        const v = parseFloat(text ?? '');
        if (!Number.isNaN(v) && (v < min || v > max)) onValue(Math.max(min, Math.min(max, v)));
        setText(null);
      }}
    />
  );
};

/** How full a circuit is, with its warnings */
export const LoadLine: React.FC<{ load: CircuitLoad }> = ({ load }) => (
  <>
    <div className={`power-load ${load.level}`}>
      <span>{number(load.current)} A z {load.circuit.amps} A</span>
      <strong>{Math.round(load.part * 100)}%</strong>
    </div>
    <div className={`power-bar ${load.level}`}><i style={{ width: `${Math.min(100, load.part * 100)}%` }} /></div>
    {load.warnings.map((w) => <p key={w} className="power-warning"><AlertTriangle size={14} /> {w}</p>)}
  </>
);

const CircuitSettings: React.FC<{ circuit: Circuit; onChange: (patch: Partial<Circuit> | null) => void }> = ({ circuit, onChange }) => (
  <div className="power-settings">
    <label className="run-field">
      <span>Nazwa</span>
      <input type="text" value={circuit.name} maxLength={40} onChange={(e) => onChange({ name: e.target.value })} />
    </label>
    <label className="run-field">
      <span>Napięcie</span>
      <select value={circuit.volts} onChange={(e) => onChange({ volts: e.target.value === '400' ? 400 : 230 })}>
        {VOLTS.map((v) => <option key={v} value={v}>{v} V</option>)}
      </select>
    </label>
    <div className="run-field">
      <span>Bezpiecznik</span>
      <div className="power-pair">
        <select aria-label="Charakterystyka bezpiecznika" value={circuit.curve} onChange={(e) => onChange({ curve: e.target.value as Circuit['curve'] })}>
          {CURVES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select aria-label="Prąd bezpiecznika" value={circuit.amps} onChange={(e) => onChange({ amps: Number(e.target.value) })}>
          {BREAKERS.map((a) => <option key={a} value={a}>{a} A</option>)}
        </select>
      </div>
    </div>
    <label className="run-field">
      <span>Przewód</span>
      <select value={circuit.cable ?? ''} onChange={(e) => onChange({ cable: e.target.value === '' ? undefined : Number(e.target.value) })}>
        <option value="">Nie sprawdzaj</option>
        {cableSizes(circuit.volts).map((s, i) => <option key={s} value={i}>{s} mm²</option>)}
      </select>
    </label>
    <label className="run-field" title="Jaka część mocy działa naraz: 1 = wszystko">
      <span>Naraz (0,1–1)</span>
      <NumField value={circuit.factor} min={MIN_FACTOR} max={1} step={0.1} label="Współczynnik jednoczesności" onValue={(factor) => onChange({ factor })} />
    </label>
    <button type="button" className="btn-secondary full" onClick={() => onChange(null)}>
      <Trash2 size={14} />
      <span>Usuń obwód</span>
    </button>
  </div>
);

/** The circuits of one fuse box */
export const BoxCircuits: React.FC<{ box: SceneObject; objects: SceneObject[]; power: HallPower; onUpdate: UpdateObject; onSelect?: (id: string) => void }> = ({ box, objects, power, onUpdate, onSelect }) => {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <>
      {power.circuits.filter((c) => c.box.id === box.id).map((load) => {
        const { circuit, devices } = load;
        return (
          <div key={circuit.id} className="power-circuit">
            <div className="power-head">
              <strong>{circuitName(circuit)}</strong>
              <span>{breakerName(circuit)}</span>
              <button
                type="button" className="icon-btn" title="Ustawienia obwodu" aria-label={`Ustawienia: ${circuitName(circuit)}`} aria-expanded={open === circuit.id}
                onClick={() => setOpen(open === circuit.id ? null : circuit.id)}
              >
                <Pencil size={14} />
              </button>
            </div>
            <LoadLine load={load} />
            {open === circuit.id && <CircuitSettings circuit={circuit} onChange={(patch) => onUpdate(box.id, withCircuit(box, circuit.id, patch))} />}
            {devices.length === 0 && <p className="storage-note">Nic nie jest podłączone.</p>}
            {devices.map((o) => (
              <button key={o.id} type="button" className="run-row" disabled={!onSelect} onClick={() => onSelect?.(o.id)}>
                <span>{shownLabel(o)}</span>
                <span>{watts(powerOf(o).w)}{powerOf(o).phases === 3 ? ', 3 fazy' : ''}</span>
              </button>
            ))}
          </div>
        );
      })}
      <button
        type="button" className="btn-secondary full" disabled={!hasRoom(box)}
        onClick={() => {
          const { id, patch } = addCircuit(box, objects);
          onUpdate(box.id, patch);
          setOpen(id);
        }}
      >
        <Plus size={14} />
        <span>{hasRoom(box) ? 'Dodaj obwód' : 'Skrzynka jest pełna'}</span>
      </button>
    </>
  );
};

export const CircuitSelect: React.FC<{ obj: SceneObject; power: HallPower; onUpdate: UpdateObject }> = ({ obj, power, onUpdate }) => {
  const id = powerOf(obj).circuit;
  return (
    <select
      aria-label={`Obwód: ${shownLabel(obj)}`} disabled={power.circuits.length === 0}
      value={power.circuits.some((c) => c.circuit.id === id) ? id : ''}
      onChange={(e) => onUpdate(obj.id, withPower(obj, { circuit: e.target.value === '' ? undefined : Number(e.target.value) }))}
    >
      <option value="">Bez obwodu</option>
      {power.circuits.map(({ circuit }) => <option key={circuit.id} value={circuit.id}>{circuitName(circuit)} ({breakerName(circuit)})</option>)}
    </select>
  );
};

/** What is offered in the hall without a fuse box: the middle one */
const NEW_BOX = FITTINGS.findIndex((_, type) => isFuseBox({ fitting: { type, y: 0 } })) + 1;

/** "Prąd" in the "Lista" tab: the circuits, what hangs on them and what does not yet */
export const PowerPanel: React.FC<{ objects: SceneObject[]; onUpdate: UpdateObject; onSelect: (id: string) => void }> = ({ objects, onUpdate, onSelect }) => {
  const power = useMemo(() => hallPower(objects), [objects]);
  return (
    <>
      <section className="panel-card">
        <div className="cost-head cost-total">
          <h3 className="card-title">Moc w hali</h3>
          <strong>{number(power.total / 1000)} kW</strong>
        </div>
        {power.atOnce < power.total && <p className="storage-note">Działa naraz: {number(power.atOnce / 1000)} kW</p>}
        <p className="storage-note">To szacunek, nie projekt elektryka. Moce są orientacyjne, rozruch silników nie jest liczony.</p>
        {power.boxes.length === 0 && (
          <>
            <p className="storage-note">Obwody są w skrzynce na bezpieczniki. Powieś ją na ścianie.</p>
            <button type="button" className="btn-primary full" onClick={() => startPlacing(NEW_BOX)}>
              <Plus size={15} />
              <span>Powieś skrzynkę</span>
            </button>
          </>
        )}
      </section>

      {power.boxes.map((box) => (
        <section key={box.id} className="panel-card">
          <button type="button" className="power-box card-title mb-2" onClick={() => onSelect(box.id)}>{shownLabel(box)}</button>
          <BoxCircuits box={box} objects={objects} power={power} onUpdate={onUpdate} onSelect={onSelect} />
        </section>
      ))}

      {power.loose.length > 0 && (
        <section className="panel-card">
          <h3 className="card-title mb-2">Bez obwodu: {power.loose.length}</h3>
          {power.loose.map((o) => (
            <div key={o.id} className="power-loose">
              <button type="button" className="run-row" onClick={() => onSelect(o.id)}>
                <span>{shownLabel(o)}</span>
                <span>{watts(powerOf(o).w)}{powerOf(o).phases === 3 ? ', 3 fazy' : ''}</span>
              </button>
              {power.circuits.length > 0 && <CircuitSelect obj={o} power={power} onUpdate={onUpdate} />}
            </div>
          ))}
        </section>
      )}
    </>
  );
};
