import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getCarDamageRig } from '../components/objects/carDamageRig';
import { EnginePartModel } from '../engineBay/EngineBay';
import type { SceneObject } from '../types';
import { boltSpots, type BoltSpot } from './bolts';
import { bodyPartInCar } from './bodyParts';
import { enginePose } from './enginePose';
import { isEnginePart, type CarPart } from './partList';
import { boltsOf, whyNotFit } from './state';
import { useBench } from './store';

type CarGroups = React.MutableRefObject<Record<string, THREE.Group | null>>;

const rigOf = (cars: CarGroups, car: SceneObject) => {
  const group = cars.current[car.id];
  return group ? getCarDamageRig(group, performance.now()) : null;
};
const ghost = (color: string): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.3, depthTest: false, depthWrite: false, toneMapped: false });
const FITS = ghost('#22c55e');
const BLOCKED = ghost('#ef4444');

/** The part in our hands, shown where it goes: green, or red as long as something has to be done first */
const Ghost: React.FC<{ car: SceneObject; part: CarPart; cars: CarGroups }> = ({ car, part, cars }) => {
  const root = useRef<THREE.Group>(null);
  const material = whyNotFit(car, part) ? BLOCKED : FITS;
  const pose = isEnginePart(part) ? enginePose(car, part, rigOf(cars, car)) : null;
  useEffect(() => {
    if (isEnginePart(part)) return;
    const g = root.current!;
    const group = cars.current[car.id];
    const made = group && bodyPartInCar(car, part, group, getCarDamageRig(group, performance.now()));
    if (made) g.add(...made.meshes);
    return () => { g.clear(); };
  }, [car, part, cars]);
  useFrame(({ clock }) => {
    material.opacity = 0.24 + Math.sin(clock.elapsedTime * 4) * 0.08;
    // A real model keeps setting its own material: this one is ours only while it is shown here
    root.current!.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.material === material) return;
      m.material = material;
      m.renderOrder = 18;
      m.castShadow = m.receiveShadow = false;
      m.raycast = () => {};
    });
  });
  return (
    <group ref={root}>
      {isEnginePart(part) && pose && <group matrix={pose} matrixAutoUpdate={false}><EnginePartModel car={car} part={part} /></group>}
    </group>
  );
};

const HEAD = new THREE.CylinderGeometry(0.014, 0.014, 0.014, 6).translate(0, 0.007, 0);
const WASHER = new THREE.CylinderGeometry(0.019, 0.019, 0.003, 12);
const HANDLE = new THREE.BoxGeometry(0.2, 0.012, 0.02).translate(0.1, 0.022, 0);
const onTop = (color: string): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, toneMapped: false });
const TIGHT = onTop('#d5dbe2');
const NOW = onTop('#fb923c');
const LOOSE = onTop('#64748b');
const RIM = onTop('#1e293b');
const TOOL = onTop('#94a3b8');
const UP = new THREE.Vector3(0, 1, 0);
/** A loose bolt sticks out this far (m) */
const STICK_OUT = 0.03;

const Bolt: React.FC<{ spot: BoltSpot; tight: boolean; now: boolean; dir: 1 | -1; turns: number }> = ({ spot, tight, now, dir, turns }) => {
  const head = useRef<THREE.Group>(null);
  const tool = useRef<THREE.Mesh>(null);
  const facing = useMemo(() => new THREE.Quaternion().setFromUnitVectors(UP, spot.out), [spot]);
  const swing = useRef(0);
  useEffect(() => { swing.current = 1; }, [turns]);
  useFrame((_s, delta) => {
    const h = head.current!;
    const target = tight ? 0 : STICK_OUT;
    const left = target - h.position.y;
    const step = Math.sign(left) * Math.min(Math.abs(left), delta * 0.16);
    h.position.y += step;
    h.rotation.y += step * 260;
    // Every bolt done gives the handle one more swing
    swing.current = Math.max(0, swing.current - delta * 4);
    if (tool.current) tool.current.rotation.y = dir * (0.5 - swing.current * 1.2);
  });
  return (
    <group position={spot.at} quaternion={facing}>
      <mesh geometry={WASHER} material={RIM} renderOrder={21} />
      <group ref={head} position-y={tight ? 0 : STICK_OUT}>
        <mesh geometry={HEAD} material={now ? NOW : tight ? TIGHT : LOOSE} renderOrder={22} />
        {now && <mesh ref={tool} geometry={HANDLE} material={TOOL} renderOrder={23} />}
      </group>
    </group>
  );
};

/** The bolts of the part we work on, the next one in orange with the spanner on it */
const Bolts: React.FC<{ car: SceneObject; part: CarPart; dir: 1 | -1; cars: CarGroups }> = ({ car, part, dir, cars }) => {
  const spots = useMemo(() => boltSpots(car, part, rigOf(cars, car), cars.current[car.id]), [car, part, cars]);
  const done = boltsOf(car, part);
  const next = dir > 0 ? done : done - 1;
  return <>{spots.map((spot, i) => <Bolt key={i} spot={spot} tight={i < done} now={i === next} dir={dir} turns={done} />)}</>;
};

/** What helps to work on the car next to us: the place of the part in our hands, and the bolts */
export const Fitting: React.FC<{ objects: SceneObject[]; cars: CarGroups }> = ({ objects, cars }) => {
  const { held, aim, job } = useBench();
  const root = useRef<THREE.Group>(null);
  const placed = held && aim && !aim.floor ? held : null;
  const carId = job?.carId ?? placed?.carId;
  const car = carId ? objects.find((o) => o.id === carId) : undefined;
  useFrame(() => {
    const group = carId ? cars.current[carId] : null;
    const g = root.current;
    if (!g || !group) return;
    // The engine moves with the sprung body
    const part = job?.part ?? placed?.part;
    const body = part && isEnginePart(part) ? getCarDamageRig(group, performance.now())?.body : null;
    g.matrix.copy((body ?? group).matrixWorld);
    g.matrixWorldNeedsUpdate = true;
  });
  if (!car) return null;
  return (
    <group ref={root} matrixAutoUpdate={false}>
      {job ? <Bolts key={job.part} car={car} part={job.part} dir={job.dir} cars={cars} /> : placed && <Ghost key={placed.part} car={car} part={placed.part} cars={cars} />}
    </group>
  );
};
