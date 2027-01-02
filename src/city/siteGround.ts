import { ESTATE_POLYGON, type Point2, pointInPolygon, SITE_BIKE_PATH, SITE_BIKE_PATH_WIDTH, SITE_ROAD, SITE_ROAD_WIDTH } from '../utils/smardzowSite';
import { isOnSite, SITE_RECTS } from './bounds';
import { POZNAN_VIADUCT } from './poznanSite.ts';
import { type CityTile, L_MARKED, LINE, PAVE, TILE_SIZE } from './tileFormat';

/**
 * The tiles are cut out along the hall's own map (`SITE_RECTS`), and the hall fills the hole with a plain meadow. With
 * the city awake its ground goes on below the estate instead: the fields seen from space and Mikołaja Reja street look
 * the same on both sides of the edge. Only for the eye: what the wheels feel there stays with `surfaces.ts`.
 */
const HALF = TILE_SIZE / 2;
/** Where the street of the tiles ends at the edge of the hall's map */
const [WEST, EAST]: [Point2, Point2] = [[35.2, 250], [110.4, -450]];
const ROAD: Point2[] = [WEST, ...SITE_ROAD.filter(([, z]) => z < WEST[1] && z > EAST[1]), EAST];

/** On the hall's own map, but outside the walls of the estate: looks like the country around it */
export const isOutsideWalls = (x: number, z: number): boolean => isOnSite(x, z) && !pointInPolygon(x, z, ESTATE_POLYGON);

/** Tor Poznań is not in the tiles: without this the viaduct over it would have a pier on the asphalt */
export function withPoznanPiers(tile: CityTile, ix: number, iz: number): CityTile {
  const { at, reach, ...v } = POZNAN_VIADUCT;
  const [x, z] = [v.x - ix * TILE_SIZE - HALF, v.z - iz * TILE_SIZE - HALF];
  if (Math.max(Math.abs(x), Math.abs(z)) > HALF + reach) return tile;
  const within = [x - reach, z - reach, x + reach, z - reach, x + reach, z + reach, x - reach, z + reach];
  return { ...tile, spans: [...(tile.spans ?? []), { ...v, at, within, x, z }] };
}

/** The tile with its ground whole again. In the tile worker */
export function withSiteGround(tile: CityTile, ix: number, iz: number): CityTile {
  const [x0, z0] = [ix * TILE_SIZE, iz * TILE_SIZE];
  if (!SITE_RECTS.some((r) => r[0] < x0 + TILE_SIZE && r[2] > x0 && r[1] < z0 + TILE_SIZE && r[3] > z0)) return tile;
  const line = (pts: Point2[], kind: number, width: number, flags: number) => ({ kind, width, flags, pave: PAVE.asphalt, pts: pts.flatMap(([x, z]) => [x - x0 - HALF, z - z0 - HALF]) });
  const own = [line(SITE_BIKE_PATH, LINE.cycleway, SITE_BIKE_PATH_WIDTH, 0), line(ROAD, LINE.tertiary, SITE_ROAD_WIDTH, L_MARKED)];
  return { ...tile, cells: [[-HALF, -HALF, HALF, HALF]], lines: [...tile.lines, ...own].sort((a, b) => a.kind - b.kind) };
}
