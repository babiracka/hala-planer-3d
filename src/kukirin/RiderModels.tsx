import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { isInRound } from '../chameleon/round';
import { isInExam } from '../licence/exam';
import { merged, painted } from '../traffic/trafficModels';
import { isTrafficOn } from '../traffic/trafficSettings';
import { BODY_CENTER, createFlightPose, sampleFlight } from '../utils/knockdownSim';
import { clearRiders, riders, stepRiders } from './riders';

/** Riding ones and those who lie there waiting for a lift */
const MAX = 24;
/** The meshes stand this near the player: metres 20 km from the origin are too coarse for the GPU */
const GRID = 256;

type V = [number, number, number];
/** A limb from one point to another */
export function limb(color: string, r: number, a: V, b: V): THREE.BufferGeometry {
  const [from, to] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
  const way = to.clone().sub(from);
  const g = new THREE.CapsuleGeometry(r, way.length(), 3, 8);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.normalize()));
  return painted(g.translate(...from.add(to).multiplyScalar(0.5).toArray()), color);
}
export const box = (color: string, w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry =>
  painted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);

const [SKIN, JEANS, SHOES, HAIR, BLACK] = ['#e3b08f', '#3d4a63', '#e8e8e8', '#4a3424', '#1c1e22'];
/** Heights from the ground, then moved so that 0 is the middle of the body: that is what a flight turns about */
const centred = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => merged(parts).translate(0, -BODY_CENTER, 0);

export const head = (y: number, z: number): THREE.BufferGeometry[] => [
  painted(new THREE.SphereGeometry(0.135, 12, 10).translate(0, y, z), SKIN),
  painted(new THREE.SphereGeometry(0.145, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5).translate(0, y + 0.02, z - 0.015), HAIR),
  // Round glasses and a scarf: a scholar
  ...[-1, 1].map((s) => painted(new THREE.TorusGeometry(0.034, 0.008, 5, 12).translate(s * 0.05, y + 0.01, z + 0.13), BLACK)),
  painted(new THREE.TorusGeometry(0.085, 0.045, 6, 12).rotateX(Math.PI / 2).translate(0, y - 0.17, z - 0.01), '#a3423a'),
];
/** White, for the colour of the jacket */
const jacket = (hands: V[]): THREE.BufferGeometry => centred([
  limb('#ffffff', 0.17, [0, 1.02, 0], [0, 1.3, 0.02]),
  ...hands.map((h, i) => limb('#ffffff', 0.06, [i ? 0.21 : -0.21, 1.4, 0.02], h)),
]);
const RIDE_HANDS: V[] = [[-0.23, 1.18, 0.4], [0.23, 1.18, 0.4]];
const FLY_HANDS: V[] = [[-0.62, 1.78, 0.05], [0.55, 1.86, -0.05]];
const body = (hands: V[], feet: V[]): THREE.BufferGeometry => centred([
  ...head(1.68, 0.03),
  ...hands.map(([x, y, z]) => painted(new THREE.SphereGeometry(0.06, 8, 6).translate(x, y, z), SKIN)),
  ...feet.flatMap((f, i) => [limb(JEANS, 0.085, [i ? 0.1 : -0.1, 0.95, 0], f), box(SHOES, 0.11, 0.09, 0.26, f[0], f[1] - 0.05, f[2] + 0.05)]),
]);
export const scooter = (): THREE.BufferGeometry => centred([
  box(BLACK, 0.2, 0.07, 0.72, 0, 0.17, 0.02),
  box('#e2571e', 0.21, 0.02, 0.5, 0, 0.21, 0),
  limb(BLACK, 0.03, [0, 0.2, 0.4], [0, 1.16, 0.44]),
  limb('#e2571e', 0.022, [-0.27, 1.16, 0.42], [0.27, 1.16, 0.42]),
  box('#f7f3d0', 0.08, 0.07, 0.04, 0, 1.02, 0.49),
  box('#d32222', 0.1, 0.05, 0.03, 0, 0.24, -0.46),
  ...[-0.46, 0.46].map((z) => painted(new THREE.CylinderGeometry(0.12, 0.12, 0.06, 14).rotateZ(Math.PI / 2).translate(0, 0.12, z), '#33363c')),
]);

/** Seen from the saddle, so to say: no head or body to look through */
export const myScooterGeometry = (): THREE.BufferGeometry => merged([
  scooter(),
  centred(RIDE_HANDS.flatMap((h, i) => [
    limb('#2b2f36', 0.05, [i ? 0.24 : -0.24, 1.32, 0.05], h),
    painted(new THREE.SphereGeometry(0.055, 8, 6).translate(...h), SKIN),
    limb(JEANS, 0.085, [i ? 0.1 : -0.1, 0.95, -0.05], [i ? 0.06 : -0.06, 0.3, i ? 0.14 : -0.12]),
    box(SHOES, 0.11, 0.09, 0.26, i ? 0.06 : -0.06, 0.25, i ? 0.19 : -0.07),
  ])),
]);

