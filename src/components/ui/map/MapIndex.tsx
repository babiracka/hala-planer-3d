import React, { useEffect, useRef, useState } from 'react';
import { Car, ChevronLeft, ChevronRight, Flag, LayoutGrid, List, MapPin, Martini, Navigation, Search, Shield, TrainFront, X, Zap, type LucideIcon } from 'lucide-react';
import { setGpsGoal } from '../../../gps/navigation';
import { plain } from '../../../travel/stops';
import { drawArrow, drawCar, OTHER_PLAYER_COLOR, type MapSources } from '../../../utils/mapMarkers';
import { MAP_AREA_COLORS, MAP_COLORS, MAP_LINE_COLORS } from '../../../utils/mapRaster';
import { CATEGORIES, GROUPS, type IndexCategory, type IndexGroup, type IndexItem, type MapFocus } from './indexPlaces';
import './MapIndex.css';

const GROUP_ICONS: Record<IndexGroup, LucideIcon> = {
  now: Zap, places: MapPin, drive: Flag, car: Car, fun: Martini, police: Shield, travel: TrainFront,
};
const GROUND: ReadonlyArray<{ color: string; label: string }> = [
  { color: MAP_LINE_COLORS.road, label: 'Droga' },
  { color: MAP_LINE_COLORS.track, label: 'Tor wyścigowy' },
  { color: MAP_COLORS.home, label: 'Nasza hala' },
  { color: MAP_COLORS.building, label: 'Budynek' },
  { color: MAP_COLORS.special, label: 'Obiekt specjalny' },
  { color: MAP_AREA_COLORS.grass, label: 'Zieleń' },
];
/** Rows shown at once; the search narrows down the rest */
const MAX_ROWS = 40;
/** Positions of cars and players in the list */
const REFRESH_MS = 1000;
/** No room for the panel next to the map: it covers it and closes after a pick */
const isNarrow = () => window.matchMedia('(max-width: 900px), (max-height: 600px)').matches;

