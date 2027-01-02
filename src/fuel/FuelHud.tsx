import React, { useEffect } from 'react';
import { Fuel } from 'lucide-react';
import type { FuelView } from './refuel';
import { mobileDriveInput } from '../utils/mobileControls';
import { ActSlot } from '../components/ui/ActSlot';
import './fuel.css';
import { WorldAct } from '../interact/WorldAct';
import { ourPlace } from '../interact/places';
import { pumpAt, pumpPlace } from './stations';

const litres = (n: number, digits = 0): string => n.toLocaleString('pl-PL', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** Tank level next to the speed */
export const FuelGauge: React.FC<{ fuel: FuelView }> = ({ fuel }) => {
  if (!fuel.on) return null;
  return (
    <span className={`fuel-gauge ${fuel.low ? 'low' : ''}`} title="Paliwo w baku">
      <Fuel size={13} />
      <span className="fuel-bar"><i style={{ width: `${Math.min(100, (fuel.litres / fuel.capacity) * 100)}%` }} /></span>
      <strong>{litres(fuel.litres)}</strong> l
      {fuel.low && <em>{fuel.empty ? 'pusto' : 'rezerwa'}</em>}
    </span>
  );
};

const holdFuel = (down: boolean): void => { mobileDriveInput.fuel = down; };
const hold = (down: boolean) => (e: React.PointerEvent) => {
  e.preventDefault();
  mobileDriveInput.fuel = down;
};
export const HoldButton: React.FC<{ text: string }> = ({ text }) => {
  // It goes away with a full tank, the finger still on it: no pointerup comes then
  useEffect(() => () => { mobileDriveInput.fuel = false; }, []);
  return (
    <button type="button" className="fuel-hold" onPointerDown={hold(true)} onPointerUp={hold(false)} onPointerCancel={hold(false)}
      onPointerLeave={hold(false)} onContextMenu={(e) => e.preventDefault()}>{text}</button>
  );
};

/** What the fuel key does right now. `keyLabel` null: a button to hold instead, for touch */
export const FuelPromptCard: React.FC<{ fuel: FuelView; keyLabel: string | null }> = ({ fuel, keyLabel }) => {
  const key = <kbd>{keyLabel}</kbd>;
  if (!fuel.on || (!fuel.prompt && !fuel.empty)) return null;
  const share = fuel.prompt === 'can' ? fuel.filling : fuel.litres / fuel.capacity;
  const at = ourPlace();
  const station = fuel.prompt === 'pump' ? pumpAt(at.x, at.z) : null;
  const broke = fuel.broke && fuel.filling === 0;
  return (
    <WorldAct id="fuel" group={`pump:${station?.id}`} at={station && pumpPlace(station, at.x, at.z)} icon={Fuel} disabled={broke} hold={holdFuel}
      progress={fuel.filling > 0 ? Math.min(1, share) : undefined} keyLabel={keyLabel ?? undefined}
      label={broke ? 'Nie masz pieniędzy na paliwo' : fuel.filling > 0 ? `${litres(fuel.filling, 1)} l${fuel.cost > 0 ? ` · ${fuel.cost} zł` : ''}` : 'Trzymaj: tankuj'}>
    <ActSlot>
      <div className={`fuel-prompt ${fuel.empty ? 'empty' : ''}`} role="status">
        <Fuel size={18} />
        {fuel.prompt === 'pump' && (fuel.broke && fuel.filling === 0
          ? <span>Nie masz pieniędzy na paliwo</span>
          : fuel.filling > 0
          ? <span>Tankowanie: <strong>{litres(fuel.filling, 1)} l</strong> (w baku {litres(fuel.litres, 1)} z {litres(fuel.capacity, 1)}){fuel.cost > 0 && <> · <strong>{fuel.cost} zł</strong></>}</span>
          : <span>{keyLabel ? 'Przytrzymaj' : 'Stacja paliw'} {keyLabel && <>{key}, żeby zatankować</>}</span>)}
        {fuel.prompt === 'can' && (fuel.filling > 0
          ? <span>Dolewasz z kanistra…</span>
          : <span>Pusty bak. {keyLabel && <>Przytrzymaj {key}, żeby dolać 5 l z kanistra</>}</span>)}
        {fuel.prompt === 'gps' && <span>Rezerwa. {keyLabel && <>Naciśnij {key}: </>}najbliższa stacja{keyLabel ? ' w GPS' : ''}</span>}
        {!fuel.prompt && <span>Pusty bak. Zatrzymaj auto, żeby dolać z kanistra</span>}
        {!keyLabel && fuel.prompt && <HoldButton text={fuel.prompt === 'pump' ? 'Trzymaj: tankuj' : fuel.prompt === 'can' ? 'Trzymaj: dolej' : 'Prowadź'} />}
        {fuel.filling > 0 && <span className="fuel-progress"><i style={{ width: `${Math.min(100, share * 100)}%` }} /></span>}
      </div>
    </ActSlot>
    </WorldAct>
  );
};
