import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { isCityOpen } from '../city/cityWorld';
import { OLYMPIC } from '../city/landmarks/plans';
import { box, neonText, WallDoors, type DoorLook } from '../city/WallDoors';
import { useWallet } from '../economy/wallet';
import { getGroundY } from '../utils/geometry';
import { heatClock, heatOf, HELMETS, ridden, START } from './heat';
import { createSpeedwaySound } from './sound';
import { onTrack, type Spot } from './track';

/** Riders further away than this are not drawn */
const SEEN = 420;

/** The bookmaker's hut. Its solid walls are in city/landmarks/sites.ts */
const HUT: DoorLook = {
  door: () => mergeGeometries([
    box('#8f1230', 3.8, 3.6, 2.2, 0, 1.45, -1.05),
    box('#f1e6c8', 3, 1.3, 0.06, 0, 1.75, 0.07),
    box('#15181d', 2.7, 1.05, 0.06, 0, 1.75, 0.1),
    box('#c9973a', 3.2, 0.1, 0.5, 0, 1.08, 0.25),
    box('#e7c22e', 4.2, 0.14, 3, 0, 3.27, -0.9),
  ]),
  bulbs: () => mergeGeometries(Array.from({ length: 13 }, (_, i) => new THREE.BoxGeometry(0.11, 0.11, 0.06).translate(-1.92 + i * 0.32, 3.27, 0.62))),
  sign: (name) => {
    const canvas = document.createElement('canvas');
    canvas.width = 768;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#16060f';
    ctx.fillRect(0, 0, 768, 256);
    neonText(ctx, 'ZAKŁADY', 74, 84, '#ffb92e');
    neonText(ctx, name, 178, 96, '#ff4a3d');
    return canvas;
  },
  back: '#2a0f1c',
};
const HUTS = [{ name: 'ŻUŻEL', ...OLYMPIC.betting }];

type V = [number, number, number];
/** A round bar between two points, painted */
function bar(color: string, r: number, a: V, b: V): THREE.BufferGeometry {
  const [from, way] = [new THREE.Vector3(...a), new THREE.Vector3(...b).sub(new THREE.Vector3(...a))];
  const g = new THREE.CapsuleGeometry(r, way.length(), 2, 7);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.clone().normalize()));
  return painted(g.translate(...from.addScaledVector(way, 0.5).toArray()), color);
}
function painted(g: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const c = new THREE.Color(color);
  g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: g.attributes.position.count * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]), 3));
  return g;
}
const wheel = (z: number): THREE.BufferGeometry => painted(new THREE.TorusGeometry(0.3, 0.045, 6, 20).rotateY(Math.PI / 2).translate(0, 0.34, z), '#1c1d20');

/** Forward is +Z, the ground is 0. The left foot, on the inside, is out on the ground side */
const bike = (): THREE.BufferGeometry => mergeGeometries([
  wheel(0.66), wheel(-0.62),
  ...[-0.09, 0.09].map((x) => bar('#c9ced2', 0.022, [x, 0.34, 0.66], [x, 1, 0.42])),
  bar('#c9ced2', 0.03, [0, 0.95, 0.4], [0, 0.34, -0.1]),
  bar('#c9ced2', 0.03, [0, 0.34, 0.1], [0, 0.34, -0.62]),
  bar('#c9ced2', 0.018, [-0.4, 1.04, 0.28], [0.4, 1.04, 0.28]),
  box('#5b6066', 0.24, 0.36, 0.3, 0, 0.5, 0.05),
  bar('#8d9399', 0.045, [-0.16, 0.45, 0.15], [-0.18, 0.42, -0.7]),
  box('#e7c22e', 0.2, 0.05, 0.62, 0, 0.72, -0.6),
]);
const legs = (): THREE.BufferGeometry => mergeGeometries([
  bar('#23262c', 0.085, [0.1, 0.92, -0.3], [0.32, 0.62, 0.1]), bar('#23262c', 0.075, [0.32, 0.62, 0.1], [0.42, 0.2, 0.32]),
  bar('#23262c', 0.085, [-0.1, 0.92, -0.3], [-0.24, 0.72, 0.1]), bar('#23262c', 0.075, [-0.24, 0.72, 0.1], [-0.2, 0.32, -0.12]),
  box('#101114', 0.12, 0.1, 0.28, 0.42, 0.13, 0.38), box('#101114', 0.12, 0.1, 0.28, -0.2, 0.26, -0.06),
]);
/** White, for the colour of the gate */
const suit = (): THREE.BufferGeometry => mergeGeometries([
  bar('#ffffff', 0.17, [0, 0.98, -0.28], [0, 1.32, 0]),
  bar('#ffffff', 0.065, [0.2, 1.36, 0], [0.38, 1.1, 0.24]), bar('#ffffff', 0.065, [-0.2, 1.36, 0], [-0.38, 1.1, 0.24]),
  painted(new THREE.SphereGeometry(0.16, 14, 10).translate(0, 1.6, 0.1), '#ffffff'),
]);
const visor = (): THREE.BufferGeometry => box('#111317', 0.22, 0.09, 0.08, 0, 1.6, 0.23);

