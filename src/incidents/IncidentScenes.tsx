import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { box, head, limb, scooter } from '../kukirin/RiderModels';
import { merged, painted } from '../traffic/trafficModels';
import { trafficClock } from '../traffic/trafficSim';
import { transitServices } from '../traffic/transitSim';
import { BODY_CENTER } from '../utils/knockdownSim';
import { cones, debris, knownCalls, people, puffs, sceneCars, scooters, stage, type SceneThing } from './incidents';
import { derailNear, railwayState } from './railway';
import type { StreetKind } from './schedule';

/** People, scooters, debris, cones and smoke of the accidents; their cars are drawn with the traffic (TrafficCars.tsx) */
const MAX = 64;
/** The meshes stand this near the player: metres 20 km from the origin are too coarse for the GPU */
const GRID = 256;
const REACH = 320;

const centred = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => merged(parts).translate(0, -BODY_CENTER, 0);
const bodyGeometry = (): THREE.BufferGeometry => centred([
  ...head(1.68, 0.03),
  ...[-1, 1].flatMap((s) => [
    painted(new THREE.SphereGeometry(0.06, 8, 6).translate(s * 0.3, 0.86, 0.06), '#e3b08f'),
    limb('#3d4a63', 0.085, [s * 0.1, 0.95, 0], [s * 0.12, 0.14, 0]),
    box('#2b2b2b', 0.11, 0.09, 0.26, s * 0.12, 0.05, 0.05),
  ]),
]);
/** White, for the colour of the jacket */
const jacketGeometry = (): THREE.BufferGeometry => centred([
  limb('#ffffff', 0.17, [0, 1.02, 0], [0, 1.3, 0.02]),
  ...[-1, 1].map((s) => limb('#ffffff', 0.06, [s * 0.21, 1.4, 0.02], [s * 0.3, 0.92, 0.05])),
]);
const capGeometry = (): THREE.BufferGeometry => centred([
  painted(new THREE.CylinderGeometry(0.19, 0.16, 0.1, 12).translate(0, 1.82, 0.01), '#f8fafc'),
  box('#0f172a', 0.22, 0.02, 0.12, 0, 1.78, 0.17),
  box('#e5e7eb', 0.38, 0.06, 0.37, 0, 1.12, 0.01),
]);
const coneGeometry = (): THREE.BufferGeometry => merged([
  box('#1c1e22', 0.36, 0.03, 0.36, 0, 0.015, 0),
  painted(new THREE.CylinderGeometry(0.03, 0.14, 0.62, 10).translate(0, 0.34, 0), '#f2581a'),
  painted(new THREE.CylinderGeometry(0.072, 0.098, 0.14, 10).translate(0, 0.38, 0), '#f5f5f5'),
]);

function build() {
  const solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
  const smoke = new THREE.MeshLambertMaterial({ color: '#8b8f94', transparent: true, opacity: 0.28, depthWrite: false });
  const make = (g: THREE.BufferGeometry, m: THREE.Material): THREE.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(g, m, MAX);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.raycast = () => undefined;
    mesh.visible = false;
    mesh.count = 0;
    return mesh;
  };
  const meshes = {
    body: make(bodyGeometry(), solid), jacket: make(jacketGeometry(), solid), cap: make(capGeometry(), solid), scooter: make(scooter(), solid),
    cone: make(coneGeometry(), solid), bit: make(painted(new THREE.BoxGeometry(1, 0.25, 0.6).translate(0, 0.12, 0), '#23262b'), solid),
    puff: make(new THREE.SphereGeometry(1, 10, 8), smoke),
  };
  const all = Object.values(meshes);
  // From the start: adding colours later would rebuild the shader in the middle of a drive
  for (let i = 0; i < MAX; i++) meshes.jacket.setColorAt(i, _c.set('#ffffff'));
  return { ...meshes, all, dispose: () => { all.forEach((m) => { m.geometry.dispose(); m.dispose(); }); solid.dispose(); smoke.dispose(); } };
}

export const IncidentScenes: React.FC = () => {
  const root = useRef<THREE.Group>(null);
  const meshes = useMemo(build, []);
  useEffect(() => () => meshes.dispose(), [meshes]);

  useFrame(({ camera }) => {
    if (!root.current) return;
    const { x, z } = camera.position;
    const [ox, oz] = [Math.round(x / GRID) * GRID, Math.round(z / GRID) * GRID];
    root.current.position.set(ox, 0, oz);
    meshes.all.forEach((m) => { m.count = 0; });
    const put = (m: THREE.InstancedMesh, t: Omit<SceneThing, 'roll' | 'size'>, pitch: number, roll: number, size: number): void => {
      if (m.count >= MAX || Math.hypot(t.x - x, t.z - z) > REACH) return;
      m.setMatrixAt(m.count++, _m.compose(_p.set(t.x - ox, t.y, t.z - oz), _q.setFromEuler(_e.set(pitch, t.yaw, roll)), _s.setScalar(size)));
    };
    for (const p of people) {
      const n = meshes.jacket.count;
      put(meshes.body, p, p.tumble, 0, 1);
      put(meshes.jacket, p, p.tumble, 0, 1);
      if (meshes.jacket.count > n) { meshes.jacket.setColorAt(n, _c.set(p.jacket)); meshes.jacket.instanceColor!.needsUpdate = true; }
      if (p.officer) put(meshes.cap, p, p.tumble, 0, 1);
    }
    for (const t of scooters) put(meshes.scooter, t, 0, t.roll, 1);
    for (const t of debris) put(meshes.bit, t, 0, 0, t.size);
    for (const t of cones) put(meshes.cone, t, 0, 0, 1);
    for (const t of puffs) put(meshes.puff, t, 0, 0, Math.max(0.001, t.size));
    meshes.all.forEach((m) => { m.visible = m.count > 0; if (m.visible) m.instanceMatrix.needsUpdate = true; });
    if (import.meta.env.DEV) (window as unknown as { __incidents?: unknown }).__incidents = {
      known: knownCalls, sceneCars, people, clock: trafficClock, railway: railwayState,
      stage: (kind: StreetKind, least?: number) => stage(kind, trafficClock(), x, z, least),
      derail: () => derailNear(x, z, trafficClock(), transitServices()),
    };
  });

  return <group ref={root} name="incidents">{meshes.all.map((m, i) => <primitive key={i} object={m} />)}</group>;
};

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _c = new THREE.Color();
