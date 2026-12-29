import React, { useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import type { SceneObject } from '../types';
import type { LiftOccupancy } from '../utils/liftOccupancy';
import { findConflicts, useConflictsShown } from './conflicts';
import type { Body } from './shapes';
import { findZones, useZonesShown } from './zones';

interface Props {
  objects: SceneObject[];
  liftCars: LiftOccupancy;
  onSelect: (id: string) => void;
}

/** How many things stand in each other and which; below them, calmer, what has too little room around */
export const ConflictButton: React.FC<Props> = ({ objects, liftCars, onSelect }) => {
  const [open, setOpen] = useState(false);
  const showConflicts = useConflictsShown();
  const showZones = useZonesShown();
  const collisions = showConflicts ? findConflicts(objects, liftCars).collisions : [];
  const cramped = showZones ? findZones(objects, liftCars).cramped : [];
  if (collisions.length + cramped.length === 0) return null;
  const name = (b: Body | null) => (b
    ? <button type="button" title="Zaznacz" onClick={(e) => { e.currentTarget.blur(); onSelect(b.id); }}>{b.label}</button>
    : <span>ściana</span>);
  const calm = collisions.length === 0;
  return (
    <>
      <button
        type="button"
        className={`conflict-count ${calm ? 'calm' : ''}`}
        aria-expanded={open}
        title={calm ? 'Rzeczy, wokół których brakuje miejsca' : 'Rzeczy, które wchodzą w siebie albo w ścianę'}
        onClick={(e) => { e.currentTarget.blur(); setOpen(!open); }}
      >
        <TriangleAlert size={18} /> {calm ? `Ciasno: ${cramped.length}` : `Kolizje: ${collisions.length}`}
      </button>
      {open && (
        <ul className="conflict-list">
          {collisions.map(({ a, b }, i) => <li key={i}>{name(a)}<span>i</span>{name(b)}</li>)}
          {cramped.length > 0 && <li className="conflict-title">Za mało miejsca: {cramped.length}</li>}
          {cramped.map(({ owner, by }) => (
            <li key={owner.id} className="calm">
              {name(owner)}<span>– przeszkadza:</span>
              {by.map((b, i) => <React.Fragment key={i}>{i > 0 && <span>,</span>}{name(b)}</React.Fragment>)}
            </li>
          ))}
        </ul>
      )}
    </>
  );
};
