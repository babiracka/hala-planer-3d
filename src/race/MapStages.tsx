import React from 'react';
import { ArrowLeft, Flag, Navigation, X } from 'lucide-react';
import { drawPlace } from '../utils/mapMarkers';
import { mapE, mapS } from '../utils/mapRaster';
import { requestTripToStage } from '../travel/regionTrip';
import { goToTrail } from '../offroad/goToTrail';
import { type Trail, trailLine, TRAIL_HALF, TRAILS } from '../offroad/trails';
import { stageFacts, STAGES, TRAIL_STAGES, type RallyStage } from './stages';
import '../police/police.css';
import '../speedzone/zones.css';
import { isNormalMode } from '../mode/gameMode';

/** Dark orange, unlike every road and the yellow of races */
const TRAIL_COLOR = '#c2500a';
const trailLines = new Map(TRAILS.map((t) => [t, trailLine(t)]));

function strokeTrail(ctx: CanvasRenderingContext2D, trail: Trail, width: number, at: (x: number, z: number) => [number, number]): void {
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.beginPath();
  trailLines.get(trail)!.forEach((p) => ctx.lineTo(...at(p.x, p.z)));
  ctx.lineWidth = width + 2;
  ctx.strokeStyle = 'rgba(20, 22, 27, 0.6)';
  ctx.stroke();
  ctx.lineWidth = width;
  ctx.strokeStyle = TRAIL_COLOR;
  ctx.stroke();
}

/** All off-road trails, always on the map: as wide as the real ones, but never too thin to see */
export function drawTrails(ctx: CanvasRenderingContext2D, zoom: number, at: (x: number, z: number) => [number, number]): void {
  for (const t of TRAILS) strokeTrail(ctx, t, Math.max(3, 2 * TRAIL_HALF * zoom), at);
}

/** Their names, at the start */
export function drawTrailNames(at: (x: number, z: number) => [number, number], visible: (x: number, y: number) => boolean,
  free: (x0: number, y0: number, x1: number, y1: number) => boolean, label: (text: string, x: number, y: number, size: number) => void): void {
  for (const { name, route } of TRAILS) {
    const [x, y] = at(route.points[0].x, route.points[0].z);
    if (visible(x, y) && free(x - 45, y + 4, x + 45, y + 22)) label(name, x, y + 6, 12);
  }
}

/** The stage picked from the list, drawn over the roads */
export function drawStage(ctx: CanvasRenderingContext2D, stage: RallyStage, at: (x: number, z: number) => [number, number]): void {
  const { points } = stage.route;
  if (stage.trail) strokeTrail(ctx, stage.trail, 6, at);
  else {
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.beginPath();
    points.forEach((p) => ctx.lineTo(...at(p.x, p.z)));
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#fbbf24';
    ctx.setLineDash([9, 6]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  drawPlace(ctx, ...at(points[0].x, points[0].z), 11, 'pin');
  if (stage.trail && stage.trail.laps > 1) return;
  const end = points[points.length - 1];
  drawPlace(ctx, ...at(end.x, end.z), 11, 'flag');
}

/** The whole stage in view */
export function stageView(stage: RallyStage): { e: number; s: number; zoom: number } {
  const xs = stage.route.points.map((p) => p.x);
  const zs = stage.route.points.map((p) => p.z);
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
  const zoom = Math.min(0.35, 340 / span);
  // Up a little: the card covers the lower part of the map
  return { e: mapE((Math.min(...zs) + Math.max(...zs)) / 2), s: mapS((Math.min(...xs) + Math.max(...xs)) / 2) + 130 / zoom, zoom };
}

/** What the card shows: a list, or one of them */
export type StageView = RallyStage | 'all' | 'trails';

interface Props {
  stage: StageView;
  /** At the wheel, so the car can be taken to the start */
  driving: boolean;
  onPick: (stage: StageView) => void;
  onClose: () => void;
  onNavigate: (stage: RallyStage) => void;
}

/** All rally stages, or one of them */
export const MapStages: React.FC<Props> = ({ stage, driving, onPick, onClose, onNavigate }) => {
  const close = <button type="button" onClick={onClose} aria-label="Zamknij"><X size={16} /></button>;
  if (stage === 'all' || stage === 'trails') return (
    <section className="police-map-card zone-card" aria-label={stage === 'all' ? 'Odcinki rajdowe' : 'Trasy terenowe'}>
      <header><strong>{stage === 'all' ? 'Odcinki rajdowe w Górach Sowich' : 'Trasy terenowe'}</strong>{close}</header>
      <ul className="zone-list">
        {(stage === 'all' ? STAGES : TRAIL_STAGES).map((s) => (
          <li key={s.id}>
            <button type="button" onClick={() => onPick(s)}><span>{s.name}<small>{s.pass} · {stageFacts(s)}</small></span></button>
          </li>
        ))}
      </ul>
    </section>
  );
  const [start] = stage.route.points;
  return (
    <section className="police-map-card zone-card" aria-label={stage.name}>
      <header>
        <button type="button" onClick={() => onPick(stage.trail ? 'trails' : 'all')} aria-label="Cała lista"><ArrowLeft size={16} /></button>
        <strong>{stage.name}</strong>
        {close}
      </header>
      <p className="zone-facts"><span>{stage.pass}</span><span>{stageFacts(stage)}</span></p>
      <p className="zone-facts"><span>{stage.trail ? 'Na czas: „Zaplanuj wyścig”, lista Trasa terenowa. Najlepiej na terenowych oponach.' : 'Na czas: „Zaplanuj wyścig”, tryb Rajd.'}</span></p>
      {!isNormalMode() && <button type="button" className="police-go" disabled={!driving}
        onClick={() => { if (stage.trail) goToTrail(stage.trail, null); else requestTripToStage({ name: stage.name, ...start, back: stage.back }); onClose(); }}>
        <Flag size={14} /> {driving ? 'Jedź na start' : 'Wsiądź do auta, aby jechać na start'}
      </button>}
      <button type="button" className="police-go" onClick={() => onNavigate(stage)}><Navigation size={14} /> Prowadź na start</button>
    </section>
  );
};
