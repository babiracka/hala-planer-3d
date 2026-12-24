import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { isCityOpen } from '../city/cityWorld';
import { useWallet } from '../economy/wallet';
import { ENV } from '../utils/envState';
import { getGroundY } from '../utils/geometry';
import { localPlayerPose } from '../utils/playerPresence';
import { CASINOS } from './places';

/** Doors of the casinos on the walls of real buildings: a carpet, a canopy with bulbs and a neon. Nothing to bump into */
const RADIUS = 450;
const CHECK_MS = 500;

function box(color: string, w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  const c = new THREE.Color(color);
  g.setAttribute('color', new THREE.BufferAttribute(
    Float32Array.from({ length: g.attributes.position.count * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]), 3));
  return g;
}

/** Local +Z looks at the street, 0 is the wall. Things reach below the ground: it may slope */
const doorGeometry = () => mergeGeometries([
  box('#2a0f1c', 3.2, 3.5, 0.16, 0, 1.45, 0.06),
  box('#c9973a', 2.1, 2.75, 0.1, 0, 1.2, 0.12),
  box('#120a0f', 0.92, 2.5, 0.1, -0.49, 1.2, 0.15),
  box('#120a0f', 0.92, 2.5, 0.1, 0.49, 1.2, 0.15),
  box('#e8c06a', 0.05, 0.7, 0.08, -0.12, 1.15, 0.22),
  box('#e8c06a', 0.05, 0.7, 0.08, 0.12, 1.15, 0.22),
  box('#8f1230', 1.7, 0.5, 2.4, 0, -0.22, 1.3),
  box('#5c1130', 3.4, 0.3, 1.5, 0, 3.1, 0.75),
]);
const bulbGeometry = () => mergeGeometries([
  ...Array.from({ length: 12 }, (_, i) => new THREE.BoxGeometry(0.11, 0.11, 0.06).translate(-1.54 + i * 0.28, 3.1, 1.52)),
  ...[-1, 1].flatMap((s) => Array.from({ length: 5 }, (_, i) => new THREE.BoxGeometry(0.06, 0.11, 0.11).translate(s * 1.72, 3.1, 0.2 + i * 0.28))),
  new THREE.BoxGeometry(2.6, 0.03, 0.9).translate(0, 2.94, 0.75),
]);

function neon(name: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#16060f';
  ctx.fillRect(0, 0, 768, 256);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const write = (text: string, y: number, size: number, color: string) => {
    ctx.font = `800 ${size}px system-ui, sans-serif`;
    ctx.shadowColor = color;
    ctx.shadowBlur = 26;
    ctx.fillStyle = color;
    ctx.fillText(text, 384, y, 720);
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.fillText(text, 384, y, 720);
  };
  write('♠ KASYNO ♥', 72, 74, '#ffb92e');
  write(name, 178, 104, '#ff3d81');
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

function build() {
  const group = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });
  const bulbs = new THREE.MeshStandardMaterial({ color: '#ffe2a0', emissive: '#ffc04d', roughness: 0.5 });
  const [door, bulb, board] = [doorGeometry(), bulbGeometry(), new THREE.PlaneGeometry(3.3, 1.1)];
  const doors = CASINOS.map((casino) => {
    const map = neon(casino.name);
    const sign = new THREE.MeshStandardMaterial({ map, emissive: '#ffffff', emissiveMap: map, roughness: 0.6 });
    const front = new THREE.Mesh(board, sign);
    front.position.set(0, 3.85, 0.9);
    const back = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.2, 0.8), new THREE.MeshStandardMaterial({ color: '#2a0f1c', roughness: 0.6 }));
    back.position.set(0, 3.85, 0.48);
    const one = new THREE.Group();
    one.add(new THREE.Mesh(door, paint), new THREE.Mesh(bulb, bulbs), back, front);
    one.position.set(casino.x, 0, casino.z);
    one.rotation.y = casino.rotY;
    one.visible = false;
    one.traverse((o) => { o.raycast = () => {}; });
    group.add(one);
    return { casino, one, sign };
  });
  const dispose = () => {
    group.traverse((o) => {
      const m = o as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
      if (!m.isMesh) return;
      m.geometry.dispose();
      m.material.map?.dispose();
      m.material.dispose();
    });
  };
  return { group, doors, bulbs, dispose };
}

export function Casinos() {
  return useWallet().on ? <Doors /> : null;
}

function Doors() {
  const world = useMemo(build, []);
  useEffect(() => {
    const update = () => {
      const { x, z } = localPlayerPose;
      for (const { casino: c, one } of world.doors) {
        // Its tile on the way: the height of the ground is not known yet
        one.visible = Math.hypot(c.x - x, c.z - z) < RADIUS && isCityOpen(c.x, c.z);
        // Level with the pavement in front, not with the floor of the building
        if (one.visible) one.position.y = getGroundY(c.x + Math.sin(c.rotY) * 1.5, c.z + Math.cos(c.rotY) * 1.5);
      }
    };
    update();
    const timer = window.setInterval(update, CHECK_MS);
    return () => window.clearInterval(timer);
  }, [world]);
  useEffect(() => world.dispose, [world]);

  useFrame(({ clock }) => {
    const night = ENV.palette.lamps;
    world.bulbs.emissiveIntensity = (0.5 + 1.8 * night) * (0.85 + 0.15 * Math.sin(clock.elapsedTime * 5));
    for (const d of world.doors) d.sign.emissiveIntensity = 0.45 + 0.9 * night;
  });
  return <primitive object={world.group} />;
}
