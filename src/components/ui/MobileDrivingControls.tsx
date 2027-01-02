import { isDeadTrabant } from '../../barn/trabant';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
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
import { mobileDriveInput, onMobileDriveReset, resetMobileDriveInput, useFullscreen, useWakeLock } from '../../utils/mobileControls';
import {
  DrivingTelemetryData,
  getLatestDrivingTelemetry,
  subscribeDrivingTelemetry,
} from '../../utils/renderControl';
import { flashLights } from '../../meet/meet';
import { pastDead } from '../../utils/touchLook';
import { Joystick } from './Joystick';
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

type PedalKey = 'throttle' | 'brakeRev' | 'clutch' | 'handbrake';
const PEDALS: readonly PedalKey[] = ['throttle', 'brakeRev', 'clutch', 'handbrake'];
const NONE_PRESSED: Record<PedalKey, boolean> = { throttle: false, brakeRev: false, clutch: false, handbrake: false };

/** Small turns take more of the stick's way; its edge is the full lock, as with a key */
const STEER_CURVE = 1.4;
const steer = (x: number): void => {
  mobileDriveInput.steer = Math.sign(x) * pastDead(Math.abs(x)) ** STEER_CURVE;
};

/** Ten times a second, apart from the controls, so that those stand still under the fingers */
function useTelemetry(): DrivingTelemetryData {
  const [telemetry, setTelemetry] = useState<DrivingTelemetryData>(getLatestDrivingTelemetry);
  useEffect(() => {
    setTelemetry(getLatestDrivingTelemetry());
    return subscribeDrivingTelemetry(setTelemetry);
  }, []);
  return telemetry;
}

const Readout: React.FC<{ car: SceneObject; broken: boolean }> = ({ car, broken }) => {
  const telemetry = useTelemetry();
  return (
    <div className={`mobile-drive-telemetry ${telemetry.isDrifting ? 'drifting' : ''}`}>
      {!broken && <GearBadge car={car} telemetry={telemetry} />}
      <span className="mobile-drive-speed">
        <strong>{telemetry.speedKmh}</strong>
        <small>km/h</small>
      </span>
      <CruiseTag />
      <span className="mobile-drive-car-name">{car.label}</span>
      {telemetry.isDrifting && (
        <span className="mobile-drift-chip">
          <Flame size={12} />
          {telemetry.slipAngleDeg}°
        </span>
      )}
    </div>
  );
};

const FuelRow: React.FC = () => {
  const { fuel } = useTelemetry();
  return (
    <>
      <div className="fuel-mobile"><FuelGauge fuel={fuel} /></div>
      <TireOffCard keyLabel={null}><FuelPromptCard fuel={fuel} keyLabel={null} /></TireOffCard>
    </>
  );
};

/** What a finger holds: the browser lets go of it on a lost touch too (`lostpointercapture`) */
const capture = (e: React.PointerEvent<HTMLElement>): void => {
  e.preventDefault();
  e.stopPropagation();
  try {
    e.currentTarget.setPointerCapture(e.pointerId);
  } catch {
    // the finger is already gone
  }
};

