import React, { useState } from 'react';
import {
  Box,
  DoorOpen,
  Download,
  Footprints,
  Github,
  Grid,
  Map,
  Maximize2,
  Menu,
  Minimize2,
  Move,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Users,
  Warehouse,
  X,
} from 'lucide-react';
import { CameraMode, TransformMode } from '../../types';
import { AccountButton } from '../../account/AccountButton';
import { useFullscreen, useIsMobile, usePwaInstall } from '../../utils/mobileControls';
import { MAX_MULTIPLAYER_PLAYERS } from '../../utils/multiplayer';

const GITHUB_URL = 'https://github.com/babiracka/hala-planer-3d';
const GITHUB_HINT = 'Kod gry na GitHubie';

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
  graphicsOpen: boolean;
  onToggleGraphics: () => void;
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
  graphicsOpen,
  onToggleGraphics,
  mpOpen,
  mpPlayerCount,
  mpConnected,
  onToggleMultiplayer,
}) => {
  const isMobile = useIsMobile();
  const { isFullscreen, canFullscreen, toggleFullscreen } = useFullscreen();
  const { canInstall, promptInstall } = usePwaInstall();
  const [menuOpen, setMenuOpen] = useState(false);

  // === COMPACT 1-ROW MOBILE TOPBAR (Priority 1: Spacer & Multiplayer, Priority 2: 3D & 2D, rest under Hamburger) ===
  if (isMobile) {
    return (
      <header className="topbar mobile-topbar">
        <div className="mobile-top-primary">
          <button
            className={`mobile-top-btn primary-pill ${cameraMode === 'walkthrough' ? 'active' : ''}`}
            onClick={() => {
              setMenuOpen(false);
              onCameraModeChange('walkthrough');
            }}
            title="Wirtualny spacer i jazda"
          >
            <Footprints size={14} />
            <span>Spacer</span>
          </button>

          <button
            className={`mobile-top-btn primary-pill ${mpConnected ? 'active-mp' : mpOpen ? 'active' : ''}`}
            onClick={() => {
              setMenuOpen(false);
              onToggleMultiplayer();
            }}
            title="Multiplayer P2P"
          >
            <Users size={14} />
            <span>{mpConnected ? `MP ${mpPlayerCount}/${MAX_MULTIPLAYER_PLAYERS}` : 'Multi'}</span>
          </button>

          <div className="mobile-top-divider" />

          <button
            className={`mobile-top-btn ${cameraMode === '3d' ? 'active' : ''}`}
            onClick={() => {
              setMenuOpen(false);
              onCameraModeChange('3d');
            }}
            title="Planowanie 3D"
          >
            <Box size={14} />
            <span>3D</span>
          </button>

          <button
            className={`mobile-top-btn ${cameraMode === '2d' ? 'active' : ''}`}
            onClick={() => {
              setMenuOpen(false);
              onCameraModeChange('2d');
            }}
            title="Rzut 2D z góry"
          >
            <Map size={14} />
            <span>2D</span>
          </button>
        </div>

        <div className="mobile-top-right">
          {canFullscreen && (
            <button
              className={`mobile-top-icon-btn ${isFullscreen ? 'active' : ''}`}
              onClick={toggleFullscreen}
              title={isFullscreen ? 'Wyjdź z pełnego ekranu' : 'Pełny ekran'}
            >
              {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </button>
          )}
          <button
            className={`mobile-top-icon-btn ${menuOpen ? 'active' : ''}`}
            onClick={() => setMenuOpen((v) => !v)}
            title="Menu opcji"
            aria-expanded={menuOpen}
          >
            {menuOpen ? <X size={16} /> : <Menu size={16} />}
          </button>
        </div>

        {menuOpen && (
          <>
            <div className="mobile-menu-backdrop" onClick={() => setMenuOpen(false)} />
            <div className="mobile-menu-dropdown" role="menu">
              {hasSelection && cameraMode !== 'walkthrough' && (
                <div className="mobile-menu-row">
                  <button
                    className={`mobile-menu-item half ${transformMode === 'translate' ? 'active' : ''}`}
                    onClick={() => {
                      onTransformModeChange('translate');
                      setMenuOpen(false);
                    }}
                  >
                    <Move size={15} />
                    <span>Przesuń</span>
                  </button>
                  <button
                    className={`mobile-menu-item half ${transformMode === 'rotate' ? 'active' : ''}`}
                    onClick={() => {
                      onTransformModeChange('rotate');
                      setMenuOpen(false);
                    }}
                  >
                    <RotateCw size={15} />
                    <span>Obróć</span>
                  </button>
                </div>
              )}

              <button
                className={`mobile-menu-item ${showGrid ? 'active' : ''}`}
                onClick={onToggleGrid}
              >
                <Grid size={15} />
                <span>Siatka 1 m</span>
                <span className="mobile-menu-state">{showGrid ? 'ON' : 'OFF'}</span>
              </button>

              <button
                className={`mobile-menu-item ${showOpenDoors ? 'active-amber' : ''}`}
                onClick={onToggleOpenDoors}
              >
                <DoorOpen size={15} />
                <span>Pokaż otwarte drzwi</span>
                <span className="mobile-menu-state">{showOpenDoors ? 'ON' : 'OFF'}</span>
              </button>

              <button
                className={`mobile-menu-item ${showLabels ? 'active' : ''}`}
                onClick={onToggleLabels}
              >
                <Tag size={15} />
                <span>Etykiety</span>
                <span className="mobile-menu-state">{showLabels ? 'ON' : 'OFF'}</span>
              </button>

              <button
                className={`mobile-menu-item ${gateOpen ? 'active' : ''}`}
                onClick={onToggleGate}
              >
                <Warehouse size={15} />
                <span>Brama wjazdowa</span>
                <span className="mobile-menu-state">{gateOpen ? 'Otwarta' : 'Zamknięta'}</span>
              </button>

              <button
                className={`mobile-menu-item ${rayTracing ? 'active-rtx' : ''}`}
                onClick={onToggleRayTracing}
              >
                <Sparkles size={15} />
                <span>Ray Tracing (RT)</span>
                <span className="mobile-menu-state">{rayTracing ? 'ON' : 'OFF'}</span>
              </button>

              <button
                className={`mobile-menu-item ${graphicsOpen ? 'active' : ''}`}
                onClick={() => {
                  setMenuOpen(false);
                  onToggleGraphics();
                }}
              >
                <SlidersHorizontal size={15} />
                <span>Ustawienia grafiki</span>
              </button>

              {canFullscreen && (
                <button
                  className={`mobile-menu-item ${isFullscreen ? 'active' : ''}`}
                  onClick={() => {
                    toggleFullscreen();
                    setMenuOpen(false);
                  }}
                >
                  {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                  <span>{isFullscreen ? 'Wyjdź z pełnego ekranu' : 'Tryb pełnoekranowy'}</span>
                </button>
              )}

              {canInstall && (
                <button
                  className="mobile-menu-item install-cta"
                  onClick={() => {
                    promptInstall();
                    setMenuOpen(false);
                  }}
                >
                  <Download size={15} />
                  <span>Zainstaluj aplikację</span>
                </button>
              )}

              <AccountButton className="mobile-menu-item" />

              {/* A new tab: following it must not drop the room or the game */}
              <a
                className="mobile-menu-item"
                href={GITHUB_URL}
                target="_blank"
                rel="noopener noreferrer"
                title={GITHUB_HINT}
                aria-label={GITHUB_HINT}
                onClick={() => setMenuOpen(false)}
              >
                <Github size={15} />
                <span>GitHub</span>
              </a>
            </div>
          </>
        )}
      </header>
    );
  }

  // === DESKTOP TOPBAR ===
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
          title="Ray Tracing — odbicia w posadzce, wodzie, szybach i na mokrych ulicach, HDR IBL LED, ray-marched GTAO, Bloom i fizyczne niebo"
        >
          <Sparkles size={14} />
          <span>{rayTracing ? 'Ray Tracing ON' : 'Ray Tracing'}</span>
        </button>
        <button
          className={`toggle-btn ${graphicsOpen ? 'active' : ''}`}
          onClick={onToggleGraphics}
          title="Ustawienia grafiki: jakość, cienie, efekty"
          aria-label="Ustawienia grafiki"
          aria-expanded={graphicsOpen}
        >
          <SlidersHorizontal size={14} />
        </button>
        <button
          className={`toggle-btn mp-btn ${mpConnected ? 'active-mp' : mpOpen ? 'active' : ''}`}
          onClick={onToggleMultiplayer}
          title={`Multiplayer WebRTC P2P (do ${MAX_MULTIPLAYER_PLAYERS} graczy)`}
        >
          <Users size={14} />
          <span>{mpConnected ? `Multiplayer (${mpPlayerCount}/${MAX_MULTIPLAYER_PLAYERS})` : 'Multiplayer'}</span>
        </button>
        <AccountButton className="toggle-btn" />
        <a
          className="toggle-btn github-btn"
          href={GITHUB_URL}
          target="_blank"
          rel="noopener noreferrer"
          title={GITHUB_HINT}
          aria-label={GITHUB_HINT}
        >
          <Github size={14} />
        </a>
      </div>
    </header>
  );
});
