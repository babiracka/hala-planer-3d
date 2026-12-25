import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getCarDamageRig, type CarDamageRig } from '../components/objects/carDamageRig';
import { EnginePartModel } from '../engineBay/EngineBay';
import { CATALOG, type SceneObject } from '../types';
import { isOnSite } from '../city/bounds';
import { getCarDamage, PartStatus } from '../utils/carDamage';
import { getGroundY } from '../utils/geometry';
import { isPositionInsideHalina } from '../utils/halina';
import { localPlayerPose, remotePlayerPosesRef } from '../utils/playerPresence';
import { requestShadowMapUpdate } from '../utils/renderControl';
import { getWheelRig } from '../utils/wheelRig';
import { anchorOf, PANELS, seatHole } from './anchors';
import { holderOf } from './net';
import { BODY_PARTS, isEnginePart, partAt, type CarPart } from './partList';
import { canBeTakenApart, isOff, whyNotTake, workParts } from './state';
import { getBench, samePart, setBench, type PartRef } from './store';

const AIM_MS = 100;
/** To the side of the car, and to a part (m) */
const NEAR_CAR = 1.7;
const REACH = 2.9;
const REACH_FLOOR = 2.6;
/** How far off the middle of the view a part may be (rad) */
const CONE = 0.42;
const EYES = 1.7;
const NO_HOLES: readonly THREE.Box3[] = [];

type CarGroups = React.MutableRefObject<Record<string, THREE.Group | null>>;

interface Taken { panels: number; wheels: number; holes: readonly THREE.Box3[] }
function takenOf(car: SceneObject): Taken {
  const taken = { panels: 0, wheels: 0, holes: [] as THREE.Box3[] };
  for (const [n, bolts] of car.parts ?? []) {
    const part = partAt(n);
    if (bolts !== -1 || !part || isEnginePart(part)) continue;
    const wheel = BODY_PARTS.indexOf(part);
    if (wheel < 4) taken.wheels |= 1 << wheel;
    else if (part === 'seatL' || part === 'seatR') taken.holes.push(seatHole(car.kind, part));
    else for (const i of PANELS[part] ?? []) taken.panels |= 1 << i;
  }
  return { ...taken, holes: taken.holes.length ? taken.holes : NO_HOLES };
}
const WHOLE: Taken = { panels: 0, wheels: 0, holes: NO_HOLES };

function drawTaken(car: SceneObject, group: THREE.Object3D, taken: Taken, wheelsWere: number): void {
  const now = performance.now();
  const rig = getCarDamageRig(group, now);
  // Whole again: a car nobody has damaged needs no damage state for that, but this one had one made below
  rig?.setRemoved(taken.panels, taken.holes, getCarDamage(car.id, car.kind), now / 1000);
  const touched = taken.wheels | wheelsWere;
  if (!touched) return;
  for (const w of getWheelRig(group)?.wheels ?? []) {
    const on = !(taken.wheels & (1 << w.index));
    if (!(touched & (1 << w.index)) || w.pivot.visible === on) continue;
    w.pivot.visible = on;
    requestShadowMapUpdate(2);
  }
}

/** Copies of what is drawn under `root`, in its space */
function copyMeshes(root: THREE.Object3D): THREE.Mesh[] {
  root.updateWorldMatrix(true, true);
  const back = root.matrixWorld.clone().invert();
  const out: THREE.Mesh[] = [];
  root.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const copy = new THREE.Mesh(m.geometry, m.material);
    copy.matrixAutoUpdate = false;
    copy.matrix.multiplyMatrices(back, m.matrixWorld);
    out.push(copy);
  });
  return out;
}
const CUSHION = new THREE.MeshStandardMaterial({ color: '#2a2c31', roughness: 0.9 });
const plainSeat = (): THREE.Mesh[] => [
  new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.5), CUSHION),
  new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.62, 0.13).rotateX(-0.2).translate(0, 0.33, -0.27), CUSHION),
];

