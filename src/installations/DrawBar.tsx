import React from 'react';
import { Check, Minus, Plus, Undo2, X } from 'lucide-react';
import { cancelDrawing, finishDrawing, setDrawHeight, undoPoint, useDraw } from './draw';
import { runLength, runName } from './run';
import './installations.css';

/** What can be done while a route is drawn; in place of the dock of the selected object */
export const DrawBar: React.FC = () => {
  const draw = useDraw();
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
      <div className="run-height" role="group" aria-label="Wysokość następnego punktu">
        <button type="button" className="icon-btn" title="Niżej (Page Down)" aria-label="Niżej" onClick={() => setDrawHeight(draw.height - 0.1)}><Minus size={16} /></button>
        <span>{draw.height.toFixed(2).replace('.', ',')} m</span>
        <button type="button" className="icon-btn" title="Wyżej (Page Up)" aria-label="Wyżej" onClick={() => setDrawHeight(draw.height + 0.1)}><Plus size={16} /></button>
      </div>
      <button type="button" className="icon-btn" disabled={draw.points.length === 0} onClick={undoPoint} title="Cofnij punkt (Backspace)" aria-label="Cofnij punkt"><Undo2 size={16} /></button>
      <button type="button" className="btn-secondary" onClick={cancelDrawing} title="Anuluj (Esc)"><X size={16} /> Anuluj</button>
      <button type="button" className="btn-primary" disabled={draw.points.length < 2} onClick={finishDrawing} title="Zakończ trasę (Enter)"><Check size={16} /> Gotowe</button>
    </div>
  );
};
