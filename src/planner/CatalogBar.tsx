import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, Armchair, Car, CarFront, CircleGauge, Image, Wrench, X, type LucideIcon } from 'lucide-react';
import { CATALOG, type ObjectKind } from '../types';
import { cancelCarry, carryNew, useCarried } from './carry';
import { CATALOG_GROUPS, matches, type GroupIcon } from './catalog';
import { SearchField } from './ObjectList';
import './planner.css';

const ICONS: Record<GroupIcon, LucideIcon> = {
  car: Car, classic: CarFront, pack: Archive, kart: CircleGauge, workshop: Wrench, furniture: Armchair, decor: Image,
};

/** Made by scripts/catalog-thumbs. A new kind without one shows its colour */
const Thumb: React.FC<{ kind: ObjectKind }> = ({ kind }) => {
  const [missing, setMissing] = useState(false);
  return missing
    ? <span className="catalog-tile-color" style={{ background: CATALOG[kind].defaultColor }} />
    : <img src={`/catalog/${kind}.webp`} alt="" loading="lazy" draggable={false} onError={() => setMissing(true)} />;
};

/** The catalogue along the bottom of the planner: a group, a tile, then a click in the hall */
export const CatalogBar: React.FC = () => {
  const [open, setOpen] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const carried = useCarried();
  const strip = useRef<HTMLDivElement>(null);
  const kinds = useMemo((): readonly ObjectKind[] => {
    if (query.trim()) return CATALOG_GROUPS.flatMap((g) => g.kinds.filter((k) => matches(query, CATALOG[k].name, g.title)));
    return open === null ? [] : CATALOG_GROUPS[open].kinds;
  }, [open, query]);

  // A mouse wheel goes along the strip
  // Out of the way while the thing looks for its place
  const shown = kinds.length > 0 && !carried;
  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      el.scrollLeft += e.deltaY;
      e.preventDefault();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [shown]);
  useEffect(() => { strip.current?.scrollTo({ left: 0 }); }, [kinds]);

  return (
    <div className="catalog-bar">
      {carried && (
        <div className="catalog-hint">
          <strong>{carried.label}</strong>
          <span>Kliknij, gdzie postawić</span>
          <span><kbd>Shift</kbd> i klik: kilka sztuk</span>
          <span><kbd>,</kbd> <kbd>.</kbd> obrót</span>
          <button type="button" className="btn-secondary" onClick={cancelCarry}>Odłóż <kbd>Esc</kbd></button>
        </div>
      )}
      {shown && (
        <div className="catalog-strip" ref={strip}>
          {kinds.map((kind) => {
            const { name, shortName, length, width } = CATALOG[kind];
            return (
              <button
                key={kind}
                type="button"
                className="catalog-tile"
                title={name}
                onClick={(e) => {
                  e.currentTarget.blur();
                  carryNew(kind);
                }}
              >
                <Thumb kind={kind} />
                <b>{shortName}</b>
                <small>{length.toFixed(2).replace('.', ',')} × {width.toFixed(2).replace('.', ',')} m</small>
              </button>
            );
          })}
        </div>
      )}
      {query.trim() && kinds.length === 0 && <p className="catalog-none">Nie ma takiej rzeczy w katalogu.</p>}
      <div className="catalog-groups">
        {CATALOG_GROUPS.map(({ title, icon }, i) => {
          const Icon = ICONS[icon];
          const active = open === i && !query.trim();
          return (
            <button
              key={title}
              type="button"
              className={active ? 'active' : ''}
              aria-expanded={active}
              title={title}
              aria-label={title}
              onClick={(e) => {
                e.currentTarget.blur();
                setQuery('');
                setOpen(active ? null : i);
              }}
            >
              <Icon size={20} />
            </button>
          );
        })}
        <SearchField value={query} onChange={setQuery} label="Szukaj w katalogu" />
        {shown && (
          <button type="button" title="Zwiń katalog" aria-label="Zwiń katalog" onClick={() => { setQuery(''); setOpen(null); }}><X size={18} /></button>
        )}
      </div>
    </div>
  );
};
