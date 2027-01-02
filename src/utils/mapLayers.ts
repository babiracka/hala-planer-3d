/**
 * Registry of what the minimap and the big map draw. Regions add their data here, the renderers only read it,
 * and nothing assumes a world size:
 *
 *   registerMapLayer({ id: 'bypass', features: { lines: [{ kind: 'road', width: 12, pts }] } });
 *   registerMapTileLayer({ id: 'wroclaw', tileSize: 500, bounds, maxMpp: 6, load: (ix, iz) => fetchTile(ix, iz) });
 *
 * All coordinates are world metres [x, z] (-X = North, -Z = East). Each call returns its undo function.
 * Leaf module: no imports from the scene or the data files.
 */

export type MapPoint = readonly [number, number];

/** Later kinds are painted over earlier ones */
export const MAP_AREA_KINDS = ['urban', 'field', 'yard', 'grass', 'scrub', 'wood', 'dirt', 'water', 'paved', 'runway', 'gravel'] as const;
export const MAP_LINE_KINDS = ['wall', 'path', 'dirt', 'rail', 'street', 'road', 'track'] as const;
export type MapAreaKind = (typeof MAP_AREA_KINDS)[number];
export type MapLineKind = (typeof MAP_LINE_KINDS)[number];

export interface MapArea {
  kind: MapAreaKind;
  pts: readonly MapPoint[];
  /** Colour read off the aerial photo (`#rrggbb`); without it the map paints the usual colour of its kind */
  color?: string;
}

export interface MapLine {
  kind: MapLineKind;
  /** Real width (m); the map keeps it visible when zoomed out */
  width: number;
  pts: readonly MapPoint[];
  closed?: boolean;
  /** A bridge: drawn over everything it crosses */
  over?: boolean;
}

export interface MapBuilding {
  pts: readonly MapPoint[];
  /** Metres above ground: buildings stand up on the tilted minimap */
  height: number;
  /** 'home' = our hall, 'special' = places worth visiting */
  style?: 'home' | 'special';
  /** Roof colour (`#rrggbb`) from the aerial photo or the palette of its kind */
  color?: string;
}

export interface MapFeatures {
  areas?: readonly MapArea[];
  lines?: readonly MapLine[];
  buildings?: readonly MapBuilding[];
  /** Single trees, as points */
  trees?: readonly MapPoint[];
}

export interface MapPlace {
  id: string;
  name: string;
  x: number;
  z: number;
  icon: 'home' | 'flag' | 'paint' | 'pin' | 'fuel' | 'casino' | 'bar' | 'police' | 'exam' | 'cars' | 'hospital';
  /** Offers a transfer there instead of a drive */
  travel?: () => void;
  /** Stays on the edge of the minimap when out of view */
  pinned?: boolean;
}

export interface MapRect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

interface Boxed<T> extends MapRect {
  f: T;
}
interface FeatureSet extends MapRect {
  areas: Boxed<MapArea>[];
  lines: Boxed<MapLine>[];
  buildings: Boxed<MapBuilding>[];
  trees: readonly MapPoint[];
}

interface TileLayer {
  id: string;
  tileSize: number;
  bounds?: MapRect;
  maxMpp: number;
  /** Data tiles kept, MAX_CHUNKS by default */
  keep?: number;
  load: (ix: number, iz: number) => MapFeatures | null | Promise<MapFeatures | null>;
  chunks: Map<string, { set: FeatureSet | null; used: number }>;
}

const EVERYWHERE: MapRect = { x0: -Infinity, x1: Infinity, z0: -Infinity, z1: Infinity };
/** Loaded data tiles kept per layer; the least recently drawn go first */
const MAX_CHUNKS = 600;
const RETRY_MS = 15_000;

const layers = new Map<string, FeatureSet>();
const tileLayers = new Map<string, TileLayer>();
const places = new Map<string, MapPlace>();
const listeners = new Set<(changed: MapRect) => void>();