interface Point { x: number; z: number }
const away = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.z - b.z);
const distanceText = (m: number): string => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(m < 10_000 ? 1 : 0).replace('.', ',')} km`);

/** How the rest of the map reaches the index: its keys, a tapped sign, the other lists */
export interface MapIndexControl {
  focus: MapFocus | null;
  toggle: () => void;
  clear: () => void;
  select: (item: IndexItem) => void;
  /** To the next (1) or previous (-1) place of the category */
  step: (by: 1 | -1) => void;
  stepCategory: (by: 1 | -1) => void;
  navigate: () => void;
}

interface Props {
  control: React.MutableRefObject<MapIndexControl | null>;
  sources: React.MutableRefObject<MapSources>;
  /** Where the player is; without one, distances are left out */
  from: () => Point | null;
  /** Moves the map; `far`: from a distance that shows the neighbours too */
  show: (p: Point, far: boolean) => void;
  onPick: () => void;
}

/** Index of the big map: every kind of place with its sign and number. Picking one leaves only its places on the map */
export const MapIndex: React.FC<Props> = ({ control, sources, from, show, onPick }) => {
  const [open, setOpen] = useState(() => !isNarrow());
  const [group, setGroup] = useState<IndexGroup | null>(null);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<{ category: string; item: string } | null>(null);
  /** Kept while a category is browsed, so that the order stays the same */
  const [origin, setOrigin] = useState(from);
  const [, refresh] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => refresh((n) => n + 1), REFRESH_MS);
    return () => clearInterval(timer);
  }, []);

  const sorted = (c: IndexCategory, near = origin): IndexItem[] => {
    const items = c.items(sources.current);
    return near ? items.sort((a, b) => away(a, near) - away(b, near)) : items;
  };
  const all = CATEGORIES.map((category) => ({ category, items: sorted(category) })).filter((e) => e.items.length > 0);
  const listed = all.filter((e) => !group || e.category.group === group);
  const current = picked && all.find((e) => e.category.id === picked.category);
  // A thing that is gone (a car driven off, a finished event) gives way to the nearest one
  const at = current ? Math.max(0, current.items.findIndex((i) => i.id === picked.item)) : 0;
  const selected = current?.items[at] ?? null;

  const pick = (category: IndexCategory, item: IndexItem, far: boolean) => {
    setPicked({ category: category.id, item: item.id });
    onPick();
    show(item, far);
  };
  const openCategory = (category: IndexCategory) => {
    const near = from();
    setOrigin(near);
    pick(category, sorted(category, near)[0], true);
    if (isNarrow()) setOpen(false);
  };
  const clear = () => setPicked(null);
  const navigate = () => { if (selected) setGpsGoal(selected.goal); };
  const step = (by: 1 | -1) => {
    if (current) pick(current.category, current.items[(at + by + current.items.length) % current.items.length], false);
  };
  const stepCategory = (by: 1 | -1) => {
    if (!listed.length) return;
    const i = listed.findIndex((e) => e.category.id === picked?.category);
    openCategory(listed[i < 0 ? (by > 0 ? 0 : listed.length - 1) : (i + by + listed.length) % listed.length].category);
  };
  useEffect(() => {
    control.current = {
      focus: current ? { category: current.category, items: current.items, selected } : null,
      toggle: () => setOpen((on) => !on),
      clear,
      select: (item) => { if (current) pick(current.category, item, false); },
      step,
      stepCategory,
      navigate,
    };
    return () => { control.current = null; };
  });

  // Stepping with the keys or tapping the map: the list keeps up
  const body = useRef<HTMLDivElement>(null);
  const shownId = selected && `${current?.category.id}/${selected.id}`;
  useEffect(() => {
    if (shownId) (body.current?.querySelector('[aria-current=true]') ?? body.current?.querySelector('[aria-expanded=true]'))?.scrollIntoView({ block: 'nearest' });
  }, [shownId]);

  const words = plain(query).split(/\s+/).filter(Boolean);
  const found = words.length
    ? all.flatMap(({ category, items }) => items
      .filter((i) => { const text = plain(`${i.name} ${i.detail ?? ''} ${category.name}`); return words.every((w) => text.includes(w)); })
      .map((item) => ({ category, item })))
      .sort((a, b) => (origin ? away(a.item, origin) - away(b.item, origin) : 0))
    : null;

  const row = (category: IndexCategory, item: IndexItem, withIcon: boolean) => (
    <li key={`${category.id}/${item.id}`}>
      <button type="button" className="map-index-item" aria-current={selected?.id === item.id && current?.category === category}
        onClick={() => { pick(category, item, withIcon); if (isNarrow()) setOpen(false); }}>
        {withIcon && <SignIcon draw={category.draw} />}
        <span>{item.name}{item.detail && <small>{item.detail}</small>}</span>
        {origin && <em>{distanceText(away(item, origin))}</em>}
      </button>
    </li>
  );

  return (
    <aside className="map-index" aria-label="Indeks mapy">
      <button type="button" className="map-index-toggle" aria-expanded={open} onClick={() => setOpen(!open)} title="Pokaż lub ukryj indeks (L)">
        <List size={16} /> Indeks <kbd>L</kbd>
      </button>

      {current && selected && (
        <section className="map-index-focus" aria-label={current.category.name}>
          <header>
            <SignIcon draw={current.category.draw} />
            <strong>{current.category.name}</strong>
            <button type="button" onClick={clear} aria-label="Pokaż wszystko na mapie" title="Pokaż wszystko na mapie"><X size={16} /></button>
          </header>
          <p aria-live="polite">{selected.name}{origin && <em>{distanceText(away(selected, origin))}</em>}</p>
          <div>
            <button type="button" onClick={() => step(-1)} disabled={current.items.length < 2} aria-label="Poprzednie" title="Poprzednie (←)"><ChevronLeft size={18} /></button>
            <span>{at + 1} / {current.items.length}</span>
            <button type="button" onClick={() => step(1)} disabled={current.items.length < 2} aria-label="Następne" title="Następne (→)"><ChevronRight size={18} /></button>
            <button type="button" className="map-index-go" onClick={navigate} title="Prowadź (G)"><Navigation size={14} /> Prowadź</button>
          </div>
        </section>
      )}

      {open && (
        <div className="map-index-panel">
          <nav aria-label="Grupy">
            <button type="button" aria-pressed={group === null} onClick={() => setGroup(null)} aria-label="Wszystko" title="Wszystko"><LayoutGrid size={18} /></button>
            {GROUPS.filter((g) => all.some((e) => e.category.group === g.id)).map((g) => {
              const Icon = GROUP_ICONS[g.id];
              return <button key={g.id} type="button" aria-pressed={group === g.id} aria-label={g.name} title={g.name}
                onClick={() => { setGroup(g.id); setQuery(''); }}><Icon size={18} /></button>;
            })}
          </nav>
          <div className="map-index-body" ref={body}>
            <label className="map-index-search">
              <Search size={15} aria-hidden="true" />
              <input type="search" value={query} maxLength={60} placeholder="Szukaj miejsca" aria-label="Szukaj miejsca"
                onChange={(e) => setQuery(e.target.value)} />
            </label>
            {found ? (
              <ul>
                {found.slice(0, MAX_ROWS).map((f) => row(f.category, f.item, true))}
                {!found.length && <li className="map-index-note">Nic takiego nie ma na mapie. Przystanki pojawiają się po odkryciu ich okolicy.</li>}
                {found.length > MAX_ROWS && <li className="map-index-note">I jeszcze {found.length - MAX_ROWS}. Wpisz więcej liter.</li>}
              </ul>
            ) : GROUPS.map((g) => {
              const entries = listed.filter((e) => e.category.group === g.id);
              return entries.length > 0 && (
                <section key={g.id}>
                  <h3>{g.name}</h3>
                  <ul>
                    {entries.map(({ category, items }) => {
                      const active = current?.category === category;
                      return (
                        <li key={category.id}>
                          <button type="button" className="map-index-category" aria-expanded={active} onClick={() => (active ? clear() : openCategory(category))}>
                            <SignIcon draw={category.draw} />
                            <span>{category.name}</span>
                            <em>{items.length}{category.total !== undefined && category.total > items.length && ` / ${category.total}`}</em>
                          </button>
                          {active && items.length > 1 && <ul>
                            {items.slice(0, MAX_ROWS).map((i) => row(category, i, false))}
                            {items.length > MAX_ROWS && <li className="map-index-note">To {MAX_ROWS} najbliższych. Resztę znajdziesz wyszukiwarką.</li>}
                          </ul>}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
            {!found && !group && (
              <section>
                <h3>Oznaczenia</h3>
                <ul className="map-index-signs">
                  <li><SignIcon draw={(c, x, y, r) => drawArrow(c, x, y, r, 0)} />Ty</li>
                  <li><SignIcon draw={(c, x, y, r) => drawArrow(c, x, y, r, 0, OTHER_PLAYER_COLOR)} />Inny gracz</li>
                  <li><SignIcon draw={(c, x, y, r) => drawCar(c, x, y, r * 1.9, 0, '#ef4444')} />Auto</li>
                  {GROUND.map((l) => <li key={l.label}><i style={{ background: l.color }} />{l.label}</li>)}
                </ul>
              </section>
            )}
          </div>
        </div>
      )}
    </aside>
  );
};

/** The very sign the map draws */
const SignIcon: React.FC<{ draw: IndexCategory['draw'] }> = ({ draw }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const latest = useRef(draw);
  latest.current = draw;
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.clearRect(0, 0, 24, 24);
    latest.current(ctx, 12, 12, 10.5);
  }, []);
  return <canvas ref={ref} width={48} height={48} aria-hidden="true" />;
};
