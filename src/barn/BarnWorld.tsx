import React, { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { isCityOpen } from '../city/cityWorld';
import { CarModel } from '../components/objects/CarModel';
import { getCarDamageRig } from '../components/objects/carDamageRig';
import { merged, painted } from '../traffic/trafficModels';
import { CATALOG, type SceneObject } from '../types';
import { getCarDamage } from '../utils/carDamage';
import { getGroundY } from '../utils/geometry';
import { localPlayerPose } from '../utils/playerPresence';
import { requestShadowMapUpdate } from '../utils/renderControl';
import { computeCarRoadPose } from '../utils/suspensionPhysics';
import { DECK_Y, RAMP_FOOT_Z, rig, trailerPoint, wrapAngle, type TrailerPatch } from '../utils/trailer';
import { lookOf } from './look';
import { BARN, barnPoint, PLACES, wreckSpot, type BarnPlace } from './places';
import { getOut, subscribeOut, takeOffHood, type Out } from './out';
import { getWinch, stopWinch, winchShare } from './winch';
import { WreckParts } from './WreckParts';

const RADIUS = 500;
const CHECK_MS = 500;
/** The walls go this deep: the ground slopes a little */
const DEEP = 0.7;
/** Old boards, tarred ones, and bricks below them. Then the roof: tin gone rusty, tiles, asbestos */
const STYLES = [
  { wood: ['#9a8f80', '#8f8475', '#a3988a', '#867b6d'], foot: '#7d7a73', roof: ['#7c4a2f', '#8a5637'] },
  { wood: ['#7a4a30', '#6e4229', '#865437', '#623a25'], foot: '#96543c', roof: ['#9a4a33', '#86402c'] },
  { wood: ['#5e5245', '#665a4c', '#564b3f', '#6f6252'], foot: '#8a867d', roof: ['#8d918f', '#7f8381'] },
] as const;

function barnGeometry({ style }: BarnPlace): THREE.BufferGeometry {
  const { w, l, wall, ridge, gate } = BARN;
  const { wood, foot, roof } = STYLES[style];
  const parts: THREE.BufferGeometry[] = [];
  const r = (i: number) => Math.abs(Math.sin((i + style * 50) * 12.9898) * 43758.5453) % 1;
  let n = 0;
  const box = (color: string, bw: number, bh: number, bd: number, x: number, y: number, z: number, turn = 0) =>
    parts.push(painted(new THREE.BoxGeometry(bw, bh, bd).rotateY(turn).translate(x, y, z), color));
  const roofAt = (x: number) => ridge - (Math.abs(x) / (w / 2)) * (ridge - wall);
  /** One upright board, now and then a short one */
  const board = (x: number, z: number, bottom: number, top: number, along: boolean) => {
    const k = n++;
    if (r(k) < 0.03 && bottom < 1) return;
    const up = bottom < 1 ? bottom + r(k + 7) * 0.14 : bottom;
    box(wood[Math.floor(r(k + 3) * wood.length)], along ? 0.06 : 0.27, top - up, along ? 0.27 : 0.06, x + (along ? r(k + 9) * 0.03 : 0), (top + up) / 2, z + (along ? 0 : r(k + 9) * 0.03));
  };
  const [hw, hl] = [w / 2, l / 2];
  for (const s of [-1, 1]) {
    box(foot, 0.24, 0.35 + DEEP, l, s * (hw - 0.12), (0.35 - DEEP) / 2, 0);
    for (let z = -hl + 0.15; z < hl; z += 0.29) board(s * (hw - 0.08), z, 0.35, wall + 0.05, true);
    // Frame inside
    for (const z of [-hl + 0.2, -1.6, 1.6, hl - 0.2]) box(wood[2], 0.16, wall, 0.16, s * (hw - 0.24), wall / 2, z);
    // Roof, with the eaves
    const slope = Math.atan2(ridge - wall, hw);
    const run = Math.hypot(ridge - wall, hw) + 0.45;
    for (let i = 0; i < 12; i++) {
      const g = new THREE.BoxGeometry(run, 0.06, (l + 0.9) / 12 - 0.01).translate(-run / 2 + 0.02, 0, 0).rotateZ(slope);
      if (s > 0) g.rotateY(Math.PI);
      parts.push(painted(g.translate(0, ridge + 0.06, -(l + 0.9) / 2 + (i + 0.5) * ((l + 0.9) / 12)), roof[r(i * 3 + s) < 0.6 ? 0 : 1]));
    }
    // Gate, wide open
    const leaf = gate / 2;
    for (let i = 0; i < 8; i++) {
      const g = new THREE.BoxGeometry(leaf / 8 - 0.015, 2.75, 0.06).translate((-s * (i + 0.5) * leaf) / 8, 1.55, 0).rotateY(-s * 2.0);
      parts.push(painted(g.translate(s * leaf, 0, hl + 0.05), wood[Math.floor(r(i + 80 + s) * wood.length)]));
    }
    // Straw
    for (let i = 0; i < 2; i++) parts.push(painted(new THREE.CylinderGeometry(0.62, 0.62, 1.15, 14).rotateX(Math.PI / 2).translate(s * (hw - 1), 0.6, -hl + 0.9 + i * 1.2 * (s > 0 ? 1 : 0)), i ? '#a58a45' : '#b89a4e'));
  }
  box(wood[1], 0.18, 0.2, l + 0.6, 0, ridge - 0.08, 0);
  box(foot, w, 0.35 + DEEP, 0.24, 0, (0.35 - DEEP) / 2, -hl + 0.12);
  for (let x = -hw + 0.15; x < hw; x += 0.29) {
    board(x, -hl + 0.08, 0.35, roofAt(x) - 0.05, false);
    board(x, hl - 0.08, Math.abs(x) < gate / 2 ? 3 : -DEEP / 2, roofAt(x) - 0.05, false);
  }
  box(wood[0], gate + 0.4, 0.22, 0.2, 0, 3.02, hl - 0.05);
  // What nobody ever threw away
  for (let i = 0; i < 3; i++) parts.push(painted(new THREE.TorusGeometry(0.24, 0.1, 6, 14).rotateX(Math.PI / 2).translate(-hw + 0.75, 0.12 + i * 0.2, hl - 1.1), '#1c1d1f'));
  box('#4f6b8a', 0.6, 0.85, 0.6, hw - 0.75, 0.42, hl - 1.2, 0.3);
  return merged(parts);
}

/** Trodden earth in the barn and two ruts to the road, laid over the ground */
function groundGeometry(p: BarnPlace, y0: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const strip = (x0: number, x1: number, z0: number, z1: number, color: string) => {
    const g = new THREE.PlaneGeometry(1, 1, 3, Math.ceil((z1 - z0) / 1.2)).rotateX(-Math.PI / 2);
    const at = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < at.count; i++) {
      const [x, z] = [x0 + (at.getX(i) + 0.5) * (x1 - x0), z0 + (at.getZ(i) + 0.5) * (z1 - z0)];
      const w = barnPoint(p, x, z);
      at.setXYZ(i, x, getGroundY(w.x, w.z) - y0 + 0.03, z);
    }
    g.computeVertexNormals();
    parts.push(painted(g, color));
  };
  strip(-BARN.w / 2 + 0.2, BARN.w / 2 - 0.2, -BARN.l / 2 + 0.2, BARN.l / 2 + 0.6, '#6d5b43');
  for (const s of [-1, 1]) strip(s * 0.8 - 0.32, s * 0.8 + 0.32, BARN.l / 2 + 0.6, 24, '#77664b');
  return merged(parts);
}

