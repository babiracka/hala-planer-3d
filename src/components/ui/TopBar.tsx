import React, { useState } from 'react';
import { Box, Eye, Gamepad2, Map, Settings, Users } from 'lucide-react';
import { CameraMode } from '../../types';
import { AccountButton } from '../../account/AccountButton';
import { useFullscreen, useIsMobile } from '../../utils/mobileControls';
import { MAX_MULTIPLAYER_PLAYERS } from '../../utils/multiplayer';
import { SwitchRow } from './SwitchRow';

interface TopBarProps {
  cameraMode: CameraMode;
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
  mpConnected: boolean;
  onToggleMultiplayer: () => void;
}

const MODES: Array<{ mode: CameraMode; icon: typeof Box; label: string; short: string; title: string }> = [
  { mode: '3d', icon: Box, label: 'Plan 3D', short: '3D', title: 'Ustawianie hali w 3D' },
  { mode: '2d', icon: Map, label: 'Plan z góry', short: '2D', title: 'Rzut hali z góry' },
  { mode: 'walkthrough', icon: Gamepad2, label: 'Gra', short: 'Gra', title: 'Chodzenie i jazda' },
];

export const TopBar: React.FC<TopBarProps> = React.memo(({
  cameraMode,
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
  mpConnected,
  onToggleMultiplayer,
}) => {
  const isMobile = useIsMobile();
  const { isFullscreen, canFullscreen, toggleFullscreen } = useFullscreen();
  const [viewOpen, setViewOpen] = useState(false);

  return (
    <header className={`topbar ${isMobile ? 'mobile-topbar' : ''}`}>
      {!isMobile && <div className="topbar-brand">Planer Hali 3D</div>}

      <div className="segment" role="group" aria-label="Tryb">
        {MODES.map(({ mode, icon: Icon, label, short, title }) => (
          <button
            key={mode}
            type="button"
            className={cameraMode === mode ? 'active' : ''}
            aria-pressed={cameraMode === mode}
            onClick={(e) => {
              e.currentTarget.blur();
              onCameraModeChange(mode);
            }}
            title={title}
          >
            {!isMobile && <Icon size={16} />}
            {isMobile ? short : label}
          </button>
        ))}
      </div>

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
                <SwitchRow label="Etykiety" on={showLabels} onToggle={onToggleLabels} />
                {cameraMode === '2d' && <SwitchRow label="Wymiary obiektów" on={showDimensions} onToggle={onToggleDimensions} />}
                <SwitchRow label="Miejsce na otwarte drzwi" on={showOpenDoors} onToggle={onToggleOpenDoors} />
                <SwitchRow label="Brama otwarta" on={gateOpen} onToggle={onToggleGate} />
                {canFullscreen && <SwitchRow label="Pełny ekran" on={isFullscreen} onToggle={toggleFullscreen} />}
              </div>
            </>
          )}
        </div>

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
          {mpConnected && <b>{mpPlayerCount}/{MAX_MULTIPLAYER_PLAYERS}</b>}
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
