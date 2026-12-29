import React, { useMemo, useState } from 'react';
import { Lock, Search, Trash2 } from 'lucide-react';
import { CATALOG, shownLabel, type SceneObject } from '../types';
import { useGroup } from './group';
import { listObjects, type ListOrder } from './catalog';
import './planner.css';

export const SearchField: React.FC<{ value: string; onChange: (v: string) => void; label: string }> = ({ value, onChange, label }) => (
  <label className="planner-search">
    <Search size={16} />
    <input
      type="search"
      value={value}
      placeholder={label}
      aria-label={label}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Escape') { onChange(''); e.currentTarget.blur(); } }}
    />
  </label>
);

const ORDERS: Array<[ListOrder, string]> = [['kind', 'Rodzaj'], ['place', 'Miejsce'], ['name', 'Nazwa']];

interface ObjectListProps {
  objects: SceneObject[];
  selectedId: string | null;
  onSelect: (id: string, more: boolean) => void;
  onDelete: (id: string) => void;
}

export const ObjectList: React.FC<ObjectListProps> = ({ objects, selectedId, onSelect, onDelete }) => {
  const group = useGroup();
  const [query, setQuery] = useState('');
  const [order, setOrder] = useState<ListOrder>('kind');
  const groups = useMemo(() => listObjects(objects, query, order), [objects, query, order]);

  return (
    <section className="panel-card">
      <SearchField value={query} onChange={setQuery} label={`Szukaj wśród ${objects.length}`} />
      <div className="segment planner-order" role="group" aria-label="Układ listy">
        {ORDERS.map(([id, label]) => (
          <button key={id} type="button" className={order === id ? 'active' : ''} aria-pressed={order === id} onClick={() => setOrder(id)}>{label}</button>
        ))}
      </div>
      {groups.length === 0 && <p className="storage-note">Nic takiego nie ma w hali.</p>}
      {groups.map(({ title, items }) => (
        <div key={title} className="obj-list">
          {title && <h3 className="planner-heading">{title} <span>{items.length}</span></h3>}
          {items.map((obj) => {
            const spec = CATALOG[obj.kind];
            return (
              <div key={obj.id} className={`obj-list-row ${obj.id === selectedId || group.includes(obj.id) ? 'active' : ''}`} onClick={(e) => onSelect(obj.id, e.shiftKey || e.ctrlKey || e.metaKey)}>
                <span className="color-swatch small" style={{ backgroundColor: obj.color ?? spec.defaultColor }} />
                <div className="obj-list-info">
                  <div className="obj-list-name">{obj.locked && <Lock size={12} aria-label="Zablokowane" />} {shownLabel(obj)}</div>
                  <div className="obj-list-coords">{spec.name}</div>
                </div>
                <button className="icon-btn danger" title="Usuń" aria-label={`Usuń: ${obj.label}`} onClick={(e) => { e.stopPropagation(); onDelete(obj.id); }}>
                  <Trash2 size={13} />
                </button>
              </div>
            );
          })}
        </div>
      ))}
    </section>
  );
};