/**
 * Asphalt-inspired mobile multi-touch driving controls:
 * - Fixed to 100dvh so Chrome/Safari bottom bars NEVER cut off buttons
 * - Left thumb: a stick that appears under it, the further to the side the sharper the turn
 * - Right thumb: clutch, brake and gas as in a car, with the handbrake and the optional AUTO-GAZ above them
 * - Every control follows its own finger (pointer id), also when it slides off the button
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
  const { isFullscreen, canFullscreen, toggleFullscreen } = useFullscreen();
  useWakeLock(true);
  const [autoGas, setAutoGas] = useState<boolean>(false);
  const autoGasRef = useRef<boolean>(false);

  const controlsRef = useRef<HTMLDivElement>(null);
  const [pressed, setPressed] = useState(NONE_PRESSED);
  /** The finger on each pedal */
  const pedalPointers = useRef<Record<PedalKey, number | null>>({ throttle: null, brakeRev: null, clutch: null, handbrake: null });

  const syncPedals = useCallback(() => {
    const { throttle, brakeRev, clutch, handbrake } = pedalPointers.current;
    // Brake/Reverse always overrides Auto-Gas so you can stop or reverse immediately
    mobileDriveInput.throttle = brakeRev === null && (throttle !== null || autoGasRef.current);
    mobileDriveInput.brakeRev = brakeRev !== null;
    // As Shift and Space on a keyboard
    mobileDriveInput.clutchKick = clutch !== null;
    mobileDriveInput.handbrake = handbrake !== null;
  }, []);

  useEffect(() => {
    autoGasRef.current = autoGas;
    syncPedals();
  }, [autoGas, syncPedals]);

  // Whoever resets the input (a panel, another app on top) takes the fingers off as well: nothing stays pressed
  useEffect(() => {
    const stopListening = onMobileDriveReset(() => {
      for (const key of PEDALS) pedalPointers.current[key] = null;
      setPressed(NONE_PRESSED);
      autoGasRef.current = false;
      setAutoGas(false);
    });
    window.addEventListener('blur', resetMobileDriveInput);
    document.addEventListener('visibilitychange', resetMobileDriveInput);
    return () => {
      window.removeEventListener('blur', resetMobileDriveInput);
      document.removeEventListener('visibilitychange', resetMobileDriveInput);
      stopListening();
      resetMobileDriveInput();
    };
  }, []);

  // iOS brings up its magnifier on a long hold, whatever the styles say. React listens passively, where this does nothing
  useEffect(() => {
    const el = controlsRef.current;
    if (!el) return;
    const hold = (e: TouchEvent) => {
      if ((e.target as Element).closest('.mobile-ctrl-btn')) e.preventDefault();
    };
    el.addEventListener('touchstart', hold, { passive: false });
    return () => el.removeEventListener('touchstart', hold);
  }, []);

  // === RIGHT THUMB: PEDALS & HANDBRAKE ===
  const bindPedal = (key: PedalKey) => {
    const release = (e: React.PointerEvent) => {
      if (e.pointerId !== pedalPointers.current[key]) return;
      pedalPointers.current[key] = null;
      syncPedals();
      setPressed((prev) => ({ ...prev, [key]: false }));
    };
    return {
      onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
        capture(e);
        pedalPointers.current[key] = e.pointerId;
        syncPedals();
        setPressed((prev) => ({ ...prev, [key]: true }));
      },
      onPointerUp: release,
      onPointerCancel: release,
      onLostPointerCapture: release,
      onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    };
  };

  const isBrokenTrabant = isDeadTrabant(drivingCar);

  return (
    <div className="mobile-drive-overlay" aria-label="Sterowanie dotykowe">
      {/* Compact Top HUD */}
      <div className="mobile-drive-topbar">
        <Readout car={drivingCar} broken={isBrokenTrabant} />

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

      <FuelRow />

      {!isBrokenTrabant && <Joystick onMove={steer} className="steering" />}
      {/* Bottom Asphalt-Style Multi-Touch Controls */}
      {!isBrokenTrabant && (
        <div className="mobile-drive-controls" ref={controlsRef}>
          {/* Right Thumb: Auto-Gas + Handbrake, then Clutch + Brake/Rev + Gas */}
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
                className={`mobile-ctrl-btn handbrake ${pressed.handbrake ? 'pressed' : ''}`}
                aria-label="Hamulec ręczny"
                {...bindPedal('handbrake')}
              >
                <span>Ręczny</span>
              </button>
            </div>
            <div className="mobile-pedal-row">
              <button
                type="button"
                className={`mobile-ctrl-btn clutch ${pressed.clutch ? 'pressed' : ''}`}
                aria-label="Sprzęgło"
                {...bindPedal('clutch')}
              >
                <span>Sprzęgło</span>
              </button>
              <button
                type="button"
                className={`mobile-ctrl-btn brake ${pressed.brakeRev ? 'pressed' : ''}`}
                aria-label="Hamulec / Wsteczny"
                {...bindPedal('brakeRev')}
              >
                <span>Hamulec</span>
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