/** Turned as it lies on the floor, middle at the origin. Null: the car has not loaded yet */
function bodyPartObject(car: SceneObject, part: CarPart, group: THREE.Object3D, rig: CarDamageRig | null): THREE.Group | null {
  let meshes: THREE.Mesh[] = [];
  const turned = new THREE.Group();
  const wheel = BODY_PARTS.indexOf(part as (typeof BODY_PARTS)[number]);
  if (wheel < 4) {
    const w = getWheelRig(group)?.wheels[wheel];
    if (!w) return null;
    // The pivot is hidden: from inside it nothing is
    meshes = copyMeshes(w.static);
    turned.rotation.z = Math.PI / 2;
  } else if (part === 'seatL' || part === 'seatR') {
    if (!rig) return null;
    meshes = rig.seatMeshes(seatHole(car.kind, part));
    if (!meshes.length) meshes = plainSeat();
  } else {
    if (!rig) return null;
    meshes = (PANELS[part] ?? []).flatMap((i) => rig.partMeshes(i));
    if (!meshes.length) return null;
    if (part === 'doorL' || part === 'doorR') turned.rotation.z = Math.PI / 2;
  }
  const inner = new THREE.Group();
  inner.add(...meshes);
  for (const m of meshes) m.raycast = () => {};
  // Meshes share the vertices of the whole car: only those of their own triangles count
  const middle = drawnBox(inner).getCenter(new THREE.Vector3());
  inner.position.copy(middle).negate();
  turned.add(inner);
  const out = new THREE.Group();
  out.add(turned);
  return out;
}

const _p = new THREE.Vector3();
function drawnBox(root: THREE.Object3D): THREE.Box3 {
  const box = new THREE.Box3();
  root.updateWorldMatrix(true, true);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    const pos = m.isMesh && m.geometry.getAttribute('position');
    if (!pos) return;
    const index = m.geometry.index;
    const count = index ? index.count : pos.count;
    for (let i = 0; i < count; i++) box.expandByPoint(_p.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(m.matrixWorld));
  });
  return box;
}

const FALL_S = 0.45;
/** One part that is off its car: on the floor, or in somebody's hands */
const LoosePart: React.FC<{ car: SceneObject; part: CarPart; x: number; z: number; cars: CarGroups }> = ({ car, part, x, z, cars }) => {
  const outer = useRef<THREE.Group>(null);
  const inner = useRef<THREE.Group>(null);
  const size = useRef<THREE.Vector3 | null>(null);
  const tryAt = useRef(0);
  const dropped = useRef(performance.now());
  useEffect(() => { dropped.current = performance.now(); }, [x, z]);
  useEffect(() => {
    size.current = null;
    const g = inner.current!;
    return () => { if (!isEnginePart(part)) g.clear(); };
  }, [part, car.kind, car.tuning]);

  useFrame(() => {
    const g = outer.current!;
    const now = performance.now();
    if (!size.current) {
      if (now < tryAt.current) return;
      tryAt.current = now + 300;
      const group = cars.current[car.id];
      if (!isEnginePart(part) && !inner.current!.children.length) {
        const made = group && bodyPartObject(car, part, group, getCarDamageRig(group, now));
        if (!made) return;
        inner.current!.add(made);
      }
      g.position.set(0, 0, 0);
      g.rotation.set(0, 0, 0);
      inner.current!.position.set(0, 0, 0);
      const box = drawnBox(inner.current!);
      if (box.isEmpty()) return;
      size.current = box.getSize(new THREE.Vector3());
      inner.current!.position.y = -box.min.y;
      requestShadowMapUpdate(2);
    }
    const mine = samePart(getBench().held, { carId: car.id, part });
    const peer = mine ? null : holderOf(car.id, part);
    const pose = peer ? remotePlayerPosesRef.current.get(peer) : undefined;
    if (!mine && !pose) {
      const u = Math.min(1, (now - dropped.current) / 1000 / FALL_S);
      g.position.set(x, getGroundY(x, z) + 0.7 * (1 - u * u), z);
      if (u < 1) requestShadowMapUpdate(1);
      return;
    }
    const me = localPlayerPose;
    const flat = Math.hypot(me.fx, me.fz) || 1;
    const [px, py, pz, fx, fz] = pose
      ? [pose.x, pose.y, pose.z, -Math.sin(pose.rotY), -Math.cos(pose.rotY)] : [me.x, me.y, me.z, me.fx / flat, me.fz / flat];
    const ahead = 0.6 + Math.min(0.55, Math.max(size.current.x, size.current.z) / 2);
    g.position.set(px + fx * ahead, py - EYES + 0.75 - Math.min(0.25, size.current.y / 2), pz + fz * ahead);
    g.rotation.y = Math.atan2(fx, fz);
    dropped.current = now;
  });
  return (
    <group ref={outer}>
      <group ref={inner}>{isEnginePart(part) && <EnginePartModel car={car} part={part} />}</group>
    </group>
  );
};