function build() {
  const root = new THREE.Group();
  root.name = 'speedway';
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
  const [machine, colored] = [mergeGeometries([bike(), legs(), visor()]), suit()];
  const suits = HELMETS.map((h) => new THREE.MeshStandardMaterial({ color: h.color, roughness: 0.5 }));
  const riders = HELMETS.map((_, g) => {
    const one = new THREE.Group();
    one.rotation.order = 'YXZ';
    one.add(new THREE.Mesh(machine, material), new THREE.Mesh(colored, suits[g]));
    root.add(one);
    return one;
  });
  // Start line across the track and the tapes above it
  const line = new THREE.Mesh(box('#f1f1ee', 6.6, 0.03, 0.3, 0, 0.05, 0), material);
  const posts = new THREE.Mesh(mergeGeometries([-3.4, 3.4].map((x) => box('#d8dadb', 0.12, 2.6, 0.12, x, 1.3, 0))), material);
  const tapes = new THREE.Mesh(mergeGeometries([0.75, 1.1].map((y) => box('#ffffff', 6.7, 0.05, 0.03, 0, y, 0))), material);
  const start = new THREE.Group();
  start.add(line, posts, tapes);
  root.add(start);
  root.traverse((o) => { o.raycast = () => {}; });
  const dispose = () => {
    root.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose(); });
    [material, ...suits].forEach((m) => m.dispose());
  };
  return { root, riders, start, tapes, dispose };
}

const spot: Spot = { x: 0, z: 0, yaw: 0, bend: 0 };

function Race() {
  const world = useMemo(build, []);
  const sound = useMemo(createSpeedwaySound, []);
  useEffect(() => () => { world.dispose(); sound.dispose(); }, [world, sound]);

  useFrame(({ camera }) => {
    const { root, riders, start, tapes } = world;
    root.visible = Math.hypot(camera.position.x - OLYMPIC.x, camera.position.z - OLYMPIC.z) < SEEN && isCityOpen(OLYMPIC.x, OLYMPIC.z);
    if (!root.visible) return;
    const { no, t } = heatClock();
    const h = heatOf(no);
    onTrack(1.1, 1.5, spot);
    start.position.set(spot.x, getGroundY(spot.x, spot.z), spot.z);
    start.rotation.y = spot.yaw;
    tapes.position.y = t < START ? 0 : Math.min(1.4, (t - START) * 7);
    riders.forEach((one, g) => {
      const metres = ridden(h, g, t);
      const speed = (ridden(h, g, t + 0.1) - metres) * 10;
      const pace = Math.min(1, speed / 24);
      onTrack(metres, g + 0.2 * pace * Math.sin(t * 0.7 + g * 2), spot);
      one.position.set(spot.x, getGroundY(spot.x, spot.z), spot.z);
      // Sideways through the bend: the nose points inside, the bike leans over
      one.rotation.set(0, spot.yaw + 0.42 * spot.bend * pace, -0.55 * spot.bend * pace);
      sound.set(g, one.position.distanceTo(camera.position), pace, t > START - 8);
    });
  });
  return <primitive object={world.root} />;
}

/** Heats and the hut are there only while there is money to bet */
export function Speedway() {
  return useWallet().on ? <><WallDoors places={HUTS} look={HUT} /><Race /></> : null;
}
