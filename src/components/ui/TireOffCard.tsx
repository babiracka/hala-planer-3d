import React, { useSyncExternalStore } from 'react';
import { LifeBuoy } from 'lucide-react';
import { HoldButton } from '../../fuel/FuelHud';
import { getTireOffView, subscribeTireOff } from '../../utils/tireOff';
import { ActSlot } from './ActSlot';

/** A tyre is off its rim: how to get going again. Takes the place of the fuel hint, which uses the same key */
export const TireOffCard: React.FC<{ keyLabel: string | null; children: React.ReactNode }> = ({ keyLabel, children }) => {
  const { stranded, stopped, atHall, tow, friend } = useSyncExternalStore(subscribeTireOff, getTireOffView);
  if (!stranded) return <>{children}</>;
  const canCall = stopped && !atHall && tow === 0 && friend === 0;
  return (
    <ActSlot>
      <div className="fuel-prompt empty" role="status">
        <LifeBuoy size={18} />
        {friend > 0 ? <span>Ziomek nabija oponę…</span>
          : tow > 0 ? <span>Laweta będzie za <strong>{tow} s</strong>. Ziomek obok auta naprawi szybciej</span>
          : atHall ? <span><strong>Naciąg spadł!</strong> Kliknij „Napraw”, opona czeka w hali</span>
          : !stopped ? <span><strong>Naciąg spadł!</strong> Zatrzymaj się po pomoc albo dokulaj się do hali</span>
          : <span><strong>Naciąg spadł!</strong> Czekaj na ziomka{keyLabel ? <> albo naciśnij <kbd>{keyLabel}</kbd>, żeby wezwać lawetę</> : ' albo wezwij lawetę'}</span>}
        {!keyLabel && canCall && <HoldButton text="Wezwij lawetę" />}
        {friend > 0 && <span className="fuel-progress"><i style={{ width: `${friend * 100}%` }} /></span>}
      </div>
    </ActSlot>
  );
};
