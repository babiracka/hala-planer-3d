import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { cityState } from '../city/CityTiles';
import { cityHeightAt } from '../city/cityWorld';
import { makeGradientTexture } from '../components/NightLights';
import { isWorldFrozen } from '../photo/photoState';
import { softLight } from '../utils/nightLight';
import { ENV } from '../utils/envState';
import { HALL_ELEVATION } from '../utils/geometry';
import { detectMobileDevice } from '../utils/mobileControls';
import { AMBER, GREEN, lightAt, RED, RED_AMBER, walkAt, type Head } from './signalPlan';
import { loadSignals, signals } from './signals';
import { merged, painted } from './trafficModels';
import { trafficClock } from './trafficSim';

/**
 * Draws the traffic lights around the player, also with the traffic switched off. Everything is instanced: the posts
 * are laid out when the player has moved on, the lit lenses a few times a second. No real lights.
 */
const MAX = 420;
const REACH = 280;
const REACH_MOBILE = 160;
/** Those for people on foot are small */
const REACH_WALK = 90;
const MOVE = 12;
/** Laid out again this often anyway: the pavement under a post may have loaded since */
const RELAY_MS = 3000;
const LENS_MS = 150;
/** The meshes stand this near the player: metres 20 km from the origin are too coarse for the GPU */
const GRID = 256;
/** Middle of the housing on the post, on the arm, and for people on foot (m) */
const LOW = 2.75;
const HIGH = 5.55;
const WALK = 2.35;

const COLOR = { red: new THREE.Color(2.2, 0.08, 0.05), amber: new THREE.Color(2.2, 1.0, 0.06), green: new THREE.Color(0.08, 1.9, 0.75) };
const DARK = { red: '#3a0d0b', amber: '#3a2a0a', green: '#0a2e20' };

function housing(lenses: Array<[y: number, color: string]>, w: number, h: number, r: number): THREE.BufferGeometry {
  return merged([
    painted(new THREE.BoxGeometry(w, h, 0.2), '#17191b'),
    ...lenses.flatMap(([y, color]) => [
      painted(new THREE.CircleGeometry(r, 10).translate(0, y, 0.104), color),
      // Visor
      painted(new THREE.CylinderGeometry(r * 1.12, r * 1.12, 0.17, 8, 1, true, Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).rotateZ(Math.PI / 2).translate(0, y, 0.18), '#17191b'),
    ]),
  ]);
}

