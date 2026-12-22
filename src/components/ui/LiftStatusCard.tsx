import React from 'react';
import { AlertTriangle, ArrowUpDown, Car, CheckCircle2 } from 'lucide-react';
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
            <ArrowUpDown size={15} />
            <span>{lift?.label ?? 'Podnośnik Ravaglioli KPS32'}</span>
          </div>
          <span className="pill-value">{liftHeight.toFixed(2)} m</span>
        </div>

        <div className="lift-specs-line">
          Szer. 3,15 m • Prześwit 2,50 m • Kolumny 2,65 m • Dolna rama
          <br />
          Sterowanie: przytrzymaj przycisk na skrzynce przy kolumnie podnośnika.
        </div>

        {carOnLift ? (
          <div className={`clearance-box ${isCeilingWarning ? 'danger' : 'safe'}`}>
            <div className="clearance-car">
              Na podnośniku: <strong>{carOnLift.label}</strong> (wys. {carHeight.toFixed(2)} m)
            </div>
            <div className="clearance-metric">
              {isCeilingWarning ? <AlertTriangle size={15} /> : <CheckCircle2 size={15} />}
              <span>
                {distToCeiling <= 0
                  ? `KOLIZJA Z SUFITEM (${distCm} cm)!`
                  : `Dystans dachu do sufitu 3,70 m: ${distCm} cm`}
              </span>
            </div>
            {isCeilingWarning && (
              <div className="clearance-hint">
                Przekroczono bezpieczny zapas 20 cm! Maksymalna bezpieczna wysokość dla tego auta:{' '}
                {Math.max(0, HALL.HEIGHT - carHeight - LIFT_SPECS.SAFE_CEILING_MARGIN).toFixed(2)} m.
              </div>
            )}
          </div>
        ) : (
          <div className="clearance-empty">
            <span>Brak auta między kolumnami podnośnika.</span>
            {placeButton}
          </div>
        )}
        {carOnLift && placeButton}
      </section>
    );
  }
);
