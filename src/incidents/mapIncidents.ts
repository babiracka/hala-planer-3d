import { isTrafficOn } from '../traffic/trafficSettings';
import { drawPlace } from '../utils/mapMarkers';
import { knownCalls } from './incidents';
import type { Call } from './schedule';

/** Pixels per metre: further out they would only cover the streets */
const ZOOM = 0.03;
const NAMES: Record<Call['kind'], string> = { bump: 'Stłuczka', roof: 'Dachowanie', runOver: 'Potrącenie', rail: 'Wykolejenie' };

/** What has happened within a few streets of the player */
export function drawIncidents(
  ctx: CanvasRenderingContext2D, zoom: number, at: (x: number, z: number) => [number, number],
  visible: (x: number, y: number) => boolean, free: (x0: number, y0: number, x1: number, y1: number) => boolean,
  label: (text: string, x: number, y: number, size: number) => void
): void {
  if (zoom < ZOOM || !isTrafficOn()) return;
  for (const call of knownCalls()) {
    const [x, y] = at(call.x, call.z);
    if (!visible(x, y) || !free(x - 11, y - 11, x + 11, y + 11)) continue;
    drawPlace(ctx, x, y, 10, 'crash');
    if (zoom >= 0.12) label(NAMES[call.kind], x, y + 12, 11);
  }
}
