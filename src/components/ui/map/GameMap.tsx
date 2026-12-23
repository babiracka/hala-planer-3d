import React, { useCallback, useEffect, useRef } from 'react';
import { registerBuiltInMapLayers } from '../../../utils/mapData';
import type { MapSources } from '../../../utils/mapMarkers';
import { isUiModalOpen } from '../../../utils/uiModal';
import { Minimap } from './Minimap';
import { WorldMap } from './WorldMap';
import type { TeleportOption } from '../../../gps/GpsPanel';
import type { RaceRoom } from '../../../race/RaceStore';
import './GameMap.css';

registerBuiltInMapLayers();

interface GameMapProps extends MapSources {
  raceRoom: RaceRoom | null;
  showMinimap: boolean;
  editRace: boolean;
  teleport: TeleportOption | null;
  isMobile: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Minimap plus the big map behind the M key */
export const GameMap: React.FC<GameMapProps> = ({ raceRoom, editRace, teleport, showMinimap, isMobile, open, onOpenChange, ...live }) => {
  const sources = useRef<MapSources>(live);
  sources.current = live;

  useEffect(() => {
    if (open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'KeyM' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isUiModalOpen()) return;
      const el = e.target as HTMLElement | null;
      if (el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable)) return;
      onOpenChange(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onOpenChange]);

  const show = useCallback(() => {
    if (!isUiModalOpen()) onOpenChange(true);
  }, [onOpenChange]);
  const close = useCallback(() => onOpenChange(false), [onOpenChange]);

  return (
    <>
      {showMinimap && <Minimap raceRoom={raceRoom} sources={sources} isMobile={isMobile} onOpen={show} />}
      {open && <WorldMap editRace={editRace} teleport={teleport} raceRoom={raceRoom} sources={sources} onClose={close} />}
    </>
  );
};
