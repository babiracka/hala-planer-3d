import React, { useEffect, useState, useSyncExternalStore, type MutableRefObject, type RefObject } from 'react';
import type { MapRace } from '../race/RaceMap';
import { isStopOpen, STOPS, stopColor, stopIcon, type Stop } from './stops';
import { StopIcon } from './TravelHud';
import { getTravel, setTravel, subscribeTravel, travelTo } from './travel';

type At = (x: number, z: number) => [number, number];
/** Pixels per metre: further out only the important places stay */
const STOP_ZOOM = 0.05;
const NAME_ZOOM = 0.45;
const REACH = 20;

/** What the last frame drew, in CSS px from the corner of the map */
let drawn: Array<{ stop: Stop; x: number; y: number }> = [];
let chosen: Stop | null = null;

/** Stops one may travel to. Where they are too close together, the first one stands for its neighbours */
export function drawStops(
  ctx: CanvasRenderingContext2D, zoom: number, at: At, visible: (x: number, y: number) => boolean,
  free: (x0: number, y0: number, x1: number, y1: number) => boolean, label: (text: string, x: number, y: number, size: number) => void
): void {
  drawn = [];
  for (const stop of STOPS) {
    const place = stop.kind === 0;
    if (!place && stop !== chosen && zoom < STOP_ZOOM) continue;
    let [x, y] = at(stop.posts[0].x, stop.posts[0].z);
    if (!visible(x, y) || !isStopOpen(stop)) continue;
    // Next to the icon of the place itself, which stands almost in the same spot
    if (place && zoom < 1) { x += 14; y -= 12; }
    if (!place && !free(x - 12, y - 12, x + 12, y + 12) && stop !== chosen) continue;
    drawn.push({ stop, x, y });
    ctx.beginPath();
    ctx.arc(x, y, stop === chosen ? 13 : 9, 0, Math.PI * 2);
    ctx.fillStyle = stopColor(stop);
    ctx.fill();
    ctx.lineWidth = stop === chosen ? 3 : 1.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(stopIcon(stop), x, y + 0.5);
    if (!place && zoom >= NAME_ZOOM) label(stop.name, x, y + 12, 11);
  }
}

/** Tapping a stop on the big map: its name and, for somebody standing at another stop, the way there */
export const MapStops: React.FC<{
  canvas: RefObject<HTMLCanvasElement>;
  race: MutableRefObject<MapRace | null>;
  localPeerId: string | null;
  /** Opened from the list of stops */
  picking: boolean;
  onClose: () => void;
}> = ({ canvas, race, localPeerId, picking, onClose }) => {
  const [stop, setStop] = useState<Stop | null>(null);
  const { at, blocked } = useSyncExternalStore(subscribeTravel, getTravel);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let tap: { id: number; x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => {
      // Laying out a race course, a tap adds a gate
      tap = !tap && e.isPrimary && e.button === 0 && !race.current?.add ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null;
    };
    const onUp = (e: PointerEvent) => {
      const from = tap;
      tap = null;
      if (!from || e.type !== 'pointerup' || from.id !== e.pointerId || Math.hypot(e.clientX - from.x, e.clientY - from.y) > 6) return;
      const r = el.getBoundingClientRect();
      let best = REACH;
      chosen = null;
      for (const d of drawn) {
        const off = Math.hypot(d.x - e.clientX + r.left, d.y - e.clientY + r.top);
        if (off < best) { best = off; chosen = d.stop; }
      }
      setStop(chosen);
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    return () => {
      chosen = null;
      setTravel({ picking: false });
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
    };
  }, []);

  if (!stop) return picking ? <div className="map-stop">Wybierz przystanek na mapie</div> : null;
  return (
    <div className="map-stop" role="status">
      <StopIcon stop={stop} />
      <span>
        <strong>{stop.name}</strong>
        {stop === at ? 'Tu stoisz' : at ? blocked ?? stop.area?.name ?? 'Zawsze dostępne' : 'Podjedź pod dowolny przystanek, aby tam pojechać'}
      </span>
      {at && at !== stop && !blocked && (
        <button type="button" onClick={() => { onClose(); travelTo(stop, localPeerId); }}>Jedź</button>
      )}
    </div>
  );
};
