import React, { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { cityState } from '../city/CityTiles';
import { isWorldFrozen, photo } from '../photo/photoState';
import { additive, makeGradientTexture } from '../components/NightLights';
import { ENV } from '../utils/envState';
import { HALL_ELEVATION } from '../utils/geometry';
import { detectMobileDevice } from '../utils/mobileControls';
import { lampGeometry } from './trafficModels';
import { isTrafficOn, subscribeTraffic } from './trafficSettings';
import { blocksTrack, trafficClock } from './trafficSim';
import { FREIGHT_COLORS, partGeometry, PARTS, transitMaterial } from './transitModels';
import { clearTransit, freeTrack, loadTransit, stepTransit, transitServices, vehicles, type TransitBody, type TransitVehicle } from './transitSim';
import { playTransit, silenceTransit } from './transitSound';

/** Draws the trams and trains, one InstancedMesh per kind of car; like the street traffic without real lights or cast shadows */
const MAX = 72;
/** The meshes stand this near the player: metres 20 km from the origin are too coarse for the GPU */
const GRID = 256;

const _m = new THREE.Matrix4();
const _car = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const _c = new THREE.Color();
const _forward = new THREE.Vector3();
const PLAIN = new THREE.Color('#ffffff');
const tints = FREIGHT_COLORS.map((c) => new THREE.Color(c));

function makeMeshes() {
  const glow = { value: 0 };
  const paint = transitMaterial(glow);
  const lamp = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const pool = makeGradientTexture('pool');
  const beam = makeGradientTexture('beam');
  const shade = new THREE.MeshBasicMaterial({ color: '#000000', map: pool, transparent: true, opacity: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const light = additive(beam, '#fff0d0');
  const make = (g: THREE.BufferGeometry, m: THREE.Material, colors: boolean, order = 0) => {
    const mesh = new THREE.InstancedMesh(g, m, MAX);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (colors) {
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3).fill(1), 3);
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    }
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    return mesh;
  };
  const parts = PARTS.map((p) => make(partGeometry(p), paint, true));
  const lamps = make(lampGeometry(), lamp, true);
  const shadows = make(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), shade, false, 1);
  const beams = make(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, 0, 0.5), light, false, 2);
  const all = [...parts, lamps, shadows, beams];
  return {
    parts, lamps, shadows, beams, all, glow, light,
    dispose: () => {
      all.forEach((m) => { m.removeFromParent(); m.geometry.dispose(); m.dispose(); });
      [paint, lamp, shade, light, pool, beam].forEach((d) => d.dispose());
    },
  };
}
type Meshes = ReturnType<typeof makeMeshes>;

/** In the axes of the car */
function put(mesh: THREE.InstancedMesh, y: number, z: number, sx: number, sy: number, sz: number, color?: THREE.Color): void {
  if (mesh.count >= MAX) return;
  if (color) mesh.setColorAt(mesh.count, color);
  _m.makeScale(sx, sy, sz).setPosition(0, y, z).premultiply(_car);
  mesh.setMatrixAt(mesh.count++, _m);
}

function draw(v: TransitVehicle, b: TransitBody, i: number, ms: Meshes, ox: number, oz: number, night: number): void {
  _car.compose(_p.set(b.x - ox, b.y - HALL_ELEVATION, b.z - oz), _q.setFromEuler(_e.set(b.pitch, b.yaw, b.roll)), _s);
  put(ms.shadows, 0.04, 0, b.width * 1.5, 1, b.length * 1.12);
  const [y, x, back] = v.lamp;
  if (i === 0) {
    put(ms.lamps, y, b.length / 2 + 0.01 - back, x, 1.3, 1, _c.setScalar(1 + night));
    if (night > 0.02 && b.dist < 260) put(ms.beams, 0.07, b.length / 2, 5.5, 1, 22);
  }
  if (i === v.bodies.length - 1) put(ms.lamps, y, -b.length / 2 - 0.01 + back, x, 1, 1, _c.setRGB(0.7 + night, 0.02, 0.02));
  if (b.back) _car.multiply(_m.makeRotationY(Math.PI));
  put(ms.parts[b.part], 0, 0, 1, 1, 1, b.color < 0 ? PLAIN : tints[b.color]);
}

/** Goes with the switch of the street traffic: off, nothing of it is mounted */
export const Transit: React.FC = () => (useSyncExternalStore(subscribeTraffic, isTrafficOn) ? <Running /> : null);

const Running: React.FC = () => {
  const root = useRef<THREE.Group>(null);
  const meshes = useRef<Meshes | null>(null);
  const mobile = useMemo(detectMobileDevice, []);
  const warning = useRef({ next: 0, on: false });

  useEffect(() => () => { clearTransit(); silenceTransit(); meshes.current?.dispose(); meshes.current = null; }, []);

  // Before the street traffic, which looks at where the trams are
  useFrame(({ camera }) => {
    if (!root.current) return;
    if (!cityState.awake) {
      if (vehicles.size) { clearTransit(); silenceTransit(); }
      meshes.current?.all.forEach((m) => { m.visible = false; });
      return;
    }
    loadTransit();
    const { x, z } = camera.position;
    const far = ENV.palette.fogFar;
    // Alone in photo mode: trams and trains wait, in silence, then are back on their timetable
    const frozen = isWorldFrozen();
    if (!frozen) stepTransit(trafficClock(), x, z, far, mobile);
    if (!vehicles.size && !meshes.current) return;
    if (!meshes.current) { meshes.current = makeMeshes(); root.current.add(...meshes.current.all); }
    const ms = meshes.current;
    const ox = Math.round(x / GRID) * GRID;
    const oz = Math.round(z / GRID) * GRID;
    root.current.position.set(ox, 0, oz);
    camera.getWorldDirection(_forward);
    const night = ENV.palette.lamps;
    ms.glow.value = night * 0.95;
    ms.light.opacity = 0.5 * night;
    ms.all.forEach((m) => { m.count = 0; });
    let nearest: TransitVehicle | null = null;
    vehicles.forEach((v) => {
      if (!nearest || v.dist < nearest.dist) nearest = v;
      v.bodies.forEach((b, i) => {
        // Behind the camera or in the fog. The photo camera looks where it likes, so there only the fog counts
        const behind = !photo.active && (b.x - x) * _forward.x + (b.z - z) * _forward.z < -b.length - 25;
        if (!b.here || b.dist > far + 20 || behind) return;
        draw(v, b, i, ms, ox, oz, night);
      });
    });
    ms.all.forEach((m) => {
      m.visible = m.count > 0;
      if (!m.visible) return;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    });
    const w = warning.current;
    const now = performance.now();
    if (now > w.next) {
      w.next = now + 200;
      const v = nearest as TransitVehicle | null;
      const reach = v?.kind === 'tram' ? 38 : 190;
      w.on = !!v && v.dist < reach + 20 && v.at.v > 0.5 && freeTrack(v, reach, blocksTrack) < reach;
    }
    if (frozen) silenceTransit();
    else playTransit(nearest, w.on);
    if (import.meta.env.DEV) (window as unknown as { __transit?: unknown }).__transit = { vehicles, services: transitServices(), clock: trafficClock };
  });

  return <group ref={root} name="transit" />;
};
