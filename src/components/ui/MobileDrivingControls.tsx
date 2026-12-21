import React, { useEffect, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  DoorClosed,
  DoorOpen,
  Flame,
  Gauge,
  LogOut,
  Users,
} from 'lucide-react';
import { SceneObject } from '../../types';
import { DrivingCameraView } from '../../utils/driftPhysics';
import { mobileDriveInput, resetMobileDriveInput } from '../../utils/mobileControls';
import {
  DrivingTelemetryData,
  getLatestDrivingTelemetry,
  subscribeDrivingTelemetry,
} from '../../utils/renderControl';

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
}

type TouchKey = 'steerLeft' | 'steerRight' | 'throttle' | 'brakeRev' | 'drift';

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
}) => {
  const [telemetry, setTelemetry] = useState<DrivingTelemetryData>(getLatestDrivingTelemetry);
  const [pressed, setPressed] = useState<Record<TouchKey, boolean>>({
    steerLeft: false,
    steerRight: false,
    throttle: false,
    brakeRev: false,
    drift: false,
  });

  useEffect(() => {
    setTelemetry(getLatestDrivingTelemetry());
    return subscribeDrivingTelemetry(setTelemetry);
  }, [drivingCar]);

  // Safety reset so touch pedals never stay stuck on tab switch / unmount
  useEffect(() => {
    const clearAll = () => {
      resetMobileDriveInput();
      setPressed({
        steerLeft: false,
        steerRight: false,
        throttle: false,
        brakeRev: false,
        drift: false,
      });
    };
    window.addEventListener('blur', clearAll);
    document.addEventListener('visibilitychange', clearAll);
    return () => {
      window.removeEventListener('blur', clearAll);
      document.removeEventListener('visibilitychange', clearAll);
      clearAll();
    };
  }, []);

  const setKeyState = (key: TouchKey, down: boolean) => {
    if (key === 'drift') {
      // Single ergonomic DRIFT button: engages handbrake + clutch-kick for effortless mobile drifts
      mobileDriveInput.handbrake = down;
      mobileDriveInput.clutchKick = down;
    } else {
      mobileDriveInput[key] = down;
    }
    setPressed((prev) => (prev[key] === down ? prev : { ...prev, [key]: down }));
  };

  const bindTouch = (key: TouchKey) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      setKeyState(key, true);
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      setKeyState(key, false);
    },
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      setKeyState(key, false);
    },
    onLostPointerCapture: () => {
      setKeyState(key, false);
    },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });

  const isBrokenTrabant = drivingCar.kind === 'trabant';

  return (
    <div className="mobile-drive-overlay" aria-label="Sterowanie dotykowe">
      {/* Compact Top HUD */}
      <div className="mobile-drive-topbar">
        <div className={`mobile-drive-telemetry ${telemetry.isDrifting ? 'drifting' : ''}`}>
          <span className={`drive-gear gear-${telemetry.gear.toLowerCase()}`}>
            {telemetry.gear}
          </span>
          <span className="mobile-drive-speed">
            <Gauge size={13} />
            <strong>{telemetry.speedKmh}</strong>
            <small>km/h</small>
          </span>
          <span className="mobile-drive-car-name">{drivingCar.label}</span>
          {telemetry.isDrifting && (
            <span className="mobile-drift-chip">
              <Flame size={12} />
              {telemetry.slipAngleDeg}°
            </span>
          )}
        </div>

        <div className="mobile-drive-actions">
          {!isBrokenTrabant && (
            <button
              type="button"
              className={`mobile-hud-btn ${drivingCameraView === 'chase' ? 'active' : ''}`}
              onClick={onToggleDrivingCamera}
              title="Zmień kamerę"
            >
              <Camera size={16} />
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

      {/* Bottom Multi-Touch Controls (hidden for broken static Trabant) */}
      {!isBrokenTrabant && (
        <div className="mobile-drive-controls">
          {/* Left Thumb: Steering */}
          <div className="mobile-steer-pad">
            <button
              type="button"
              className={`mobile-ctrl-btn steer ${pressed.steerLeft ? 'pressed' : ''}`}
              aria-label="Skręt w lewo"
              {...bindTouch('steerLeft')}
            >
              <ChevronLeft size={34} />
            </button>
            <button
              type="button"
              className={`mobile-ctrl-btn steer ${pressed.steerRight ? 'pressed' : ''}`}
              aria-label="Skręt w prawo"
              {...bindTouch('steerRight')}
            >
              <ChevronRight size={34} />
            </button>
          </div>

          {/* Right Thumb: Drift + Brake/Reverse + Gas */}
          <div className="mobile-pedal-pad">
            <button
              type="button"
              className={`mobile-ctrl-btn drift ${pressed.drift ? 'pressed' : ''}`}
              aria-label="Drift / Ręczny"
              {...bindTouch('drift')}
            >
              <Flame size={20} />
              <span>DRIFT</span>
            </button>
            <div className="mobile-pedal-row">
              <button
                type="button"
                className={`mobile-ctrl-btn brake ${pressed.brakeRev ? 'pressed' : ''}`}
                aria-label="Hamulec / Wsteczny"
                {...bindTouch('brakeRev')}
              >
                <span>HAM / R</span>
              </button>
              <button
                type="button"
                className={`mobile-ctrl-btn gas ${pressed.throttle ? 'pressed' : ''}`}
                aria-label="Gaz"
                {...bindTouch('throttle')}
              >
                <span>GAZ</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
