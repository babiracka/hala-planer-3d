import { drawPlace } from '../utils/mapMarkers';
import { isEconomyOn } from '../economy/wallet';
import { isFence } from '../economy/theft';
import { STATIONS, type Station } from './stations';

/** Pixels per metre: further out only a few would fit */
const ZOOM = 0.05;
let drawn: Array<{ station: Station; x: number; y: number }> = [];

/** Petrol stations on the big map, after everything that matters more */
export function drawStations(
  ctx: CanvasRenderingContext2D, zoom: number, at: (x: number, z: number) => [number, number],
  visible: (x: number, y: number) => boolean, free: (x0: number, y0: number, x1: number, y1: number) => boolean,
  label: (text: string, x: number, y: number, size: number) => void
): void {
  drawn = [];
  if (zoom < ZOOM) return;
  for (const station of STATIONS) {
    const [x, y] = at(station.x, station.z);
    if (!visible(x, y) || !free(x - 11, y - 11, x + 11, y + 11)) continue;
    drawn.push({ station, x, y });
    drawPlace(ctx, x, y, 10, 'fuel');
    const fence = isEconomyOn() && isFence(station);
    if (zoom >= (fence ? 0.12 : 0.45)) label(fence ? `${station.brand.name} · skup aut` : station.brand.name, x, y + 12, 11);
  }
}

/** None drawn: none to tap */
export const forgetStations = (): void => { drawn = []; };

/** The drawn station closest to a point of the map (CSS px from its corner) */
export function stationNear(x: number, y: number, reach = 16): Station | null {
  let found: Station | null = null;
  for (const d of drawn) {
    const off = Math.hypot(d.x - x, d.y - y);
    if (off < reach) { reach = off; found = d.station; }
  }
  return found;
}
