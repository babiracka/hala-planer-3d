import React, { useState } from 'react';
import { Box, Eye, Gamepad2, Map, Ruler, Settings, Shirt, Users } from 'lucide-react';
import { CameraMode, PlanView } from '../../types';
import { editLook } from '../../character/myLook';
import { AccountButton } from '../../account/AccountButton';
import { useFullscreen, useIsMobile } from '../../utils/mobileControls';
import { roomSlots } from '../../utils/publicServers';
import { toggleConflicts, useConflictsShown } from '../../planner/conflicts';
import { toggleOrtho, useOrtho } from '../../planner/ortho';
import { LayerChips } from '../../planner/LayerChips';
import { toggleZones, useZonesShown } from '../../planner/zones';
import { SwitchRow } from './SwitchRow';

interface TopBarProps {
  cameraMode: CameraMode;
  /** The view of the planner to go back to */
  planView: PlanView;
  onCameraModeChange: (mode: CameraMode) => void;
  showGrid: boolean;
  onToggleGrid: () => void;
  showOpenDoors: boolean;
  onToggleOpenDoors: () => void;
  showLabels: boolean;
  onToggleLabels: () => void;
  showDimensions: boolean;
  onToggleDimensions: () => void;
  gateOpen: boolean;
  onToggleGate: () => void;
  settingsOpen: boolean;
  onToggleSettings: () => void;
  mpOpen: boolean;
  mpPlayerCount: number;
  mpRoomCode: string | null;
  mpConnected: boolean;
  onToggleMultiplayer: () => void;
}

/** The two views of the planner */
const VIEWS: Array<{ mode: PlanView; icon: typeof Box; label: string; title: string }> = [
  { mode: '3d', icon: Box, label: '3D', title: 'Widok 3D (C)' },
  { mode: '2d', icon: Map, label: 'Z góry', title: 'Widok z góry (C)' },
];

export const TopBar: React.FC<TopBarProps> = React.memo(({
  cameraMode,
  planView,
  onCameraModeChange,
  showGrid,
  onToggleGrid,
  showOpenDoors,
  onToggleOpenDoors,
  showLabels,
  onToggleLabels,
  showDimensions,
  onToggleDimensions,
  gateOpen,
  onToggleGate,
  settingsOpen,
  onToggleSettings,
  mpOpen,
  mpPlayerCount,
  mpRoomCode,
  mpConnected,
  onToggleMultiplayer,
}) => {
  const isMobile = useIsMobile();
  const { isFullscreen, canFullscreen, toggleFullscreen } = useFullscreen();
  const planning = cameraMode !== 'walkthrough';
  const go = (mode: CameraMode) => (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    onCameraModeChange(mode);
  };
  const showConflicts = useConflictsShown();
  const ortho = useOrtho();
  const showZones = useZonesShown();
  const [viewOpen, setViewOpen] = useState(false);

  return (
    <header className={`topbar ${isMobile ? 'mobile-topbar' : ''}`}>
      {!isMobile && <div className="topbar-brand">Planer Hali 3D</div>}

      <div className="segment" role="group" aria-label="Tryb">
        <button type="button" className={planning ? 'active' : ''} aria-pressed={planning} onClick={go(planView)} title="Ustawianie rzeczy w hali">
          {!isMobile && <Ruler size={16} />}
          {isMobile ? 'Plan' : 'Plan hali'}
        </button>
        <button type="button" className={planning ? '' : 'active'} aria-pressed={!planning} onClick={go('walkthrough')} title="Chodzenie i jazda">
          {!isMobile && <Gamepad2 size={16} />}
          Gra
        </button>
      </div>

      {planning && !isMobile && (
        <div className="segment" role="group" aria-label="Widok planu">
          {VIEWS.map(({ mode, icon: Icon, label, title }) => (
            <button key={mode} type="button" className={cameraMode === mode ? 'active' : ''} aria-pressed={cameraMode === mode} onClick={go(mode)} title={title}>
              <Icon size={16} />
              {label}
            </button>
          ))}
        </div>
      )}
      {planning && isMobile && (
        <button type="button" className="top-btn topbar-view" onClick={go(cameraMode === '2d' ? '3d' : '2d')} aria-label={cameraMode === '2d' ? 'Pokaż w 3D' : 'Pokaż z góry'}>
          {cameraMode === '2d' ? <Box size={18} /> : <Map size={18} />}
          <b>{cameraMode === '2d' ? '3D' : '2D'}</b>
        </button>
      )}

      <div className="topbar-right">
        <div className="view-menu" onKeyDown={(e) => { if (e.key === 'Escape') setViewOpen(false); }}>
          <button
            type="button"
            className={`top-btn ${viewOpen ? 'active' : ''}`}
            onClick={() => {
              // They lie in the same place
              if (!viewOpen && settingsOpen) onToggleSettings();
              setViewOpen((v) => !v);
            }}
            title="Co widać w hali"
            aria-label="Widok"
            aria-expanded={viewOpen}
          >
            <Eye size={18} />
            <span>Widok</span>
          </button>
          {viewOpen && (
            <>
              <div className="view-menu-back" onClick={() => setViewOpen(false)} />
              <div className="view-menu-list">
                <SwitchRow label="Siatka co 1 m" on={showGrid} onToggle={onToggleGrid} />
                {planning && <SwitchRow label="Bez perspektywy (O)" on={ortho} onToggle={toggleOrtho} />}
                <SwitchRow label="Etykiety" on={showLabels} onToggle={onToggleLabels} />
                {planning && <SwitchRow label="Wymiary obiektów" on={showDimensions} onToggle={onToggleDimensions} />}
                {planning && <SwitchRow label="Kolizje i przejścia" on={showConflicts} onToggle={toggleConflicts} />}
                {planning && <SwitchRow label="Strefy pracy" on={showZones} onToggle={toggleZones} />}
                <SwitchRow label="Miejsce na otwarte drzwi" on={showOpenDoors} onToggle={onToggleOpenDoors} />
                <SwitchRow label="Brama otwarta" on={gateOpen} onToggle={onToggleGate} />
                {planning && <LayerChips />}
                {canFullscreen && <SwitchRow label="Pełny ekran" on={isFullscreen} onToggle={toggleFullscreen} />}
              </div>
            </>
          )}
        </div>

        {/* On a touch screen it is in the phone: there is no room here */}
        {!isMobile && (
          <button type="button" className="top-btn" onClick={(e) => { e.currentTarget.blur(); editLook(true); }} title="Wygląd twojej postaci">
            <Shirt size={18} />
            <span>Postać</span>
          </button>
        )}

        <button
          type="button"
          className={`top-btn ${mpOpen ? 'active' : ''}`}
          onClick={onToggleMultiplayer}
          title="Gra ze znajomymi"
          aria-label="Pokój"
          aria-expanded={mpOpen}
        >
          <Users size={18} />
          <span>Pokój</span>
          {mpConnected && <b>{mpPlayerCount}/{roomSlots(mpRoomCode)}</b>}
        </button>

        <button
          type="button"
          className={`top-btn ${settingsOpen ? 'active' : ''}`}
          onClick={onToggleSettings}
          title="Ustawienia"
          aria-label="Ustawienia"
          aria-expanded={settingsOpen}
        >
          <Settings size={18} />
          <span>Ustawienia</span>
        </button>

        <AccountButton className="top-btn" />
      </div>
    </header>
  );
});
