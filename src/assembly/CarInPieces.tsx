import React, { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { SceneObject } from '../types';
import { requestShadowMapUpdate } from '../utils/renderControl';
import { anchorOf } from './anchors';
import { SUSPENSION_PARTS, WHEELS, wheelFor, type Wheel } from './partList';
import { isOff } from './state';
import { suspensionFrame, suspensionGeometry, suspensionMaterial, suspensionShape } from './suspension';

const STEEL = new THREE.MeshStandardMaterial({ color: '#b3261e', roughness: 0.6, metalness: 0.3 });
const LEG = new THREE.CylinderGeometry(0.035, 0.13, 0.26, 4).translate(0, 0.13, 0);

const corners = WHEELS.map((wheel) => SUSPENSION_PARTS.filter((part) => wheelFor(part) === wheel));
const frame = new THREE.Matrix4();

const OpenArch: React.FC<{ car: SceneObject; wheel: Wheel }> = ({ car, wheel }) => {
  const arch = useRef<THREE.Group>(null);
  const [x, , z] = anchorOf(car.kind, wheel);
  const attached = corners[WHEELS.indexOf(wheel)].filter((part) => !isOff(car, part));
  const count = attached.length;
  useEffect(() => {
    requestShadowMapUpdate(2);
    return () => requestShadowMapUpdate(2);
  }, [count]);
  useFrame(() => {
    const g = arch.current!;
    if (!g.parent) return;
    suspensionFrame(car.kind, wheel, g.parent, frame);
    if (g.matrix.equals(frame)) return;
    g.matrix.copy(frame);
    g.matrixWorldNeedsUpdate = true;
  });
  return (
    <>
      <mesh geometry={LEG} material={STEEL} position={[x * 0.78, 0, z * 0.86]} castShadow dispose={null} />
      <group ref={arch} matrixAutoUpdate={false} dispose={null}>
        <mesh geometry={suspensionGeometry('hub')} material={suspensionMaterial} receiveShadow castShadow />
        {attached.map((part) => (
          <mesh key={part} geometry={suspensionGeometry(suspensionShape(part))} material={suspensionMaterial} receiveShadow castShadow />
        ))}
      </group>
    </>
  );
};

/** Every bare wheel arch shows its hub, the parts still in place and the stand holding up the car. */
export const CarInPieces: React.FC<{ car: SceneObject }> = React.memo(({ car }) => (
  <>{WHEELS.filter((wheel) => isOff(car, wheel)).map((wheel) => <OpenArch key={wheel} car={car} wheel={wheel} />)}</>
));
CarInPieces.displayName = 'CarInPieces';
