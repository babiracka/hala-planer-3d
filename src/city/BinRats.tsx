import React, { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { merged, painted } from '../traffic/trafficModels';
import { getGroundY, HALL_ELEVATION } from '../utils/geometry';
import { playSqueak } from '../utils/knockdownAudio';
import { isCityBuilding, isCityWater } from './cityWorld';
import { FURNITURE, furniture } from './furniture';

/**
 * Rats that run out of a litter bin a car has knocked over. Only for the eye: nothing bumps into them, and every
 * player of a room makes up their own from the fall they see.
 */
const MAX = 24;
/** No rats this far from the eye (m): others knock bins over anywhere on the map */
const REACH = 100;
/** They shrink away at the end of their run (s) */
const VANISH = 0.7;
/** Time in the air on the way out of the bin (s) */
const LEAP = 0.4;
/** The mesh stands this near the player: metres 20 km from the origin are too coarse for the GPU */
const GRID = 256;

interface Rat { x: number; y: number; z: number; yaw: number; speed: number; age: number; life: number; size: number; phase: number }

/** A cartoon rat, nose towards +Z, feet on y = 0; larger than life, to be seen from the cabin */
function ratGeometry(): THREE.BufferGeometry {
  const [fur, dark, pink, black] = ['#8d8178', '#6d625b', '#e79a9a', '#111111'];
  const ball = (r: number, sx: number, sy: number, sz: number, x: number, y: number, z: number, color: string) =>
    painted(new THREE.SphereGeometry(r, 8, 6).scale(sx, sy, sz).translate(x, y, z), color);
  const tail = new THREE.CatmullRomCurve3([[0, 0.12, -0.18], [0.05, 0.05, -0.32], [-0.05, 0.08, -0.45], [0, 0.17, -0.56]].map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  return merged([
    ball(0.13, 1, 0.95, 1.6, 0, 0.14, -0.02, fur),
    ball(0.085, 1, 0.95, 1.35, 0, 0.16, 0.22, fur),
    ball(0.025, 1, 1, 1, 0, 0.14, 0.34, pink),
    painted(new THREE.TubeGeometry(tail, 8, 0.018, 4, false), pink),
    ...[-1, 1].flatMap((s) => [
      ball(0.05, 1, 1, 0.35, s * 0.065, 0.26, 0.18, pink),
      ball(0.016, 1, 1, 1, s * 0.05, 0.19, 0.29, black),
      ball(0.04, 0.8, 0.9, 1.3, s * 0.09, 0.035, 0.11, dark),
      ball(0.045, 0.8, 0.9, 1.3, s * 0.1, 0.04, -0.13, dark),
    ]),
  ]);
}

const blocked = (x: number, z: number): boolean => isCityBuilding(x, z) || isCityWater(x, z);

export const BinRats: React.FC = () => {
  const root = useRef<THREE.Group>(null);
  const mesh = useRef<THREE.InstancedMesh | null>(null);
  const rats = useRef<Rat[]>([]);
  const eye = useRef(new THREE.Vector3());

  useEffect(() => {
    furniture.onFell = (l, i, car) => {
      const kind = l[i + 4];
      const [bx, bz] = [l[i], l[i + 1]];
      if (kind !== FURNITURE.bin && kind !== FURNITURE.stoneBin) return;
      if (Math.hypot(bx - eye.current.x, bz - eye.current.z) > REACH) return;
      const heading = Math.atan2(car.vx, car.vz);
      // +1: the bin stands to the left of the way the car goes (seen from above, yaw grows that way)
      const near = (bx - car.x) * Math.cos(heading) - (bz - car.z) * Math.sin(heading) >= 0 ? 1 : -1;
      const count = 2 + Math.floor(Math.random() * 4);
      for (let n = 0; n < count && rats.current.length < MAX; n++) {
        // To the sides, never in front of the wheels; most on the bin's own side
        const side = n % 3 === 2 ? -near : near;
        rats.current.push({
          x: bx, z: bz, y: l[i + 2] - HALL_ELEVATION,
          yaw: heading + side * (0.7 + Math.random() * 1.3),
          speed: 3 + Math.random() * 2.5,
          age: -Math.random() * 0.25,
          life: 3.5 + Math.random() * 2,
          size: 1.2 + Math.random() * 0.5,
          phase: Math.random() * 6,
        });
      }
      playSqueak(bx, bz);
    };
    return () => {
      furniture.onFell = null;
      const m = mesh.current;
      if (m) { m.removeFromParent(); m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose(); mesh.current = null; }
    };
  }, []);

  useFrame(({ camera }, delta) => {
    eye.current.copy(camera.position);
    const list = rats.current;
    if (!list.length) {
      if (mesh.current) mesh.current.visible = false;
      return;
    }
    if (!root.current) return;
    if (!mesh.current) {
      const m = new THREE.InstancedMesh(ratGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), MAX);
      m.frustumCulled = false;
      m.raycast = () => undefined;
      mesh.current = m;
      root.current.add(m);
    }
    const m = mesh.current;
    const [ox, oz] = [Math.round(camera.position.x / GRID) * GRID, Math.round(camera.position.z / GRID) * GRID];
    root.current.position.set(ox, 0, oz);
    const dt = Math.min(delta, 0.05);
    let count = 0;
    for (let n = list.length - 1; n >= 0; n--) {
      const r = list[n];
      r.age += dt;
      if (r.age >= r.life || Math.hypot(r.x - camera.position.x, r.z - camera.position.z) > REACH * 1.5) {
        list[n] = list[list.length - 1];
        list.pop();
        continue;
      }
      if (r.age < 0) continue; // still in the bin
      const [dx, dz] = [Math.sin(r.yaw), Math.cos(r.yaw)];
      const step = r.speed * dt;
      // Turns away from walls; one that starts inside may still get out
      if (blocked(r.x + dx * 0.5, r.z + dz * 0.5) && !blocked(r.x, r.z)) r.yaw += n % 2 ? 1.9 : -1.9;
      else { r.x += dx * step; r.z += dz * step; }
      r.y = getGroundY(r.x, r.z, r.y);
      const hop = Math.abs(Math.sin(r.age * 13 + r.phase));
      const out = Math.min(1, r.age / LEAP);
      const lift = out < 1 ? (1 - out) * 0.45 + Math.sin(out * Math.PI) * 0.35 : hop * 0.09;
      // Weaves a little as it runs
      _q.setFromEuler(_e.set((hop - 0.5) * 0.35, r.yaw + Math.sin(r.age * 7 + r.phase) * 0.25, 0));
      _s.setScalar(r.size * Math.min(1, (r.life - r.age) / VANISH));
      m.setMatrixAt(count++, _m.compose(_p.set(r.x - ox, r.y + lift, r.z - oz), _q, _s));
    }
    m.count = count;
    m.visible = count > 0;
    m.instanceMatrix.needsUpdate = true;
    if (import.meta.env.DEV) (window as unknown as { __rats?: unknown }).__rats = { mesh: m, list };
  });

  return <group ref={root} name="bin-rats" />;
};

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
