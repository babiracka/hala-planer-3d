import React, { useSyncExternalStore } from 'react';
import { AlertTriangle, Wrench } from 'lucide-react';
import { usePadHints } from '../../utils/gamepad';
import {
  carConditionPercent,
  getCarDamageVersion,
  hasNoCat,
  isCarDamaged,
  leaksOil,
  repairCar,
  subscribeCarDamage,
} from '../../utils/carDamage';
import { payRepair, repairCost } from '../../economy/repair';
import { useWallet, zl } from '../../economy/wallet';
import { canRepairTire } from '../../utils/tireOff';
import { flatTiresLabel, flatTiresOf } from '../../utils/tirePuncture';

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
  useWallet();
  // On the road a tyre that has come off is a job for a friend or the tow truck
  if (!isCarDamaged(carId, compact && !canRepairTire())) return null;
  // A dent alone rounds to 100
  const condition = Math.min(99, carConditionPercent(carId));
  const flat = flatTiresLabel(flatTiresOf(carId));
  const noCat = hasNoCat(carId);
  const leak = leaksOil(carId);
  const cost = repairCost(carId);
  const price = cost > 0 ? `, ${zl(cost)}` : '';
  const repair = () => {
    if (!payRepair(carId)) return;
    repairCar(carId, compact && !canRepairTire());
    onRepaired?.(carId);
  };
  // Keep the key away from the driving controls (Space / WASD) after clicking
  const blurAfter = (e: React.MouseEvent<HTMLButtonElement>) => e.currentTarget.blur();

  if (compact) {
    return (
      <>
        {flat && (
          <span className="drive-tag bad" title="Auto słabiej trzyma się drogi i jedzie wolniej. Pomoże „Napraw”.">
            <AlertTriangle size={13} />
            <span>{flat}</span>
          </span>
        )}
        {leak && (
          <span className="drive-tag bad" title="Zostawiasz śliskie plamy, a policja to widzi. Pomoże „Napraw”.">
            <AlertTriangle size={13} />
            <span>Cieknie olej</span>
          </span>
        )}
        {noCat && (
          <span className="drive-tag bad" title="„Napraw” w hali zakłada nowy katalizator">
            <AlertTriangle size={13} />
            <span>Brak katalizatora</span>
          </span>
        )}
        <button
          className="btn-secondary small"
          onClick={(e) => {
            repair();
            blurAfter(e);
          }}
          title={`Stan auta: ${condition}%. Naprawa przykręca wszystkie części`}
        >
          <Wrench size={13} />
          <span>Napraw ({condition}%{price})</span>
          {padHints && <kbd>✚↓</kbd>}
        </button>
      </>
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
      <span>Napraw auto (stan {condition}%{flat ? ', przebite opony' : ''}{noCat ? ', brak katalizatora' : ''}{leak ? ', cieknie olej' : ''}{price})</span>
    </button>
  );
};
