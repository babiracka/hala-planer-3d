import { isEconomyOn } from '../../../economy/wallet';
import { isFence } from '../../../economy/theft';
import { areaAt } from '../../../discovery/areas';
import { SCRAPYARDS, scrapyardGoal } from '../../../economy/scrapyards';
import { stationGoal, STATIONS } from '../../../fuel/stations';
import type { GpsGoal } from '../../../gps/navigation';
import { isPoliceOn } from '../../../police/policeSettings';
import { RADARS } from '../../../police/radars';
import { trailFacts, trailGoal, TRAILS } from '../../../offroad/trails';
import { STAGES } from '../../../race/stages';
import { drawSight } from '../../../sights/MapSights';
import { isSeen, sightGoal, SIGHTS } from '../../../sights/sights';
import { ZONES } from '../../../speedzone/zones';
import { zoneGoal } from '../../../speedzone/MapZones';
import { JUMPS } from '../../../stunts/jumps';
import { jumpGoal } from '../../../stunts/MapJumps';
import { isTrafficOn } from '../../../traffic/trafficSettings';
import { drawStopSign } from '../../../travel/MapStops';
import { BUS, isStopOpen, STOPS, TRAIN, TRAM, type Stop } from '../../../travel/stops';
import { getMapPlaces, type MapPlace } from '../../../utils/mapLayers';
import { drawArrow, drawCar, drawLastCar, drawPlace, OTHER_PLAYER_COLOR, readLastCar, readMapCars, readMapPlayers, type MapSources } from '../../../utils/mapMarkers';

/** What the index of the big map lists. A new kind of place is one entry in `CATEGORIES` */

export type IndexGroup = 'places' | 'now' | 'drive' | 'car' | 'fun' | 'police' | 'travel';

export interface IndexItem {
  id: string;
  name: string;
  /** Second line: where it is, what else is known */
  detail?: string;
  /** Where its sign stands */
  x: number;
  z: number;
  goal: GpsGoal;
}

export interface IndexCategory {
  id: string;
  group: IndexGroup;
  name: string;
  /** `item` and `zoom` only on the map: a sign of its own for each place */
  draw: (ctx: CanvasRenderingContext2D, x: number, y: number, r: number, item?: IndexItem, zoom?: number) => void;
  items: (src: MapSources) => IndexItem[];
  /** How many there are with those still locked */
  total?: number;
}

type Icon = Parameters<typeof drawPlace>[4];
const sign = (icon: Icon): IndexCategory['draw'] => (ctx, x, y, r) => drawPlace(ctx, x, y, r, icon);

export const placeGoal = (p: MapPlace): GpsGoal =>
  ({ x: p.x, z: p.z, name: p.name, radius: p.id === 'hall' ? 18 : 12 });
const isNow = (p: MapPlace): boolean => p.id === 'event' || p.id === 'meet' || p.id.startsWith('moving-');
const places = (fits: (p: MapPlace) => boolean) => (): IndexItem[] =>
  getMapPlaces().filter(fits).map((p) => ({ id: p.id, name: p.name, x: p.x, z: p.z, goal: placeGoal(p) }));
const withIcon = (...icons: Array<MapPlace['icon']>) => places((p) => !isNow(p) && icons.includes(p.icon));

/** To the car we drove last */
export const lastCarGoal = ({ x, z, name }: { x: number; z: number; name: string }): GpsGoal => ({ x, z, name: `Ostatnie auto: ${name}` });

const goalItem = (id: string, goal: GpsGoal): IndexItem => ({ id, name: goal.name, x: goal.x, z: goal.z, goal });

function stops(id: string, name: string, fits: (s: Stop) => boolean): IndexCategory {
  const all = STOPS.filter(fits);
  return {
    id, group: 'travel', name, total: all.length,
    draw: (ctx, x, y, r) => drawStopSign(ctx, all[0], x, y, r),
    items: () => all.filter(isStopOpen).map((s) => {
      const { x, z } = s.posts[0];
      return { id: s.id, name: s.name, detail: s.area?.name, x, z, goal: { x, z, name: s.name } };
    }),
  };
}

