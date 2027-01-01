import { isDeadTrabant } from '../../barn/trabant';
import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  DoorClosed,
  DoorOpen,
  Flame,
  Lightbulb,
  LogOut,
  Maximize2,
  Minimize2,
  Sun,
  Umbrella,
  Users,
  Zap,
} from 'lucide-react';
import { FuelGauge, FuelPromptCard } from '../../fuel/FuelHud';
import { TireOffCard } from './TireOffCard';
import { SceneObject } from '../../types';
import { hasRoof, isRoofOpen } from '../../roof/roof';
import { hasPopups, toggleLocalPopups } from '../../utils/carLights';
import { DrivingCameraView } from '../../utils/driftPhysics';
import { mobileDriveInput, onMobileDriveReset, resetMobileDriveInput, useFullscreen } from '../../utils/mobileControls';
import {
  DrivingTelemetryData,
  getLatestDrivingTelemetry,
  subscribeDrivingTelemetry,
} from '../../utils/renderControl';
import { useManualGearbox } from '../../utils/gearboxSettings';
import { flashLights } from '../../meet/meet';
import { CruiseButton, CruiseTag } from './CruiseControls';
import { GearBadge, GearboxToggle, RealDrivingToggle, MobileShiftButtons } from './GearboxControls';

interface MobileDrivingControlsProps {
  drivingCar: SceneObject;
  drivingCameraView: DrivingCameraView;
  onToggleDrivingCamera: () => void;
  gateOpen: boolean;
  onToggleGate: () => void;
  mpPlayerCount: number;
  mpConnected: boolean;
  onOpenMultiplayer: () => void;
  onExitCar: () => void;
  onToggleRoof: () => void;
}

type PedalKey = 'throttle' | 'brakeRev' | 'drift';

/**
 * Asphalt-inspired mobile multi-touch driving controls:
 * - Fixed to 100dvh so Chrome/Safari bottom bars NEVER cut off buttons
 * - Left thumb: unified slide-to-steer pad (tap OR slide smoothly between Left & Right)
 * - Right thumb: optional AUTO-GAZ (Asphalt-style), dedicated DRIFT button, plus GAZ & HAM/R pedals
 * - Uses native Touch events + Pointer events so simultaneous multi-touch always registers cleanly
 */