function build() {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
  const make = (g: THREE.BufferGeometry): THREE.InstancedMesh => {
    const m = new THREE.InstancedMesh(g, material, MAX);
    m.frustumCulled = false;
    m.raycast = () => undefined;
    m.visible = false;
    m.count = 0;
    return m;
  };
  const meshes = {
    ride: make(body(RIDE_HANDS, [[-0.06, 0.3, -0.12], [0.06, 0.3, 0.14]])), rideJacket: make(jacket(RIDE_HANDS)),
    fly: make(body(FLY_HANDS, [[-0.34, 0.14, 0], [0.4, 0.16, 0.1]])), flyJacket: make(jacket(FLY_HANDS)),
    scooter: make(scooter()),
  };
  const all = Object.values(meshes);
  // From the start: adding colours later would rebuild the shader in the middle of a drive
  for (const m of all) for (let i = 0; i < MAX; i++) m.setColorAt(i, _c.set('#ffffff'));
  return { ...meshes, all, dispose: () => { all.forEach((m) => { m.geometry.dispose(); m.dispose(); }); material.dispose(); } };
}

export const Riders: React.FC<{ active: boolean; drivingCarId: string | null }> = ({ active, drivingCarId }) => {
  const root = useRef<THREE.Group>(null);
  const meshes = useMemo(build, []);
  useEffect(() => () => { clearRiders(); meshes.dispose(); }, [meshes]);

  useFrame(({ camera }, delta) => {
    if (!root.current) return;
    // On an exam and in a round of "Kameleon" the streets have to be as everybody expects them
    if (!active || !isTrafficOn() || isInRound() || isInExam()) clearRiders();
    else stepRiders(camera.position.x, camera.position.z, drivingCarId, Math.min(delta, 0.1));

    const [ox, oz] = [Math.round(camera.position.x / GRID) * GRID, Math.round(camera.position.z / GRID) * GRID];
    root.current.position.set(ox, 0, oz);
    meshes.all.forEach((m) => { m.count = 0; });
    const put = (m: THREE.InstancedMesh, color?: string): void => {
      if (m.count >= MAX) return;
      m.setMatrixAt(m.count, _m);
      if (color) { m.setColorAt(m.count, _c.set(color)); m.instanceColor!.needsUpdate = true; }
      m.count++;
    };
    const now = performance.now();
    for (const r of riders) {
      const f = r.fallen;
      if (!f) {
        const lean = Math.sin(r.phase * 0.9) * 0.05;
        _m.compose(_p.set(r.x - ox, r.y + BODY_CENTER, r.z - oz), _q.setFromEuler(_e.set(0, r.yaw, lean)), ONE);
        put(meshes.ride); put(meshes.rideJacket, r.jacket); put(meshes.scooter);
        continue;
      }
      const t = (now - f.at) / 1000;
      if (f.rider) {
        const b = f.rider;
        sampleFlight(b, Math.min(t, b.settleT), b.restX, b.restZ, 0, pose);
        // Lies there groaning
        const groan = t > b.settleT ? Math.sin(t * 5 + r.id) * 0.05 : 0;
        _m.compose(_p.set(pose.x - ox, pose.y, pose.z - oz), _q.setFromEuler(_e.set(pose.tumble, pose.yaw + groan, 0)), ONE);
        put(meshes.fly); put(meshes.flyJacket, r.jacket);
      }
      if (f.scooter) {
        const b = f.scooter;
        sampleFlight(b, Math.min(t, b.settleT), b.restX, b.restZ, 0, pose);
        // On its side
        _m.compose(_p.set(pose.x - ox, pose.y, pose.z - oz), _q.setFromEuler(_e.set(0, pose.yaw, pose.tumble)), ONE);
        put(meshes.scooter);
      }
    }
    meshes.all.forEach((m) => { m.visible = m.count > 0; if (m.visible) m.instanceMatrix.needsUpdate = true; });
    if (import.meta.env.DEV) (window as unknown as { __riders?: unknown }).__riders = riders;
  });

  return <group ref={root} name="kukirin-riders">{meshes.all.map((m, i) => <primitive key={i} object={m} />)}</group>;
};

const ONE = new THREE.Vector3(1, 1, 1);
const pose = createFlightPose();
const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _c = new THREE.Color();
