import { AREA, B_HIDDEN, B_SHELL, decodeTile, LINE, TILE_SIZE, type Ring } from './tileFormat';

/**
 * The city as flat outlines, for maps. Coordinates are world metres [x, z] (-X = North, -Z = East); the shapes
 * fit `registerMapLayer` / `registerMapTileLayer` of the map (utils/mapLayers.ts). Nothing is loaded until asked for.
 */
type Point = readonly [number, number];
export interface CityMapFeatures {
  areas: Array<{ kind: 'grass' | 'scrub' | 'field' | 'water' | 'paved' | 'dirt'; pts: Point[] }>;
  lines: Array<{ kind: 'path' | 'rail' | 'street' | 'road'; width: number; pts: Point[] }>;
  buildings: Array<{ pts: Point[]; height: number }>;
}

export const CITY_MAP_TILE = TILE_SIZE;

const AREA_KIND: Record<number, CityMapFeatures['areas'][number]['kind']> = {
  [AREA.farmland]: 'field', [AREA.wetland]: 'scrub', [AREA.park]: 'grass', [AREA.grass]: 'grass', [AREA.scrub]: 'scrub',
  [AREA.wood]: 'scrub', [AREA.sand]: 'dirt', [AREA.pitch]: 'grass', [AREA.parking]: 'paved', [AREA.plaza]: 'paved', [AREA.water]: 'water',
};

function lineKind(kind: number): CityMapFeatures['lines'][number]['kind'] | null {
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
export async function loadCityMapTile(ix: number, iz: number): Promise<CityMapFeatures | null> {
  const { v, rows } = await loadIndex();
  if (!rows[ix]?.includes(iz)) return null;
  const res = await fetch(`${base()}${ix}_${iz}.bin?${v}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const tile = decodeTile(await res.arrayBuffer());
  const ox = (ix + 0.5) * TILE_SIZE;
  const oz = (iz + 0.5) * TILE_SIZE;
  const world = (r: Ring): Point[] => Array.from({ length: r.length / 2 }, (_, i) => [r[i * 2] + ox, r[i * 2 + 1] + oz] as const);
  return {
    areas: tile.areas.filter((a) => AREA_KIND[a.kind]).map((a) => ({ kind: AREA_KIND[a.kind], pts: world(a.rings[0]) })),
    lines: [...tile.lines, ...tile.decks].flatMap((l) => {
      const kind = lineKind(l.kind);
      return kind ? [{ kind, width: l.width, pts: world(l.pts) }] : [];
    }),
    buildings: tile.buildings.filter((b) => !(b.flags & (B_HIDDEN | B_SHELL))).map((b) => ({ pts: world(b.rings[0]), height: b.height + b.roofHeight })),
  };
}

/** Main roads, railways and large waters of the whole city in one small file, for the zoomed-out map */
export async function loadCityOverview(): Promise<CityMapFeatures> {
  const { v } = await loadIndex();
  const o = await fetch(`${base()}overview.json?${v}`).then((r) => r.json() as Promise<{ roads: number[][]; rails: number[][]; water: number[][] }>);
  const pts = (p: number[], from: number): Point[] => Array.from({ length: (p.length - from) / 2 }, (_, i) => [p[from + i * 2], p[from + i * 2 + 1]] as const);
  return {
    areas: o.water.map((p) => ({ kind: 'water', pts: pts(p, 0) })),
    lines: [...o.roads.map((p) => ({ kind: 'road' as const, width: p[0], pts: pts(p, 1) })), ...o.rails.map((p) => ({ kind: 'rail' as const, width: 3, pts: pts(p, 0) }))],
    buildings: [],
  };
}
