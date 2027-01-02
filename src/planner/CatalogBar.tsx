import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, Armchair, Car, CarFront, CircleGauge, Image, Magnet, Package, Ruler, Trash2, Wrench, X, type LucideIcon } from 'lucide-react';
import { CATALOG, type ObjectKind, type SceneObject } from '../types';
import type { LiftOccupancy } from '../utils/liftOccupancy';
import { deleteSet, useSets } from './sets';
import { cancelCarry, carryNew, carryObjects, useCarried } from './carry';
import { CATALOG_GROUPS, matches, type GroupIcon } from './catalog';
import { ConflictButton } from './ConflictList';
import { clearMeasures, startMeasuring, stopMeasuring, useMeasure } from './measure';
import { SearchField } from './ObjectList';
import { SnapMenu } from './SnapMenu';
import { useSnap } from './snap';
import './planner.css';
import { PriceTag } from '../mode/PriceTag';

const ICONS: Record<GroupIcon, LucideIcon> = {
  car: Car, classic: CarFront, pack: Archive, kart: CircleGauge, workshop: Wrench, furniture: Armchair, decor: Image,
};

/** The player's own part, after the groups of the catalogue */
const SETS = CATALOG_GROUPS.length;

/** Made by scripts/catalog-thumbs. A new kind without one shows its colour */
const Thumb: React.FC<{ kind: ObjectKind }> = ({ kind }) => {
  const [missing, setMissing] = useState(false);
  return missing
    ? <span className="catalog-tile-color" style={{ background: CATALOG[kind].defaultColor }} />
    : <img src={`/catalog/${kind}.webp`} alt="" loading="lazy" draggable={false} onError={() => setMissing(true)} />;
};

interface Props {
  objects: SceneObject[];
  liftCars: LiftOccupancy;
  onSelect: (id: string) => void;
  /** Normal mode: equipment goes straight to the Backpack instead of onto the pointer */
  onBuy?: (kind: ObjectKind) => void;
}