export const GROUPS: ReadonlyArray<{ id: IndexGroup; name: string }> = [
  { id: 'now', name: 'Teraz' },
  { id: 'places', name: 'Miejsca' },
  { id: 'drive', name: 'Jazda' },
  { id: 'car', name: 'Dla auta' },
  { id: 'fun', name: 'Rozrywka' },
  { id: 'police', name: 'Policja' },
  { id: 'travel', name: 'Transport' },
];

export const CATEGORIES: readonly IndexCategory[] = [
  { id: 'now', group: 'now', name: 'Wydarzenia i zguby', draw: sign('flag'), items: places(isNow) },
  {
    id: 'players', group: 'now', name: 'Gracze', draw: (ctx, x, y, r) => drawArrow(ctx, x, y, r, 0, OTHER_PLAYER_COLOR),
    items: (src) => readMapPlayers(src).map(({ id, name, x, z }) => ({ id, name, x, z, goal: { x, z, name } })),
  },
  {
    id: 'last-car', group: 'now', name: 'Ostatnie auto', draw: drawLastCar,
    items: (src) => {
      const car = readLastCar(src);
      return car ? [{ id: car.id, name: car.name, x: car.x, z: car.z, goal: lastCarGoal(car) }] : [];
    },
  },
  {
    id: 'cars', group: 'now', name: 'Zaparkowane auta', draw: (ctx, x, y, r) => drawCar(ctx, x, y, r * 1.9, 0, '#ef4444'),
    items: (src) => readMapCars(src).map(({ id, name, x, z }) => ({ id, name, x, z, goal: { x, z, name } })),
  },
  { id: 'places', group: 'places', name: 'Ważne miejsca', draw: sign('home'), items: withIcon('home', 'pin') },
  {
    id: 'sights', group: 'places', name: 'Zabytki', draw: (ctx, x, y, r, item, zoom) => { drawSight(ctx, item?.id, x, y, r, zoom); },
    items: () => SIGHTS.map((s) => {
      const seen = isSeen(s.id);
      return { id: s.id, name: seen ? s.name : 'Zabytek do odkrycia', detail: seen ? 'Odkryty' : areaAt(s.x, s.z)?.name, x: s.x, z: s.z, goal: sightGoal(s) };
    }),
  },
  { id: 'tracks', group: 'drive', name: 'Tory i trasy', draw: sign('flag'), items: withIcon('flag') },
  {
    id: 'stages', group: 'drive', name: 'Odcinki rajdowe', draw: sign('flag'),
    items: () => STAGES.map((s) => {
      const { x, z } = s.route.points[0];
      return { id: s.id, name: s.name, detail: s.pass, x, z, goal: { x, z, name: `Start: ${s.name}`, radius: 20 } };
    }),
  },
  {
    id: 'trails', group: 'drive', name: 'Trasy terenowe', draw: sign('flag'),
    items: () => TRAILS.map((t) => {
      const { x, z } = t.route.points[0];
      return { id: t.id, name: t.name, detail: trailFacts(t), x, z, goal: trailGoal(t) };
    }),
  },
  {
    id: 'zones', group: 'drive', name: 'Strefy prędkości', draw: sign('zone'),
    items: () => ZONES.map((z) => ({ id: `${z.id}`, name: z.name, detail: z.road, x: z.x[0], z: z.z[0], goal: zoneGoal(z.id) })),
  },
  {
    id: 'jumps', group: 'drive', name: 'Skoki kaskaderskie', draw: sign('jump'),
    items: () => JUMPS.map((j) => ({ id: `${j.id}`, name: j.name, detail: j.place, x: j.x, z: j.z, goal: jumpGoal(j.id) })),
  },
  {
    id: 'fuel', group: 'car', name: 'Stacje paliw', draw: sign('fuel'),
    items: () => STATIONS.map((s) => ({ ...goalItem(s.id, stationGoal(s)), name: s.name, x: s.x, z: s.z })),
  },
  { id: 'paint', group: 'car', name: 'Lakiernia', draw: sign('paint'), items: withIcon('paint') },
  { id: 'dealer', group: 'car', name: 'Komis', draw: sign('cars'), items: withIcon('cars') },
  {
    id: 'fence', group: 'car', name: 'Skup aut', draw: sign('fuel'),
    items: () => (isEconomyOn() ? STATIONS.filter(isFence).map((s) => ({ ...goalItem(s.id, stationGoal(s)), name: s.name, x: s.x, z: s.z })) : []),
  },
  {
    id: 'scrap', group: 'car', name: 'Skupy złomu', draw: sign('scrap'),
    items: () => (isEconomyOn() ? SCRAPYARDS.map((s) => goalItem(s.id, scrapyardGoal(s))) : []),
  },
  { id: 'bars', group: 'fun', name: 'Bary', draw: sign('bar'), items: withIcon('bar') },
  { id: 'casinos', group: 'fun', name: 'Kasyna i zakłady', draw: sign('casino'), items: withIcon('casino') },
  { id: 'police', group: 'police', name: 'Komisariaty', draw: sign('police'), items: withIcon('police') },
  { id: 'exam', group: 'police', name: 'Egzamin na prawo jazdy', draw: sign('exam'), items: withIcon('exam') },
  {
    id: 'radars', group: 'police', name: 'Fotoradary', draw: sign('radar'),
    items: () => (isPoliceOn() && isTrafficOn()
      ? RADARS.map((r) => ({ id: `${r.id}`, name: r.name, detail: `Limit ${r.limit} km/h`, x: r.x, z: r.z, goal: { x: r.x, z: r.z, name: `Fotoradar: ${r.name}` } }))
      : []),
  },
  stops('trip', 'Szybka podróż', (s) => s.kind === 0),
  stops('train', 'Dworce kolejowe', (s) => s.kind === TRAIN),
  stops('tram', 'Przystanki tramwajowe', (s) => (s.kind & TRAM) !== 0),
  stops('bus', 'Przystanki autobusowe', (s) => s.kind === BUS),
];