function buildBarn(p: BarnPlace) {
  const y = getGroundY(p.x, p.z);
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  const barn = new THREE.Mesh(barnGeometry(p), material);
  barn.castShadow = barn.receiveShadow = true;
  const ground = new THREE.Mesh(groundGeometry(p, y), material);
  ground.receiveShadow = true;
  const group = new THREE.Group();
  for (const m of [barn, ground]) m.raycast = () => {};
  group.add(barn, ground);
  group.position.set(p.x, y, p.z);
  group.rotation.y = p.rotY;
  return { place: p, group, dispose: () => { barn.geometry.dispose(); ground.geometry.dispose(); material.dispose(); } };
}

/** A wreck nobody has found yet */
const Hidden: React.FC<{ out: Out }> = ({ out }) => {
  const { kind, color } = PLACES[out.place];
  const ref = useRef<THREE.Group>(null);
  const spot = wreckSpot(PLACES[out.place]);
  const spec = CATALOG[kind];
  const pose = computeCarRoadPose(spot.x, spot.z, spot.rotY, spec.length, spec.width, { y: 0, pitch: 0, roll: 0 });
  useFrame(() => {
    // It is not in the layout, so CarDamageLayer does not know it
    if (!ref.current) return;
    takeOffHood(out.id, kind, out.step);
    const state = getCarDamage(out.id, kind);
    const damage = getCarDamageRig(ref.current, performance.now());
    if (damage && damage.syncedVersion !== state.version) damage.sync(state, performance.now() / 1000);
  });
  return (
    <group ref={ref} position={[spot.x, pose.y, spot.z]} rotation={[pose.pitch, spot.rotY, pose.roll, 'YXZ']}>
      <CarModel kind={kind} color={color} paintFinish={lookOf(out.step)} showOpenDoors={false} selected={false} />
      <WreckParts kind={kind} find={{ place: out.place, step: out.step, day: 0 }} />
    </group>
  );
};

const ease = (k: number): number => k * k * (3 - 2 * k);

interface Props {
  objects: SceneObject[];
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
  onTrailer: (patch: TrailerPatch) => void;
}

