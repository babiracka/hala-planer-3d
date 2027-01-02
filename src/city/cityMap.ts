import { assetUrl } from '../utils/assetUrl';
import { setClearRoutes } from '../discovery/fog';
import { GPS_ORIGIN, GPS_POZNAN_ARRIVAL, GPS_POZNAN_DEPARTURE, GPS_POZNAN_ORIGIN } from '../gps/gpsFormat';
import { setGpsRoads } from '../gps/navigation';
import { AREA, B_HIDDEN, B_SHELL, decodeTile, LINE, TILE_SIZE, type Ring } from './tileFormat';
import { registerMapLayer, registerMapTileLayer, setMapPictures, type MapArea, type MapAreaKind, type MapBuilding, type MapFeatures, type MapLine, type MapLineKind, type MapPoint } from '../utils/mapLayers';
import { isUiModalOpen } from '../utils/uiModal';
import { MAP_AREA_COLORS } from '../utils/mapRaster';
import { groundColor, roofColor } from '../utils/mapTint';
import { CITY_BOUNDS, HOME_AREA, isInArea, SITE_RECTS, SOWIE, TRASA, TRASA_KRZYWA, TRASA_SOWIE, WORLD_AREAS, type WorldArea } from './bounds';
import { withHalina } from './landmarks/sites';
import { playerLevel } from './level';
import { F_LAST } from './mountainRoad';
import { UNDERPASS_ROADS } from './underpass';
import { areaUrl, fetchRoad, type AreaIndex } from './mountains';

/** The city on the minimap and the big map: outlines read from the same tiles the 3D city is built from */

const AREA_KIND: Record<number, MapAreaKind> = {
  [AREA.residential]: 'urban', [AREA.built]: 'urban', [AREA.farmland]: 'field', [AREA.wetland]: 'scrub', [AREA.park]: 'grass',
  [AREA.grass]: 'grass', [AREA.scrub]: 'scrub', [AREA.wood]: 'wood', [AREA.sand]: 'dirt', [AREA.pitch]: 'grass',
  [AREA.parking]: 'paved', [AREA.plaza]: 'paved', [AREA.water]: 'water', [AREA.bridge]: 'paved',
};

/** The tiles are cut out along the hall's own map. Around the estate it is farmland, in the colour of the fields next to it (RGB565) */
const SITE_FIELDS = SITE_RECTS.map(([x0, z0, x1, z1]) => ({
  x0, z0, x1, z1,
  area: { kind: 'field', pts: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], color: groundColor(MAP_AREA_COLORS.field, (16 << 11) | (31 << 5) | 10) } satisfies MapArea,
}));
/** Whole in every tile they reach into: cut up, they would show seams */
const siteFields = (ox: number, oz: number): MapArea[] => SITE_FIELDS
  .filter((r) => Math.abs((r.x0 + r.x1) / 2 - ox) < (r.x1 - r.x0 + TILE_SIZE) / 2 && Math.abs((r.z0 + r.z1) / 2 - oz) < (r.z1 - r.z0 + TILE_SIZE) / 2)
  .map((r) => r.area);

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
export async function loadTile(ix: number, iz: number, dir = ''): Promise<MapFeatures | null> {
  const { v, rows } = await loadIndex(dir);
  if (!rows[ix]?.includes(iz)) return null;
  const res = await fetch(areaUrl(dir, `${ix}_${iz}.bin?${v}`));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const tile = withHalina(decodeTile(await res.arrayBuffer()), ix, iz);
  const ox = (ix + 0.5) * TILE_SIZE;
  const oz = (iz + 0.5) * TILE_SIZE;
  const world = (r: Ring): MapPoint[] => Array.from({ length: r.length / 2 }, (_, i) => [r[i * 2] + ox, r[i * 2 + 1] + oz] as const);
  const trees: MapPoint[] = Array.from({ length: tile.trees.length / 2 }, (_, i) => [tile.trees[i * 2] + ox, tile.trees[i * 2 + 1] + oz] as const);
  return {
    areas: [...siteFields(ox, oz), ...tile.areas.filter((a) => AREA_KIND[a.kind]).map((a): MapArea => {
      const kind = AREA_KIND[a.kind];
      return { kind, pts: world(a.rings[0]), color: a.photo ? groundColor(MAP_AREA_COLORS[kind], a.photo) : undefined };
    })],
    lines: [...tile.lines, ...tile.decks].flatMap((l): MapLine[] => {
      const kind = lineKind(l.kind);
      return kind ? [{ kind, width: l.width, pts: world(l.pts) }] : [];
    }),
    buildings: tile.buildings.filter((b) => !(b.flags & (B_HIDDEN | B_SHELL))).map((b): MapBuilding => ({
      pts: world(b.rings[0]),
      height: b.height + b.roofHeight,
      color: roofColor(b.kind, b.variant, b.photo ?? 0, b.roof),
    })),
    trees,
  };
}

/** Further out (m per pixel) the map shows the pictures instead of the tiles */
const MAX_MPP = 6;

