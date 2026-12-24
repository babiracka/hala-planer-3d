import { drawPlace } from '../utils/mapMarkers';
import { SCRAPYARDS, type Scrapyard } from './scrapyards';
import { isEconomyOn } from './wallet';

/** Pixels per metre: there are few of them, so they show from further out than the stations */
const ZOOM = 0.02;
let drawn: Array<{ yard: Scrapyard; x: number; y: number }> = [];

export function drawScrapyards(
  ctx: CanvasRenderingContext2D, zoom: number, at: (x: number, z: number) => [number, number],
  visible: (x: number, y: number) => boolean, free: (x0: number, y0: number, x1: number, y1: number) => boolean,
  label: (text: string, x: number, y: number, size: number) => void
): void {
  drawn = [];
  if (zoom < ZOOM || !isEconomyOn()) return;
  for (const yard of SCRAPYARDS) {
    const [x, y] = at(yard.x, yard.z);
    if (!visible(x, y) || !free(x - 11, y - 11, x + 11, y + 11)) continue;
    drawn.push({ yard, x, y });
    drawPlace(ctx, x, y, 10, 'scrap');
    if (zoom >= 0.08) label(yard.name, x, y + 12, 11);
  }
}

export const forgetScrapyards = (): void => { drawn = []; };

export function scrapyardNear(x: number, y: number, reach = 16): Scrapyard | null {
  let found: Scrapyard | null = null;
  for (const d of drawn) {
    const off = Math.hypot(d.x - x, d.y - y);
    if (off < reach) { reach = off; found = d.yard; }
  }
  return found;
}
