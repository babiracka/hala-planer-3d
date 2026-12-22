import { AREA, B_HIDDEN, B_SHELL, decodeTile, LINE, TILE_SIZE, type Ring } from './tileFormat';
import { registerMapLayer, registerMapPlace, registerMapTileLayer, type MapArea, type MapAreaKind, type MapBuilding, type MapFeatures, type MapLine, type MapLineKind, type MapPoint } from '../utils/mapLayers';
import { CITY_BOUNDS } from './bounds';
import { lonLatToHall } from './geo';

/** The city on the minimap and the big map: outlines read from the same tiles the 3D city is built from */

const AREA_KIND: Record<number, MapAreaKind> = {
  [AREA.farmland]: 'field', [AREA.wetland]: 'scrub', [AREA.park]: 'grass', [AREA.grass]: 'grass', [AREA.scrub]: 'scrub',
  [AREA.wood]: 'scrub', [AREA.sand]: 'dirt', [AREA.pitch]: 'grass', [AREA.parking]: 'paved', [AREA.plaza]: 'paved', [AREA.water]: 'water',
};

function lineKind(kind: number): MapLineKind | null {
  if (kind === LINE.stream || kind === LINE.tram) return null;
  if (kind === LINE.rail) return 'rail';
  if (kind < LINE.service) return 'path';
  return kind < LINE.secondary ? 'street' : 'road';
}

interface Index { v: string; rows: Record<string, number[]> }
let index: Promise<Index> | null = null;
const base = () => `${import.meta.env.BASE_URL}city/`;
const loadIndex = (): Promise<Index> => (index ??= fetch(`${base()}index.json`).then((r) => r.json() as Promise<Index>).catch((e) => { index = null; throw e; }));

/** One 500 m square: x from ix * 500, z from iz * 500. Null where the city has nothing; rejects when offline */
async function loadTile(ix: number, iz: number): Promise<MapFeatures | null> {
  const { v, rows } = await loadIndex();
  if (!rows[ix]?.includes(iz)) return null;
  const res = await fetch(`${base()}${ix}_${iz}.bin?${v}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const tile = decodeTile(await res.arrayBuffer());
  const ox = (ix + 0.5) * TILE_SIZE;
  const oz = (iz + 0.5) * TILE_SIZE;
  const world = (r: Ring): MapPoint[] => Array.from({ length: r.length / 2 }, (_, i) => [r[i * 2] + ox, r[i * 2 + 1] + oz] as const);
  return {
    areas: tile.areas.filter((a) => AREA_KIND[a.kind]).map((a): MapArea => ({ kind: AREA_KIND[a.kind], pts: world(a.rings[0]) })),
    lines: [...tile.lines, ...tile.decks].flatMap((l): MapLine[] => {
      const kind = lineKind(l.kind);
      return kind ? [{ kind, width: l.width, pts: world(l.pts) }] : [];
    }),
    buildings: tile.buildings.filter((b) => !(b.flags & (B_HIDDEN | B_SHELL))).map((b): MapBuilding => ({ pts: world(b.rings[0]), height: b.height + b.roofHeight })),
  };
}

/** Main roads, railways and large waters of the whole city in one small file, for the zoomed-out map */
async function loadOverview(): Promise<MapFeatures> {
  const { v } = await loadIndex();
  const o = await fetch(`${base()}overview.json?${v}`).then((r) => r.json() as Promise<{ roads: number[][]; rails: number[][]; water: number[][] }>);
  const pts = (p: number[], from: number): MapPoint[] => Array.from({ length: (p.length - from) / 2 }, (_, i) => [p[from + i * 2], p[from + i * 2 + 1]] as const);
  return {
    areas: o.water.map((p): MapArea => ({ kind: 'water', pts: pts(p, 0) })),
    lines: [...o.roads.map((p): MapLine => ({ kind: 'road', width: p[0], pts: pts(p, 1) })), ...o.rails.map((p): MapLine => ({ kind: 'rail', width: 3, pts: pts(p, 0) }))],
  };
}

let registered = false;
/** Nothing of the city is fetched before this: called on leaving the hall or on opening the big map */
export function registerCityMap(): void {
  if (registered) return;
  registered = true;
  const { X_MIN: x0, X_MAX: x1, Z_MIN: z0, Z_MAX: z1 } = CITY_BOUNDS;
  registerMapTileLayer({ id: 'wroclaw', tileSize: TILE_SIZE, bounds: { x0, x1, z0, z1 }, maxMpp: 3, load: loadTile });
  const overview = () => {
    loadOverview().then((features) => registerMapLayer({ id: 'wroclaw-main', features })).catch(() => window.setTimeout(overview, 15_000));
  };
  overview();
}

const [x, z] = lonLatToHall(17.0322, 51.1097);
registerMapPlace({ id: 'rynek', name: 'Wrocław, Rynek', x, z, icon: 'pin' });
