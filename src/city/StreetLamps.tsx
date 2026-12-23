import React, { MutableRefObject, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { CATALOG, type SceneObject } from '../types';
import { additive, makeGradientTexture } from '../components/NightLights';
import { merged, painted } from '../traffic/trafficModels';
import type { DriftFxFrameData } from '../utils/driftPhysics';
import { ENV } from '../utils/envState';
import { HALL_ELEVATION } from '../utils/geometry';
import { detectMobileDevice } from '../utils/mobileControls';
import type { RemoteCarLiveState } from '../utils/multiplayer';
import { bumpCar } from '../utils/playerKnockdown';
import { isInMountains } from './bounds';
import { cityState } from './CityTiles';
import { cityHeightAt, cityKerbAt } from './cityWorld';
import { LAMP, LAMP_SIZE } from './lampFormat';
import { fallen, fellLamps, lampsMove, lampsReady, leanOf, loadLamps, raiseLamps, someLamp, type MovingCar } from './lampPosts';

/**
 * Draws the street lamps around the player, instanced and without real lights: posts, glowing lamps, patches of
 * light on the ground close by, and a small halo all the way into the fog. By day only the posts are left.
 */
const MAX = 1200;
const MAX_POOLS = 160;
/** A post is thinner than a pixel beyond this (m) */
const POSTS = 330;
const POSTS_MOBILE = 180;
const POOLS = 170;
/** Everything is laid out afresh after this much driving (m) */
const MOVE = 12;
/** The meshes stand this near the player: metres 20 km from the origin are too coarse for the GPU */
const GRID = 256;

/** Colour of the light, and width of its patch on the ground (m) */
const LIGHT: ReadonlyArray<{ color: THREE.Color; pool: number; strength: number }> = [
  { color: new THREE.Color('#ffb868'), pool: 21, strength: 0.42 },
  { color: new THREE.Color('#ffe0b4'), pool: 30, strength: 0.46 },
  { color: new THREE.Color('#ffb055'), pool: 13, strength: 0.4 },
];

function tube(points: number[][], radius: number, color: string): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map(([y, z]) => new THREE.Vector3(0, y, z)));
  return painted(new THREE.TubeGeometry(curve, 5, radius, 5, false), color);
}
/** The post and its arm, which points along +Z */
function postGeometry(kind: number): THREE.BufferGeometry {
  const { height: h, arm } = LAMP_SIZE[kind];
  if (kind === LAMP.old) {
    const iron = '#23282a';
    return merged([
      painted(new THREE.CylinderGeometry(0.13, 0.19, 0.75, 8).translate(0, 0.375, 0), iron),
      painted(new THREE.CylinderGeometry(0.045, 0.07, h - 1.2, 7, 1, true).translate(0, 0.75 + (h - 1.2) / 2, 0), iron),
      painted(new THREE.CylinderGeometry(0.11, 0.06, 0.12, 7).translate(0, h - 0.42, 0), iron),
      painted(new THREE.BoxGeometry(0.62, 0.035, 0.035).translate(0, h - 0.75, 0), iron),
      painted(new THREE.ConeGeometry(0.27, 0.24, 6).translate(0, h + 0.33, 0), iron),
    ]);
  }
  const steel = kind === LAMP.tall ? '#868c90' : '#7a7f7c';
  const r = kind === LAMP.tall ? 0.1 : 0.075;
  return merged([
    painted(new THREE.CylinderGeometry(r * 0.75, r * 1.3, h - 0.5, 7, 1, true).translate(0, (h - 0.5) / 2, 0), steel),
    painted(new THREE.CylinderGeometry(r * 1.9, r * 1.9, 0.9, 7).translate(0, 0.45, 0), steel),
    tube([[h - 0.55, 0], [h - 0.05, 0.22], [h + 0.1, arm * 0.55], [h + 0.1, arm - 0.3]], r * 0.6, steel),
    painted(new THREE.BoxGeometry(0.3, 0.13, 0.8).translate(0, h + 0.1, arm), '#5c6163'),
  ]);
}
function bulbGeometry(kind: number): THREE.BufferGeometry {
  const { height: h, arm } = LAMP_SIZE[kind];
  return kind === LAMP.old
    ? painted(new THREE.CylinderGeometry(0.19, 0.12, 0.5, 6).translate(0, h - 0.04, 0), '#ffffff')
    : painted(new THREE.BoxGeometry(0.24, 0.05, 0.66).translate(0, h + 0.02, arm), '#ffffff');
}