let farIndex: Promise<{ v: string; have: Set<string> }> | null = null;
/** One ready picture of the ground, see `scripts/city/build-far-map.mjs`. Null where there is nothing */
async function loadFar(mpp: number, ie: number, is: number): Promise<ImageBitmap | null> {
  farIndex ??= fetch(areaUrl('far/', 'index.json')).then((r) => r.json() as Promise<{ v: string; have: string[] }>)
    .then(({ v, have }) => ({ v, have: new Set(have) })).catch((e) => { farIndex = null; throw e; });
  const { v, have } = await farIndex;
  const name = `${mpp}_${ie}_${is}`;
  if (!have.has(name)) return null;
  const res = await fetch(areaUrl('far/', `${name}.webp?${v}`));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return createImageBitmap(await res.blob());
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
    loadIndex(dir).then(({ v }) => fetchRoad(area, v)).then(({ n, xz, flags }) => {
      if (undo !== mine) return;
      const lines: MapLine[] = [];
      for (let i = 0, pts: MapPoint[] = []; i < n; i++) {
        pts.push([xz[i * 2], xz[i * 2 + 1]]);
        if (i === n - 1 || flags[i] & F_LAST) { lines.push({ kind: 'road', width: 7, pts }); pts = []; }
      }
      mine.push(registerMapLayer({ id: `${id}-road`, features: { lines } }));
    }).catch(() => window.setTimeout(() => { if (undo === mine) road(); }, 15_000));
  };
  const long = area === TRASA || area === TRASA_SOWIE || area === TRASA_KRZYWA;
  const layer = () => registerMapTileLayer({
    id, tileSize: TILE_SIZE, bounds: { x0, x1, z0, z1 }, maxMpp: MAX_MPP, keep: long ? 200 : undefined,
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

/** What a region adds to the GPS and to the zoomed-out map, in one small file */
async function loadGps<T>({ dir }: WorldArea): Promise<T> {
  const { v } = await loadIndex(dir);
  return fetch(areaUrl(dir, `gps.json?${v}`)).then((r) => r.json() as Promise<T>);
}
const pairs = (p: number[]): MapPoint[] => Array.from({ length: p.length / 2 }, (_, i) => [p[i * 2], p[i * 2 + 1]] as const);
/** A road out of Wrocław: both carriageways, and streets on the way to it that are not in the overview */
const loadTrasa = (area: WorldArea): Promise<{ lanes: MapPoint[][]; streets: MapLine[] }> =>
  loadGps<{ there: number[]; back: number[]; city?: number[] }>(area).then((o) => (
    { lanes: [o.there, o.back].map(pairs), streets: o.city ? [{ kind: 'road', width: 7, pts: pairs(o.city) }] : [] }));
/** Not in the tiles, only in the overview */
const UNDERPASSES = UNDERPASS_ROADS.map((p): MapLine => ({ kind: 'road', width: 7, pts: pairs([...p]) }));
/** The roads over the passes and the streets between them; junctions share a point */
const loadPasses = (): Promise<MapLine[]> =>
  loadGps<{ roads: number[][] }>(SOWIE).then((o) => o.roads.map((p): MapLine => ({ kind: 'road', width: 7, pts: pairs(p) })));

/** Every street of the city; without the file the GPS makes do with the main ones of the overview */
const loadStreets = (file: string): Promise<ArrayBuffer | null> =>
  fetch(assetUrl(file)).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);

/** Both carriageways only as far as the streets of Poznań, which take over from there */
function untilPoznan([there, back]: MapPoint[][]): MapPoint[][] {
  const at = (line: MapPoint[], [x, z]: MapPoint) => line.findIndex((p) => p[0] === x && p[1] === z);
  return [there.slice(0, at(there, GPS_POZNAN_ARRIVAL) + 1), back.slice(at(back, GPS_POZNAN_DEPARTURE))];
}

let registered = false;
/** Nothing of the city is fetched before this: called on leaving the hall or on opening the big map */
export function registerCityMap(): void {
  if (registered) return;
  registered = true;
  setMapPictures(loadFar);
  const { X_MIN: x0, X_MAX: x1, Z_MIN: z0, Z_MAX: z1 } = CITY_BOUNDS;
  registerMapTileLayer({ id: 'wroclaw', tileSize: TILE_SIZE, bounds: { x0, x1, z0, z1 }, maxMpp: MAX_MPP, load: loadTile });
  WORLD_AREAS.forEach((a) => { if (a !== HOME_AREA) registerRegion(a); });
  const overview = () => {
    Promise.all([loadOverview(), loadPasses(), loadTrasa(TRASA), loadTrasa(TRASA_SOWIE), loadTrasa(TRASA_KRZYWA), loadStreets('gps-city.bin'), loadStreets('gps-poznan.bin')]).then(([features, passes, poznan, sowie, krzywa, streets, poznanStreets]) => {
      const trasa = [...poznan.lanes, ...sowie.lanes, ...krzywa.lanes];
      const more = [...passes, ...poznan.streets, ...sowie.streets, ...krzywa.streets];
      registerMapLayer({ id: 'wroclaw-main', features });
      registerMapLayer({ id: 'trasa-main', features: { lines: trasa.map((pts): MapLine => ({ kind: 'road', width: 11, pts })) } });
      setClearRoutes(trasa);
      registerMapLayer({ id: 'passes-main', features: { lines: more } });
      setGpsRoads(streets ? [...more, ...UNDERPASSES] : [...(features.lines ?? []), ...more],
        poznanStreets ? [...untilPoznan(poznan.lanes), ...sowie.lanes, ...krzywa.lanes] : trasa,
        [...(streets ? [{ data: streets, origin: GPS_ORIGIN }] : []), ...(poznanStreets ? [{ data: poznanStreets, origin: GPS_POZNAN_ORIGIN }] : [])]);
    }).catch(() => window.setTimeout(overview, 15_000));
  };
  overview();
}
