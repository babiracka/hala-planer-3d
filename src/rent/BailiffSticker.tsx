import React from 'react';
import * as THREE from 'three';
import { CATALOG, type ObjectKind } from '../types';

let material: THREE.MeshStandardMaterial | null = null;
function sticker(): THREE.MeshStandardMaterial {
  if (material) return material;
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 320;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffd400';
  ctx.fillRect(0, 0, 1024, 320);
  ctx.strokeStyle = '#b3120b';
  ctx.lineWidth = 22;
  ctx.strokeRect(20, 20, 984, 280);
  ctx.fillStyle = '#b3120b';
  ctx.textAlign = 'center';
  ctx.font = '900 118px Arial, sans-serif';
  ctx.fillText('ZAJĘTE', 512, 146);
  ctx.font = '900 84px Arial, sans-serif';
  ctx.fillText('PRZEZ KOMORNIKA', 512, 252);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  material = new THREE.MeshStandardMaterial({ map, roughness: 0.6 });
  return material;
}
const plane = new THREE.PlaneGeometry(1, 0.3125);

/** On both doors and the bonnet. Bodies differ, so it stands off a little instead of following the sheet metal */
export const BailiffSticker: React.FC<{ kind: ObjectKind }> = React.memo(({ kind }) => {
  const { width, length, height } = CATALOG[kind];
  const size = Math.min(1.3, length * 0.32);
  const y = height * 0.42;
  return (
    <group>
      <mesh geometry={plane} material={sticker()} position={[width / 2 + 0.015, y, 0]} rotation={[0, Math.PI / 2, 0]} scale={size} />
      <mesh geometry={plane} material={sticker()} position={[-width / 2 - 0.015, y, 0]} rotation={[0, -Math.PI / 2, 0]} scale={size} />
      <mesh geometry={plane} material={sticker()} position={[0, height * 0.66, length * 0.33]} rotation={[-Math.PI / 2 + 0.12, 0, 0]} scale={size * 0.75} />
    </group>
  );
});
BailiffSticker.displayName = 'BailiffSticker';
