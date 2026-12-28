import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { additive, makeGradientTexture } from '../components/NightLights';
import { RT_PARAMS } from '../utils/skyMaterialPatch';
import { merged, painted } from '../traffic/trafficModels';
import { ENV } from '../utils/envState';
import { HALL_ELEVATION } from '../utils/geometry';
import { detectMobileDevice } from '../utils/mobileControls';
import { fadeNear } from '../utils/nightLight';
import { PALETTE } from '../utils/palette';
import { isInMountains } from './bounds';
import { cityState } from './CityTiles';
import { cityHeightAt, cityKerbAt } from './cityWorld';
import { LAMP, LAMP_SIZE } from './lampFormat';
import { knockPosts, type KnockProps } from './knockPosts';
import { lamps as posts } from './lampPosts';
import { MILL, millLights } from './landmarks/millPlan';

/**
 * Draws the street lamps around the player, instanced and without real lights: posts, glowing lamps, patches of
 * light on the ground (near the eye lampLight.ts takes over), and a small halo all the way into the fog. By day only the posts are left.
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
  { color: new THREE.Color(PALETTE.streetSodium), pool: 21, strength: 0.42 },
  { color: new THREE.Color(PALETTE.streetNeutral), pool: 30, strength: 0.46 },
  { color: new THREE.Color(PALETTE.streetHalogen), pool: 13, strength: 0.4 },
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
  const light = fadeNear(additive(pool, '#ffffff'));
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
  // Ray Tracing mode adds light before the tone mapping, where the same fade would end in a hard edge
  haze.onBeforeCompile = (shader) => {
    shader.uniforms.rtParams = { value: RT_PARAMS };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec4 rtParams;')
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\nif (rtParams.x > 0.5) gl_FragColor.a = pow(gl_FragColor.a, 2.2);');
  };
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
  /** Light on the ground around (cx, cz), tilted along with it; `d`: distance to the eye */
  const patch = (cx: number, cz: number, near: number, d: number, pool: number, color: THREE.Color, strength: number) => {
    if (v.mobile || d > POOLS || ms.pools.count >= MAX_POOLS) return;
    const h = cityHeightAt(cx, cz, near);
    const r = pool * 0.3;
    const slope = (ax: number, az: number) => { const k = (cityHeightAt(cx + ax * r, cz + az * r, near) - cityHeightAt(cx - ax * r, cz - az * r, near)) / (2 * r); return Math.abs(k) < 0.25 ? k : 0; };
    _q.setFromUnitVectors(UP, _n.set(-slope(1, 0), 1, -slope(0, 1)).normalize());
    _m.compose(_p.set(cx - v.ox, h - HALL_ELEVATION + 0.07, cz - v.oz), _q, _s.set(pool, 1, pool));
    ms.pools.setColorAt(ms.pools.count, _c.copy(color).multiplyScalar(strength * Math.min(1, (POOLS - d) / 45)));
    ms.pools.setMatrixAt(ms.pools.count++, _m);
  };
  // The light masts of the meets at the mill belong to its model; only their light is laid here
  if (v.night) for (const [x, z] of millLights()) patch(x, z, MILL.ground + HALL_ELEVATION, Math.hypot(x - v.x, z - v.z), 44, LIGHT[1].color, 0.6);
  const reach = v.night ? v.far : Math.min(v.far, POSTS);
  const visible = v.mobile ? POSTS_MOBILE : POSTS;
  posts.some(v.x - reach, v.z - reach, v.x + reach, v.z + reach, (l, i) => {
    const [x, z, yaw, kind] = [l[i], l[i + 1], l[i + 3], l[i + 4]];
    const d = Math.hypot(x - v.x, z - v.z);
    if (d > reach || halos >= MAX) return halos >= MAX;
    // The file knows the terrain and the bridges, not the raised pavements
    const y = l[i + 2] - HALL_ELEVATION + cityKerbAt(x, z);
    const { height, arm } = LAMP_SIZE[kind];
    const [dx, dz] = [Math.sin(yaw), Math.cos(yaw)];
    const lean = posts.lean(x, z, v.now);
    if (d < visible) {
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
    patch(x + dx * (arm + pool * 0.1), z + dz * (arm + pool * 0.1), l[i + 2], d, pool, color, strength);
    return false;
  });
  for (const m of ms.instanced) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  dots.setDrawRange(0, halos);
  at.needsUpdate = tint.needsUpdate = true;
}

export const StreetLamps: React.FC<KnockProps> = ({ objects, drivingCarId, driftFxRef, remoteCarStatesRef }) => {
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
    posts.load(mobile);
    if (!posts.ready) return;
    if (!meshes.current) { meshes.current = makeMeshes(); root.current.add(...meshes.current.all); }
    const ms = meshes.current;
    const now = performance.now() / 1000;

    knockPosts(posts, { objects, drivingCarId, driftFxRef, remoteCarStatesRef }, camera.position, now);

    const lamps = ENV.palette.lamps;
    const { x, z } = camera.position;
    const l = laid.current;
    const night = lamps > 0.02;
    const far = ENV.palette.fogFar;
    const moving = posts.moving(now);
    if (!(Math.hypot(x - l.x, z - l.z) < MOVE) || night !== l.night || Math.abs(far - l.far) > 20 || moving || l.moving || l.down !== posts.fallen.size) {
      const ox = Math.round(x / GRID) * GRID;
      const oz = Math.round(z / GRID) * GRID;
      root.current.position.set(ox, 0, oz);
      layOut(ms, { x, z, ox, oz, far, night, mobile, now });
      Object.assign(l, { x, z, night, far, moving, down: posts.fallen.size });
      ms.instanced.forEach((m) => { m.visible = m.count > 0; });
      ms.halos.visible = night;
    }
    ms.light.opacity = lamps;
    ms.haze.opacity = 0.5 * lamps;
    // Off, the glass is dull grey
    const day = 0.35 * (1 - lamps) * Math.max(0.15, Math.min(1, ENV.sunAltDeg / 10));
    ms.bulb.forEach((m, k) => { const { color } = LIGHT[k]; m.color.setRGB(day + color.r * 2 * lamps, day + color.g * 2 * lamps, day + color.b * 2 * lamps); });
    if (import.meta.env.DEV) (window as unknown as { __lamps?: unknown }).__lamps = { ms, fallen: posts.fallen };
  });

  return <group ref={root} name="street-lamps" />;
};