/** The category picked in the index: the big map draws it instead of everything else */
export interface MapFocus {
  category: IndexCategory;
  items: IndexItem[];
  selected: IndexItem | null;
}

/** What the last frame drew, in CSS px from the corner of the map */
let drawn: Array<{ item: IndexItem; x: number; y: number }> = [];

export function drawFocus(
  ctx: CanvasRenderingContext2D, focus: MapFocus, zoom: number, at: (x: number, z: number) => [number, number],
  visible: (x: number, y: number) => boolean, free: (x0: number, y0: number, x1: number, y1: number) => boolean,
  label: (text: string, x: number, y: number, size: number) => void
): void {
  drawn = [];
  const { category, items, selected } = focus;
  const one = (item: IndexItem, r: number) => {
    const [x, y] = at(item.x, item.z);
    if (!visible(x, y) || (!free(x - 12, y - 12, x + 12, y + 12) && item !== selected)) return;
    drawn.push({ item, x, y });
    if (item === selected) {
      ctx.beginPath();
      ctx.arc(x, y, r + 5, 0, Math.PI * 2);
      ctx.fillStyle = '#ffc72e';
      ctx.fill();
    }
    category.draw(ctx, x, y, r, item, zoom);
    if (item === selected || zoom >= 0.45 || items.length <= 20) label(item.name, x, y + r + 6, item === selected ? 13 : 11);
  };
  // First: it always gets its place
  if (selected) one(selected, 13);
  for (const item of items) if (item !== selected) one(item, 11);
}

export const forgetFocus = (): void => { drawn = []; };

/** The drawn place closest to a point of the map (CSS px from its corner) */
export function focusNear(x: number, y: number, reach = 18): IndexItem | null {
  let found: IndexItem | null = null;
  for (const d of drawn) {
    const off = Math.hypot(d.x - x, d.y - y);
    if (off < reach) { reach = off; found = d.item; }
  }
  return found;
}