/** The catalogue along the bottom of the planner: a group, a tile, then a click in the hall */
export const CatalogBar: React.FC<Props> = ({ objects, liftCars, onSelect, onBuy }) => {
  const [open, setOpen] = useState<number | null>(null);
  const [snapping, setSnapping] = useState(false);
  const [query, setQuery] = useState('');
  const carried = useCarried();
  const { on: measuring, lines } = useMeasure();
  const { angle } = useSnap();
  const strip = useRef<HTMLDivElement>(null);
  const sets = useSets();
  const shownSets = query.trim() ? sets.filter((s) => matches(query, s.name, 'zestaw')) : open === SETS ? sets : [];
  const kinds = useMemo((): readonly ObjectKind[] => {
    if (query.trim()) return CATALOG_GROUPS.flatMap((g) => g.kinds.filter((k) => matches(query, CATALOG[k].name, g.title)));
    return open === null || open === SETS ? [] : CATALOG_GROUPS[open].kinds;
  }, [open, query]);

  // A mouse wheel goes along the strip
  // Out of the way while the thing looks for its place
  const shown = (kinds.length > 0 || shownSets.length > 0) && !carried;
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
          <strong>{carried.others ? `Kopia, sztuk: ${carried.others.length + 1}` : carried.label}</strong>
          <span>Kliknij, gdzie postawić</span>
          <span><kbd>Shift</kbd> i klik: kilka sztuk</span>
          <span><kbd>,</kbd> <kbd>.</kbd> obrót o 45°, z <kbd>Shift</kbd> o {angle}°</span>
          <button type="button" className="btn-secondary" onClick={cancelCarry}>Odłóż <kbd>Esc</kbd></button>
        </div>
      )}
      {measuring && (
        <div className="catalog-hint">
          <strong>Miarka</strong>
          <span>Kliknij dwa punkty na podłodze</span>
          <span><kbd>Shift</kbd> prosto</span>
          <span><kbd>Alt</kbd> bez przyciągania</span>
          {lines.length > 0 && <button type="button" className="btn-secondary" onClick={(e) => { e.currentTarget.blur(); clearMeasures(); }}>Wyczyść</button>}
          <button type="button" className="btn-secondary" onClick={stopMeasuring}>Zakończ <kbd>Esc</kbd></button>
        </div>
      )}
      {shown && (
        <div className="catalog-strip" ref={strip}>
          {shownSets.map(({ id, name, objects: own }) => (
            <div key={id} className="catalog-set">
              <button type="button" className="catalog-tile" title={name} onClick={(e) => { e.currentTarget.blur(); carryObjects(own, true); }}>
                <Thumb kind={(own.find((o) => o.kind !== 'installation' && o.kind !== 'rubber_mat') ?? own[0]).kind} />
                <b>{name}</b>
                <small>{own.length} szt.</small>
              </button>
              <button
                type="button"
                className="icon-btn danger"
                title={`Usuń zestaw ${name}`}
                aria-label={`Usuń zestaw ${name}`}
                onClick={() => { if (window.confirm(`Usunąć zestaw „${name}” z katalogu? Rzeczy w hali zostaną.`)) deleteSet(id); }}
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))}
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
                  if (onBuy && CATALOG[kind].category !== 'car') onBuy(kind);
                  else carryNew(kind);
                }}
              >
                <Thumb kind={kind} />
                <b>{shortName}</b>
                <small><PriceTag kind={kind} fallback={`${length.toFixed(2).replace('.', ',')} × ${width.toFixed(2).replace('.', ',')} m`} /></small>
              </button>
            );
          })}
        </div>
      )}
      {open === SETS && !query.trim() && sets.length === 0 && <p className="catalog-none">Zaznacz kilka rzeczy (Shift i klik) i zapisz je jako zestaw.</p>}
      {query.trim() && kinds.length === 0 && shownSets.length === 0 && <p className="catalog-none">Nie ma takiej rzeczy w katalogu.</p>}
      {snapping && <SnapMenu />}
      <div className="catalog-groups">
        <button
          type="button"
          className={snapping ? 'active' : ''}
          aria-expanded={snapping}
          title="Siatka, ściany i kąt obrotu"
          aria-label="Siatka, ściany i kąt obrotu"
          onClick={(e) => {
            e.currentTarget.blur();
            setSnapping(!snapping);
            setQuery('');
            setOpen(null);
          }}
        >
          <Magnet size={20} />
        </button>
        <button
          type="button"
          className={measuring ? 'active' : ''}
          aria-pressed={measuring}
          title="Miarka"
          aria-label="Miarka"
          onClick={(e) => {
            e.currentTarget.blur();
            if (measuring) return stopMeasuring();
            setSnapping(false);
            setQuery('');
            setOpen(null);
            startMeasuring();
          }}
        >
          <Ruler size={20} />
        </button>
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
                setSnapping(false);
                setOpen(active ? null : i);
              }}
            >
              <Icon size={20} />
            </button>
          );
        })}
        <button
          type="button"
          className={open === SETS && !query.trim() ? 'active' : ''}
          aria-expanded={open === SETS && !query.trim()}
          title="Moje zestawy"
          aria-label="Moje zestawy"
          onClick={(e) => {
            e.currentTarget.blur();
            setQuery('');
            setSnapping(false);
            setOpen(open === SETS && !query.trim() ? null : SETS);
          }}
        >
          <Package size={20} />
        </button>
        <SearchField value={query} onChange={(v) => { setSnapping(false); setQuery(v); }} label="Szukaj w katalogu" />
        {shown && (
          <button type="button" title="Zwiń katalog" aria-label="Zwiń katalog" onClick={() => { setQuery(''); setOpen(null); }}><X size={18} /></button>
        )}
        <ConflictButton objects={objects} liftCars={liftCars} onSelect={onSelect} />
      </div>
    </div>
  );
};
