import { searchCircle } from './progress';

/** The part of the country to look in, once one has been looking long enough. Never the barn itself */
export function drawBarnHint(ctx: CanvasRenderingContext2D, zoom: number, at: (x: number, z: number) => [number, number], label: (text: string, x: number, y: number, size: number) => void): void {
  const c = searchCircle();
  if (!c) return;
  const [x, y] = at(c.x, c.z);
  const r = Math.max(9, c.r * zoom);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(224, 164, 74, 0.16)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 6]);
  ctx.strokeStyle = '#e0a44a';
  ctx.stroke();
  ctx.setLineDash([]);
  label('Gdzieś tutaj', x, y + r + 4, 12);
}
