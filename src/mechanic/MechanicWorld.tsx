import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import type * as THREE from 'three';
import { CarInPieces } from '../assembly/CarInPieces';
import { isLidOff, missingEngine } from '../assembly/state';
import { CarModel } from '../components/objects/CarModel';
import { SeatedDriver } from '../components/objects/seatedDriver';
import { WhenBaked } from '../components/objects/WhenBaked';
import { EngineBay } from '../engineBay/EngineBay';
import { useHoodOpen } from '../engineBay/hood';
import { forTrafficNear, setCustomerCar, type TrafficBody } from '../traffic/trafficSim';
import { CATALOG, isWallKind, objectSize, type SceneObject } from '../types';
import { boxContact } from '../utils/carContact';
import { localPlayerPose } from '../utils/playerPresence';
import { requestMovingShadow, requestShadowMapUpdate } from '../utils/renderControl';
import { getSprungBody } from '../utils/sprungBody';
import { computeCarRoadPose } from '../utils/suspensionPhysics';
import { rig, trailerType } from '../utils/trailer';
import { checkWallDrivingCollision } from '../utils/turningPath';
import { createWheelMotionInput, updateWheelRig } from '../utils/wheelMotion';
import { getWheelRig } from '../utils/wheelRig';
import { getMechanicJob, markArrived, markDeparted, setMechanicBlocked, useMechanicJob } from './jobs';

type Groups = React.MutableRefObject<Record<string, THREE.Group | null>>;
interface Props { objects: SceneObject[]; gateOpen: boolean; carGroupRefs: Groups }
type Job = NonNullable<ReturnType<typeof getMechanicJob>>;

// The gate centre lines up with a strip of yard between the ramp and Bogdan's trailer.
const YARD_X = -5.9;
const MAX_SPEED = 2.2;
const CAR_CLEARANCE = 0.08;

function obstruction(body: TrafficBody, x: number, spawning: boolean, gateOpen: boolean, objects: SceneObject[], groups: Groups): string {
  const { id, z, yaw } = body;
  const width = body.width + CAR_CLEARANCE;
  const length = body.length + CAR_CLEARANCE;
  if (checkWallDrivingCollision(x, z, yaw, width, length, gateOpen)) {
    if (!gateOpen && !checkWallDrivingCollision(x, z, yaw, width, length, true)) return 'Otwórz bramę hali dla klienta';
    return 'Przejazd do hali jest zablokowany';
  }

  const person = localPlayerPose;
  if (person.valid && person.mode === 'walk' && Math.abs(person.z - z) < width / 2 + 0.32
    && Math.abs(person.x - x) < length / 2 + 0.32 && (spawning || (person.x - x) * (x - body.x) >= 0)) {
    return 'Odsuń się z drogi klienta';
  }

  const overlaps = (ox: number, oz: number, heading: number, w: number, l: number) =>
    boxContact(x, z, 1, 0, width / 2, length / 2, ox, oz, Math.sin(heading), Math.cos(heading), w / 2, l / 2);
  if (rig.exists && overlaps(rig.x, rig.z, rig.yaw, trailerType().w, trailerType().l)) return 'Przestaw przyczepę z drogi klienta';
  for (const o of objects) {
    if (o.id === rig.load || o.kind === 'rubber_mat' || o.kind === 'installation' || isWallKind(o.kind)) continue;
    const group = groups.current[o.id];
    const ox = group?.position.x ?? o.x;
    const oz = group?.position.z ?? o.z;
    if (Math.abs(ox - x) > 8 || Math.abs(oz - z) > 8) continue;
    const size = objectSize(o);
    if (overlaps(ox, oz, group?.rotation.y ?? o.rotationY, size.width, size.length)) {
      return `Zwolnij przejazd (${o.label})`;
    }
  }

  let blockedByTraffic = false;
  forTrafficNear(x, z, 8, (other) => {
    if (other.id !== id && overlaps(other.x, other.z, other.yaw, other.width, other.length)) blockedByTraffic = true;
  });
  return blockedByTraffic ? 'Poczekaj, aż przejazd się zwolni' : '';
}

