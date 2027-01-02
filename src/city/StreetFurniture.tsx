import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { merged, painted } from '../traffic/trafficModels';
import { HALL_ELEVATION } from '../utils/geometry';
import { detectMobileDevice } from '../utils/mobileControls';
import { isInMountains } from './bounds';
import { cityState } from './CityTiles';
import type { Posts } from './lampPosts';
import { cityHeightAt, subscribeCityGround } from './cityWorld';
import { furniture } from './furniture';
import { signs } from './signs';
import { knockPosts, type KnockProps } from './knockPosts';

/** Draws the benches, litter bins and road signs near the player, one instanced mesh per kind */
const MAX = 256;
/** Too small to be seen beyond this (m) */
const REACH = 130;
const REACH_MOBILE = 70;
/** Laid out afresh after this much moving (m) */
const MOVE = 10;
/** The meshes stand this near the player: metres 20 km from the origin are too coarse for the GPU */
const GRID = 256;

const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string, tilt = 0): THREE.BufferGeometry =>
  painted(new THREE.BoxGeometry(w, h, d).rotateX(tilt).translate(x, y, z), color);

/** Models in the order of FURNITURE. A bench is 1.8 m wide along X and looks along +Z */
function models(): THREE.BufferGeometry[] {
  const [wood, dark, iron, stone, green] = ['#8a5a34', '#7a4e2c', '#2b2f31', '#a5a29a', '#2f4a3a'];
  const slats = (n: number, y: number, w: number) => Array.from({ length: n }, (_, i) => box(1.8, 0.04, w, 0, y, (i - (n - 1) / 2) * (w + 0.025), i % 2 ? dark : wood));
  const ends = [-0.68, 0.68];
  return [
    merged([
      ...slats(4, 0.45, 0.095),
      ...[0.62, 0.78].map((y, i) => box(1.8, 0.11, 0.035, 0, y, -0.25 - i * 0.045, i ? dark : wood, -0.25)),
      ...ends.flatMap((x) => [box(0.05, 0.43, 0.05, x, 0.215, 0.18, iron), box(0.05, 0.88, 0.05, x, 0.43, -0.26, iron, -0.12), box(0.05, 0.04, 0.46, x, 0.41, -0.02, iron)]),
    ]),
    merged([
      ...slats(4, 0.45, 0.095),
      ...ends.flatMap((x) => [box(0.06, 0.41, 0.06, x, 0.205, 0.15, iron), box(0.06, 0.41, 0.06, x, 0.205, -0.15, iron), box(0.06, 0.04, 0.44, x, 0.41, 0, iron)]),
    ]),
    merged([...slats(3, 0.47, 0.14), ...ends.map((x) => box(0.3, 0.45, 0.46, x, 0.225, 0, stone))]),
    merged([
      painted(new THREE.CylinderGeometry(0.2, 0.17, 0.55, 10, 1).translate(0, 0.6, 0), green),
      painted(new THREE.CylinderGeometry(0.03, 0.03, 0.34, 6).translate(0, 0.17, 0), iron),
      painted(new THREE.CylinderGeometry(0.21, 0.21, 0.03, 10).translate(0, 0.98, 0), iron),
      ...[-0.19, 0.19].map((x) => box(0.02, 0.12, 0.03, x, 0.92, 0, iron)),
    ]),
    merged([
      painted(new THREE.CylinderGeometry(0.27, 0.25, 0.72, 8).translate(0, 0.36, 0), stone),
      painted(new THREE.CylinderGeometry(0.2, 0.24, 0.1, 8).translate(0, 0.77, 0), iron),
    ]),
  ];
}

/** D-6, pedestrian crossing: a blue plate with somebody walking over stripes on a white triangle. Looks along +Z */
function crossingSign(): THREE.BufferGeometry {
  const [blue, white, black, steel] = ['#1450a0', '#eef0f0', '#1b1c1e', '#9aa0a3'];
  const flat = (points: number[][], z: number, color: string) => painted(new THREE.ShapeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)))).translate(0, 2.55, z), color);
  const stroke = (ax: number, ay: number, bx: number, by: number, w: number) => {
    const l = Math.hypot(bx - ax, by - ay);
    const [nx, ny] = [((ay - by) / l) * w, ((bx - ax) / l) * w];
    return flat([[ax - nx, ay - ny], [bx - nx, by - ny], [bx + nx, by + ny], [ax + nx, ay + ny]], 0.052, black);
  };
  return merged([
    painted(new THREE.CylinderGeometry(0.03, 0.03, 2.85, 6).translate(0, 1.42, 0), steel),
    box(0.62, 0.62, 0.012, 0, 2.55, 0.038, steel),
    flat([[-0.305, -0.305], [0.305, -0.305], [0.305, 0.305], [-0.305, 0.305]], 0.046, blue),
    flat([[-0.25, -0.21], [0.25, -0.21], [0, 0.24]], 0.049, white),
    // Head, body, arms, legs, stripes
    painted(new THREE.CircleGeometry(0.026, 8).translate(0.005, 2.65, 0.052), black),
    stroke(0, 0.065, -0.005, -0.04, 0.018), stroke(0, 0.05, 0.06, 0, 0.009), stroke(0, 0.05, -0.055, 0.005, 0.009),
    stroke(-0.005, -0.035, 0.05, -0.135, 0.012), stroke(-0.005, -0.035, -0.06, -0.13, 0.012),
    ...[-0.15, -0.075, 0, 0.075, 0.15].map((x) => stroke(x - 0.012, -0.19, x + 0.012, -0.155, 0.018)),
  ]);
}

