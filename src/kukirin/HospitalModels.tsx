import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { isCityOpen } from '../city/cityWorld';
import { merged, painted } from '../traffic/trafficModels';
import { ENV } from '../utils/envState';
import { getGroundY } from '../utils/geometry';
import { localPlayerPose } from '../utils/playerPresence';
import { nearestHospital, SOLIDS } from './hospitals';

/** The emergency ward around the player. They are far apart, so one is enough */
const RADIUS = 450;
const CHECK_MS = 500;
/** Goes this deep: the ground may slope */
const DEEP = 0.6;

function houseGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const box = (color: string, w: number, h: number, d: number, x: number, y: number, z: number) =>
    parts.push(painted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color));
  const [hx, hz, hw, hl] = SOLIDS.house;
  const front = hz + hl / 2;
  box('#e9ecee', hw, 3 + DEEP, hl, hx, (3 - DEEP) / 2, hz);
  box('#c62828', hw + 0.04, 0.35, hl + 0.04, hx, 2.65, hz);
  box('#4d5359', hw + 0.3, 0.14, hl + 0.3, hx, 3.06, hz);
  // Sliding door between two windows, under a canopy
  box('#22333d', 1.8, 2.2, 0.05, hx, 1.1, front + 0.01);
  box('#e9ecee', 0.05, 2.2, 0.07, hx, 1.1, front + 0.01);
  for (const s of [-1, 1]) box('#2e4754', 1.5, 1.1, 0.05, hx + s * 2.4, 1.5, front + 0.01);
  box('#c62828', 3, 0.14, 1.7, hx, 2.4, front + 0.85);
  // A stretcher waiting at the door
  box('#f4f6f7', 0.6, 0.12, 1.7, hx - 1.9, 0.75, front + 1.1);
  box('#c5d7e4', 0.5, 0.1, 0.35, hx - 1.9, 0.86, front + 0.5);
  for (const a of [-1, 1]) for (const b of [-1, 1]) box('#7d858c', 0.04, 0.75, 0.04, hx - 1.9 + a * 0.24, 0.37, front + 1.1 + b * 0.7);
  const [sx, sz, sw] = SOLIDS.sign;
  for (const s of [-1, 1]) box('#495057', 0.1, 3.4 + DEEP, 0.1, sx + s * (sw / 2 - 0.1), (3.4 - DEEP) / 2, sz);
  return merged(parts);
}

function drawSign(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [512, 384];
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#c62828';
  g.fillRect(0, 0, 512, 384);
  g.fillStyle = '#ffffff';
  g.fillRect(56, 104, 40, 120);
  g.fillRect(16, 144, 120, 40);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '900 170px system-ui, sans-serif';
  g.fillText('SOR', 320, 172, 340);
  g.font = '700 42px system-ui, sans-serif';
  g.fillText('PRZYJĘCIA KUKIRINIARZY', 256, 316, 470);
  return canvas;
}

function build() {
  const group = new THREE.Group();
  const house = new THREE.Mesh(houseGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }));
  house.castShadow = house.receiveShadow = true;
  const map = new THREE.CanvasTexture(drawSign());
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const face = new THREE.MeshStandardMaterial({ map, emissive: '#ffffff', emissiveMap: map, roughness: 0.6 });
  const [sx, sz, sw] = SOLIDS.sign;
  const signs = [0, Math.PI].map((turn) => new THREE.Mesh(new THREE.PlaneGeometry(sw, 1.45).translate(0, 0, 0.07).rotateY(turn).translate(sx, 2.7, sz), face));
  group.add(house, ...signs);
  group.children.forEach((c) => { c.raycast = () => {}; });
  group.visible = false;
  return { group, face, dispose: () => { [house.geometry, house.material, ...signs.map((s) => s.geometry), map, face].forEach((d) => d.dispose()); } };
}

export function Hospitals() {
  const world = useMemo(build, []);
  useEffect(() => {
    const update = () => {
      const { x, z, valid } = localPlayerPose;
      const h = nearestHospital(x, z);
      world.group.visible = valid && Math.hypot(h.x - x, h.z - z) < RADIUS && isCityOpen(h.x, h.z);
      if (!world.group.visible) return;
      world.group.position.set(h.x, getGroundY(h.x, h.z), h.z);
      world.group.rotation.y = h.rotY;
    };
    update();
    const timer = window.setInterval(update, CHECK_MS);
    return () => { window.clearInterval(timer); world.dispose(); };
  }, [world]);
  useFrame(() => { world.face.emissiveIntensity = 0.12 + 0.6 * ENV.palette.lamps; });
  return <primitive object={world.group} />;
}
