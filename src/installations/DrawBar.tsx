import React from 'react';
import { Check, Minus, Plus, Undo2, X } from 'lucide-react';
import { cancelDrawing, finishDrawing, setDrawHeight, setPlacingHeight, undoPoint, useDraw } from './draw';
import { FITTINGS } from './fitting';
import { runLength, runName } from './run';
import './installations.css';

const HINTS = { wall: 'Klikaj ściany', ceiling: 'Klikaj miejsca na suficie', duct: 'Klikaj kanały' } as const;

const Height: React.FC<{ value: number; onChange: (v: number) => void }> = ({ value, onChange }) => (
  <div className="run-height" role="group" aria-label="Wysokość">
    <button type="button" className="icon-btn" title="Niżej (Page Down)" aria-label="Niżej" onClick={() => onChange(value - 0.1)}><Minus size={16} /></button>
    <span>{value.toFixed(2).replace('.', ',')} m</span>
    <button type="button" className="icon-btn" title="Wyżej (Page Up)" aria-label="Wyżej" onClick={() => onChange(value + 0.1)}><Plus size={16} /></button>
  </div>
);

/** What can be done while a route is drawn; in place of the dock of the selected object */
export const DrawBar: React.FC = () => {
  const draw = useDraw();
  if (draw.placing !== null) {
    return (
      <div className="dock run-bar">
        <strong>{FITTINGS[draw.placing].name}</strong>
        <span className="run-bar-hint">{HINTS[FITTINGS[draw.placing].mount]}</span>
        <Height value={draw.placingHeight} onChange={setPlacingHeight} />
        <button type="button" className="btn-primary" onClick={cancelDrawing} title="Skończ (Enter)"><Check size={16} /> Gotowe</button>
      </div>
    );
  }
  if (!draw.drawing) return null;
  return (
    <div className="dock run-bar">
      <strong>{runName(draw)}</strong>
      <span className="run-bar-hint">
        {draw.points.length === 0
          ? 'Kliknij początek trasy'
          : draw.points.length === 1
            ? 'Kliknij następny punkt'
            : `Długość ${runLength(draw.points).toFixed(2).replace('.', ',')} m`}
      </span>
      <Height value={draw.height} onChange={setDrawHeight} />
      <button type="button" className="icon-btn" disabled={draw.points.length === 0} onClick={undoPoint} title="Cofnij punkt (Backspace)" aria-label="Cofnij punkt"><Undo2 size={16} /></button>
      <button type="button" className="btn-secondary" onClick={cancelDrawing} title="Anuluj (Esc)"><X size={16} /> Anuluj</button>
      <button type="button" className="btn-primary" disabled={draw.points.length < 2} onClick={finishDrawing} title="Zakończ trasę (Enter)"><Check size={16} /> Gotowe</button>
    </div>
  );
};