function makeMeshes() {
  const paint = new THREE.MeshLambertMaterial({ vertexColors: true });
  const pool = makeGradientTexture('pool');
  const light = additive(pool, '#ffffff');
  const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const make = (g: THREE.BufferGeometry, m: THREE.Material, max: number, order = 0) => {
    const mesh = new THREE.InstancedMesh(g, m, max);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    mesh.raycast = () => undefined;
    return mesh;
  };
  const bulb = LIGHT.map(() => new THREE.MeshBasicMaterial({ toneMapped: false }));
  const posts = LAMP_SIZE.map((_, k) => make(postGeometry(k), paint, MAX));
  const bulbs = LAMP_SIZE.map((_, k) => make(bulbGeometry(k), bulb[k], MAX));
  const pools = make(flat, light, MAX_POOLS, 2);
  pools.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_POOLS * 3), 3);
  // Halos: one call for all of them, always facing the eye
  const dots = new THREE.BufferGeometry();
  dots.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX * 3), 3));
  dots.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX * 3), 3));
  const haze = new THREE.PointsMaterial({ map: pool, size: 3.2, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const halos = new THREE.Points(dots, haze);
  halos.frustumCulled = false;
  halos.renderOrder = 3;
  halos.raycast = () => undefined;
  const instanced = [...posts, ...bulbs, pools];
  return {
    posts, bulbs, pools, halos, bulb, light, haze, instanced, all: [...instanced, halos],
    dispose: () => {
      instanced.forEach((m) => { m.removeFromParent(); m.geometry.dispose(); m.dispose(); });
      halos.removeFromParent();
      [dots, paint, pool, light, haze, ...bulb].forEach((d) => d.dispose());
    },
  };
}
type Meshes = ReturnType<typeof makeMeshes>;

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const _q = new THREE.Quaternion();
const _lean = new THREE.Quaternion();
const _axis = new THREE.Vector3();
const _n = new THREE.Vector3();
const _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);

interface View { x: number; z: number; ox: number; oz: number; far: number; night: boolean; mobile: boolean; now: number }

function layOut(ms: Meshes, v: View): void {
  ms.instanced.forEach((m) => { m.count = 0; });
  const dots = ms.halos.geometry;
  const at = dots.attributes.position as THREE.BufferAttribute;
  const tint = dots.attributes.color as THREE.BufferAttribute;
  let halos = 0;
  const reach = v.night ? v.far : Math.min(v.far, POSTS);
  const posts = v.mobile ? POSTS_MOBILE : POSTS;
  someLamp(v.x - reach, v.z - reach, v.x + reach, v.z + reach, (l, i) => {
    const [x, z, yaw, kind] = [l[i], l[i + 1], l[i + 3], l[i + 4]];
    const d = Math.hypot(x - v.x, z - v.z);
    if (d > reach || halos >= MAX) return halos >= MAX;
    // The file knows the terrain and the bridges, not the raised pavements
    const y = l[i + 2] - HALL_ELEVATION + cityKerbAt(x, z);
    const { height, arm } = LAMP_SIZE[kind];
    const [dx, dz] = [Math.sin(yaw), Math.cos(yaw)];
    const lean = leanOf(x, z, v.now);
    if (d < posts) {
      _q.setFromAxisAngle(UP, yaw);
      if (lean) _q.premultiply(_lean.setFromAxisAngle(_axis.set(Math.cos(lean.yaw), 0, -Math.sin(lean.yaw)), lean.angle));
      _m.compose(_p.set(x - v.ox, y, z - v.oz), _q, ONE);
      const post = ms.posts[kind];
      post.setMatrixAt(post.count++, _m);
      if (!lean) { const bulb = ms.bulbs[kind]; bulb.setMatrixAt(bulb.count++, _m); }
    }
    if (!v.night || lean) return false; // one that lies there is out
    const { color, pool, strength } = LIGHT[kind];
    at.setXYZ(halos, x + dx * arm - v.ox, y + height, z + dz * arm - v.oz);
    tint.setXYZ(halos++, color.r, color.g, color.b);
    if (v.mobile || d > POOLS || ms.pools.count >= MAX_POOLS) return false;
    // On the ground below, tilted along with it
    const [cx, cz, near] = [x + dx * (arm + pool * 0.1), z + dz * (arm + pool * 0.1), l[i + 2]];
    const h = cityHeightAt(cx, cz, near);
    const r = pool * 0.3;
    const slope = (ax: number, az: number) => { const k = (cityHeightAt(cx + ax * r, cz + az * r, near) - cityHeightAt(cx - ax * r, cz - az * r, near)) / (2 * r); return Math.abs(k) < 0.25 ? k : 0; };
    _q.setFromUnitVectors(UP, _n.set(-slope(1, 0), 1, -slope(0, 1)).normalize());
    _m.compose(_p.set(cx - v.ox, h - HALL_ELEVATION + 0.07, cz - v.oz), _q, _s.set(pool, 1, pool));
    ms.pools.setColorAt(ms.pools.count, _c.copy(color).multiplyScalar(strength * Math.min(1, (POOLS - d) / 45)));
    ms.pools.setMatrixAt(ms.pools.count++, _m);
    return false;
  });
  for (const m of ms.instanced) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  dots.setDrawRange(0, halos);
  at.needsUpdate = tint.needsUpdate = true;
}

