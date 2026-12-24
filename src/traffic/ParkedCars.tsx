import React, { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { cityState } from '../city/CityTiles';
import { clearParkedFor, forParkedNear, parkedVersion, setParkedOn, type ParkedCar } from '../city/parkedCars';
import { lamps } from '../city/lampPosts';
import { furniture } from '../city/furniture';
import { makeGradientTexture } from '../components/NightLights';
import type { SceneObject } from '../types';
import { ENV } from '../utils/envState';
import { HALL_ELEVATION } from '../utils/geometry';
import { detectMobileDevice } from '../utils/mobileControls';
import { COLORS, merged, MODELS, slab } from './trafficModels';
import { loadTrafficPack, trafficMaterial, type TrafficBody } from './trafficPack';
import { isTrafficOn, subscribeTraffic } from './trafficSettings';

/**
 * Draws the cars on the car parks: the nearest with the models of the traffic, the rest as a simple shape that
 * passes for a car from there. They stand still, so the lists are only made again when the player has moved on.
 */
const NEAR = 110;
const NEAR_MOBILE = 30;
const FAR = 400;
const FAR_MOBILE = 120;
const REACH = 260;
const REACH_MOBILE = 150;
/** Made again after so many metres */
const STEP = 5;

/** 1.8 x 4.5 m, white where the paint goes */
const shape = (): THREE.BufferGeometry => merged([
  slab([[-2.25, 0.25], [2.25, 0.25], [2.25, 0.7], [1.2, 0.95], [-2.1, 0.98], [-2.25, 0.8]], 1.8, '#ffffff'),
  slab([[-1.9, 0.95], [1.1, 0.93], [0.35, 1.38], [-1.35, 1.4]], 1.6, '#20262c'),
  slab([[-1.4, 1.38], [0.38, 1.36], [0.3, 1.45], [-1.25, 1.46]], 1.5, '#ffffff'),
  ...[-1.4, 1.4].map((z) => slab([[z - 0.32, 0], [z + 0.32, 0], [z + 0.32, 0.6], [z - 0.32, 0.6]], 1.82, '#17191c')),
]);

function makeMeshes(pack: TrafficBody[], near: number, far: number) {
  const make = (g: THREE.BufferGeometry, m: THREE.Material, count: number, painted: boolean) => {
    const mesh = new THREE.InstancedMesh(g, m, count);
    if (painted) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
    mesh.count = 0;
    // All around the player: always some in view
    mesh.frustumCulled = false;
    mesh.raycast = () => {};
    return mesh;
  };
  /** By model, made when the first one is needed */
  const bodies = new Map<number, THREE.InstancedMesh>();
  const root = new THREE.Group();
  const body = (model: number): THREE.InstancedMesh => {
    let mesh = bodies.get(model);
    if (!mesh) {
      // Shares the vertices with the traffic; the lamps are its own, and dark
      const g = new THREE.BufferGeometry();
      const { geometry, map } = pack[model];
      for (const name of ['position', 'normal', 'uv', 'mark']) g.setAttribute(name, geometry.getAttribute(name));
      g.setIndex(geometry.index);
      g.setAttribute('lamps', new THREE.InstancedBufferAttribute(new Float32Array(near * 3), 3));
      mesh = make(g, trafficMaterial(map), near, true);
      bodies.set(model, mesh);
      root.add(mesh);
    }
    return mesh;
  };
  const simple = make(shape(), new THREE.MeshLambertMaterial({ vertexColors: true }), far, true);
  const pool = makeGradientTexture('pool');
  const shade = new THREE.MeshBasicMaterial({ color: '#000000', map: pool, transparent: true, opacity: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const shadows = make(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), shade, near + far, false);
  shadows.renderOrder = 1;
  root.add(simple, shadows);
  return {
    root, bodies, body, simple, shadows,
    dispose: () => {
      for (const m of [...bodies.values(), simple, shadows]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose(); }
      pool.dispose();
    },
  };
}
type Meshes = ReturnType<typeof makeMeshes>;

const paints = COLORS.map((c) => new THREE.Color(c));
const _car = new THREE.Matrix4();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _p = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1);

function fill(meshes: Meshes, cars: ParkedCar[], near: number, x: number, z: number): void {
  const all = [...meshes.bodies.values(), meshes.simple, meshes.shadows];
  all.forEach((m) => { m.count = 0; });
  // Close to them: metres 20 km from the origin are too coarse for the GPU
  meshes.root.position.set(x, 0, z);
  cars.forEach((c, i) => {
    const { width, length } = MODELS[c.model];
    _car.compose(_p.set(c.x - x, c.y - HALL_ELEVATION, c.z - z), _q.setFromEuler(_e.set(c.pitch, c.yaw, 0)), _one);
    const mesh = i < near ? meshes.body(c.model) : meshes.simple;
    if (i < near) mesh.setMatrixAt(mesh.count, _car);
    else mesh.setMatrixAt(mesh.count, _m.makeScale(width / 1.8, 1, length / 4.5).premultiply(_car));
    mesh.setColorAt(mesh.count++, paints[c.color]);
    meshes.shadows.setMatrixAt(meshes.shadows.count++, _m.makeScale(width * 1.55, 1, length * 1.3).setPosition(0, 0.03, 0).premultiply(_car));
  });
  for (const m of [...meshes.bodies.values(), meshes.simple, meshes.shadows]) {
    m.visible = m.count > 0;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }
}

/** Off together with the traffic: then nothing of it is mounted */
export const ParkedCars: React.FC<{ objects: SceneObject[] }> = (props) => (useSyncExternalStore(subscribeTraffic, isTrafficOn) ? <Parked {...props} /> : null);

const Parked: React.FC<{ objects: SceneObject[] }> = ({ objects }) => {
  const root = useRef<THREE.Group>(null);
  const meshes = useRef<Meshes | null>(null);
  const pack = useRef<TrafficBody[] | null>(null);
  const asked = useRef(-Infinity);
  const last = useRef({ x: NaN, z: NaN, version: -1, cleared: '' as unknown, reach: 0 });
  const [near, far, reach] = useMemo(() => (detectMobileDevice() ? [NEAR_MOBILE, FAR_MOBILE, REACH_MOBILE] : [NEAR, FAR, REACH]), []);

  useEffect(() => () => { setParkedOn(false); meshes.current?.dispose(); meshes.current = null; }, []);
  // The players' cars or the lamps are others now
  const stale = useRef(true);
  useEffect(() => { stale.current = true; }, [objects]);

  useFrame(({ camera }) => {
    if (!root.current) return;
    root.current.visible = cityState.awake;
    if (!cityState.awake) return;
    if (!pack.current) {
      if (performance.now() - asked.current > 10_000) {
        asked.current = performance.now();
        loadTrafficPack().then((p) => { pack.current = p; }, (e) => console.warn('[parked]', e));
      }
      return;
    }
    if (!meshes.current) {
      meshes.current = makeMeshes(pack.current, near, far);
      root.current.add(meshes.current.root);
      setParkedOn(true);
    }
    const { x, z } = camera.position;
    const l = last.current;
    const posts = `${lamps.ready}${furniture.ready}`;
    if (stale.current || l.cleared !== posts || l.version !== parkedVersion()) {
      stale.current = false;
      l.cleared = posts;
      clearParkedFor(objects);
    }
    const seen = Math.min(reach, ENV.palette.fogFar);
    if (l.version === parkedVersion() && Math.hypot(x - l.x, z - l.z) < STEP && Math.abs(seen - l.reach) < 20) return;
    Object.assign(l, { x, z, version: parkedVersion(), reach: seen });
    const found: Array<{ c: ParkedCar; d: number }> = [];
    forParkedNear(x, z, seen, (c) => { found.push({ c, d: Math.hypot(c.x - x, c.z - z) }); });
    found.sort((a, b) => a.d - b.d);
    fill(meshes.current, found.slice(0, near + far).map((f) => f.c), near, Math.round(x), Math.round(z));
    if (import.meta.env.DEV) (window as unknown as { __parked?: unknown }).__parked = { found, meshes: meshes.current };
  });

  return <group ref={root} name="parked" />;
};
