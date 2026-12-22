import React from 'react';
import { Settings2 } from 'lucide-react';
import { ObjectKind } from '../../types';
import { ENGINE_SPECS } from '../../utils/engineModel';
import { requestShift, toggleManualGearbox, useManualGearbox } from '../../utils/gearboxSettings';
import { usePadHints } from '../../utils/gamepad';
import type { DrivingTelemetryData } from '../../utils/renderControl';
import './GearboxControls.css';

/** Current gear: R / N / 1..6 in manual, R / N / D1..D6 in automatic, plain D for a CVT */
export const GearBadge: React.FC<{ kind: ObjectKind; telemetry: DrivingTelemetryData }> = ({ kind, telemetry }) => {
  const manual = useManualGearbox();
  const { gear, revsHigh, shiftDenied } = telemetry;
  const cvt = !manual && ENGINE_SPECS[kind]?.gearbox === 'cvt';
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
      className={`btn-secondary small ${manual ? 'active' : ''}`}
      onClick={toggleManualGearbox}
      title={`${title} (skrót: L)`}
      aria-pressed={manual}
    >
      <Settings2 size={13} />
      <span>{manual ? 'Manual' : 'Automat'} [{padHints ? 'Menu' : 'L'}]</span>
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
        BIEG −
      </button>
      <button type="button" className="mobile-ctrl-btn shift" aria-label="Bieg w górę" {...bind(1)}>
        BIEG +
      </button>
    </div>
  );
};
