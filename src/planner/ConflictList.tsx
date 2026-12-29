import React, { useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import type { SceneObject } from '../types';
import type { LiftOccupancy } from '../utils/liftOccupancy';
import { findConflicts, useConflictsShown } from './conflicts';
import type { Body } from './shapes';

interface Props {
  objects: SceneObject[];
  liftCars: LiftOccupancy;
  onSelect: (id: string) => void;
}

const Warnings: React.FC<Props> = ({ objects, liftCars, onSelect }) => {
  const [open, setOpen] = useState(false);
  const { collisions } = findConflicts(objects, liftCars);
  if (collisions.length === 0) return null;
  const name = (b: Body) => (
    <button type="button" title="Zaznacz" onClick={(e) => { e.currentTarget.blur(); onSelect(b.id); }}>{b.label}</button>
  );
  return (
    <>
      <button type="button" className="conflict-count" aria-expanded={open} title="Rzeczy, które wchodzą w siebie albo w ścianę" onClick={(e) => { e.currentTarget.blur(); setOpen(!open); }}>
        <TriangleAlert size={18} /> Kolizje: {collisions.length}
      </button>
      {open && (
        <ul className="conflict-list">
          {collisions.map(({ a, b }, i) => <li key={i}>{name(a)}<span>i</span>{b ? name(b) : <span>ściana</span>}</li>)}
        </ul>
      )}
    </>
  );
};

/** How many things stand in each other, and which */
export const ConflictButton: React.FC<Props> = (props) => (useConflictsShown() ? <Warnings {...props} /> : null);