interface Props {
  objects: SceneObject[];
  drivingCarId: string | null;
  driftFxRef: MutableRefObject<DriftFxFrameData>;
  remoteCarStatesRef?: MutableRefObject<Map<string, RemoteCarLiveState>>;
}

export const StreetLamps: React.FC<Props> = ({ objects, drivingCarId, driftFxRef, remoteCarStatesRef }) => {
  const root = useRef<THREE.Group>(null);
  const meshes = useRef<Meshes | null>(null);
  const mobile = useMemo(detectMobileDevice, []);
  const laid = useRef({ x: NaN, z: NaN, night: false, far: 0, moving: false, down: 0 });

  useEffect(() => () => { meshes.current?.dispose(); meshes.current = null; }, []);

  useFrame(({ camera }) => {
    if (!root.current) return;
    if (!cityState.awake || isInMountains(camera.position.x, camera.position.z)) {
      if (meshes.current?.all[0].visible) meshes.current.all.forEach((m) => { m.visible = false; });
      laid.current.x = NaN;
      return;
    }
    loadLamps(mobile);
    if (!lampsReady()) return;
    if (!meshes.current) { meshes.current = makeMeshes(); root.current.add(...meshes.current.all); }
    const ms = meshes.current;
    const now = performance.now() / 1000;

    // Cars against posts
    const remote = remoteCarStatesRef?.current;
    const fx = driftFxRef.current;
    const car: MovingCar = { x: fx.carX, z: fx.carZ, y: 0, vx: fx.vx, vz: fx.vz, rotY: fx.rotY, width: fx.carWidth, length: fx.carLength };
    if (drivingCarId && fx.active && fx.speed > 5) {
      car.y = cityHeightAt(car.x, car.z);
      if (fellLamps(car, now)) bumpCar(drivingCarId);
    }
    remote?.forEach((r) => {
      const own = objects.find((o) => o.id === r.carId);
      if (own && Math.hypot(r.vx, r.vz) > 5) fellLamps({ x: r.interpX, z: r.interpZ, y: cityHeightAt(r.interpX, r.interpZ), vx: r.vx, vz: r.vz, rotY: r.interpRotY, width: CATALOG[own.kind].width, length: CATALOG[own.kind].length }, now);
    });
    if (fallen.size) raiseLamps(now, (x, z) => {
      const close = (cx: number, cz: number) => Math.hypot(cx - x, cz - z) < 4;
      if (close(fx.carX, fx.carZ) || close(camera.position.x, camera.position.z)) return true;
      let near = false;
      remote?.forEach((r) => { near ||= close(r.interpX, r.interpZ); });
      return near || objects.some((o) => CATALOG[o.kind].category === 'car' && close(o.x, o.z));
    });

    const lamps = ENV.palette.lamps;
    const { x, z } = camera.position;
    const l = laid.current;
    const night = lamps > 0.02;
    const far = ENV.palette.fogFar;
    const moving = lampsMove(now);
    if (!(Math.hypot(x - l.x, z - l.z) < MOVE) || night !== l.night || Math.abs(far - l.far) > 20 || moving || l.moving || l.down !== fallen.size) {
      const ox = Math.round(x / GRID) * GRID;
      const oz = Math.round(z / GRID) * GRID;
      root.current.position.set(ox, 0, oz);
      layOut(ms, { x, z, ox, oz, far, night, mobile, now });
      Object.assign(l, { x, z, night, far, moving, down: fallen.size });
      ms.instanced.forEach((m) => { m.visible = m.count > 0; });
      ms.halos.visible = night;
    }
    ms.light.opacity = lamps;
    ms.haze.opacity = 0.5 * lamps;
    // Off, the glass is dull grey
    const day = 0.35 * (1 - lamps) * Math.max(0.15, Math.min(1, ENV.sunAltDeg / 10));
    ms.bulb.forEach((m, k) => { const { color } = LIGHT[k]; m.color.setRGB(day + color.r * 2 * lamps, day + color.g * 2 * lamps, day + color.b * 2 * lamps); });
    if (import.meta.env.DEV) (window as unknown as { __lamps?: unknown }).__lamps = { ms, fallen };
  });

  return <group ref={root} name="street-lamps" />;
};
