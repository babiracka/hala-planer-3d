import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getGroundY } from '../utils/geometry';
import { BODY_CENTER } from '../utils/knockdownSim';
import { photo } from '../photo/photoState';
import { myScooterGeometry } from './RiderModels';
import { getScooter } from './scooting';

/** The scooter under us, with our arms and legs. Mounted after the walking step: a frame late it would shake */
export const MyScooter: React.FC = () => {
  const mesh = useRef<THREE.Mesh>(null);
  const [geometry, material] = useMemo(() => [myScooterGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 })] as const, []);
  useEffect(() => () => { geometry.dispose(); material.dispose(); }, [geometry, material]);
  useFrame(() => {
    const m = mesh.current;
    const s = getScooter();
    if (!m) return;
    m.visible = s !== null && !photo.active;
    if (!s) return;
    m.position.set(s.x, getGroundY(s.x, s.z) + BODY_CENTER, s.z);
    // The camera looks along -Z, the models along +Z
    m.rotation.y = s.yaw + Math.PI;
  });
  return <mesh ref={mesh} geometry={geometry} material={material} visible={false} frustumCulled={false} raycast={() => undefined} />;
};
