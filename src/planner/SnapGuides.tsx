import React, { useMemo } from 'react';
import * as THREE from 'three';
import { Line } from '@react-three/drei';
import type { SceneObject } from '../types';
import { getGroundY } from '../utils/geometry';
import { guidesOf, useDragged } from './snap';

/** Lines through the sides an object has in line with its neighbours */
export const SnapGuides: React.FC<{ obj: SceneObject }> = ({ obj }) => {
  const lines = useMemo(() => {
    const y = getGroundY(obj.x, obj.z) + 0.06;
    return guidesOf(obj).map(([x1, z1, x2, z2]) => [new THREE.Vector3(x1, y, z1), new THREE.Vector3(x2, y, z2)]);
  }, [obj]);
  return (
    <>
      {lines.map((points, i) => (
        <Line key={i} points={points} color="#ff5c8a" lineWidth={2} depthTest={false} transparent renderOrder={21} raycast={() => null} />
      ))}
    </>
  );
};

/** The same for what is being dragged */
export const DragGuides: React.FC<{ objects: readonly SceneObject[] }> = ({ objects }) => {
  const id = useDragged();
  const obj = id && objects.find((o) => o.id === id);
  return obj ? <SnapGuides obj={obj} /> : null;
};
