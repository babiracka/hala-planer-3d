import { SIGHTS, isSeen, sightById, type Sight } from './sights';
import { thumbOf } from './thumbs';

/** Longer side of the picture at least (CSS px): zoomed in, it stands to scale on its own ground plan */
const SMALLEST = 78;
/** Pixels per metre: further out the whole city is a few signs wide */
const ZOOM = 0.02;
const NAMES = 0.12;
let drawn: Array<{ sight: Sight; x: number; y: number; reach: number }> = [];

function drawUnknown(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, text: string): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = '#1c4f8f';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.font = `800 ${Math.round(r * 1.4)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(text, x, y + r * 0.08);
  ctx.restore();
}

/** Its model once it is seen, a question mark until then. Returns how far down it reaches (px) */
export function drawSight(ctx: CanvasRenderingContext2D, id: string | undefined, x: number, y: number, r: number, zoom = 0): number {
  const sight = id === undefined ? undefined : sightById(id);
  const thumb = sight && isSeen(sight.id) ? thumbOf(sight.id) : null;
  if (!thumb) {
    drawUnknown(ctx, x, y, r, sight && isSeen(sight.id) ? '…' : '?');
    return r;
  }
  const k = Math.max(zoom, SMALLEST / Math.max(thumb.w, thumb.h));
  ctx.drawImage(thumb.image, x - thumb.cx * k, y - thumb.cy * k, thumb.w * k, thumb.h * k);
  return (thumb.h - thumb.cy) * k;
}

/** The models go under the signs of other places, the question marks give way to them: hence two calls, `models` first */
export function drawSights(
  models: boolean, ctx: CanvasRenderingContext2D, zoom: number, at: (x: number, z: number) => [number, number],
  visible: (x: number, y: number) => boolean, free: (x0: number, y0: number, x1: number, y1: number) => boolean,
  label: (text: string, x: number, y: number, size: number) => void
): void {
  if (models) drawn = [];
  if (zoom < ZOOM) return;
  for (const sight of SIGHTS) {
    const seen = isSeen(sight.id);
    if (seen !== models) continue;
    const [x, y] = at(sight.x, sight.z);
    const half = seen ? 24 : 11;
    // Large enough to be the building itself, it takes no room from the signs
    const real = seen && sight.r * 2 * zoom > SMALLEST;
    if (!visible(x, y) || (!real && !free(x - half, y - half, x + half, y + half))) continue;
    drawn.push({ sight, x, y, reach: seen ? 32 : 16 });
    const down = drawSight(ctx, sight.id, x, y, 11, zoom);
    if (seen && zoom >= NAMES) label(sight.name, x, y + down + 2, 12);
  }
}

/** None drawn: none to tap */
export const forgetSights = (): void => { drawn = []; };

/** The drawn sight closest to a point of the map (CSS px from its corner) */
export function sightAt(x: number, y: number): Sight | null {
  let found: Sight | null = null;
  let best = Infinity;
  for (const d of drawn) {
    const off = Math.hypot(d.x - x, d.y - y);
    if (off < d.reach && off < best) { best = off; found = d.sight; }
  }
  return found;
}
