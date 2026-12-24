import { setGpsRoads } from '../gps/navigation';
import { AREA, B_HIDDEN, B_SHELL, decodeTile, LINE, TILE_SIZE, type Ring } from './tileFormat';
import { registerMapLayer, registerMapTileLayer, type MapArea, type MapAreaKind, type MapBuilding, type MapFeatures, type MapLine, type MapLineKind, type MapPoint } from '../utils/mapLayers';
import { isUiModalOpen } from '../utils/uiModal';
import { CITY_BOUNDS, HOME_AREA, isInArea, TRASA, WORLD_AREAS, type WorldArea } from './bounds';
import { withHalina } from './landmarks/sites';
import { playerLevel } from './level';
import { areaUrl, fetchRoad, type AreaIndex } from './mountains';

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

const indexes = new Map<string, Promise<AreaIndex>>();
/** `dir`: folder of the region, see WorldArea */
function loadIndex(dir = ''): Promise<AreaIndex> {
  let p = indexes.get(dir);
  if (!p) {
    p = fetch(areaUrl(dir, 'index.json')).then((r) => r.json() as Promise<AreaIndex>).catch((e) => { indexes.delete(dir); throw e; });
    indexes.set(dir, p);
  }
  return p;
}

/** One 500 m square: x from ix * 500, z from iz * 500. Null where the city has nothing; rejects when offline */
async function loadTile(ix: number, iz: number, dir = ''): Promise<MapFeatures | null> {
  const { v, rows } = await loadIndex(dir);
  if (!rows[ix]?.includes(iz)) return null;
  const res = await fetch(areaUrl(dir, `${ix}_${iz}.bin?${v}`));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const tile = withHalina(decodeTile(await res.arrayBuffer()), ix, iz);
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
  const o = await fetch(areaUrl('', `overview.json?${v}`)).then((r) => r.json() as Promise<{ roads: number[][]; rails: number[][]; water: number[][] }>);
  const pts = (p: number[], from: number): MapPoint[] => Array.from({ length: (p.length - from) / 2 }, (_, i) => [p[from + i * 2], p[from + i * 2 + 1]] as const);
  return {
    areas: o.water.map((p): MapArea => ({ kind: 'water', pts: pts(p, 0) })),
    lines: [...o.roads.map((p): MapLine => ({ kind: 'road', width: p[0], pts: pts(p, 1) })), ...o.rails.map((p): MapLine => ({ kind: 'rail', width: 3, pts: pts(p, 0) }))],
  };
}

/** Another region: fetched when somebody looks there, let go once the map is closed and the player is elsewhere */
function registerRegion(area: WorldArea): void {
  const { id, dir, X_MIN: x0, X_MAX: x1, Z_MIN: z0, Z_MAX: z1 } = area;
  let undo: Array<() => void> | null = null;
  // Its own road is not in the tiles
  const road = () => {
    const mine: Array<() => void> = undo = [];
    if (!area.road) return;
    loadIndex(dir).then(({ v }) => fetchRoad(area, v)).then(({ n, xz }) => {
      if (undo !== mine) return;
      const pts = Array.from({ length: n }, (_, i): MapPoint => [xz[i * 2], xz[i * 2 + 1]]);
      mine.push(registerMapLayer({ id: `${id}-road`, features: { lines: [{ kind: 'road', width: 7, pts }] } }));
    }).catch(() => window.setTimeout(() => { if (undo === mine) road(); }, 15_000));
  };
  const layer = () => registerMapTileLayer({
    id, tileSize: TILE_SIZE, bounds: { x0, x1, z0, z1 }, maxMpp: area === TRASA ? 6 : 12, keep: area === TRASA ? 200 : undefined,
    load: (ix, iz) => { if (!undo) road(); return loadTile(ix, iz, dir); },
  });
  let unregister = layer();
  window.setInterval(() => {
    if (!undo || isUiModalOpen() || isInArea(area, playerLevel.x, playerLevel.z)) return;
    undo.forEach((fn) => fn());
    undo = null;
    indexes.delete(dir);
    unregister();
    unregister = layer();
  }, 10_000);
}

/** The road to Poznań: both carriageways in one small file, for the GPS and the zoomed-out map */
async function loadTrasa(): Promise<MapPoint[][]> {
  const { v } = await loadIndex(TRASA.dir);
  const o = await fetch(areaUrl(TRASA.dir, `gps.json?${v}`)).then((r) => r.json() as Promise<{ there: number[]; back: number[] }>);
  return [o.there, o.back].map((p) => Array.from({ length: p.length / 2 }, (_, i) => [p[i * 2], p[i * 2 + 1]] as const));
}

let registered = false;
/** Nothing of the city is fetched before this: called on leaving the hall or on opening the big map */
export function registerCityMap(): void {
  if (registered) return;
  registered = true;
  const { X_MIN: x0, X_MAX: x1, Z_MIN: z0, Z_MAX: z1 } = CITY_BOUNDS;
  registerMapTileLayer({ id: 'wroclaw', tileSize: TILE_SIZE, bounds: { x0, x1, z0, z1 }, maxMpp: 3, load: loadTile });
  WORLD_AREAS.forEach((a) => { if (a !== HOME_AREA) registerRegion(a); });
  const overview = () => {
    Promise.all([loadOverview(), loadTrasa()]).then(([features, trasa]) => {
      registerMapLayer({ id: 'wroclaw-main', features });
      registerMapLayer({ id: 'trasa-main', features: { lines: trasa.map((pts): MapLine => ({ kind: 'road', width: 11, pts })) } });
      setGpsRoads(features.lines ?? [], trasa);
    }).catch(() => window.setTimeout(overview, 15_000));
  };
  overview();
}
