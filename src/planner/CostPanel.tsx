import React, { useMemo, useState } from 'react';
import { Download, RotateCcw } from 'lucide-react';
import type { SceneObject } from '../types';
import {
  COST_GROUPS, costCsv, costRows, loadCostSettings, MAX_PRICE, priceOf, saveCostSettings, valueOf, zl,
  type CostSettings,
} from './costs';
import { PowerPanel, type UpdateObject } from './PowerPanel';
import './planner.css';

/** Half-typed numbers stay in the field; an empty or wrong one leaves the price as it was */
const PriceInput: React.FC<{ value: number; label: string; onValue: (v: number) => void }> = ({ value, label, onValue }) => {
  const [text, setText] = useState<string | null>(null);
  return (
    <input
      type="number" min={0} max={MAX_PRICE} step="any" inputMode="decimal" aria-label={label}
      value={text ?? value}
      onChange={(e) => {
        setText(e.target.value);
        const v = parseFloat(e.target.value);
        if (v >= 0 && v <= MAX_PRICE) onValue(v);
      }}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      onBlur={() => {
        const v = parseFloat(text ?? '');
        if (!Number.isNaN(v)) onValue(Math.max(0, Math.min(MAX_PRICE, v)));
        setText(null);
      }}
    />
  );
};

const download = (csv: string) => {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'kosztorys-hali.csv';
  link.click();
  URL.revokeObjectURL(url);
};

const CostPanel: React.FC<{ objects: SceneObject[] }> = ({ objects }) => {
  const [settings, setSettings] = useState(loadCostSettings);
  const rows = useMemo(() => costRows(objects), [objects]);
  const change = (next: CostSettings) => {
    setSettings(next);
    saveCostSettings(next);
  };
  const setPrice = (key: string, price?: number) => {
    const prices = { ...settings.prices };
    if (price === undefined) delete prices[key];
    else prices[key] = price;
    change({ ...settings, prices });
  };
  const sum = (list: typeof rows) => list.reduce((s, r) => s + valueOf(r, settings), 0);
  const counted = rows.filter((r) => settings.counted[r.group]);

  return (
    <>
      <section className="panel-card">
        <div className="cost-head cost-total">
          <h3 className="card-title">Razem</h3>
          <strong>{zl(sum(counted))}</strong>
        </div>
        <p className="storage-note">Ceny orientacyjne, popraw na swoje.</p>
        <button type="button" className="btn-primary full" disabled={counted.length === 0} onClick={() => download(costCsv(rows, settings))}>
          <Download size={15} />
          <span>Do pliku CSV</span>
        </button>
        {Object.keys(settings.prices).length > 0 && (
          <button type="button" className="btn-secondary full cost-reset-all" onClick={() => change({ ...settings, prices: {} })}>
            <RotateCcw size={14} />
            <span>Przywróć domyślne ceny</span>
          </button>
        )}
      </section>

      {rows.length === 0 && <p className="storage-note">Nie ma jeszcze czego wyceniać.</p>}
      {COST_GROUPS.map(({ id, title }) => {
        const list = rows.filter((r) => r.group === id);
        if (list.length === 0) return null;
        return (
          <section key={id} className={`panel-card ${settings.counted[id] ? '' : 'cost-off'}`}>
            <label className="cost-head" title="Licz w sumie">
              <input
                type="checkbox" checked={settings.counted[id]}
                onChange={(e) => change({ ...settings, counted: { ...settings.counted, [id]: e.target.checked } })}
              />
              <span className="card-title">{title}</span>
              <strong>{zl(sum(list))}</strong>
            </label>
            {list.map((row) => (
              <div key={row.key} className="cost-row">
                <div className="cost-name">{row.name}</div>
                <div className="cost-line">
                  <span>{String(row.quantity).replace('.', ',')} {row.unit} ×</span>
                  <PriceInput value={priceOf(row, settings)} label={`Cena w zł: ${row.name}`} onValue={(v) => setPrice(row.key, v)} />
                  <span>zł</span>
                  {row.key in settings.prices && (
                    <button type="button" className="icon-btn" title={`Cena domyślna: ${zl(row.usualPrice, true)}`} aria-label={`Przywróć cenę domyślną: ${row.name}`} onClick={() => setPrice(row.key)}>
                      <RotateCcw size={13} />
                    </button>
                  )}
                  <strong>{zl(valueOf(row, settings))}</strong>
                </div>
              </div>
            ))}
          </section>
        );
      })}
    </>
  );
};

type ListView = 'objects' | 'costs' | 'power';
const VIEWS: Array<[ListView, string]> = [['objects', 'Obiekty'], ['costs', 'Kosztorys'], ['power', 'Prąd']];

/** The "Lista" tab: the objects, what they would cost, or what they draw */
export const ListOrCosts: React.FC<{ objects: SceneObject[]; onUpdate: UpdateObject; onSelect: (id: string) => void; children: React.ReactNode }> = ({ objects, onUpdate, onSelect, children }) => {
  const [view, setView] = useState<ListView>('objects');
  return (
    <>
      <div className="segment cost-switch" role="group" aria-label="Widok listy">
        {VIEWS.map(([id, label]) => (
          <button key={id} type="button" className={view === id ? 'active' : ''} aria-pressed={view === id} onClick={() => setView(id)}>{label}</button>
        ))}
      </div>
      {view === 'costs' ? <CostPanel objects={objects} /> : view === 'power' ? <PowerPanel objects={objects} onUpdate={onUpdate} onSelect={onSelect} /> : children}
    </>
  );
};
