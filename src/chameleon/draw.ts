import { drawPin } from '../gps/draw';
import { getChameleon, isChameleon, isInRound } from './round';
import { AREA_RADIUS, AREAS, isPlayed } from './rules';

type At = (x: number, z: number) => [number, number];

function ring(ctx: CanvasRenderingContext2D, [x, y]: [number, number], r: number, color: string, fill: boolean, dash: number[] = []): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = `${color}38`; ctx.fill(); }
  ctx.setLineDash(dash);
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.setLineDash([]);
}

/** What the big map shows first during a round: all of its area */
export function chameleonArea(): { x: number; z: number; size: number } | null {
  const { state: s } = getChameleon();
  return isPlayed(s) && isInRound() ? { x: AREAS[s.area].x, z: AREAS[s.area].z, size: AREA_RADIUS * 2.3 } : null;
}

/** On the big map: the area, the hint, the addresses and, after the round, the way the chameleon went */
export function drawChameleon(ctx: CanvasRenderingContext2D, zoom: number, at: At, label: (text: string, x: number, y: number, size: number) => void): void {
  const { state: s } = getChameleon();
  if (!isPlayed(s) || !isInRound()) return;
  const over = s.phase === 'finished';
  ctx.save();
  const area = AREAS[s.area];
  ring(ctx, at(area.x, area.z), AREA_RADIUS * zoom, '#f59e0b', false, [12, 8]);
  if (s.hint) ring(ctx, at(s.hint.x, s.hint.z), s.hint.radius * zoom, '#ef4444', true);
  if (over || isChameleon(s)) {
    s.goals.forEach((g, i) => {
      const [x, y] = at(g.x, g.z);
      drawPin(ctx, x, y, 9);
      label(`${g.done ? '✓ ' : ''}${i + 1}. ${g.name}`, x, y + 12, 12);
    });
  }
  const { trail, closest } = s.result ?? { trail: [], closest: null };
  if (over && trail.length > 2) {
    for (const [color, width] of [['#052e16', 7], ['#4ade80', 4]] as const) {
      ctx.beginPath();
      for (let i = 0; i < trail.length; i += 2) ctx.lineTo(...at(trail[i], trail[i + 1]));
      ctx.lineJoin = 'round';
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    }
    label('Start', ...at(trail[0], trail[1]), 12);
    label('Koniec', ...at(trail[trail.length - 2], trail[trail.length - 1]), 12);
    if (closest) {
      const p = at(closest.x, closest.z);
      ring(ctx, p, 9, '#facc15', true);
      label(`${closest.nickname}: ${closest.distance} m`, p[0], p[1] + 12, 12);
    }
  }
  ctx.restore();
}

/** On the minimap: only where to look. Out of sight, `locate` puts it on the frame */
export function drawChameleonMini(ctx: CanvasRenderingContext2D, locate: (x: number, z: number) => { x: number; y: number }): void {
  const { state: s } = getChameleon();
  if (!isPlayed(s) || !isInRound()) return;
  if (isChameleon(s)) for (const g of s.goals) if (!g.done) { const p = locate(g.x, g.z); drawPin(ctx, p.x, p.y, 6); }
  if (s.hint && !isChameleon(s)) { const p = locate(s.hint.x, s.hint.z); ring(ctx, [p.x, p.y], 9, '#ef4444', true); }
}
