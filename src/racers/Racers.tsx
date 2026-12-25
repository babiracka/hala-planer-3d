import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { cityState } from '../city/CityTiles';
import { isCityReady } from '../city/cityWorld';
import { CarAudio } from '../components/CarAudio';
import { CarModel } from '../components/objects/CarModel';
import { DriftEffects } from '../components/objects/DriftEffects';
import { SpriteLabel } from '../components/ui/SpriteLabel';
import { isWorldFrozen } from '../photo/photoState';
import { isTrafficOn, subscribeTraffic } from '../traffic/trafficSettings';
import { CATALOG, type SceneObject } from '../types';
import { LIGHT_BRAKE } from '../utils/carLights';
import { CAR_DRIFT_SPECS, type DriftFxFrameData } from '../utils/driftPhysics';
import { ENV } from '../utils/envState';
import { HALL_ELEVATION } from '../utils/geometry';
import type { RemoteCarLiveState } from '../utils/multiplayer';
import { computeCarRoadPose, type CarRoadPose } from '../utils/suspensionPhysics';
import { updateRemoteCarWheels } from '../utils/wheelMotion';
import { RACER_CARS } from './crew';
import { areRacersOn, subscribeRacers } from './racerSettings';
import { clearRacers, stepRacers, type PlayerView } from './racerSim';
import { racerGroups, racers, racerStates, type Mood } from './racerState';

interface Props { driftFxRef: MutableRefObject<DriftFxFrameData>; drivingCarId: string | null }

/** Fast drivers (racerSim.ts). Switched off, nothing of them is mounted */
export function Racers(props: Props) {
  const on = useSyncExternalStore(subscribeRacers, areRacersOn);
  const traffic = useSyncExternalStore(subscribeTraffic, isTrafficOn);
  return on && traffic ? <Town {...props} /> : null;
}

const forward = new THREE.Vector3();
/** The smoke of our own car is not drawn here */
const NOBODY = { current: { active: false } as DriftFxFrameData };
const STATES = { current: racerStates };

function Town({ driftFxRef, drivingCarId }: Props) {
  const view = useRef<PlayerView>({ x: 0, z: 0, fx: 0, fz: 1, fogFar: 0, own: null });
  /** Their models are loaded only once somebody is in the city */
  const [met, setMet] = useState(false);
  const clear = () => { clearRacers(); racerStates.clear(); };
  useEffect(() => clear, []);

  useFrame(({ camera }, delta) => {
    if (!cityState.awake) { if (racers.length) clear(); return; }
    if (isWorldFrozen()) return;
    const v = view.current;
    camera.getWorldDirection(forward);
    const l = Math.hypot(forward.x, forward.z) || 1;
    [v.x, v.z, v.fx, v.fz, v.fogFar] = [camera.position.x, camera.position.z, forward.x / l, forward.z / l, ENV.palette.fogFar];
    const fx = driftFxRef.current;
    v.own = fx.active && drivingCarId ? { id: drivingCarId, x: fx.carX, z: fx.carZ, rotY: fx.rotY, vx: fx.vx, vz: fx.vz } : null;
    stepRacers(v, delta);
    if (!met && racers.some((r) => r.here)) setMet(true);
    if (import.meta.env.DEV) (window as unknown as { __racers?: unknown }).__racers = { racers, view: v, groups: racerGroups };
  });

  if (!met) return null;
  return (
    <>
      {RACER_CARS.map((car, i) => <RacerCar key={car.id} car={car} index={i} />)}
      <DriftEffects fxRef={NOBODY} remoteCarStatesRef={STATES} objects={RACER_CARS} />
      <CarAudio drivingCarId={null} objects={RACER_CARS} remoteCarStatesRef={STATES} />
    </>
  );
}

const TEXT: Record<Mood, string | undefined> = { cruise: undefined, tease: 'dodaj gazu', race: 'wyścig' };

function RacerCar({ car, index }: { car: SceneObject; index: number }) {
  const group = useRef<THREE.Group>(null);
  const label = useRef<THREE.Group>(null);
  const [mood, setMood] = useState<Mood>('cruise');
  const at = useMemo(() => ({
    road: { y: 0, pitch: 0, roll: 0 } as CarRoadPose, lean: 0, yaw: 0,
    state: { peerId: car.id, carId: car.id, engine: null, popups: 0, wheelSlip: [0, 0, 0, 0] } as unknown as RemoteCarLiveState,
  }), [car.id]);
  const { width, length, height } = CATALOG[car.kind];
  useEffect(() => () => { racerStates.delete(car.id); racerGroups[car.id] = null; }, [car.id]);

  useFrame(({ camera }, delta) => {
    const [g, r] = [group.current, racers[index]];
    if (!g) return;
    g.visible = !!r?.here && isCityReady(r.x, r.z, 5);
    racerGroups[car.id] = g.visible ? g : null;
    if (!g.visible) { racerStates.delete(car.id); return; }
    if (r.mood !== mood) setMood(r.mood);
    const dt = Math.max(0.001, Math.min(delta, 0.05));
    // The height of the lane tells a bridge from the street below it
    computeCarRoadPose(r.x, r.z, r.yaw, length, width, at.road, r.y - HALL_ELEVATION);
    at.lean += (THREE.MathUtils.clamp(r.v * r.v * r.bend, -10, 10) * 0.005 - at.lean) * (1 - Math.exp(-6 * dt));
    g.position.set(r.x, at.road.y, r.z);
    g.rotation.set(at.road.pitch, r.yaw, at.road.roll + at.lean, 'YXZ');
    const turned = Math.atan2(Math.sin(r.yaw - at.yaw), Math.cos(r.yaw - at.yaw)) / dt;
    at.yaw = r.yaw;

    const s = at.state;
    const speed = Math.hypot(r.vx, r.vz);
    // Sideways, or away from a standstill with the wheels spinning
    const slide = Math.min(1, Math.abs(r.slip) / 0.4);
    const slip = Math.max(slide, r.mood === 'race' && r.v < 11 && r.want > r.v + 4 ? 0.75 : 0);
    s.interpX = r.x; s.interpZ = r.z; s.interpRotY = r.yaw;
    // Into the slide the front wheels point where the car goes
    s.interpSteer = THREE.MathUtils.clamp(r.bend * length * 0.62 - r.slip, -0.7, 0.7);
    s.vx = r.vx; s.vz = r.vz; s.speed = speed;
    s.isDrifting = slide > 0.45;
    s.rearWheelSlip = slip;
    s.frontWheelSlip = 0;
    s.wheelSlip![2] = s.wheelSlip![3] = slip;
    s.lights = r.braking ? LIGHT_BRAKE : 0;
    s.lastUpdateMs = performance.now();
    racerStates.set(car.id, s);
    const d = Math.hypot(r.x - camera.position.x, r.z - camera.position.z);
    if (d < 90) updateRemoteCarWheels(g, s, r.vx * Math.sin(r.yaw) + r.vz * Math.cos(r.yaw), turned, CAR_DRIFT_SPECS[car.kind].drivetrain, dt);
    if (label.current) label.current.visible = d < 160;
  });

  return (
    <group ref={group} visible={false}>
      <CarModel kind={car.kind} color={car.color} tuning={car.tuning} showOpenDoors={false} selected={false} />
      <group ref={label}>
        <SpriteLabel position={[0, height + 0.6, 0]} text={car.label} subtext={TEXT[mood]} variant={mood === 'cruise' ? 'object' : 'object-selected'} height={0.42} />
      </group>
    </group>
  );
}
