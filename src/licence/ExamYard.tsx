import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { drivenCar } from '../qte/inspection';
import { merged, painted } from '../traffic/trafficModels';
import { getGroundY } from '../utils/geometry';
import { localPlayerPose } from '../utils/playerPresence';
import { BOX, CONES, hitsCone, LANE_HALF, LANE_LENGTH, laneAt, YARD, yardToWorld } from './yard';

const SEEN = 400;
const NEAR = 40;
/** Above the ground, which it follows */
const LIFT = 0.03;
const PX = 48;
/** A cone that was run over stands up again after this (s) */
const DOWN = 12;

function paint(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [YARD.width * PX, YARD.length * PX];
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#4b4e52';
  g.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = i % 2 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.08)';
    g.fillRect(Math.random() * canvas.width, Math.random() * canvas.height, 3, 3);
  }
  const px = ([x, z]: [number, number]): [number, number] => [(x + YARD.width / 2) * PX, (z + YARD.length / 2) * PX];
  const line = (points: Array<[number, number]>) => {
    g.beginPath();
    points.forEach((p, i) => (i ? g.lineTo(...px(p)) : g.moveTo(...px(p))));
    g.stroke();
  };
  g.strokeStyle = g.fillStyle = '#f1f1ea';
  g.lineWidth = 0.12 * PX;
  for (const side of [-LANE_HALF, LANE_HALF]) line(Array.from({ length: 61 }, (_, i) => laneAt((LANE_LENGTH * i) / 60, side)));
  for (const s of [0, BOX, LANE_LENGTH - BOX, LANE_LENGTH]) line([laneAt(s, -LANE_HALF), laneAt(s, LANE_HALF)]);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `900 ${1.1 * PX}px system-ui, sans-serif`;
  const [sx, sz] = px(laneAt(BOX / 2));
  g.save();
  g.translate(sx, sz);
  // Read by whoever drives in from the street
  g.rotate(-Math.PI / 2);
  g.fillText('START', 0, 0);
  g.restore();
  const [ex, ez] = px(laneAt(LANE_LENGTH - BOX / 2));
  g.save();
  g.translate(ex, ez);
  g.rotate(Math.PI);
  g.fillText('STOP', 0, 0);
  g.restore();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  // Rows of the canvas run along +Z
  map.flipY = false;
  return map;
}

function build() {
  const ground = new THREE.PlaneGeometry(YARD.width, YARD.length, YARD.width, YARD.length).rotateX(-Math.PI / 2);
  const pos = ground.getAttribute('position');
  const uv = ground.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / YARD.width + 0.5, pos.getZ(i) / YARD.length + 0.5);
  const map = paint();
  const asphalt = new THREE.MeshStandardMaterial({ map, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const plate = new THREE.Mesh(ground, asphalt);
  plate.receiveShadow = true;
  const cone = merged([
    painted(new THREE.BoxGeometry(0.36, 0.04, 0.36).translate(0, 0.02, 0), '#e8590c'),
    painted(new THREE.CylinderGeometry(0.1, 0.14, 0.24, 10).translate(0, 0.16, 0), '#f76707'),
    painted(new THREE.CylinderGeometry(0.065, 0.1, 0.16, 10).translate(0, 0.36, 0), '#f8f9fa'),
    painted(new THREE.CylinderGeometry(0.03, 0.065, 0.16, 10).translate(0, 0.52, 0), '#f76707'),
  ]);
  const plastic = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
  const cones = new THREE.InstancedMesh(cone, plastic, CONES.length);
  cones.castShadow = true;
  cones.frustumCulled = false;
  const group = new THREE.Group();
  for (const m of [plate, cones]) { m.raycast = () => {}; group.add(m); }
  group.visible = false;
  group.position.set(YARD.x, 0, YARD.z);
  group.rotation.y = YARD.rotY;
  return { group, ground, cones, dispose: () => { [ground, map, asphalt, cone, plastic, cones].forEach((d) => d.dispose()); } };
}

const groundAt = (lx: number, lz: number): number => {
  const p = yardToWorld(lx, lz);
  return getGroundY(p.x, p.z);
};
const dummy = new THREE.Object3D();

/** The yard with its lane and cones (yard.ts). The cones are only drawn: the exam judges by the lines */
export function ExamYard() {
  const world = useMemo(build, []);
  useEffect(() => () => world.dispose(), [world]);
  const next = useRef(0);
  const laid = useRef('');
  const down = useRef<number[]>(CONES.map(() => 0));

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const { group, ground, cones } = world;
    const away = Math.hypot(localPlayerPose.x - YARD.x, localPlayerPose.z - YARD.z);
    const place = (i: number) => {
      const [x, z] = CONES[i];
      const fallen = down.current[i] > 0;
      dummy.position.set(x, groundAt(x, z) - group.position.y + LIFT + (fallen ? 0.15 : 0), z);
      dummy.rotation.set(fallen ? Math.PI / 2 : 0, fallen ? i * 2.4 : 0, 0, 'YXZ');
      dummy.updateMatrix();
      cones.setMatrixAt(i, dummy.matrix);
      cones.instanceMatrix.needsUpdate = true;
    };
    if (t >= next.current) {
      next.current = t + 0.5;
      group.visible = away < SEEN;
      if (group.visible) {
        // The tile under it may come later
        const [w, l] = [YARD.width / 2, YARD.length / 2];
        const key = [[0, 0], [-w, -l], [w, -l], [-w, l], [w, l]].map(([x, z]) => groundAt(x, z).toFixed(2)).join();
        if (key !== laid.current) {
          laid.current = key;
          group.position.y = groundAt(0, 0);
          const pos = ground.getAttribute('position');
          for (let i = 0; i < pos.count; i++) pos.setY(i, groundAt(pos.getX(i), pos.getZ(i)) - group.position.y + LIFT);
          pos.needsUpdate = true;
          ground.computeVertexNormals();
          ground.computeBoundingSphere();
          CONES.forEach((_, i) => place(i));
        }
      }
    }
    if (away > NEAR) return;
    const car = drivenCar();
    const driving = localPlayerPose.mode === 'drive' && car;
    CONES.forEach((c, i) => {
      const was = down.current[i];
      if (driving && hitsCone(c, car)) down.current[i] = t + DOWN;
      else if (was && was < t) down.current[i] = 0;
      if (!was !== !down.current[i]) place(i);
    });
  });
  return <primitive object={world.group} />;
}
