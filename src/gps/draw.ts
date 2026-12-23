import type { Guidance } from './navigation';
import type { Position } from './roads';

const color = '#ff60d2';

/** Both maps use east/south metres on their ground canvas. */
export function drawRoute(ctx: CanvasRenderingContext2D, me: Position, g: Guidance, scale: number, limit = Infinity) {
  if (g.arrived) return;
  ctx.save();
  ctx.lineJoin = ctx.lineCap = 'round';
  function stroke() {
    ctx.strokeStyle = '#401337';
    ctx.lineWidth = 6 / scale;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = 3.5 / scale;
    ctx.stroke();
  }
  ctx.beginPath();
  const first = g.path[0];
  let last = me;
  // The minimap only needs the beginning of a long drive.
  const length = Math.min(g.path.length, limit);
  for (let i = 0; i < length; i++) {
    last = g.path[i];
    ctx.lineTo(-last.z, last.x);
  }
  stroke();
  ctx.setLineDash([6 / scale, 5 / scale]);
  ctx.beginPath();
  if (first) {
    ctx.moveTo(-me.z, me.x);
    ctx.lineTo(-first.z, first.x);
  }
  if (length === g.path.length) {
    ctx.moveTo(-last.z, last.x);
    ctx.lineTo(-g.goal.z, g.goal.x);
  }
  stroke();
  ctx.restore();
}

export function drawPin(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.strokeStyle = '#401337';
  ctx.lineWidth = 2;
  ctx.fillStyle = color;
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, r * 0.45, 0, Math.PI * 2);
  ctx.fillStyle = '#fff';
  ctx.fill();
  ctx.restore();
}