function emit(changed: MapRect): void {
  listeners.forEach((fn) => fn(changed));
}

/** Called with the area whose picture is out of date */
export function subscribeMapLayers(fn: (changed: MapRect) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function rectsOverlap(a: MapRect, b: MapRect): boolean {
  return a.x0 <= b.x1 && a.x1 >= b.x0 && a.z0 <= b.z1 && a.z1 >= b.z0;
}

function boxed<T extends { pts: readonly MapPoint[] }>(f: T, pad = 0): Boxed<T> {
  const r = { f, x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
  for (const [x, z] of f.pts) {
    r.x0 = Math.min(r.x0, x - pad);
    r.x1 = Math.max(r.x1, x + pad);
    r.z0 = Math.min(r.z0, z - pad);
    r.z1 = Math.max(r.z1, z + pad);
  }
  return r;
}

function buildSet(f: MapFeatures): FeatureSet {
  const set: FeatureSet = {
    x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity,
    areas: (f.areas ?? []).map((a) => boxed(a)),
    lines: (f.lines ?? []).map((l) => boxed(l, l.width / 2)),
    buildings: (f.buildings ?? []).map((b) => boxed(b)),
    trees: f.trees ?? [],
  };
  for (const list of [set.areas, set.lines, set.buildings]) {
    for (const b of list) {
      set.x0 = Math.min(set.x0, b.x0);
      set.x1 = Math.max(set.x1, b.x1);
      set.z0 = Math.min(set.z0, b.z0);
      set.z1 = Math.max(set.z1, b.z1);
    }
  }
  for (const [x, z] of set.trees) {
    set.x0 = Math.min(set.x0, x);
    set.x1 = Math.max(set.x1, x);
    set.z0 = Math.min(set.z0, z);
    set.z1 = Math.max(set.z1, z);
  }
  return set;
}

/** Data that is in memory anyway. Registering the same id again replaces it */
export function registerMapLayer(layer: { id: string; features: MapFeatures }): () => void {
  const set = buildSet(layer.features);
  const old = layers.get(layer.id);
  layers.set(layer.id, set);
  if (old) emit(old);
  emit(set);
  return () => {
    if (layers.get(layer.id) !== set) return;
    layers.delete(layer.id);
    emit(set);
  };
}

/**
 * Data loaded square by square, only where somebody looks. Tile (ix, iz) covers
 * x: ix*tileSize .. (ix+1)*tileSize and the same for z; null = nothing there.
 * Above `maxMpp` metres per pixel the layer is left out (register the main roads as a plain layer).
 */
export function registerMapTileLayer(layer: Omit<TileLayer, 'chunks'>): () => void {
  const own: TileLayer = { ...layer, chunks: new Map() };
  tileLayers.set(layer.id, own);
  emit(layer.bounds ?? EVERYWHERE);
  return () => {
    if (tileLayers.get(layer.id) !== own) return;
    tileLayers.delete(layer.id);
    emit(layer.bounds ?? EVERYWHERE);
  };
}

export function registerMapPlace(place: MapPlace): () => void {
  places.set(place.id, place);
  return () => {
    if (places.get(place.id) === place) places.delete(place.id);
  };
}

export function getMapPlaces(): MapPlace[] {
  return [...places.values()];
}

function chunkSet(layer: TileLayer, ix: number, iz: number): FeatureSet | null {
  const key = `${ix},${iz}`;
  const known = layer.chunks.get(key);
  if (known) {
    known.used = performance.now();
    return known.set;
  }
  const chunk: { set: FeatureSet | null; used: number } = { set: null, used: performance.now() };
  layer.chunks.set(key, chunk);
  const s = layer.tileSize;
  const area = { x0: ix * s, x1: (ix + 1) * s, z0: iz * s, z1: (iz + 1) * s };
  try {
    const res = layer.load(ix, iz);
    if (res instanceof Promise) {
      res.then(
        (f) => {
          if (!f) return;
          chunk.set = buildSet(f);
          emit(chunk.set);
        },
        (err) => {
          console.warn(`Mapa: nie wczytano kafla ${layer.id} ${key}`, err);
          setTimeout(() => {
            if (layer.chunks.get(key) !== chunk) return;
            layer.chunks.delete(key);
            emit(area);
          }, RETRY_MS);
        }
      );
    } else if (res) {
      chunk.set = buildSet(res);
    }
  } catch (err) {
    console.warn(`Mapa: błąd kafla ${layer.id} ${key}`, err);
  }
  const keep = layer.keep ?? MAX_CHUNKS;
  if (layer.chunks.size > keep) {
    // Never drop what was drawn a moment ago: it would only be loaded again
    const old = [...layer.chunks].filter(([, c]) => chunk.used - c.used > 10_000).sort((a, b) => a[1].used - b[1].used);
    for (const [k] of old.slice(0, layer.chunks.size - keep)) layer.chunks.delete(k);
  }
  return chunk.set;
}

function eachSet(rect: MapRect, mpp: number, fn: (set: FeatureSet) => void): void {
  for (const set of layers.values()) if (rectsOverlap(set, rect)) fn(set);
  for (const layer of tileLayers.values()) {
    const b = layer.bounds ?? EVERYWHERE;
    if (mpp > layer.maxMpp || !rectsOverlap(b, rect)) continue;
    const s = layer.tileSize;
    for (let ix = Math.floor(Math.max(rect.x0, b.x0) / s); ix * s < Math.min(rect.x1, b.x1); ix++) {
      for (let iz = Math.floor(Math.max(rect.z0, b.z0) / s); iz * s < Math.min(rect.z1, b.z1); iz++) {
        const set = chunkSet(layer, ix, iz);
        if (set) fn(set);
      }
    }
  }
}

/** Only the buildings touching `rect`: the minimap asks for them many times a second */
export function queryMapBuildings(rect: MapRect, mpp: number): MapBuilding[] {
  const buildings: MapBuilding[] = [];
  eachSet(rect, mpp, (set) => {
    for (const b of set.buildings) if (rectsOverlap(b, rect)) buildings.push(b.f);
  });
  return buildings;
}

/** Trees standing in `rect`; the caller asks only when they can be seen (each is a few pixels) */
export function queryMapTrees(rect: MapRect, mpp: number): MapPoint[] {
  const trees: MapPoint[] = [];
  eachSet(rect, mpp, (set) => {
    for (const p of set.trees) if (p[0] >= rect.x0 && p[0] <= rect.x1 && p[1] >= rect.z0 && p[1] <= rect.z1) trees.push(p);
  });
  return trees;
}

/** Everything touching `rect`, in painting order. `mpp` = metres per pixel it will be drawn at */
export function queryMapFeatures(rect: MapRect, mpp: number): { areas: MapArea[]; lines: MapLine[]; buildings: MapBuilding[] } {
  const areas: MapArea[] = [];
  const lines: MapLine[] = [];
  const buildings: MapBuilding[] = [];
  eachSet(rect, mpp, (set) => {
    for (const a of set.areas) if (rectsOverlap(a, rect)) areas.push(a.f);
    for (const l of set.lines) if (rectsOverlap(l, rect)) lines.push(l.f);
    for (const b of set.buildings) if (rectsOverlap(b, rect)) buildings.push(b.f);
  });
  areas.sort((a, b) => MAP_AREA_KINDS.indexOf(a.kind) - MAP_AREA_KINDS.indexOf(b.kind));
  lines.sort((a, b) => Number(a.over ?? false) - Number(b.over ?? false) || MAP_LINE_KINDS.indexOf(a.kind) - MAP_LINE_KINDS.indexOf(b.kind));
  return { areas, lines, buildings };
}
