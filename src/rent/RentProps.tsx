import React, { useEffect } from 'react';
import * as THREE from 'three';
import { requestShadowMapUpdate } from '../utils/renderControl';
import { useRent } from './rentStore';

/** By the X = 0 wall, between the sofa and the way in */
export const SAFE_POS = { x: 0.36, z: 5.2 };
const MOST = 40;

const body = new THREE.MeshStandardMaterial({ color: '#2f3b38', roughness: 0.55, metalness: 0.5 });
const door = new THREE.MeshStandardMaterial({ color: '#43524e', roughness: 0.45, metalness: 0.55 });
const brass = new THREE.MeshStandardMaterial({ color: '#c9a24b', roughness: 0.3, metalness: 0.85 });
const cloth = new THREE.MeshStandardMaterial({ color: '#8a7650', roughness: 0.95 });
const bag = new THREE.SphereGeometry(0.13, 10, 8).scale(1, 0.72, 0.9);

/** The safe, there since the first round, and a bag for every payment. Nobody can tell whose they are */
export const RentProps: React.FC = React.memo(() => {
  const { items } = useRent();
  const bags = Math.min(MOST, items.filter((i) => i.t === 'bag' && !i.car).length);
  const shown = items.length > 0;
  useEffect(() => requestShadowMapUpdate(3), [shown, bags]);
  if (!shown) return null;
  return (
    <group position={[SAFE_POS.x, 0, SAFE_POS.z]}>
      <mesh material={body} position={[0, 0.45, 0]} castShadow receiveShadow><boxGeometry args={[0.55, 0.9, 0.6]} /></mesh>
      <mesh material={door} position={[0.285, 0.46, 0]}><boxGeometry args={[0.03, 0.76, 0.48]} /></mesh>
      <mesh material={brass} position={[0.31, 0.54, 0.06]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.06, 0.06, 0.03, 20]} /></mesh>
      <mesh material={brass} position={[0.32, 0.36, -0.1]}><boxGeometry args={[0.03, 0.16, 0.03]} /></mesh>
      {Array.from({ length: bags }, (_, i) => (
        <mesh key={i} geometry={bag} material={cloth} castShadow
          position={[-0.12 + (i % 2) * 0.27, 0.095 + Math.floor(i / 6) * 0.15, -0.46 - (Math.floor(i / 2) % 3) * 0.25]} rotation={[0, i * 1.7, 0]} />
      ))}
    </group>
  );
});
RentProps.displayName = 'RentProps';