/** The barn around the player, the wreck in it, and the winch that pulls one onto the trailer */
export const BarnWorld: React.FC<Props> = ({ objects, carGroupRefs, onTrailer }) => {
  const root = useMemo(() => new THREE.Group(), []);
  const out = useSyncExternalStore(subscribeOut, getOut);
  const cable = useMemo(() => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1, 6).rotateX(Math.PI / 2).translate(0, 0, 0.5), new THREE.MeshStandardMaterial({ color: '#2a2d31', roughness: 0.6 }));
    mesh.visible = false;
    mesh.raycast = () => {};
    return mesh;
  }, []);

  useEffect(() => {
    let barn: ReturnType<typeof buildBarn> | null = null;
    const drop = () => {
      if (!barn) return;
      root.remove(barn.group);
      barn.dispose();
      barn = null;
    };
    const update = () => {
      const { x, z, valid } = localPlayerPose;
      const near = valid ? PLACES.find((p) => Math.hypot(p.x - x, p.z - z) < RADIUS && isCityOpen(p.x, p.z)) ?? null : null;
      if ((barn?.place ?? null) === near) return;
      drop();
      if (!near) return;
      barn = buildBarn(near);
      root.add(barn.group);
      requestShadowMapUpdate(2);
    };
    update();
    const timer = window.setInterval(update, CHECK_MS);
    return () => { window.clearInterval(timer); drop(); };
  }, [root]);
  useEffect(() => () => { cable.geometry.dispose(); (cable.material as THREE.Material).dispose(); }, [cable]);

  useFrame(() => {
    const w = getWinch();
    cable.visible = false;
    if (!w) return;
    const obj = objects.find((o) => o.id === w.carId);
    const car = carGroupRefs.current[w.carId];
    if (!obj || !car || !rig.exists || rig.load || Math.hypot(rig.vx, rig.vz) > 0.5) {
      stopWinch();
      // Broken off: back to where it stood
      if (obj && car && w.from && rig.load !== w.carId) {
        car.position.set(obj.x, computeCarRoadPose(obj.x, obj.z, obj.rotationY, CATALOG[obj.kind].length, CATALOG[obj.kind].width, { y: 0, pitch: 0, roll: 0 }).y, obj.z);
        car.rotation.set(0, obj.rotationY, 0, 'YXZ');
      }
      return;
    }
    const from = (w.from ??= { x: obj.x, z: obj.z, rotY: obj.rotationY });
    const flip = Math.cos(from.rotY - rig.yaw) < 0;
    const share = winchShare(w);
    if (share >= 1) {
      stopWinch();
      if (w.mine) onTrailer({ load: w.carId, flip });
      return;
    }
    // Straight to the foot of the ramps, then up along the trailer
    const foot = trailerPoint(0, RAMP_FOOT_Z - 1.6);
    const [there, up] = [Math.hypot(foot.x - from.x, foot.z - from.z), 1.6 - RAMP_FOOT_Z];
    const gone = ease(share) * (there + up);
    const k = there < 0.1 ? 1 : Math.min(1, gone / there);
    const along = RAMP_FOOT_Z - 1.6 + Math.max(0, gone - there);
    const at = gone < there ? { x: from.x + (foot.x - from.x) * k, z: from.z + (foot.z - from.z) * k } : trailerPoint(0, along);
    const spec = CATALOG[obj.kind];
    const climb = Math.max(0, Math.min(1, (along - (RAMP_FOOT_Z - 1.2)) / 3.4));
    const pose = computeCarRoadPose(at.x, at.z, from.rotY, spec.length, spec.width, { y: 0, pitch: 0, roll: 0 });
    const yaw = from.rotY + wrapAngle(rig.yaw + (flip ? Math.PI : 0) - from.rotY) * ease(k);
    car.position.set(at.x, pose.y + climb * DECK_Y, at.z);
    car.rotation.set((flip ? 1 : -1) * Math.sin(climb * Math.PI) * 0.17, yaw, 0, 'YXZ');
    requestShadowMapUpdate(1);

    const drum = trailerPoint(0, 2.4);
    const reach = Math.max(0, spec.length / 2 - 0.2);
    const [dx, dz] = [drum.x - at.x, drum.z - at.z];
    const far = Math.hypot(dx, dz) || 1;
    cable.position.set(at.x + (dx / far) * reach, car.position.y + 0.42, at.z + (dz / far) * reach);
    const end = new THREE.Vector3(drum.x, rig.y + 1.15, drum.z);
    cable.scale.z = cable.position.distanceTo(end);
    cable.rotation.set(-Math.asin((end.y - cable.position.y) / (cable.scale.z || 1)), Math.atan2(dx, dz), 0, 'YXZ');
    cable.visible = true;
  });

  return (
    <>
      <primitive object={root} />
      <primitive object={cable} />
      {out.map((o) => <Hidden key={o.id} out={o} />)}
    </>
  );
};
