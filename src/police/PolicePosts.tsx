import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { cityHeightAt } from '../city/cityWorld';
import { cityState } from '../city/CityTiles';
import { HALL_ELEVATION } from '../utils/geometry';
import { merged, painted } from '../traffic/trafficModels';
import { isTrafficOn, subscribeTraffic } from '../traffic/trafficSettings';
import { isPoliceOn, subscribePolice } from './policeSettings';
import { getPoliceView } from './policeStore';
import { Helicopter } from './Helicopter';
import { besideLane } from './posts';
import { RADARS, type Radar } from './radars';
import { strips } from './roadblock';
import { units } from './units';

/** Speed cameras and officers with a speed gun around the player. Nothing to bump into */
const REACH = 420;
const CAMERAS = 4;
const OFFICERS = 8;
/** Strips of spikes drawn at once, in pieces of a metre */
const STRIPS = 3;
const PIECES = 20;

const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string): THREE.BufferGeometry =>
  painted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);

/** +Z looks at the traffic it measures */
const cameraGeometry = (): THREE.BufferGeometry => merged([
  box(0.16, 2.3, 0.16, 0, 1.15, 0, '#6b7280'),
  box(0.62, 1.05, 0.5, 0, 2.6, 0, '#f2c200'),
  box(0.66, 0.06, 0.54, 0, 3.15, 0, '#1f2937'),
  box(0.42, 0.3, 0.03, 0, 2.85, 0.26, '#111827'),
  box(0.42, 0.24, 0.03, 0, 2.4, 0.26, '#dbeafe'),
]);

const officerGeometry = (): THREE.BufferGeometry => merged([
  box(0.15, 0.82, 0.18, 0.1, 0.41, 0, '#18213a'),
  box(0.15, 0.82, 0.18, -0.1, 0.41, 0, '#18213a'),
  box(0.44, 0.6, 0.25, 0, 1.12, 0, '#d7f205'),
  box(0.45, 0.07, 0.26, 0, 1.02, 0, '#e5e7eb'),
  box(0.45, 0.07, 0.26, 0, 1.22, 0, '#e5e7eb'),
  painted(new THREE.SphereGeometry(0.12, 10, 8).translate(0, 1.56, 0), '#e0ac84'),
  painted(new THREE.CylinderGeometry(0.15, 0.13, 0.09, 12).translate(0, 1.67, 0), '#f8fafc'),
  box(0.2, 0.02, 0.1, 0, 1.63, 0.14, '#0f172a'),
  // Both arms hold the gun out in front
  box(0.1, 0.1, 0.5, 0.18, 1.33, 0.22, '#d7f205'),
  box(0.1, 0.1, 0.5, -0.12, 1.33, 0.22, '#18213a'),
  painted(new THREE.CylinderGeometry(0.075, 0.055, 0.26, 10).rotateX(Math.PI / 2).translate(0.06, 1.4, 0.55), '#111827'),
  box(0.05, 0.16, 0.06, 0.06, 1.28, 0.5, '#111827'),
]);

/** A metre of spikes across the road */
const spikesGeometry = (): THREE.BufferGeometry => merged([
  box(1, 0.05, 0.5, 0, 0.03, 0, '#15181d'),
  box(0.5, 0.055, 0.51, 0.25, 0.03, 0, '#e0b400'),
  ...[-0.4, -0.2, 0, 0.2, 0.4].flatMap((x) => [-0.13, 0.13].map((z) =>
    painted(new THREE.ConeGeometry(0.035, 0.14, 4).translate(x, 0.12, z), '#e8edf2'))),
]);

const place = new THREE.Object3D();
export function PolicePosts() {
  const traffic = useSyncExternalStore(subscribeTraffic, isTrafficOn);
  const police = useSyncExternalStore(subscribePolice, isPoliceOn);
  return traffic && police ? <><Posts /><Helicopter /></> : null;
}

