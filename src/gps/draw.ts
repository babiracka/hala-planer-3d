import type { Guidance } from './navigation';
import type { Position, Turn } from './roads';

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

/** Sign of a turn, white, in a square of `size` around x, y */
export function drawTurn(ctx: CanvasRenderingContext2D, turn: Turn, x: number, y: number, size: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 20, size / 20);
  // Drawn as going right
  if (turn.kind === 'left' || turn.kind === 'keep-left' || turn.kind === 'back') ctx.scale(-1, 1);
  ctx.strokeStyle = ctx.fillStyle = '#fff';
  ctx.lineWidth = 2.6;
  ctx.lineCap = ctx.lineJoin = 'round';
  const head = (hx: number, hy: number, angle: number) => {
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(0, -5);
    ctx.lineTo(4.5, 1.5);
    ctx.lineTo(-4.5, 1.5);
    ctx.fill();
    ctx.restore();
  };
  ctx.beginPath();
  if (turn.kind === 'ring') {
    ctx.arc(0, 0, 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.font = 'bold 10px Barlow, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(turn.exit ?? ''), 0, 0.5);
  } else if (turn.kind === 'back') {
    ctx.moveTo(-5, 8);
    ctx.lineTo(-5, -2);
    ctx.arc(0, -2, 5, Math.PI, 0);
    ctx.lineTo(5, 3);
    ctx.stroke();
    head(5, 4, Math.PI);
  } else if (turn.kind === 'left' || turn.kind === 'right' || turn.kind === 'leave') {
    ctx.moveTo(-5, 8);
    ctx.lineTo(-5, 0);
    ctx.quadraticCurveTo(-5, -3, -2, -3);
    ctx.lineTo(3, -3);
    ctx.stroke();
    head(4, -3, Math.PI / 2);
  } else {
    ctx.moveTo(-3, 8);
    ctx.lineTo(-3, 3);
    ctx.lineTo(2, -3);
    ctx.stroke();
    head(3, -4, 0.7);
  }
  ctx.restore();
}
