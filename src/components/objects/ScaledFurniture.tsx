import React from 'react';
import { HANG_HEIGHT, isWallKind, type SceneObject } from '../../types';
import { FurnitureModel } from './FurnitureModel';

/** A piece of equipment in the size it has in the hall */
export const ScaledFurniture: React.FC<{ obj: SceneObject; selected: boolean }> = ({ obj, selected }) => {
  const [w, l, h] = obj.stretch ?? [1, 1, 1];
  return (
    <group scale={[w, h, l]} position={[0, isWallKind(obj.kind) ? HANG_HEIGHT * (1 - h) : 0, 0]}>
      <FurnitureModel
        kind={obj.kind}
        selected={selected}
        color={obj.color}
        customWidth={obj.customWidth}
        customHeight={obj.customHeight}
        shelfLevels={obj.shelfLevels}
        rack={obj.rack}
      />
    </group>
  );
};
