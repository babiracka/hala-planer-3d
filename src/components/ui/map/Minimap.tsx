import React, { useEffect, useRef } from 'react';
import type { RaceRoom } from '../../../race/RaceStore';
import { readGuidance } from '../../../gps/navigation';
import { announce } from '../../../gps/voice';
import { Maximize2 } from 'lucide-react';
import { MINIMAP_MARGIN, MinimapRenderer } from '../../../utils/minimapRenderer';
import { readLastCar, readMapCars, readMapPlayer, readMapPlayers, type MapSources } from '../../../utils/mapMarkers';
import { isUiModalOpen } from '../../../utils/uiModal';

/** Redraw interval (ms): every second frame at 60 Hz */
const REFRESH_MS = 30;
/** Camera height above the map (m) on foot, in a standing car, and per m/s of speed */
const HEIGHT_WALK = 62;
const HEIGHT_DRIVE = 80;
const HEIGHT_PER_SPEED = 3.4;
const MAX_SPEED = 60;

interface MinimapProps {
  raceRoom: RaceRoom | null;
  sources: React.MutableRefObject<MapSources>;
  isMobile: boolean;
  onOpen: () => void;
}

/** GTA-style minimap in the corner. Draws itself outside React, straight from the live positions */
export const Minimap: React.FC<MinimapProps> = React.memo(({ sources, isMobile, onOpen, raceRoom }) => {
  const race = useRef(raceRoom);
  race.current = raceRoom;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const renderer = new MinimapRenderer();
    let raf = 0;
    let last = 0;
    let height = HEIGHT_WALK;
    let w = 0;
    let h = 0;
    const measure = () => {
      w = buttonRef.current?.clientWidth ?? 0;
      h = buttonRef.current?.clientHeight ?? 0;
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (buttonRef.current) observer.observe(buttonRef.current);

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - last < REFRESH_MS || !w || !canvasRef.current || isUiModalOpen()) return;
      const dt = Math.min(0.2, (now - last) / 1000);
      last = now;
      const src = sources.current;
      const player = readMapPlayer(src);
      if (!player) return;
      const target = src.drivingCarId ? HEIGHT_DRIVE + HEIGHT_PER_SPEED * Math.min(player.speed, MAX_SPEED) : HEIGHT_WALK;
      height += (target - height) * (1 - Math.exp(-1.6 * dt));
      const room = race.current;
      const active = room?.store.getSnapshot().state;
      const racing = active && (active.phase === 'running' || active.phase === 'countdown')
        && active.drivers.some((d) => d.peerId === room?.localId && (d.status === 'joined' || d.status === 'racing'));
      const gps = racing ? null : readGuidance(player, true, now);
      if (gps && src.drivingCarId) announce(gps, player.speed, now);
      renderer.draw(canvasRef.current, w, h, Math.min(2, window.devicePixelRatio || 1), {
        player,
        gps,
        height,
        cars: readMapCars(src),
        lastCar: readLastCar(src),
        onFoot: !src.drivingCarId,
        players: readMapPlayers(src),
      });
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [sources]);

  return (
    <button
      ref={buttonRef}
      type="button"
      className={`minimap ${isMobile ? 'is-mobile' : ''}`}
      onClick={(e) => {
        // Keeps no focus: Space (jump, handbrake) would press the button again
        e.currentTarget.blur();
        onOpen();
      }}
      onPointerUp={(e) => {
        // A second finger (the first one on the pedal) never gets a click event
        if (!e.isPrimary) onOpen();
      }}
      title="Otwórz mapę (skrót: M)"
      aria-label="Otwórz mapę"
    >
      <canvas ref={canvasRef} style={{ inset: -MINIMAP_MARGIN }} />
      <span className="minimap-open" aria-hidden="true">
        <Maximize2 size={11} />
        <kbd>M</kbd>
      </span>
    </button>
  );
});
