import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { isCityOpen } from '../city/cityWorld';
import { merged, painted } from '../traffic/trafficModels';
import { ENV } from '../utils/envState';
import { getGroundY } from '../utils/geometry';
import { localPlayerPose } from '../utils/playerPresence';
import { nearestScrapyard, SOLIDS, type Scrapyard } from './scrapyards';

/** The scrapyard around the player. They are far apart, so one is enough */
const RADIUS = 450;
const CHECK_MS = 500;
/** Goes this deep: the ground may slope */
const DEEP = 0.6;

const RUST = ['#8a4b2a', '#6d6f73', '#a35a2e', '#4f5358', '#b0703c', '#7d8288', '#2f5d8a', '#8f2f2a'];

function yardGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const box = (color: string, w: number, h: number, d: number, x: number, y: number, z: number, turn = 0, tilt = 0) =>
    parts.push(painted(new THREE.BoxGeometry(w, h, d).rotateX(tilt).rotateY(turn).translate(x, y, z), color));
  const r = (i: number) => Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
  /** Bits of cars, pipes and sheet metal */
  const junk = (n: number, x: number, z: number, w: number, d: number, y: number, h: number, seed: number) => {
    for (let i = 0; i < n; i++) {
      const k = seed + i * 7;
      const up = (i / n) * h;
      const spread = 1 - (up / (h + 0.4)) * 0.7;
      box(RUST[Math.floor(r(k) * RUST.length)], 0.3 + r(k + 1) * 0.8, 0.08 + r(k + 2) * 0.3, 0.3 + r(k + 3) * 0.9,
        x + (r(k + 4) - 0.5) * w * spread, y + up, z + (r(k + 5) - 0.5) * d * spread, r(k + 6) * 3, (r(k + 7) - 0.5) * 1.2);
    }
  };
  // Open container
  const [cx, cz, cw, cl] = SOLIDS.container;
  box('#2f6b3f', cw, 0.2 + DEEP, cl, cx, (0.2 - DEEP) / 2, cz);
  for (const s of [-1, 1]) {
    box('#2f6b3f', 0.1, 1.5, cl, cx + s * (cw / 2 - 0.05), 0.85, cz);
    box('#2a5f38', cw, 1.5, 0.1, cx, 0.85, cz + s * (cl / 2 - 0.05));
    for (let i = -2; i <= 2; i++) box('#26563a', 0.08, 1.4, 0.12, cx + s * (cw / 2 + 0.02), 0.85, cz + i * 1.05);
  }
  junk(34, cx, cz, cw - 0.7, cl - 0.8, 1, 0.9, 11);
  const [hx, hz, hw, hl] = SOLIDS.heap;
  junk(40, hx, hz, hw - 0.4, hl - 0.4, 0.1, 1.2, 401);
  // Hut with a window over the counter
  const [bx, bz, bw, bl] = SOLIDS.hut;
  box('#c9b458', bw, 2.5 + DEEP, bl, bx, (2.5 - DEEP) / 2, bz);
  box('#3d4248', bw + 0.4, 0.12, bl + 0.5, bx, 2.56, bz + 0.05);
  box('#1b2730', 1.3, 0.8, 0.04, bx - 0.3, 1.55, bz + bl / 2 + 0.01);
  box('#8d9299', 1.5, 0.06, 0.35, bx - 0.3, 1.1, bz + bl / 2 + 0.16);
  // Scales in front of it
  box('#7d8288', 1.6, 0.1, 1.2, bx - 0.4, 0.04, bz + bl / 2 + 1.1);
  box('#f2b705', 1.6, 0.11, 0.1, bx - 0.4, 0.04, bz + bl / 2 + 1.68);
  const [sx, sz, sw] = SOLIDS.sign;
  for (const s of [-1, 1]) box('#495057', 0.1, 3.4 + DEEP, 0.1, sx + s * (sw / 2 - 0.1), (3.4 - DEEP) / 2, sz);
  return merged(parts);
}

function drawSign(canvas: HTMLCanvasElement, yard: Scrapyard): void {
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#f2b705';
  g.fillRect(0, 0, 512, 384);
  g.fillStyle = '#16191d';
  g.fillRect(14, 14, 484, 356);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#f2b705';
  g.font = '900 84px system-ui, sans-serif';
  g.fillText('SKUP', 256, 72, 460);
  g.fillText('ZŁOMU', 256, 156, 460);
  g.fillStyle = '#ffffff';
  g.font = '700 48px system-ui, sans-serif';
  g.fillText(yard.name.replace('Skup złomu ', ''), 256, 240, 460);
  g.font = '700 40px system-ui, sans-serif';
  g.fillText('KATALIZATORY', 256, 312, 460);
}

function build() {
  const group = new THREE.Group();
  const yard = new THREE.Mesh(yardGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));
  yard.castShadow = yard.receiveShadow = true;
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [512, 384];
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const face = new THREE.MeshStandardMaterial({ map, emissive: '#ffffff', emissiveMap: map, roughness: 0.6 });
  const [sx, sz, sw] = SOLIDS.sign;
  const [front, back] = [0, Math.PI].map((turn) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(sw, 1.45).translate(0, 0, 0.07).rotateY(turn).translate(sx, 2.7, sz), face);
    mesh.raycast = () => {};
    return mesh;
  });
  yard.raycast = () => {};
  group.add(yard, front, back);
  group.visible = false;
  return { group, canvas, map, face, dispose: () => { [yard.geometry, yard.material, front.geometry, back.geometry, map, face].forEach((d) => d.dispose()); } };
}

export function Scrapyards() {
  const world = useMemo(build, []);
  const shown = useRef<Scrapyard | null>(null);
  useEffect(() => {
    const update = () => {
      const { x, z, valid } = localPlayerPose;
      const s = nearestScrapyard(x, z);
      world.group.visible = valid && Math.hypot(s.x - x, s.z - z) < RADIUS && isCityOpen(s.x, s.z);
      if (!world.group.visible) return;
      world.group.position.set(s.x, getGroundY(s.x, s.z), s.z);
      world.group.rotation.y = s.rotY;
      if (shown.current === s) return;
      shown.current = s;
      drawSign(world.canvas, s);
      world.map.needsUpdate = true;
    };
    update();
    const timer = window.setInterval(update, CHECK_MS);
    return () => window.clearInterval(timer);
  }, [world]);
  useEffect(() => world.dispose, [world]);
  useFrame(() => { world.face.emissiveIntensity = 0.12 + 0.6 * ENV.palette.lamps; });
  return <primitive object={world.group} />;
}
