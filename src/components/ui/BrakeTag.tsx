import React from 'react';
import { useBrakeHeat } from '../../utils/brakeHeat';

/** Overheated brakes; nothing while they work as they should */
export const BrakeTag: React.FC = () => {
  const temp = useBrakeHeat();
  return temp === null ? null : (
    <span className={`drive-tag ${temp >= 650 ? 'bad' : 'warn'}`} title="Przegrzane hamulce słabiej hamują, daj im ostygnąć">Hamulce {temp}°C</span>
  );
};
