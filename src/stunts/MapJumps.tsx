import React, { useSyncExternalStore } from 'react';
import { ArrowLeft, Navigation, X } from 'lucide-react';
import type { GpsGoal } from '../gps/navigation';
import { ZoneStars } from '../speedzone/ZoneHud';
import { drawPlace } from '../utils/mapMarkers';
import { mapE, mapS } from '../utils/mapRaster';
import { JUMPS } from './jumps';
import { jumpRecords, metresText, starsOf } from './stuntStore';
import '../police/police.css';
import '../speedzone/zones.css';

let drawn: Array<{ id: number; x: number; y: number }> = [];

export function drawJumps(
  ctx: CanvasRenderingContext2D, at: (x: number, z: number) => [number, number],
  visible: (x: number, y: number) => boolean, free: (x0: number, y0: number, x1: number, y1: number) => boolean,
  label: (text: string, x: number, y: number, size: number) => void
): void {
  drawn = [];
  for (const j of JUMPS) {
    const [x, y] = at(j.x, j.z);
    if (!visible(x, y) || !free(x - 12, y - 12, x + 12, y + 12)) continue;
    drawn.push({ id: j.id, x, y });
    drawPlace(ctx, x, y, 11, 'jump');
    label(j.name, x, y + 13, 11);
  }
}
export const forgetJumps = (): void => { drawn = []; };

/** The drawn ramp closest to a point of the map (CSS px from its corner) */
export function jumpNear(x: number, y: number, reach = 16): number | null {
  let found: number | null = null;
  for (const d of drawn) {
    const off = Math.hypot(d.x - x, d.y - y);
    if (off < reach) { reach = off; found = d.id; }
  }
  return found;
}

const ZOOM = 1.6;
/** Up a little: the card covers the lower part of the map */
export const jumpView = (id: number): { e: number; s: number; zoom: number } => ({ e: mapE(JUMPS[id].z), s: mapS(JUMPS[id].x) + 130 / ZOOM, zoom: ZOOM });

export const jumpGoal = (id: number): GpsGoal => ({ x: JUMPS[id].start[0], z: JUMPS[id].start[1], name: `Skok: ${JUMPS[id].place}`, radius: 12 });

const total = (): number => JUMPS.reduce((sum, j) => sum + starsOf(j, jumpRecords.ownBest(j.id)), 0);

interface Props { jump: number | 'all'; onPick: (jump: number | 'all') => void; onClose: () => void; onNavigate: (jump: number) => void }

/** All stunt jumps, or one of them */
export const MapJumps: React.FC<Props> = ({ jump: picked, onPick, onClose, onNavigate }) => {
  useSyncExternalStore(jumpRecords.subscribe, jumpRecords.version);
  const close = <button type="button" onClick={onClose} aria-label="Zamknij"><X size={16} /></button>;
  if (picked === 'all') {
    return (
      <section className="police-map-card zone-card" aria-label="Skoki kaskaderskie">
        <header><strong>Skoki kaskaderskie</strong><span className="zone-total">{total()}/{JUMPS.length * 3} ★</span>{close}</header>
        <ul className="zone-list">
          {JUMPS.map((j) => {
            const best = jumpRecords.ownBest(j.id);
            return (
              <li key={j.id}>
                <button type="button" onClick={() => onPick(j.id)}>
                  <span>{j.name}<small>{j.place}{best !== null && ` · ${metresText(best)} m`}</small></span>
                  <ZoneStars stars={starsOf(j, best)} size={14} />
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    );
  }
  const jump = JUMPS[picked];
  const best = jumpRecords.ownBest(jump.id);
  return (
    <section className="police-map-card zone-card" aria-label={`Skok ${jump.name}`}>
      <header>
        <button type="button" onClick={() => onPick('all')} aria-label="Wszystkie skoki"><ArrowLeft size={16} /></button>
        <strong>{jump.name}</strong>
        {close}
      </header>
      <p className="zone-facts"><span>{jump.place}</span><ZoneStars stars={starsOf(jump, best)} size={16} /></p>
      <p className="zone-facts"><span>Metry na gwiazdki</span><span>{jump.stars.join(' / ')} m</span></p>
      <p className="zone-facts"><span>Twój rekord</span><span>{best === null ? 'brak' : `${metresText(best)} m`}</span></p>
      <button type="button" className="police-go" onClick={() => onNavigate(jump.id)}><Navigation size={14} /> Prowadź na rozbieg</button>
    </section>
  );
};