function makeMeshes() {
  const paint = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const lit = new THREE.MeshBasicMaterial({ toneMapped: false });
  const steel = '#6f7679';
  const make = (g: THREE.BufferGeometry, m: THREE.Material, max: number) => {
    const mesh = new THREE.InstancedMesh(g, m, max);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.raycast = () => undefined;
    return mesh;
  };
  const pole = (h: number, r: number) => merged([painted(new THREE.CylinderGeometry(r * 0.85, r, h, 7).translate(0, h / 2, 0), steel), painted(new THREE.CylinderGeometry(r * 1.7, r * 1.7, 0.25, 7).translate(0, 0.125, 0), steel)]);
  const posts = make(pole(3.3, 0.055), paint, MAX);
  const masts = make(pole(6.05, 0.1), paint, MAX);
  // One metre long, towards the street (-X)
  const arms = make(painted(new THREE.CylinderGeometry(0.05, 0.07, 1, 6).rotateZ(Math.PI / 2).translate(-0.5, 5.95, 0), steel), paint, MAX);
  const cars = make(housing([[0.3, DARK.red], [0, DARK.amber], [-0.3, DARK.green]], 0.34, 0.98, 0.115), paint, MAX * 2);
  const walks = make(housing([[0.14, DARK.red], [-0.14, DARK.green]], 0.28, 0.6, 0.1), paint, MAX);
  const lenses = make(new THREE.CircleGeometry(1, 10), lit, MAX * 3);
  lenses.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 9), 3);
  const glow = makeGradientTexture('pool');
  const dots = new THREE.BufferGeometry();
  dots.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX * 9), 3));
  dots.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX * 9), 3));
  const haze = softLight(new THREE.PointsMaterial({ map: glow, size: 1.5, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  const halos = new THREE.Points(dots, haze);
  halos.frustumCulled = false;
  halos.renderOrder = 3;
  halos.raycast = () => undefined;
  const fixed = [posts, masts, arms, cars, walks];
  return {
    posts, masts, arms, cars, walks, lenses, halos, haze, fixed, all: [...fixed, lenses, halos],
    dispose: () => {
      [...fixed, lenses].forEach((m) => { m.removeFromParent(); m.geometry.dispose(); m.dispose(); });
      halos.removeFromParent();
      [dots, paint, lit, glow, haze].forEach((d) => d.dispose());
    },
  };
}
type Meshes = ReturnType<typeof makeMeshes>;

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

function put(mesh: THREE.InstancedMesh, h: Head, ox: number, oz: number, right: number, up: number, front: number, sx = 1, sy = 1, sz = 1): void {
  if (mesh.count >= mesh.instanceMatrix.count) return;
  const [c, s] = [Math.cos(h.yaw), Math.sin(h.yaw)];
  _m.compose(_p.set(h.x - ox + right * c + front * s, h.y - HALL_ELEVATION + up, h.z - oz - right * s + front * c), _q.setFromAxisAngle(UP, h.yaw), _s.set(sx, sy, sz));
  mesh.setMatrixAt(mesh.count++, _m);
}

export const TrafficSignals: React.FC = () => {
  const root = useRef<THREE.Group>(null);
  const meshes = useRef<Meshes | null>(null);
  const mobile = useMemo(detectMobileDevice, []);
  const laid = useRef({ x: NaN, z: NaN, ox: 0, oz: 0, next: 0, relay: 0, clock: NaN });
  const here = useRef<Head[]>([]);

  useEffect(() => () => { meshes.current?.dispose(); meshes.current = null; }, []);

  useFrame(({ camera }) => {
    if (!root.current) return;
    if (!cityState.awake) {
      meshes.current?.all.forEach((m) => { m.visible = false; });
      laid.current.x = NaN;
      return;
    }
    const data = signals();
    if (!data) { loadSignals().catch(() => undefined); return; }
    if (!meshes.current) { meshes.current = makeMeshes(); root.current.add(...meshes.current.all); }
    const ms = meshes.current;
    const l = laid.current;
    const { x, z } = camera.position;
    const now = performance.now();
    if (now > l.relay || !(Math.hypot(x - l.x, z - l.z) < MOVE)) {
      Object.assign(l, { x, z, ox: Math.round(x / GRID) * GRID, oz: Math.round(z / GRID) * GRID, next: 0, relay: now + RELAY_MS });
      root.current.position.set(l.ox, 0, l.oz);
      const reach = mobile ? REACH_MOBILE : REACH;
      here.current = data.heads.filter((h) => Math.abs(h.x - x) < reach && Math.abs(h.z - z) < reach && Math.hypot(h.x - x, h.z - z) < (h.arm < 0 ? REACH_WALK : reach)).slice(0, MAX)
        .map((h) => ({ ...h, y: cityHeightAt(h.x, h.z, h.y) }));
      ms.fixed.forEach((m) => { m.count = 0; });
      for (const h of here.current) {
        put(h.arm > 0 ? ms.masts : ms.posts, h, l.ox, l.oz, 0, 0, 0);
        if (h.arm < 0) { put(ms.walks, h, l.ox, l.oz, 0, WALK, 0.14); continue; }
        put(ms.cars, h, l.ox, l.oz, 0, LOW, 0.18);
        if (h.arm > 0) { put(ms.arms, h, l.ox, l.oz, 0, 0, 0, h.arm); put(ms.cars, h, l.ox, l.oz, -h.arm + 0.2, HIGH, 0.14); }
      }
      ms.fixed.forEach((m) => { m.visible = m.count > 0; m.instanceMatrix.needsUpdate = true; });
    }
    if (now < l.next) return;
    l.next = now + LENS_MS;
    // Alone in photo mode the lights stay as they are, but the camera may fly on to others
    if (!isWorldFrozen() || Number.isNaN(l.clock)) l.clock = trafficClock();
    const clock = l.clock;
    const at = ms.halos.geometry.attributes.position as THREE.BufferAttribute;
    const tint = ms.halos.geometry.attributes.color as THREE.BufferAttribute;
    ms.lenses.count = 0;
    const lens = (h: Head, right: number, up: number, front: number, r: number, color: THREE.Color): void => {
      const i = ms.lenses.count;
      put(ms.lenses, h, l.ox, l.oz, right, up, front + 0.112, r, r, 1);
      if (ms.lenses.count === i) return;
      ms.lenses.setColorAt(i, color);
      at.setXYZ(i, _p.x + Math.sin(h.yaw) * 0.12, _p.y, _p.z + Math.cos(h.yaw) * 0.12);
      tint.setXYZ(i, color.r / 2.2, color.g / 2.2, color.b / 2.2);
    };
    for (const h of here.current) {
      const j = data.junctions[h.junction];
      if (h.arm < 0) {
        const w = walkAt(j, h.group, clock);
        if (w === 0) lens(h, 0, WALK + 0.14, 0.14, 0.09, COLOR.red);
        else if (w === 1 || clock % 1 < 0.5) lens(h, 0, WALK - 0.14, 0.14, 0.09, COLOR.green);
        continue;
      }
      const light = lightAt(j, h.group, clock);
      for (const high of h.arm > 0 ? [false, true] : [false]) {
        const [right, up, front] = high ? [-h.arm + 0.2, HIGH, 0.14] : [0, LOW, 0.18];
        if (light === RED || light === RED_AMBER) lens(h, right, up + 0.3, front, 0.115, COLOR.red);
        if (light === AMBER || light === RED_AMBER) lens(h, right, up, front, 0.115, COLOR.amber);
        if (light === GREEN) lens(h, right, up - 0.3, front, 0.115, COLOR.green);
      }
    }
    ms.lenses.visible = ms.halos.visible = ms.lenses.count > 0;
    ms.lenses.instanceMatrix.needsUpdate = true;
    if (ms.lenses.instanceColor) ms.lenses.instanceColor.needsUpdate = true;
    ms.halos.geometry.setDrawRange(0, ms.lenses.count);
    at.needsUpdate = tint.needsUpdate = true;
    ms.haze.opacity = 0.3 + 0.5 * ENV.palette.lamps;
    if (import.meta.env.DEV) (window as unknown as { __signals?: unknown }).__signals = { data, ms, clock: trafficClock, lightAt };
  });

  return <group ref={root} name="traffic-signals" />;
};