const _to = new THREE.Vector3();
const _dir = new THREE.Vector3();
/** Angle between the middle of the view and a point, Infinity when it is out of reach */
function offAim(camera: THREE.Camera, at: THREE.Vector3, reach: number): number {
  _to.copy(at).sub(camera.position);
  return _to.length() > reach ? Infinity : camera.getWorldDirection(_dir).angleTo(_to);
}

/** Distance from the side of a parked car, or null: it is being driven */
function distanceTo(car: SceneObject, group: THREE.Object3D, x: number, z: number): number | null {
  if (Math.hypot(group.position.x - car.x, group.position.z - car.z) > 0.6) return null;
  const { width, length } = CATALOG[car.kind];
  const [dx, dz, sin, cos] = [x - car.x, z - car.z, Math.sin(car.rotationY), Math.cos(car.rotationY)];
  return Math.hypot(Math.max(0, Math.abs(dx * cos - dz * sin) - width / 2), Math.max(0, Math.abs(dx * sin + dz * cos) - length / 2));
}
const isHome = (x: number, z: number): boolean => isOnSite(x, z) || isPositionInsideHalina(x, z);

interface Props {
  objects: SceneObject[];
  carGroupRefs: CarGroups;
}

/** Cars that are being taken apart: what is gone from them, what lies around, and which part we look at */
export const AssemblyWorld: React.FC<Props> = ({ objects, carGroupRefs }) => {
  const cars = useMemo(() => objects.filter((o) => CATALOG[o.kind].category === 'car' && canBeTakenApart(o)), [objects]);
  const apart = useMemo(() => new Map(objects.filter((o) => o.parts).map((o) => [o.id, { car: o, taken: takenOf(o) }])), [objects]);
  /** Drawn incomplete here, with the wheels hidden: they have to be made whole once */
  const drawn = useRef(new Map<string, { car: SceneObject; taken: Taken }>());
  const aimAt = useRef(0);
  const marker = useRef<THREE.Mesh>(null);
  const aimPoint = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ camera, clock }) => {
    for (const [id, { car, taken }] of apart) {
      const group = carGroupRefs.current[id];
      if (!group) continue;
      drawTaken(car, group, taken, drawn.current.get(id)?.taken.wheels ?? 0);
      drawn.current.set(id, { car, taken });
    }
    if (drawn.current.size > apart.size) {
      for (const [id, { car, taken }] of drawn.current) {
        if (apart.has(id)) continue;
        const group = carGroupRefs.current[id];
        if (group) drawTaken(car, group, WHOLE, taken.wheels);
        drawn.current.delete(id);
      }
    }

    const bench = getBench();
    const now = performance.now();
    if (now > aimAt.current && localPlayerPose.valid) {
      aimAt.current = now + AIM_MS;
      if (localPlayerPose.mode !== 'walk') setBench({ carId: null, aim: null, fitted: null });
      else look(camera);
    }
    const m = marker.current!;
    m.visible = getBench().aim !== null && (bench.wrench || bench.held !== null);
    if (m.visible) {
      m.position.copy(aimPoint);
      m.scale.setScalar(1 + Math.sin(clock.elapsedTime * 6) * 0.2);
    }
  });

  const look = (camera: THREE.Camera): void => {
    const { wrench, held, carId: before, job } = getBench();
    let near: SceneObject | null = null;
    let best = NEAR_CAR;
    for (const car of cars) {
      const group = carGroupRefs.current[car.id];
      if (!group || Math.abs(car.x - camera.position.x) > 8 || Math.abs(car.z - camera.position.z) > 8) continue;
      if (held && held.carId !== car.id) continue;
      // Away from home only what has fallen off is put back
      if (!car.parts && !isHome(car.x, car.z)) continue;
      const d = distanceTo(car, group, camera.position.x, camera.position.z);
      if (d !== null && d - (car.id === before ? 0.2 : 0) < best) { best = d; near = car; }
    }
    const group = near && carGroupRefs.current[near.id];
    let { fitted } = getBench();
    if (near?.id !== before) fitted = null;
    if (near && group && !fitted && (wrench || held)) {
      const rig = getCarDamageRig(group, performance.now());
      const status = getCarDamage(near.id, near.kind).status;
      if (rig) {
        const wheels = getWheelRig(group) !== null;
        // A panel torn off in a crash is a matter for the body shop
        fitted = new Set(workParts(near).filter((p) => (PANELS[p] ? rig.hasPart(PANELS[p][0]) && (isOff(near, p) || status[PANELS[p][0]] !== PartStatus.Detached) : !p.startsWith('wheel') || wheels)));
      }
    }

    let aim: (PartRef & { floor: boolean }) | null = null;
    const local = new THREE.Vector3();
    const pointOf = (car: SceneObject, part: CarPart): THREE.Vector3 =>
      local.set(...anchorOf(car.kind, part)).applyMatrix4(carGroupRefs.current[car.id]!.matrixWorld);
    if (job) {
      aim = { carId: job.carId, part: job.part, floor: false };
      if (near?.id === job.carId) aimPoint.copy(pointOf(near, job.part));
    }
    else if (held) {
      // Near its place is enough, wherever one looks
      if (near && pointOf(near, held.part).distanceTo(camera.position) < REACH) {
        aim = { ...held, floor: false };
        aimPoint.copy(local);
      }
    } else {
      let off = CONE;
      const offer = (at: THREE.Vector3, reach: number, worse: number, ref: PartRef & { floor: boolean }): void => {
        const a = offAim(camera, at, reach) + worse;
        if (a >= off) return;
        off = a;
        aim = ref;
        aimPoint.copy(at);
      };
      for (const { car } of apart.values()) {
        for (const [n, bolts, x, z] of car.parts!) {
          const part = partAt(n);
          if (bolts !== -1 || !part || Math.abs(x - camera.position.x) > 4 || Math.abs(z - camera.position.z) > 4 || holderOf(car.id, part)) continue;
          offer(local.set(x, getGroundY(x, z) + 0.15, z), REACH_FLOOR, 0, { carId: car.id, part, floor: true });
        }
      }
      if (near && wrench && fitted) {
        for (const part of fitted) {
          if (isOff(near, part)) continue;
          // Parts of an engine sit close together: the one that can come off now goes first
          offer(pointOf(near, part), REACH, whyNotTake(near, part) ? 0.25 : 0, { carId: near.id, part, floor: false });
        }
      }
    }
    const was = getBench().aim;
    const next: PartRef & { floor: boolean } | null = aim;
    setBench({ carId: near?.id ?? null, fitted, aim: samePart(was, next) && was?.floor === next?.floor ? was : next });
  };

  return (
    <>
      {[...apart.values()].flatMap(({ car }) => car.parts!.flatMap(([n, bolts, x, z]) => {
        const part = partAt(n);
        return bolts === -1 && part ? [<LoosePart key={`${car.id}${n}`} car={car} part={part} x={x} z={z} cars={carGroupRefs} />] : [];
      }))}
      <mesh ref={marker} visible={false} renderOrder={20} raycast={() => {}}>
        <sphereGeometry args={[0.028, 12, 8]} />
        <meshBasicMaterial color="#fb923c" depthTest={false} transparent toneMapped={false} />
      </mesh>
    </>
  );
};
