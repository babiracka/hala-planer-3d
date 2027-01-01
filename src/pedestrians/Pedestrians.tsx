import React, { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { isInRound } from '../chameleon/round';
import { cityState } from '../city/CityTiles';
import { makeGradientTexture } from '../components/NightLights';
import { isInExam } from '../licence/exam';
import { isWorldFrozen } from '../photo/photoState';
import { loadSignals } from '../traffic/signals';
import { ENV } from '../utils/envState';
import { HALL_ELEVATION } from '../utils/geometry';
import { BODY_CENTER, createFlightPose, sampleFlight } from '../utils/knockdownSim';
import { detectMobileDevice } from '../utils/mobileControls';
import { bodies, figureMaterial, umbrella } from './figures';
import { arePedestriansOn, subscribePedestrians } from './pedestrianSettings';
import { clearPedestrians, stepPedestrians } from './pedestrianSim';
import { walkers, type Walker } from './walkers';

/** Draws the people in the streets: one instanced mesh per body, their umbrellas, and a soft shadow under each */
const MAX = 64;
const MAX_MOBILE = 24;
/** The meshes stand this near the player: metres 20 km from the origin are too coarse for the GPU */
const GRID = 256;
/** Steps of somebody walking at 1.35 m/s swing this far (rad) */
const STRIDE = 0.42;

const COLORS = ['topColor', 'legsColor', 'skinColor', 'hairColor'] as const;

function makeMeshes() {
  const pool = makeGradientTexture('pool');
  const skin = figureMaterial();
  const cloth = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const shade = new THREE.MeshBasicMaterial({ color: '#000000', map: pool, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const make = (g: THREE.BufferGeometry, m: THREE.Material): THREE.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(g, m, MAX);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.raycast = () => undefined;
    return mesh;
  };
  const people = bodies().map((g) => {
    const numbers = (size: number) => new THREE.InstancedBufferAttribute(new Float32Array(MAX * size), size).setUsage(THREE.DynamicDrawUsage);
    const pose = numbers(4);
    g.setAttribute('pose', pose);
    const colors = COLORS.map((name) => { const a = numbers(3); g.setAttribute(name, a); return a; });
    return { mesh: make(g, skin), pose, colors };
  });
  const umbrellas = make(umbrella(), cloth);
  umbrellas.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const shadows = make(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), shade);
  shadows.renderOrder = 1;
  const all = [...people.map((p) => p.mesh), umbrellas, shadows];
  return {
    people, umbrellas, shadows, all,
    dispose: () => {
      all.forEach((m) => { m.removeFromParent(); m.geometry.dispose(); m.dispose(); });
      [pool, skin, cloth, shade].forEach((d) => d.dispose());
    },
  };
}
type Meshes = ReturnType<typeof makeMeshes>;

const _m = new THREE.Matrix4();
const _low = new THREE.Matrix4().makeTranslation(0, -BODY_CENTER, 0);
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _forward = new THREE.Vector3();
const _c = new THREE.Color();
const flight = createFlightPose();
/** Colours are few: no parsing per frame */
const parsed = new Map<string, THREE.Color>();
const colorOf = (hex: string): THREE.Color => { let c = parsed.get(hex); if (!c) parsed.set(hex, (c = new THREE.Color(hex))); return c; };

function draw(w: Walker, ms: Meshes, ox: number, oz: number, rain: boolean, now: number): void {
  const { mesh, pose, colors } = ms.people[w.body];
  const i = mesh.count++;
  const size = Math.max(0.001, w.scale * w.size);
  let [x, z] = [w.x, w.z];
  if (w.fallen) {
    const { at, flight: f } = w.fallen;
    const t = (now - at) / 1000;
    sampleFlight(f, t, f.restX, f.restZ, w.yaw, flight);
    [x, z] = [flight.x, flight.z];
    _m.compose(_p.set(x - ox, flight.y, z - oz), _q.setFromEuler(_e.set(flight.tumble, flight.yaw, 0)), _s.setScalar(size)).multiply(_low);
    pose.setXYZW(i, t * 9, t < f.settleT ? 0.7 : 0, 0, Math.min(1, Math.abs(Math.sin(flight.tumble)) + 0.1));
  } else {
    const swing = Math.min(1.6, w.pace / 1.35) * STRIDE;
    _m.compose(_p.set(x - ox, w.y - HALL_ELEVATION - (1 - Math.abs(Math.cos(w.phase))) * swing * 0.06, z - oz), _q.setFromEuler(_e.set(0, w.yaw, 0)), _s.setScalar(size));
    pose.setXYZW(i, w.phase, swing, rain ? 1 : 0, 0);
    if (rain) {
      ms.umbrellas.setColorAt(ms.umbrellas.count, colorOf(w.umbrella));
      ms.umbrellas.setMatrixAt(ms.umbrellas.count++, _m);
    }
  }
  mesh.setMatrixAt(i, _m);
  [w.top, w.legs, w.skin, w.hair].forEach((hex, k) => { _c.copy(colorOf(hex)); colors[k].setXYZ(i, _c.r, _c.g, _c.b); });
  _m.makeScale(0.95 * size, 1, 0.95 * size).setPosition(x - ox, w.y - HALL_ELEVATION + 0.03, z - oz);
  ms.shadows.setMatrixAt(ms.shadows.count++, _m);
}

interface Props { active: boolean; drivingCarId: string | null }

/** Switched off, nothing of it is mounted */
export const Pedestrians: React.FC<Props> = (props) => (useSyncExternalStore(subscribePedestrians, arePedestriansOn) ? <People {...props} /> : null);

const People: React.FC<Props> = ({ active, drivingCarId }) => {
  const root = useRef<THREE.Group>(null);
  const meshes = useRef<Meshes | null>(null);
  const limit = useMemo(() => (detectMobileDevice() ? MAX_MOBILE : MAX), []);
  useEffect(() => () => { clearPedestrians(); meshes.current?.dispose(); meshes.current = null; }, []);

  useFrame(({ camera }, delta) => {
    if (!root.current) return;
    // On an exam and in a round of "Kameleon" the streets have to be as everybody expects them
    if (!active || !cityState.awake || isInRound() || isInExam()) {
      if (walkers.length) clearPedestrians();
      root.current.visible = false;
      return;
    }
    if (isWorldFrozen()) return;
    root.current.visible = true;
    if (!meshes.current) {
      // The traffic may be switched off, and they look at the lights all the same
      loadSignals().catch(() => undefined);
      meshes.current = makeMeshes();
      root.current.add(...meshes.current.all);
    }
    const { x, z } = camera.position;
    camera.getWorldDirection(_forward);
    stepPedestrians(x, z, _forward.x, _forward.z, limit, drivingCarId, Math.min(delta, 0.1));

    const ms = meshes.current;
    const [ox, oz] = [Math.round(x / GRID) * GRID, Math.round(z / GRID) * GRID];
    root.current.position.set(ox, 0, oz);
    ms.all.forEach((m) => { m.count = 0; });
    const now = performance.now();
    const rain = ENV.precipKind === 'rain' && ENV.precip > 0.25;
    for (const w of walkers) draw(w, ms, ox, oz, rain, now);
    ms.all.forEach((m) => { m.visible = m.count > 0; if (m.visible) m.instanceMatrix.needsUpdate = true; });
    ms.people.forEach((p) => { p.pose.needsUpdate = true; p.colors.forEach((c) => { c.needsUpdate = true; }); });
    ms.umbrellas.instanceColor!.needsUpdate = true;
    if (import.meta.env.DEV) (window as unknown as { __walkers?: unknown }).__walkers = walkers;
  });

  return <group ref={root} name="pedestrians" />;
};