export const MobileDrivingControls: React.FC<MobileDrivingControlsProps> = React.memo(({
  drivingCar,
  drivingCameraView,
  onToggleDrivingCamera,
  gateOpen,
  onToggleGate,
  mpPlayerCount,
  mpConnected,
  onOpenMultiplayer,
  onExitCar,
  onToggleRoof,
}) => {
  const [telemetry, setTelemetry] = useState<DrivingTelemetryData>(getLatestDrivingTelemetry);
  const { isFullscreen, canFullscreen, toggleFullscreen } = useFullscreen();
  const manualGearbox = useManualGearbox();
  const [autoGas, setAutoGas] = useState<boolean>(false);
  const autoGasRef = useRef<boolean>(false);
  autoGasRef.current = autoGas;

  const [steerState, setSteerState] = useState<'left' | 'right' | null>(null);
  const [pressed, setPressed] = useState<Record<PedalKey, boolean>>({
    throttle: false,
    brakeRev: false,
    drift: false,
  });

  const steerPadRef = useRef<HTMLDivElement>(null);
  const steerTouchIdRef = useRef<number | null>(null);
  const manualGasRef = useRef<boolean>(false);
  const brakeRef = useRef<boolean>(false);

  const syncThrottle = () => {
    // Brake/Reverse always overrides Auto-Gas so you can stop or reverse immediately
    mobileDriveInput.throttle = !brakeRef.current && (manualGasRef.current || autoGasRef.current);
  };

  useEffect(() => {
    syncThrottle();
  }, [autoGas]);

  useEffect(() => {
    setTelemetry(getLatestDrivingTelemetry());
    return subscribeDrivingTelemetry(setTelemetry);
  }, [drivingCar]);

  // Safety reset so touch pedals never stay stuck on tab switch / unmount
  useEffect(() => {
    const clearAll = () => {
      manualGasRef.current = false;
      brakeRef.current = false;
      steerTouchIdRef.current = null;
      resetMobileDriveInput();
      setSteerState(null);
      setPressed({ throttle: false, brakeRev: false, drift: false });
    };
    const stopListening = onMobileDriveReset(() => setAutoGas(false));
    window.addEventListener('blur', clearAll);
    document.addEventListener('visibilitychange', clearAll);
    return () => {
      stopListening();
      window.removeEventListener('blur', clearAll);
      document.removeEventListener('visibilitychange', clearAll);
      clearAll();
    };
  }, []);

  // === LEFT THUMB: ASPHALT SLIDE-TO-STEER PAD ===
  const updateSteerFromClientX = (clientX: number) => {
    const el = steerPadRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const rel = (clientX - rect.left) / Math.max(1, rect.width);
    if (rel < 0.48) {
      mobileDriveInput.steerLeft = true;
      mobileDriveInput.steerRight = false;
      setSteerState('left');
    } else if (rel > 0.52) {
      mobileDriveInput.steerLeft = false;
      mobileDriveInput.steerRight = true;
      setSteerState('right');
    } else {
      mobileDriveInput.steerLeft = false;
      mobileDriveInput.steerRight = false;
      setSteerState(null);
    }
  };

  const clearSteer = () => {
    steerTouchIdRef.current = null;
    mobileDriveInput.steerLeft = false;
    mobileDriveInput.steerRight = false;
    setSteerState(null);
  };

  const handleSteerTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const t = e.changedTouches[0];
    if (!t) return;
    steerTouchIdRef.current = t.identifier;
    updateSteerFromClientX(t.clientX);
  };

  const handleSteerTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    for (let i = 0; i < e.touches.length; i++) {
      const t = e.touches[i];
      if (t.identifier === steerTouchIdRef.current) {
        updateSteerFromClientX(t.clientX);
        return;
      }
    }
  };

  const handleSteerTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === steerTouchIdRef.current) {
        clearSteer();
        return;
      }
    }
  };

  // Fallback mouse/pointer handlers for desktop emulation or stylus
  const handleSteerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return; // Handled by native touch events above
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    updateSteerFromClientX(e.clientX);
  };

  const handleSteerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' || e.buttons === 0) return;
    e.preventDefault();
    updateSteerFromClientX(e.clientX);
  };

  const handleSteerPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return;
    e.preventDefault();
    clearSteer();
  };

  // === RIGHT THUMB: PEDALS & DRIFT ===
  const setPedalState = (key: PedalKey, down: boolean) => {
    if (key === 'drift') {
      mobileDriveInput.handbrake = down;
      mobileDriveInput.clutchKick = down;
    } else if (key === 'throttle') {
      manualGasRef.current = down;
      syncThrottle();
    } else if (key === 'brakeRev') {
      brakeRef.current = down;
      mobileDriveInput.brakeRev = down;
      syncThrottle();
    }
    setPressed((prev) => (prev[key] === down ? prev : { ...prev, [key]: down }));
  };

  const bindPedal = (key: PedalKey) => ({
    onTouchStart: (e: React.TouchEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      setPedalState(key, true);
    },
    onTouchEnd: (e: React.TouchEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      setPedalState(key, false);
    },
    onTouchCancel: (e: React.TouchEvent<HTMLButtonElement>) => {
      e.preventDefault();
      setPedalState(key, false);
    },
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.pointerType === 'touch') return;
      e.preventDefault();
      e.stopPropagation();
      setPedalState(key, true);
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.pointerType === 'touch') return;
      e.preventDefault();
      setPedalState(key, false);
    },
    onPointerLeave: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.pointerType === 'touch') return;
      setPedalState(key, false);
    },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });

  const isBrokenTrabant = isDeadTrabant(drivingCar);

  return (
    <div className="mobile-drive-overlay" aria-label="Sterowanie dotykowe">
      {/* Compact Top HUD */}
      <div className="mobile-drive-topbar">
        <div className={`mobile-drive-telemetry ${telemetry.isDrifting ? 'drifting' : ''}`}>
          {!isBrokenTrabant && <GearBadge car={drivingCar} telemetry={telemetry} />}
          <span className="mobile-drive-speed">
            <strong>{telemetry.speedKmh}</strong>
            <small>km/h</small>
          </span>
          <CruiseTag />
          <span className="mobile-drive-car-name">{drivingCar.label}</span>
          {telemetry.isDrifting && (
            <span className="mobile-drift-chip">
              <Flame size={12} />
              {telemetry.slipAngleDeg}°
            </span>
          )}
        </div>

        <div className="mobile-drive-actions">
          {canFullscreen && (
            <button
              type="button"
              className={`mobile-hud-btn optional ${isFullscreen ? 'active' : ''}`}
              onClick={toggleFullscreen}
              title={isFullscreen ? 'Wyjdź z pełnego ekranu' : 'Pełny ekran'}
            >
              {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
          )}
          {!isBrokenTrabant && (
            <button
              type="button"
              className={`mobile-hud-btn ${drivingCameraView === 'chase' ? 'active' : ''}`}
              onClick={onToggleDrivingCamera}
              title="Zmień kamerę (Zza auta / Kokpit)"
            >
              <Camera size={16} />
            </button>
          )}
          {!isBrokenTrabant && <GearboxToggle mobile />}
          <RealDrivingToggle car={drivingCar} mobile />
          {!isBrokenTrabant && <CruiseButton />}
          <button type="button" className="mobile-hud-btn optional" onClick={flashLights} title="Mrugnij światłami">
            <Zap size={16} />
          </button>
          {hasPopups(drivingCar.kind) && (
            <button type="button" className="mobile-hud-btn" onClick={toggleLocalPopups} title="Podnieś / schowaj lampy">
              <Lightbulb size={16} />
            </button>
          )}
          {hasRoof(drivingCar.kind) && (
            <button type="button" className="mobile-hud-btn" onClick={onToggleRoof} title={isRoofOpen(drivingCar) ? 'Zamknij dach' : 'Otwórz dach'}>
              {isRoofOpen(drivingCar) ? <Umbrella size={16} /> : <Sun size={16} />}
            </button>
          )}
          <button
            type="button"
            className={`mobile-hud-btn ${gateOpen ? 'active' : ''}`}
            onClick={onToggleGate}
            title="Brama"
          >
            {gateOpen ? <DoorOpen size={16} /> : <DoorClosed size={16} />}
          </button>
          <button
            type="button"
            className={`mobile-hud-btn ${mpConnected ? 'mp-on' : ''}`}
            onClick={onOpenMultiplayer}
            title="Pokój i zmiana auta"
          >
            <Users size={16} />
            {mpConnected && <span className="mobile-hud-badge">{mpPlayerCount}</span>}
          </button>
          <button
            type="button"
            className="mobile-hud-btn danger"
            onClick={onExitCar}
            title="Wysiądź"
          >
            <LogOut size={16} />
          </button>
        </div>
      </div>

      <div className="fuel-mobile"><FuelGauge fuel={telemetry.fuel} /></div>
      <TireOffCard keyLabel={null}><FuelPromptCard fuel={telemetry.fuel} keyLabel={null} /></TireOffCard>

      {/* Bottom Asphalt-Style Multi-Touch Controls */}
      {!isBrokenTrabant && (
        <div className="mobile-drive-controls">
          {/* Left Thumb: Unified Asphalt Slide-to-Steer Pad */}
          <div
            ref={steerPadRef}
            className="mobile-steer-rocker"
            role="group"
            aria-label="Sterowanie skrętem"
            onTouchStart={handleSteerTouchStart}
            onTouchMove={handleSteerTouchMove}
            onTouchEnd={handleSteerTouchEnd}
            onTouchCancel={handleSteerTouchEnd}
            onPointerDown={handleSteerPointerDown}
            onPointerMove={handleSteerPointerMove}
            onPointerUp={handleSteerPointerUp}
            onPointerCancel={handleSteerPointerUp}
            onContextMenu={(e) => e.preventDefault()}
          >
            <div className={`mobile-rocker-half ${steerState === 'left' ? 'pressed' : ''}`}>
              <ChevronLeft size={34} />
              <span>Lewo</span>
            </div>
            <div className="mobile-rocker-divider" />
            <div className={`mobile-rocker-half ${steerState === 'right' ? 'pressed' : ''}`}>
              <ChevronRight size={34} />
              <span>Prawo</span>
            </div>
          </div>

          {/* Right Thumb: Auto-Gas + Drift + Brake/Rev + Gas */}
          <div className="mobile-pedal-pad">
            <MobileShiftButtons />
            <div className="mobile-top-pedal-row">
              <button
                type="button"
                className={`mobile-autogas-btn ${autoGas ? 'active' : ''}`}
                onClick={() => setAutoGas((v) => !v)}
                aria-pressed={autoGas}
              >
                <Zap size={14} />
                <span>Auto gaz</span>
              </button>
              <button
                type="button"
                className={`mobile-ctrl-btn drift ${pressed.drift ? 'pressed' : ''}`}
                aria-label="Drift / Ręczny"
                {...bindPedal('drift')}
              >
                <Flame size={18} />
                <span>Drift</span>
              </button>
            </div>
            <div className="mobile-pedal-row">
              <button
                type="button"
                className={`mobile-ctrl-btn brake ${pressed.brakeRev ? 'pressed' : ''}`}
                aria-label="Hamulec / Wsteczny"
                {...bindPedal('brakeRev')}
              >
                <span>{manualGearbox ? 'Hamulec' : 'Hamulec'}</span>
              </button>
              <button
                type="button"
                className={`mobile-ctrl-btn gas ${pressed.throttle || (autoGas && !pressed.brakeRev) ? 'pressed' : ''}`}
                aria-label="Gaz"
                {...bindPedal('throttle')}
              >
                <span>Gaz</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
