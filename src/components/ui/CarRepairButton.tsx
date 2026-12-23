import React, { useSyncExternalStore } from 'react';
import { Wrench } from 'lucide-react';
import { usePadHints } from '../../utils/gamepad';
import {
  carConditionPercent,
  getCarDamageVersion,
  isCarDamaged,
  repairCar,
  subscribeCarDamage,
} from '../../utils/carDamage';
import { canRepairTire } from '../../utils/tireOff';

interface CarRepairButtonProps {
  carId: string;
  /** Compact pill for the driving HUD */
  compact?: boolean;
  /** Called after repairing (e.g. to tell other players) */
  onRepaired?: (carId: string) => void;
}

/** Shows the car's condition and a repair button; renders nothing while the car is intact */
export const CarRepairButton: React.FC<CarRepairButtonProps> = ({ carId, compact = false, onRepaired }) => {
  useSyncExternalStore(subscribeCarDamage, getCarDamageVersion);
  const padHints = usePadHints();
  // On the road a tyre that has come off is a job for a friend or the tow truck
  if (!isCarDamaged(carId, compact && !canRepairTire())) return null;
  const condition = carConditionPercent(carId);
  const repair = () => {
    repairCar(carId, compact && !canRepairTire());
    onRepaired?.(carId);
  };
  // Keep the key away from the driving controls (Space / WASD) after clicking
  const blurAfter = (e: React.MouseEvent<HTMLButtonElement>) => e.currentTarget.blur();

  if (compact) {
    return (
      <button
        className="btn-secondary small"
        onClick={(e) => {
          repair();
          blurAfter(e);
        }}
        title={`Stan auta: ${condition}% — napraw i przykręć wszystkie części`}
      >
        <Wrench size={13} />
        <span>Napraw ({condition}%){padHints ? ' [✚↓]' : ''}</span>
      </button>
    );
  }
  return (
    <button
      className="btn-secondary full"
      style={{ marginBottom: 8 }}
      onClick={(e) => {
        repair();
        blurAfter(e);
      }}
      title="Przykręć z powrotem wszystkie części, które odpadły lub wiszą"
    >
      <Wrench size={14} />
      <span>Napraw auto (stan {condition}%)</span>
    </button>
  );
};