/** The customer belongs to the local job, never to the saved hall or the room roster. */
export function MechanicWorld(props: Props) {
  const job = useMechanicJob();
  return job ? <Customer key={job.car.id} {...props} job={job} /> : null;
}

function Customer({ job, objects, gateOpen, carGroupRefs }: Props & { job: Job }) {
  const { car, phase } = job;
  const { id, kind, z, rotationY } = car;
  const { width, length } = CATALOG[kind];
  const root = useRef<THREE.Group>(null);
  const hood = useHoodOpen(id);
  const body = useRef<TrafficBody>({ id, x: phase === 'arrival' ? YARD_X : car.x, z, width, length, yaw: rotationY, vx: 0, vz: 0 });
  const wheel = useRef(createWheelMotionInput());
  const road = useRef({ y: 0, pitch: 0, roll: 0 });
  useLayoutEffect(() => {
    const groups = carGroupRefs.current;
    groups[id] = root.current;
    return () => {
      delete groups[id];
      setCustomerCar(null);
      requestShadowMapUpdate();
    };
  }, [carGroupRefs, id]);

  useFrame((_, delta) => {
    const group = root.current;
    if (!group || getMechanicJob() !== job || delta <= 0) return;
    const b = body.current;
    const dt = Math.min(0.1, delta);
    if (phase === 'repair' && group.visible) return;
    const target = phase === 'departure' ? YARD_X : car.x;
    const remaining = target - b.x;
    const speed = Math.min(MAX_SPEED, Math.abs(b.vx) + 2 * dt, Math.sqrt(5 * Math.abs(remaining)));
    const x = Math.abs(remaining) <= speed * dt ? target : b.x + Math.sign(remaining) * speed * dt;
    const spawning = !group.visible;
    const reason = phase === 'repair' ? '' : obstruction(b, spawning ? b.x : x, spawning, gateOpen, objects, carGroupRefs);
    if (job.blocked !== reason) setMechanicBlocked(reason);
    if (spawning && reason) return;
    const previousX = b.x;
    group.visible = true;
    if (!spawning && !reason) b.x = x;
    b.vx = (b.x - previousX) / dt;
    setCustomerCar(b);
    const pose = computeCarRoadPose(b.x, z, rotationY, length, width, road.current);
    group.position.set(b.x, pose.y, z);
    group.rotation.set(pose.pitch, rotationY, pose.roll, 'YXZ');
    const wheels = getWheelRig(group);
    if (wheels) {
      wheel.current.vFwd = b.vx;
      updateWheelRig(wheels, wheel.current, dt);
    }
    if (spawning || b.x !== previousX) requestMovingShadow();
    if (reason) return;
    if (b.x !== target) return;
    b.vx = 0;
    if (phase === 'arrival') markArrived();
    if (phase === 'departure') markDeparted();
  });

  return (
    <>
      <group ref={root} visible={false} name="mechanic-customer">
        <CarModel kind={kind} color={car.color} tuning={car.tuning} showOpenDoors={false} selected={false} />
        {car.parts && <CarInPieces car={car} />}
        <EngineBay car={car} missing={missingEngine(car)} hoodOpen={hood || isLidOff(car)} />
      </group>
      {phase !== 'repair' && <WhenBaked color={CUSTOMER_COLOR}><CustomerDriver kind={kind} carGroup={root} /></WhenBaked>}
    </>
  );
}

const CUSTOMER_COLOR = '#ab582b';

function CustomerDriver({ kind, carGroup }: { kind: SceneObject['kind']; carGroup: React.RefObject<THREE.Group> }) {
  const driver = useMemo(() => new SeatedDriver(kind, CUSTOMER_COLOR, ''), [kind]);

  useFrame(() => {
    const group = carGroup.current;
    const body = group?.visible ? getSprungBody(group) : null;
    driver.root.visible = Boolean(body);
    if (!body) return;
    body.updateWorldMatrix(true, false);
    driver.root.matrix.copy(body.matrixWorld);
    driver.root.matrixWorldNeedsUpdate = true;
  });

  return <primitive object={driver.root} />;
}
