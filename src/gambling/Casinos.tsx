import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { box, neonText, WallDoors, type DoorLook } from '../city/WallDoors';
import { useWallet } from '../economy/wallet';
import { CASINOS } from './places';

/** Doors of the casinos: a carpet, a canopy with bulbs and a neon */
const LOOK: DoorLook = {
  door: () => mergeGeometries([
    box('#2a0f1c', 3.2, 3.5, 0.16, 0, 1.45, 0.06),
    box('#c9973a', 2.1, 2.75, 0.1, 0, 1.2, 0.12),
    box('#120a0f', 0.92, 2.5, 0.1, -0.49, 1.2, 0.15),
    box('#120a0f', 0.92, 2.5, 0.1, 0.49, 1.2, 0.15),
    box('#e8c06a', 0.05, 0.7, 0.08, -0.12, 1.15, 0.22),
    box('#e8c06a', 0.05, 0.7, 0.08, 0.12, 1.15, 0.22),
    box('#8f1230', 1.7, 0.5, 2.4, 0, -0.22, 1.3),
    box('#5c1130', 3.4, 0.3, 1.5, 0, 3.1, 0.75),
  ]),
  bulbs: () => mergeGeometries([
    ...Array.from({ length: 12 }, (_, i) => new THREE.BoxGeometry(0.11, 0.11, 0.06).translate(-1.54 + i * 0.28, 3.1, 1.52)),
    ...[-1, 1].flatMap((s) => Array.from({ length: 5 }, (_, i) => new THREE.BoxGeometry(0.06, 0.11, 0.11).translate(s * 1.72, 3.1, 0.2 + i * 0.28))),
    new THREE.BoxGeometry(2.6, 0.03, 0.9).translate(0, 2.94, 0.75),
  ]),
  sign: (name) => {
    const canvas = document.createElement('canvas');
    canvas.width = 768;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#16060f';
    ctx.fillRect(0, 0, 768, 256);
    neonText(ctx, '♠ KASYNO ♥', 72, 74, '#ffb92e');
    neonText(ctx, name, 178, 104, '#ff3d81');
    return canvas;
  },
  back: '#2a0f1c',
};

export function Casinos() {
  return useWallet().on ? <WallDoors places={CASINOS} look={LOOK} /> : null;
}
