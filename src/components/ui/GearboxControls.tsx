import React from 'react';
import { Gauge, Settings2 } from 'lucide-react';
import type { SceneObject } from '../../types';
import { engineSoundParams } from '../../utils/engineModel';
import { requestShift, toggleManualGearbox, useManualGearbox } from '../../utils/gearboxSettings';
import { usePadHints } from '../../utils/gamepad';
import type { DrivingTelemetryData } from '../../utils/renderControl';
import { hasRealDriving, toggleRealDriving, useRealDriving } from '../../utils/realDriveSettings';
import './GearboxControls.css';

/** Current gear: R / N / 1..8 in manual, R / N / D1..D8 in automatic, plain D for a CVT */
export const GearBadge: React.FC<{ car: SceneObject; telemetry: DrivingTelemetryData }> = ({ car, telemetry }) => {
  const manual = useManualGearbox();
  const { gear, revsHigh, shiftDenied } = telemetry;
  const cvt = !manual && engineSoundParams(car).gearbox === 'cvt';
  const text = gear < 0 ? 'R' : gear === 0 ? 'N' : manual ? String(gear) : cvt ? 'D' : `D${gear}`;
  const tone = gear < 0 ? 'gear-r' : gear === 0 ? 'gear-n' : 'gear-d';
  const alert = shiftDenied ? 'gear-denied' : manual && revsHigh ? 'gear-shift-up' : '';
  return (
    <span
      className={`drive-gear ${tone} ${alert}`}
      title={shiftDenied ? 'Za szybko na ten bieg' : manual ? 'Bieg (skrzynia manualna)' : 'Bieg (automat)'}
    >
      {text}
    </span>
  );
};

/** Automatic <-> manual, remembered on this device (also key L) */
export const GearboxToggle: React.FC<{ mobile?: boolean }> = ({ mobile }) => {
  const manual = useManualGearbox();
  const padHints = usePadHints();
  const title = manual ? 'Skrzynia manualna. Przełącz na automat' : 'Skrzynia automatyczna. Przełącz na manualną';
  if (mobile) {
    return (
      <button
        type="button"
        className={`mobile-hud-btn gearbox-mode-btn ${manual ? 'active' : ''}`}
        onClick={toggleManualGearbox}
        title={title}
        aria-label={title}
        aria-pressed={manual}
      >
        {manual ? 'M' : 'A'}
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={(e) => { e.currentTarget.blur(); toggleManualGearbox(); }}
      title={title}
      aria-label={title}
      aria-pressed={manual}
    >
      <Settings2 size={18} />
      <kbd>{padHints ? 'Menu' : 'L'}</kbd>
    </button>
  );
};

/** Trial of the realistic physics, only in the cars that have it */
export const RealDrivingToggle: React.FC<{ car: SceneObject; mobile?: boolean }> = ({ car, mobile }) => {
  const on = useRealDriving();
  if (!hasRealDriving(car.kind)) return null;
  const title = on ? 'Realistyczna jazda (próba): włączona, czasy i rekordy się nie liczą' : 'Włącz realistyczną jazdę (próba)';
  return (
    <button
      type="button"
      className={mobile ? `mobile-hud-btn ${on ? 'active' : ''}` : undefined}
      onClick={(e) => { e.currentTarget.blur(); toggleRealDriving(); }}
      title={title}
      aria-label="Realistyczna jazda"
      aria-pressed={on}
    >
      <Gauge size={mobile ? 16 : 18} />
      {!mobile && <kbd>{on ? 'REAL' : 'GRA'}</kbd>}
    </button>
  );
};

/** Touch shift buttons, only in manual mode */
export const MobileShiftButtons: React.FC = () => {
  const manual = useManualGearbox();
  if (!manual) return null;
  const bind = (dir: 1 | -1) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      requestShift(dir);
    },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });
  return (
    <div className="mobile-shift-row">
      <button type="button" className="mobile-ctrl-btn shift" aria-label="Bieg w dół" {...bind(-1)}>
        Bieg −
      </button>
      <button type="button" className="mobile-ctrl-btn shift" aria-label="Bieg w górę" {...bind(1)}>
        Bieg +
      </button>
    </div>
  );
};
