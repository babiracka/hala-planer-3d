import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { CATALOG, type SceneObject } from '../types';
import { ropes } from './rope';

const MOST = 6;
const HOOK_Y = 0.42;
/** Length from hook to hook at which it no longer hangs */
const TAUT = 4.5;
const UP = new THREE.Vector3(0, 1, 0);
const [a, b, mid, dir] = [0, 1, 2, 3].map(() => new THREE.Vector3());

/** The ropes between cars: two straight pieces each, hanging in the middle when loose */
export const TowRope: React.FC<{ objects: SceneObject[]; carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>> }> = ({ objects, carGroupRefs }) => {
  const group = useRef<THREE.Group>(null);
  const { geometry, material } = useMemo(() => ({
    geometry: new THREE.CylinderGeometry(0.022, 0.022, 1, 6), material: new THREE.MeshStandardMaterial({ color: '#f59e0b', roughness: 0.9 }),
  }), []);
  useEffect(() => () => { geometry.dispose(); material.dispose(); }, [geometry, material]);

  useFrame(() => {
    const all = ropes();
    const root = group.current;
    if (!root || (!all.length && !root.visible)) return;
    root.visible = all.length > 0;
    root.children.forEach((c) => { c.visible = false; });
    all.slice(0, MOST).forEach(([puller, pulled], i) => {
      const [front, back] = [carGroupRefs.current[puller], carGroupRefs.current[pulled]];
      const [frontCar, backCar] = [puller, pulled].map((id) => objects.find((o) => o.id === id));
      if (!front || !back || !frontCar || !backCar) return;
      a.set(0, HOOK_Y, -CATALOG[frontCar.kind].length / 2).applyQuaternion(front.quaternion).add(front.position);
      b.set(0, HOOK_Y, CATALOG[backCar.kind].length / 2).applyQuaternion(back.quaternion).add(back.position);
      mid.lerpVectors(a, b, 0.5);
      mid.y -= Math.min(HOOK_Y - 0.04, Math.max(0, TAUT - a.distanceTo(b)) * 0.4);
      [a, b].forEach((end, k) => {
        const piece = root.children[i * 2 + k];
        dir.subVectors(mid, end);
        const length = dir.length();
        piece.visible = length > 0.01;
        piece.position.lerpVectors(end, mid, 0.5);
        piece.scale.set(1, length, 1);
        piece.quaternion.setFromUnitVectors(UP, dir.divideScalar(Math.max(length, 1e-4)));
      });
    });
  });
  return (
    <group ref={group} visible={false}>
      {Array.from({ length: MOST * 2 }, (_, i) => <mesh key={i} geometry={geometry} material={material} frustumCulled={false} castShadow />)}
    </group>
  );
};
