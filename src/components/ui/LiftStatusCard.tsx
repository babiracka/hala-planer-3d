import React from 'react';
import { AlertTriangle, Car, CheckCircle2 } from 'lucide-react';
import { HALL, LIFT_SPECS, SceneObject } from '../../types';
import { tunedCarHeight } from '../../utils/carTuning';
import { useLiftHeight } from '../../utils/liftMotion';

interface LiftStatusCardProps {
  /** The lift this card is about; null when there is none */
  lift: SceneObject | null;
  carOnLift: SceneObject | null;
  /** Offer to put a car on a free lift; null = nothing to offer */
  placeCar: { carId: string | null; label: string } | null;
  onPlaceCarOnLift: (carId: string) => void;
}

/** Read-only lift status. The lift is operated with the buttons on its column (LiftControlBox). */
export const LiftStatusCard: React.FC<LiftStatusCardProps> = React.memo(
  ({ lift, carOnLift, placeCar, onPlaceCarOnLift }) => {
    const liftHeight = useLiftHeight(lift?.id ?? null);
    const carHeight = carOnLift ? tunedCarHeight(carOnLift.kind, carOnLift.tuning) : 0;
    const distToCeiling = HALL.HEIGHT - liftHeight - carHeight;
    const isCeilingWarning = carOnLift !== null && distToCeiling < LIFT_SPECS.SAFE_CEILING_MARGIN;
    const distCm = Math.round(distToCeiling * 100);

    const placeButton = placeCar && (
      <button
        className="btn-secondary small"
        onClick={() => placeCar.carId && onPlaceCarOnLift(placeCar.carId)}
        disabled={!placeCar.carId}
      >
        <Car size={13} />
        <span>{placeCar.label}</span>
      </button>
    );

    return (
      <section className={`panel-card ${isCeilingWarning ? 'card-danger' : ''}`}>
        <div className="card-header">
          <div className="card-title">
            <span>{lift?.label ?? 'Podnośnik Ravaglioli KPS 306 C3'}</span>
          </div>
          <span className="pill-value">{liftHeight.toFixed(2)} m</span>
        </div>

        <p className="lift-specs-line">Podnosisz i opuszczasz skrzynką przy kolumnie.</p>

        {carOnLift ? (
          <div className={`clearance-box ${isCeilingWarning ? 'danger' : 'safe'}`}>
            <div className="clearance-car">
              Na podnośniku: <strong>{carOnLift.label}</strong> (wys. {carHeight.toFixed(2)} m)
            </div>
            <div className="clearance-metric">
              {isCeilingWarning ? <AlertTriangle size={15} /> : <CheckCircle2 size={15} />}
              <span>
                {distToCeiling <= 0
                  ? `Auto wchodzi w sufit (${distCm} cm)`
                  : `Do sufitu zostało ${distCm} cm`}
              </span>
            </div>
            {isCeilingWarning && (
              <div className="clearance-hint">
                Zostaw co najmniej 20 cm. To auto podniesiesz najwyżej na{' '}
                {Math.max(0, HALL.HEIGHT - carHeight - LIFT_SPECS.SAFE_CEILING_MARGIN).toFixed(2)} m.
              </div>
            )}
          </div>
        ) : (
          <div className="clearance-empty">
            <span>Podnośnik jest pusty.</span>
            {placeButton}
          </div>
        )}
        {carOnLift && placeButton}
      </section>
    );
  }
);
