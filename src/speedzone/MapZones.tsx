import React, { useSyncExternalStore } from 'react';
import { ArrowLeft, Navigation, X } from 'lucide-react';
import type { GpsGoal } from '../gps/navigation';
import { Ranking } from '../police/Ranking';
import { drawPlace } from '../utils/mapMarkers';
import { mapE, mapS } from '../utils/mapRaster';
import { avgText, headingAt, kmText, starsFor, zoneRecords, ZONES } from './zones';
import { ZoneStars } from './ZoneHud';
import '../police/police.css';
import './zones.css';

let drawn: Array<{ id: number; x: number; y: number }> = [];

export function drawZoneLines(ctx: CanvasRenderingContext2D, at: (x: number, z: number) => [number, number]): void {
  ctx.lineJoin = ctx.lineCap = 'round';
  for (const zone of ZONES) {
    ctx.beginPath();
    zone.x.forEach((x, i) => ctx.lineTo(...at(x, zone.z[i])));
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#facc15';
    ctx.stroke();
  }
}

/** The way measured and a sign at its first camera, at every zoom: there are only a few */
export function drawZones(
  ctx: CanvasRenderingContext2D, at: (x: number, z: number) => [number, number],
  visible: (x: number, y: number) => boolean, free: (x0: number, y0: number, x1: number, y1: number) => boolean,
  label: (text: string, x: number, y: number, size: number) => void
): void {
  drawn = [];
  drawZoneLines(ctx, at);
  for (const zone of ZONES) {
    const [x, y] = at(zone.x[0], zone.z[0]);
    if (!visible(x, y) || !free(x - 12, y - 12, x + 12, y + 12)) continue;
    drawn.push({ id: zone.id, x, y });
    drawPlace(ctx, x, y, 11, 'zone');
    const best = zoneRecords.of(zone.id)[0];
    label(best ? `${zone.road} · ${avgText(best.kmh)} km/h` : zone.road, x, y + 13, 11);
  }
}
export const forgetZones = (): void => { drawn = []; };

/** The drawn zone closest to a point of the map (CSS px from its corner) */
export function zoneNear(x: number, y: number, reach = 16): number | null {
  let found: number | null = null;
  for (const d of drawn) {
    const off = Math.hypot(d.x - x, d.y - y);
    if (off < reach) { reach = off; found = d.id; }
  }
  return found;
}

/** The whole zone in view */
export function zoneView(id: number): { e: number; s: number; zoom: number } {
  const { x, z, length } = ZONES[id];
  const n = x.length - 1;
  const zoom = 340 / length;
  // Up a little: the card covers the lower part of the map
  return { e: mapE((z[0] + z[n]) / 2), s: mapS((x[0] + x[n]) / 2) + 130 / zoom, zoom };
}

/** A run-up before the first camera: the GPS ends there, and the clock starts at full speed */
export function zoneGoal(id: number): GpsGoal {
  const zone = ZONES[id];
  const yaw = headingAt(zone, false);
  return { x: zone.x[0] - Math.sin(yaw) * 20, z: zone.z[0] - Math.cos(yaw) * 20, name: `Pomiar: ${zone.road}, ${zone.name}`, radius: 40 };
}

interface Props { zone: number | 'all'; onPick: (zone: number | 'all') => void; onClose: () => void; onNavigate: (zone: number) => void }

/** All average speed checks, or one with its ranking */
export const MapZones: React.FC<Props> = ({ zone: picked, onPick, onClose, onNavigate }) => {
  useSyncExternalStore(zoneRecords.subscribe, zoneRecords.version);
  const close = <button type="button" onClick={onClose} aria-label="Zamknij"><X size={16} /></button>;
  if (picked === 'all') {
    const total = ZONES.reduce((sum, z) => sum + starsFor(z, zoneRecords.ownBest(z.id)), 0);
    return (
      <section className="police-map-card zone-card" aria-label="Strefy prędkości">
        <header><strong>Odcinkowe pomiary prędkości</strong><span className="zone-total">{total}/{ZONES.length * 3} ★</span>{close}</header>
        <ul className="zone-list">
          {ZONES.map((z) => {
            const best = zoneRecords.of(z.id)[0];
            return (
              <li key={z.id}>
                <button type="button" onClick={() => onPick(z.id)}>
                  <b>{z.road}</b>
                  <span>{z.name}<small>{best ? `${best.me ? 'Ty' : best.name}: ${avgText(best.kmh)} km/h` : 'Brak wyników'}</small></span>
                  <ZoneStars stars={starsFor(z, zoneRecords.ownBest(z.id))} size={14} />
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    );
  }
  const zone = ZONES[picked];
  return (
    <section className="police-map-card zone-card" aria-label={`Odcinkowy pomiar ${zone.name}`}>
      <header>
        <button type="button" onClick={() => onPick('all')} aria-label="Wszystkie strefy"><ArrowLeft size={16} /></button>
        <strong>{zone.road} · {zone.name}</strong>
        {close}
      </header>
      <p className="zone-facts"><span>{kmText(zone.length)}, limit {zone.limit} km/h</span><ZoneStars stars={starsFor(zone, zoneRecords.ownBest(zone.id))} size={16} /></p>
      <p className="zone-facts"><span>Średnia na gwiazdki</span><span>{zone.stars.join(' / ')} km/h</span></p>
      <Ranking book={zoneRecords} place={zone.id} rows={8} format={avgText} />
      <button type="button" className="police-go" onClick={() => onNavigate(zone.id)}><Navigation size={14} /> Prowadź na start</button>
    </section>
  );
};
