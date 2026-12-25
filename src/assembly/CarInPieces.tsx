import React from 'react';
import * as THREE from 'three';
import { EngineBay } from '../engineBay/EngineBay';
import type { SceneObject } from '../types';
import { anchorOf } from './anchors';
import { BODY_PARTS } from './partList';
import { isHoodOff, isOff, missingEngine } from './state';

const STEEL = new THREE.MeshStandardMaterial({ color: '#b3261e', roughness: 0.6, metalness: 0.3 });
const LEG = new THREE.CylinderGeometry(0.035, 0.13, 0.26, 4).translate(0, 0.13, 0);

/** What a car that is not whole shows besides its model: the engine, and a stand under every hub without a wheel */
export const CarInPieces: React.FC<{ car: SceneObject }> = React.memo(({ car }) => (
  <>
    <EngineBay car={car} missing={missingEngine(car)} hoodOpen={isHoodOff(car)} />
    {BODY_PARTS.slice(0, 4).map((wheel) => {
      if (!isOff(car, wheel)) return null;
      const [x, , z] = anchorOf(car.kind, wheel);
      return <mesh key={wheel} geometry={LEG} material={STEEL} position={[x * 0.78, 0, z * 0.86]} castShadow />;
    })}
  </>
));
CarInPieces.displayName = 'CarInPieces';
