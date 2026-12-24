import React from 'react';
import { Navigation, X } from 'lucide-react';
import { drawPlace } from '../utils/mapMarkers';
import { isTrafficOn } from '../traffic/trafficSettings';
import { isPoliceOn } from './policeSettings';
import { radarRecords, RADARS, type Radar } from './radars';
import { Ranking } from './Ranking';
import './police.css';

/** Pixels per metre: further out they would only cover the streets */
const ZOOM = 0.03;
let drawn: Array<{ radar: Radar; x: number; y: number }> = [];

export function drawRadars(
  ctx: CanvasRenderingContext2D, zoom: number, at: (x: number, z: number) => [number, number],
  visible: (x: number, y: number) => boolean, free: (x0: number, y0: number, x1: number, y1: number) => boolean,
  label: (text: string, x: number, y: number, size: number) => void
): void {
  drawn = [];
  if (zoom < ZOOM || !isPoliceOn() || !isTrafficOn()) return;
  for (const radar of RADARS) {
    const [x, y] = at(radar.x, radar.z);
    if (!visible(x, y) || !free(x - 11, y - 11, x + 11, y + 11)) continue;
    drawn.push({ radar, x, y });
    drawPlace(ctx, x, y, 10, 'radar');
    const best = radarRecords.of(radar.id)[0];
    if (best && zoom >= 0.12) label(`${best.kmh} km/h`, x, y + 12, 11);
  }
}
export const forgetRadars = (): void => { drawn = []; };

/** The drawn camera closest to a point of the map (CSS px from its corner) */
export function radarNear(x: number, y: number, reach = 16): Radar | null {
  let found: Radar | null = null;
  for (const d of drawn) {
    const off = Math.hypot(d.x - x, d.y - y);
    if (off < reach) { reach = off; found = d.radar; }
  }
  return found;
}

export const MapRadar: React.FC<{ radar: Radar; onClose: () => void; onNavigate: () => void }> = ({ radar, onClose, onNavigate }) => (
  <section className="police-map-card" aria-label={`Fotoradar ${radar.name}`}>
    <header>
      <i className="police-limit">{radar.limit}</i>
      <strong>{radar.name}</strong>
      <button type="button" onClick={onClose} aria-label="Zamknij"><X size={16} /></button>
    </header>
    <Ranking book={radarRecords} place={radar.id} rows={8} />
    <button type="button" className="police-go" onClick={onNavigate}><Navigation size={14} /> Prowadź</button>
  </section>
);
