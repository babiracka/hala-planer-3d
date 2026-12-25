import React from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useModalPanel } from '../economy/useModalPanel';
import { isEconomyOn, zl } from '../economy/wallet';
import { CATALOG, type SceneObject } from '../types';
import { localPlayerPose } from '../utils/playerPresence';
import { holderOf } from './net';
import { isEnginePart, PART_INFO, type CarPart } from './partList';
import { boltsOf, isOff, stateOf, whyNotFit, whyNotTake, workParts } from './state';

/** A part this near is picked up from the list, one farther away is brought for money */
const NEAR = 12;
export const FETCH_PRICE = 150;

interface Props {
  car: SceneObject;
  held: CarPart | null;
  fitted: ReadonlySet<CarPart> | null;
  onTurn: (part: CarPart, dir: 1 | -1) => void;
  onTake: (part: CarPart, price: number) => void;
  onFit: () => void;
  onClose: () => void;
}

/** Everything that comes off this car, in the order it goes on, with what can be done about each */
export const PartsPanel: React.FC<Props> = ({ car, held, fitted, onTurn, onTake, onFit, onClose }) => {
  const panel = useModalPanel(onClose);
  const row = (part: CarPart): React.ReactNode => {
    const info = PART_INFO[part];
    const off = isOff(car, part);
    const bolts = boltsOf(car, part);
    const why = off ? whyNotFit(car, part) : whyNotTake(car, part);
    let state = bolts === info.bolts ? 'dokręcone' : `luźne, śruby ${bolts}/${info.bolts}`;
    let act: React.ReactNode;
    if (off) {
      const [, , x, z] = stateOf(car, part)!;
      const far = Math.hypot(x - localPlayerPose.x, z - localPlayerPose.z) > NEAR;
      const mine = held === part;
      state = mine ? 'w Twoich rękach' : holderOf(car.id, part) ? 'niesie ją ktoś inny' : far ? 'leży daleko stąd' : 'leży obok';
      if (mine) act = <button type="button" disabled={!!why} onClick={onFit}>Załóż</button>;
      else if (!holderOf(car.id, part)) act = <button type="button" onClick={() => onTake(part, far ? FETCH_PRICE : 0)}>{far ? `Sprowadź${isEconomyOn() ? ` za ${zl(FETCH_PRICE)}` : ''}` : 'Weź'}</button>;
    } else {
      act = (
        <>
          {bolts < info.bolts && <button type="button" onClick={() => onTurn(part, 1)}>Dokręć</button>}
          <button type="button" className="asm-second" disabled={!!why} onClick={() => onTurn(part, -1)}>Odkręć</button>
        </>
      );
    }
    return (
      <li key={part} className={off ? 'off' : bolts < info.bolts ? 'loose' : ''}>
        <span><b>{info.name}</b><small>{state}{why ? `. ${why}` : ''}</small></span>
        {act}
      </li>
    );
  };
  const parts = workParts(car).filter((p) => isEnginePart(p) || isOff(car, p) || !fitted || fitted.has(p));
  const [engine, body] = [parts.filter(isEnginePart), parts.filter((p) => !isEnginePart(p))];
  return createPortal(
    <div className="order-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="order-panel asm-list" role="dialog" aria-modal="true" aria-label="Części auta" tabIndex={-1} ref={panel}>
        <header>
          <h2>{CATALOG[car.kind].name}: części</h2>
          <button type="button" className="order-close" onClick={onClose} aria-label="Zamknij"><X size={20} /></button>
        </header>
        {body.length > 0 && <><h3>Nadwozie</h3><ul>{body.map(row)}</ul></>}
        {engine.length > 0 && <><h3>Silnik</h3><ul>{engine.map(row)}</ul></>}
      </div>
    </div>,
    document.body
  );
};