function Posts() {
  const spots = useRef(new Map<Radar, { x: number; z: number; y: number } | null>());
  const next = useRef(0);
  const flash = useRef({ seen: getPoliceView().flash, until: 0 });
  const { root, cameras, officers, spikes, light, dispose } = useMemo(() => {
    const material = new THREE.MeshLambertMaterial({ vertexColors: true });
    const white = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false });
    const [cam, man, strip, lamp] = [cameraGeometry(), officerGeometry(), spikesGeometry(), new THREE.BoxGeometry(0.5, 0.3, 0.06)];
    const group = new THREE.Group();
    const some = (n: number, g: THREE.BufferGeometry) => Array.from({ length: n }, () => {
      const m = new THREE.Mesh(g, material);
      m.visible = false;
      group.add(m);
      return m;
    });
    const laid = Array.from({ length: STRIPS }, () => {
      const m = new THREE.InstancedMesh(strip, material, PIECES);
      m.visible = m.frustumCulled = false;
      group.add(m);
      return m;
    });
    const flashing = new THREE.Mesh(lamp, white);
    flashing.visible = false;
    group.add(flashing);
    return {
      root: group, cameras: some(CAMERAS, cam), officers: some(OFFICERS, man), spikes: laid, light: flashing,
      dispose: () => [cam, man, strip, ...laid, lamp, material, white].forEach((d) => d.dispose()),
    };
  }, []);
  useEffect(() => dispose, [dispose]);

  useFrame(({ camera }) => {
    root.visible = cityState.awake;
    if (!cityState.awake) return;
    const now = performance.now();
    const view = getPoliceView();
    if (view.flash !== flash.current.seen) {
      flash.current = { seen: view.flash, until: now + 140 };
      const at = view.card && spots.current.get(RADARS[view.card.radar]);
      if (at) {
        const { yaw } = RADARS[view.card!.radar];
        light.position.set(at.x - Math.sin(yaw) * 0.3, at.y - HALL_ELEVATION + 2.4, at.z - Math.cos(yaw) * 0.3);
        light.rotation.y = yaw + Math.PI;
      }
    }
    light.visible = now < flash.current.until;
    if (now < next.current) return;
    next.current = now + 400;
    const { x, z } = camera.position;
    let n = 0;
    for (const r of RADARS) {
      if (n === CAMERAS || Math.abs(r.x - x) > REACH || Math.abs(r.z - z) > REACH) continue;
      let at = spots.current.get(r);
      if (at === undefined) {
        const found = besideLane(r, 0.7, 0.7, 12);
        if (found === undefined) continue;
        // No room at the roadside: right at the edge of the lane, better there than invisible
        at = found ?? { x: r.x - Math.cos(r.yaw) * 2.6, z: r.z + Math.sin(r.yaw) * 2.6, y: r.y };
        spots.current.set(r, at);
      }
      if (!at) continue;
      const m = cameras[n++];
      m.position.set(at.x, at.y - HALL_ELEVATION, at.z);
      m.rotation.y = r.yaw + Math.PI;
      m.visible = true;
    }
    for (; n < CAMERAS; n++) cameras[n].visible = false;
    units.forEach((u) => {
      if (u.role !== 'patrol' || n - CAMERAS >= OFFICERS || u.dist > REACH) return;
      const m = officers[n++ - CAMERAS];
      // Behind the car, a step towards the road, looking at those who come
      const [s, c] = [Math.sin(u.yaw), Math.cos(u.yaw)];
      const back = u.length / 2 + 1.1;
      m.position.set(u.x - s * back + c * 0.7, u.y - HALL_ELEVATION, u.z - c * back - s * 0.7);
      m.rotation.y = u.yaw + Math.PI;
      m.visible = true;
    });
    for (; n < CAMERAS + OFFICERS; n++) officers[n - CAMERAS].visible = false;
    n = 0;
    strips.forEach((s) => {
      if (n >= STRIPS || Math.hypot(s.x - x, s.z - z) > REACH) return;
      const m = spikes[n++];
      const pieces = Math.min(PIECES, Math.max(1, Math.round(s.half * 2)));
      const wide = (s.half * 2) / pieces;
      for (let i = 0; i < pieces; i++) {
        const side = (i + 0.5) * wide - s.half;
        const [px, pz] = [Math.cos(s.yaw) * side, -Math.sin(s.yaw) * side];
        place.position.set(px, cityHeightAt(s.x + px, s.z + pz, s.y + 0.5) - s.y, pz);
        place.rotation.y = s.yaw;
        place.scale.set(wide, 1, 1);
        place.updateMatrix();
        m.setMatrixAt(i, place.matrix);
      }
      m.count = pieces;
      m.instanceMatrix.needsUpdate = true;
      m.position.set(s.x, s.y - HALL_ELEVATION, s.z);
      m.visible = true;
    });
    for (; n < STRIPS; n++) spikes[n].visible = false;
  });

  return <primitive object={root} name="police-posts" />;
}