/** What is drawn, in the order of its kinds */
const SORTS = [{ posts: furniture, models }, { posts: signs, models: () => [crossingSign()] }];

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _lean = new THREE.Quaternion();
const _axis = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);

function layOut(posts: Posts, meshes: THREE.InstancedMesh[], x: number, z: number, ox: number, oz: number, reach: number, now: number): void {
  meshes.forEach((m) => { m.count = 0; });
  posts.some(x - reach, z - reach, x + reach, z + reach, (l, i) => {
    const [px, pz, yaw, kind] = [l[i], l[i + 1], l[i + 3], l[i + 4]];
    const mesh = meshes[kind];
    if (mesh.count >= MAX || Math.hypot(px - x, pz - z) > reach) return false;
    // The file knows the terrain, not the raised pavements
    let y = cityHeightAt(px, pz, l[i + 2]) - HALL_ELEVATION;
    _q.setFromAxisAngle(UP, yaw);
    const lean = posts.lean(px, pz, now);
    if (lean) {
      // It rolls over its edge, not through the ground
      const { radius, half } = posts.shapes[kind];
      y += Math.sin(lean.angle) * (radius + half * Math.abs(Math.sin(lean.yaw - yaw)));
      _q.premultiply(_lean.setFromAxisAngle(_axis.set(Math.cos(lean.yaw), 0, -Math.sin(lean.yaw)), lean.angle));
    }
    mesh.setMatrixAt(mesh.count++, _m.compose(_p.set(px - ox, y, pz - oz), _q, ONE));
    return false;
  });
  meshes.forEach((m) => { m.instanceMatrix.needsUpdate = true; m.visible = m.count > 0; });
}

export const StreetFurniture: React.FC<KnockProps> = (props) => {
  const root = useRef<THREE.Group>(null);
  const meshes = useRef<THREE.InstancedMesh[][] | null>(null);
  const reach = useMemo(() => (detectMobileDevice() ? REACH_MOBILE : REACH), []);
  const laid = useRef({ x: NaN, z: NaN, moving: false, down: 0 });

  // Tiles bring the height of the pavements with them
  useEffect(() => subscribeCityGround(() => { laid.current.x = NaN; }), []);
  useEffect(() => () => {
    meshes.current?.flat().forEach((m) => { m.removeFromParent(); m.geometry.dispose(); m.dispose(); });
    (meshes.current?.[0][0].material as THREE.Material | undefined)?.dispose();
    meshes.current = null;
  }, []);

  useFrame(({ camera }) => {
    if (!root.current) return;
    const { x, z } = camera.position;
    const awake = cityState.awake && !isInMountains(x, z);
    root.current.visible = awake;
    if (!awake) return;
    SORTS.forEach(({ posts }) => posts.load(false, x, z));
    if (!SORTS.some(({ posts }) => posts.ready)) return;
    if (!meshes.current) {
      const paint = new THREE.MeshLambertMaterial({ vertexColors: true });
      meshes.current = SORTS.map((sort) => sort.models().map((g) => {
        const m = new THREE.InstancedMesh(g, paint, MAX);
        m.frustumCulled = false;
        m.raycast = () => undefined;
        return m;
      }));
      root.current.add(...meshes.current.flat());
    }
    const now = performance.now() / 1000;
    SORTS.forEach(({ posts }) => knockPosts(posts, props, camera.position, now));
    const l = laid.current;
    const moving = SORTS.some(({ posts }) => posts.moving(now));
    // Also once a list has arrived
    const down = SORTS.reduce((n, { posts }) => n + posts.fallen.size + (posts.ready ? 1e6 : 0), 0);
    if (Math.hypot(x - l.x, z - l.z) < MOVE && !moving && !l.moving && l.down === down) return;
    const [ox, oz] = [Math.round(x / GRID) * GRID, Math.round(z / GRID) * GRID];
    root.current.position.set(ox, 0, oz);
    SORTS.forEach(({ posts }, i) => layOut(posts, meshes.current![i], x, z, ox, oz, reach, now));
    Object.assign(l, { x, z, moving, down });
  });

  return <group ref={root} name="street-furniture" />;
};
