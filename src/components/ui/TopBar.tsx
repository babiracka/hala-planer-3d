import React from 'react';
import {
  Box,
  DoorOpen,
  Footprints,
  Grid,
  Map,
  Move,
  RotateCw,
  Sparkles,
  Tag,
  Users,
  Warehouse,
} from 'lucide-react';
import { CameraMode, TransformMode } from '../../types';

interface TopBarProps {
  cameraMode: CameraMode;
  onCameraModeChange: (mode: CameraMode) => void;
  transformMode: TransformMode;
  onTransformModeChange: (mode: TransformMode) => void;
  hasSelection: boolean;
  showGrid: boolean;
  onToggleGrid: () => void;
  showOpenDoors: boolean;
  onToggleOpenDoors: () => void;
  showLabels: boolean;
  onToggleLabels: () => void;
  gateOpen: boolean;
  onToggleGate: () => void;
  rayTracing: boolean;
  onToggleRayTracing: () => void;
  mpOpen: boolean;
  mpPlayerCount: number;
  mpConnected: boolean;
  onToggleMultiplayer: () => void;
}

export const TopBar: React.FC<TopBarProps> = React.memo(({
  cameraMode,
  onCameraModeChange,
  transformMode,
  onTransformModeChange,
  hasSelection,
  showGrid,
  onToggleGrid,
  showOpenDoors,
  onToggleOpenDoors,
  showLabels,
  onToggleLabels,
  gateOpen,
  onToggleGate,
  rayTracing,
  onToggleRayTracing,
  mpOpen,
  mpPlayerCount,
  mpConnected,
  onToggleMultiplayer,
}) => {
  return (
    <header className="topbar">
      <div className="topbar-brand">
        <span className="brand-dot" />
        <div>
          <div className="brand-title">Planer Hali 3D</div>
          <div className="brand-sub">24,0 × 14,5 × 3,7 m • Skala 1:1</div>
        </div>
      </div>

      {/* Camera Mode Switcher */}
      <div className="segmented-group" role="group" aria-label="Tryb kamery">
        <button
          className={`seg-btn ${cameraMode === '3d' ? 'active' : ''}`}
          onClick={() => onCameraModeChange('3d')}
          title="OrbitControls — swobodne obracanie i planowanie w 3D"
        >
          <Box size={14} />
          <span>Planowanie 3D</span>
        </button>
        <button
          className={`seg-btn ${cameraMode === '2d' ? 'active' : ''}`}
          onClick={() => onCameraModeChange('2d')}
          title="Rzut ortogonalny z góry (plan hali)"
        >
          <Map size={14} />
          <span>Rzut 2D z góry</span>
        </button>
        <button
          className={`seg-btn ${cameraMode === 'walkthrough' ? 'active' : ''}`}
          onClick={() => onCameraModeChange('walkthrough')}
          title="Wirtualny spacer WASD na wysokości oczu 1,7 m"
        >
          <Footprints size={14} />
          <span>Wirtualny spacer</span>
        </button>
      </div>

      {/* Feature Toggles */}
      <div className="toggle-group">
        {hasSelection && cameraMode !== 'walkthrough' && (
          <div className="segmented-group compact">
            <button
              className={`seg-btn ${transformMode === 'translate' ? 'active' : ''}`}
              onClick={() => onTransformModeChange('translate')}
              title="Przesuwanie po podłodze X/Z (skrót: G)"
            >
              <Move size={13} />
              <span>Przesuń</span>
            </button>
            <button
              className={`seg-btn ${transformMode === 'rotate' ? 'active' : ''}`}
              onClick={() => onTransformModeChange('rotate')}
              title="Obracanie wokół osi Y (skrót: R)"
            >
              <RotateCw size={13} />
              <span>Obróć</span>
            </button>
          </div>
        )}
        <button
          className={`toggle-btn ${showGrid ? 'active' : ''}`}
          onClick={onToggleGrid}
          title="Włącz/wyłącz siatkę pomiarową co 1 m"
        >
          <Grid size={14} />
          <span>Siatka 1 m</span>
        </button>
        <button
          className={`toggle-btn doors-btn ${showOpenDoors ? 'active-amber' : ''}`}
          onClick={onToggleOpenDoors}
          title="Pokaż półprzezroczyste bryły otwartych drzwi (0,9 m E46 / 0,8 m reszta)"
        >
          <DoorOpen size={14} />
          <span>Pokaż otwarte drzwi</span>
        </button>
        <button
          className={`toggle-btn ${showLabels ? 'active' : ''}`}
          onClick={onToggleLabels}
          title="Pokaż/ukryj etykiety obiektów i boksów"
        >
          <Tag size={14} />
          <span>Etykiety</span>
        </button>
        <button
          className={`toggle-btn ${gateOpen ? 'active' : ''}`}
          onClick={onToggleGate}
          title="Otwórz/zamknij bramę wjazdową (3,0 × 3,0 m)"
        >
          <Warehouse size={14} />
          <span>{gateOpen ? 'Brama otwarta' : 'Brama'}</span>
        </button>
        <button
          className={`toggle-btn rtx-btn ${rayTracing ? 'active-rtx' : ''}`}
          onClick={onToggleRayTracing}
          title="Ray Tracing — odbicia lustrzane posadzki, HDR IBL LED, ray-marched GTAO, Bloom i fizyczne niebo"
        >
          <Sparkles size={14} />
          <span>{rayTracing ? 'Ray Tracing ON' : 'Ray Tracing'}</span>
        </button>
        <button
          className={`toggle-btn mp-btn ${mpConnected ? 'active-mp' : mpOpen ? 'active' : ''}`}
          onClick={onToggleMultiplayer}
          title="Multiplayer WebRTC P2P (do 8 graczy)"
        >
          <Users size={14} />
          <span>{mpConnected ? `Multiplayer (${mpPlayerCount}/8)` : 'Multiplayer'}</span>
        </button>
      </div>
    </header>
  );
});
