import React, { useCallback, useEffect, useRef } from 'react';
import { registerBuiltInMapLayers } from '../../../utils/mapData';
import type { MapSources } from '../../../utils/mapMarkers';
import { isUiModalOpen } from '../../../utils/uiModal';
import { useDiscovery } from '../../../discovery/useDiscovery';
import { Minimap } from './Minimap';
import { lazyPanel } from '../../../utils/lazyPanel';
import type { RaceRoom } from '../../../race/RaceStore';
import './GameMap.css';

registerBuiltInMapLayers();

const WorldMap = lazyPanel(() => import('./WorldMap').then((m) => m.WorldMap));

interface GameMapProps extends MapSources {
  raceRoom: RaceRoom | null;
  showMinimap: boolean;
  editRace: boolean;
  isMobile: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Minimap plus the big map behind the M key */
export const GameMap: React.FC<GameMapProps> = ({ raceRoom, editRace, showMinimap, isMobile, open, onOpenChange, ...live }) => {
  const sources = useRef<MapSources>(live);
  sources.current = live;
  useDiscovery(sources);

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
      {open && <WorldMap editRace={editRace} raceRoom={raceRoom} sources={sources} onClose={close} />}
    </>
  );
};
