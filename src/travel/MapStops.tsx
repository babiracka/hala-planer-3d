import React, { useEffect, useSyncExternalStore } from 'react';
import { isStopOpen, STOPS, stopColor, stopIcon, TRAIN, type Stop } from './stops';
import { StopIcon } from './TravelHud';
import { getTravel, setTravel, subscribeTravel, travelTo } from './travel';
import { isNormalMode } from '../mode/gameMode';

type At = (x: number, z: number) => [number, number];
/** Pixels per metre: further out only the important places stay */
const STOP_ZOOM = 0.05;
const NAME_ZOOM = 0.45;
const REACH = 20;

/** What the last frame drew, in CSS px from the corner of the map */
let drawn: Array<{ stop: Stop; x: number; y: number }> = [];
let chosen: Stop | null = null;

/** The front of an engine, about 10 px, in the current fill */
function drawTrain(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.fillRect(x - 4, y - 5, 8, 8);
  ctx.fillRect(x - 4.5, y + 4, 2.5, 2);
  ctx.fillRect(x + 2, y + 4, 2.5, 2);
  const fill = ctx.fillStyle;
  ctx.fillStyle = '#1b7a3d';
  ctx.fillRect(x - 2.5, y - 3.5, 5, 3);
  ctx.fillStyle = fill;
}

export function drawStopSign(ctx: CanvasRenderingContext2D, stop: Stop, x: number, y: number, r: number, rim = 1.5): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = stopColor(stop);
  ctx.fill();
  ctx.lineWidth = rim;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 11px Barlow, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // An emoji would not take the white paint: draw the front of a train
  if (stop.kind === TRAIN) drawTrain(ctx, x, y);
  else ctx.fillText(stopIcon(stop), x, y + 0.5);
}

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
    drawStopSign(ctx, stop, x, y, stop === chosen ? 13 : 9, stop === chosen ? 3 : 1.5);
    if (!place && zoom >= NAME_ZOOM) label(stop.name, x, y + 12, 11);
  }
}

export const forgetStops = (): void => { drawn = []; };

/** The drawn stop closest to a point of the map (CSS px from its corner) */
export function stopNear(x: number, y: number, reach = REACH): Stop | null {
  let best = reach;
  let found: Stop | null = null;
  for (const d of drawn) {
    const off = Math.hypot(d.x - x, d.y - y);
    if (off < best) { best = off; found = d.stop; }
  }
  return found;
}

/** The stop tapped on the big map: its name and, for somebody standing at another stop, the way there */
export const MapStops: React.FC<{
  stop: Stop | null;
  localPeerId: string | null;
  /** Opened from the list of stops */
  picking: boolean;
  onNavigate: (stop: Stop) => void;
  onClose: () => void;
}> = ({ stop, localPeerId, picking, onNavigate, onClose }) => {
  const { at, blocked } = useSyncExternalStore(subscribeTravel, getTravel);
  useEffect(() => {
    chosen = stop;
    return () => { chosen = null; };
  }, [stop]);
  useEffect(() => () => setTravel({ picking: false }), []);

  if (!stop) return picking ? <div className="map-stop">Wybierz przystanek lub dworzec na mapie</div> : null;
  return (
    <div className="map-stop" role="status">
      <StopIcon stop={stop} />
      <span>
        <strong>{stop.name}</strong>
        {stop === at ? 'Tu stoisz' : isNormalMode() ? stop.area?.name ?? 'Przystanek' : at ? blocked ?? stop.area?.name ?? 'Zawsze dostępne' : 'Podjedź pod dowolny przystanek, aby tam pojechać'}
      </span>
      {at && at !== stop && !blocked && (
        <button type="button" onClick={() => { onClose(); travelTo(stop, localPeerId); }}>Jedź</button>
      )}
      {!picking && at !== stop && <button type="button" onClick={() => onNavigate(stop)}>Prowadź</button>}
    </div>
  );
};
