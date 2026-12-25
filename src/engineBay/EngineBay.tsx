import React from 'react';
import * as THREE from 'three';
import { ENGINE_LAYOUT, engineAt } from '../assembly/anchors';
import type { SceneObject } from '../types';
import { partsOf, type EnginePart } from './parts';

/** Stand-ins until the real engine models arrive: the same props, plain boxes */
const LOOK: Record<EnginePart, [w: number, h: number, l: number, color: string]> = {
  block: [0.36, 0.26, 0.5, '#5b6066'], pistons: [0.12, 0.1, 0.42, '#c3c8cd'], head: [0.32, 0.12, 0.5, '#9aa1a8'], camCover: [0.28, 0.08, 0.5, '#a33327'],
  timing: [0.3, 0.36, 0.06, '#2b2e33'], intake: [0.16, 0.14, 0.42, '#7d858d'], exhaust: [0.12, 0.16, 0.42, '#7a5a42'], turbo: [0.18, 0.18, 0.18, '#8d6f55'],
  radiator: [0.62, 0.4, 0.05, '#1d2023'], alternator: [0.15, 0.15, 0.16, '#b4bac0'], battery: [0.18, 0.19, 0.26, '#22384f'], belt: [0.26, 0.26, 0.03, '#111214'],
  gearbox: [0.3, 0.28, 0.44, '#868d94'],
};
const BOX = new THREE.BoxGeometry(1, 1, 1);
const materials = new Map<EnginePart, THREE.MeshStandardMaterial>();
const materialOf = (part: EnginePart): THREE.MeshStandardMaterial => {
  let m = materials.get(part);
  if (!m) materials.set(part, m = new THREE.MeshStandardMaterial({ color: LOOK[part][3], roughness: 0.55, metalness: 0.4 }));
  return m;
};

/** One part with its middle at the origin */
export const EnginePartModel: React.FC<{ car: SceneObject; part: EnginePart }> = ({ part }) => {
  const [w, h, l] = LOOK[part];
  return <mesh geometry={BOX} material={materialOf(part)} scale={[w, h, l]} castShadow receiveShadow />;
};

/** Size of the part (m): x and z on the floor, y up */
export function enginePartSize(car: SceneObject, part: EnginePart): THREE.Vector3 | null {
  return partsOf(car).includes(part) ? new THREE.Vector3(LOOK[part][0], LOOK[part][1], LOOK[part][2]) : null;
}

/** The engine in the car. Goes into the car's group */
export const EngineBay: React.FC<{ car: SceneObject; missing: ReadonlySet<EnginePart>; hoodOpen: boolean }> = ({ car, missing, hoodOpen }) => (
  <group position={engineAt(car.kind)} visible={hoodOpen}>
    {partsOf(car).filter((p) => !missing.has(p)).map((p) => (
      <group key={p} position={ENGINE_LAYOUT[p]}><EnginePartModel car={car} part={p} /></group>
    ))}
  </group>
);
