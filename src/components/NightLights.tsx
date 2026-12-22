import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { CATALOG, ObjectKind, SceneObject } from '../types';
import { HALL_ELEVATION } from '../utils/geometry';
import { ENV } from '../utils/envState';

/**
 * Night-time artificial light without adding real light sources (a new light would recompile every
 * material and cost fragment work all day long):
 * - yard wall lamps: emissive heads + additive light pools on the ground,
 * - headlights / tail lights of cars that somebody drives: emissive bulbs + a headlight beam on the road.
 * Everything is hidden in daylight (ENV.palette.lamps = 0), so daytime cost is zero draw calls.
 */

const YARD_Y = -HALL_ELEVATION;

/** Wall lamps: head position (world) and the centre of its light pool on the yard */
const YARD_LAMPS: { head: [number, number, number]; pool: [number, number]; r: number }[] = [
  // Our long building's north facade (above the ramp), the gate floodlight is at z = 7.25
  { head: [-0.32, 3.45, 7.25], pool: [-5.5, 7.25], r: 6.5 },
  { head: [-0.32, 3.45, 22.0], pool: [-5.5, 22.0], r: 5.5 },
  { head: [-0.32, 3.45, -10.0], pool: [-5.5, -10.0], r: 5.5 },
  { head: [-0.32, 3.45, -28.0], pool: [-5.5, -28.0], r: 5.5 },
  { head: [-0.32, 3.45, -46.0], pool: [-5.5, -46.0], r: 5.5 },
  // Facade of the large hall across the lane
  { head: [-15.55, 4.6, -20.0], pool: [-11.0, -20.0], r: 5.5 },
  { head: [-15.55, 4.6, -40.0], pool: [-11.0, -40.0], r: 5.5 },
];

const MAX_CARS = 8;

/** Lamp positions of cars that don't fit the usual ones: head and tail lamp [x, y, z] on the left side */
const LAMP_SPOTS: Partial<Record<ObjectKind, { head: [number, number, number]; tail: [number, number, number] }>> = {
  mazda_rx7_fc: { head: [0.48, 0.7, 1.93], tail: [0.6, 0.78, -2.06] },
  nissan_300zx: { head: [0.55, 0.63, 1.88], tail: [0.6, 0.75, -2.07] },
  mazda_929_hb: { head: [0.52, 0.8, 2.1], tail: [0.6, 0.75, -2.2] },
};

/** Soft radial (pool) or forward-fading (beam) gradient, drawn once on a small canvas */
export function makeGradientTexture(kind: 'pool' | 'beam'): THREE.Texture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  if (kind === 'pool') {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  } else {
    // v = 0 at the car, 1 far ahead; the beam widens and fades with distance
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      const v = 1 - y / (size - 1); // canvas y=0 is the far end (texture v = 1)
      const halfW = 0.18 + 0.32 * v;
      for (let x = 0; x < size; x++) {
        const u = (x / (size - 1)) * 2 - 1;
        const side = Math.max(0, 1 - Math.abs(u) / halfW);
        const along = Math.min(1, v * 6) * Math.pow(1 - v, 1.4);
        const a = Math.pow(side, 1.5) * along;
        const i = (y * size + x) * 4;
        img.data[i] = 255;
        img.data[i + 1] = 255;
        img.data[i + 2] = 255;
        img.data[i + 3] = Math.round(a * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function additive(map: THREE.Texture, color: string): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    map,
    color,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    fog: true,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
}

const _m = new THREE.Matrix4();
const _local = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
/** Flat on the ground with texture v pointing along local +Z (the car's nose) */
const _flatForward = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, Math.PI, 0, 'YXZ'));

interface NightLightsProps {
  objects: SceneObject[];
  drivingCarId: string | null;
  carOccupants?: Record<string, { nickname: string; isLocal: boolean }>;
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
}

export const NightLights: React.FC<NightLightsProps> = React.memo(
  ({ objects, drivingCarId, carOccupants, carGroupRefs }) => {
    const assets = useMemo(() => {
      const poolTex = makeGradientTexture('pool');
      const beamTex = makeGradientTexture('beam');
      return {
        poolTex,
        beamTex,
        poolMat: additive(poolTex, '#ffc98a'),
        beamMat: additive(beamTex, '#fff1d6'),
        headMat: new THREE.MeshBasicMaterial({ color: '#ffe2b0', toneMapped: false }),
        bulbMat: new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
        tailMat: new THREE.MeshBasicMaterial({ color: '#ff2a1a', toneMapped: false }),
        plane: new THREE.PlaneGeometry(1, 1),
        box: new THREE.BoxGeometry(0.22, 0.12, 0.42),
        sphere: new THREE.SphereGeometry(1, 10, 8),
      };
    }, []);
    useEffect(
      () => () => {
        Object.values(assets).forEach((a) => (a as { dispose?: () => void }).dispose?.());
      },
      [assets]
    );

    const poolsRef = useRef<THREE.InstancedMesh>(null);
    const headsRef = useRef<THREE.InstancedMesh>(null);
    const beamsRef = useRef<THREE.InstancedMesh>(null);
    const bulbsRef = useRef<THREE.InstancedMesh>(null);
    const tailsRef = useRef<THREE.InstancedMesh>(null);

    // Static yard lamp instances
    useEffect(() => {
      const pools = poolsRef.current;
      const heads = headsRef.current;
      if (!pools || !heads) return;
      YARD_LAMPS.forEach((l, i) => {
        _m.compose(_p.set(l.pool[0], YARD_Y + 0.025, l.pool[1]), _flat, _s.set(l.r * 2, l.r * 2, 1));
        pools.setMatrixAt(i, _m);
        _m.compose(_p.set(...l.head), _q.identity(), _s.set(1, 1, 1));
        heads.setMatrixAt(i, _m);
      });
      pools.instanceMatrix.needsUpdate = true;
      heads.instanceMatrix.needsUpdate = true;
    }, []);

    // Cars with somebody inside get their lights on
    const litCars = useMemo(() => {
      const ids = new Set<string>(Object.keys(carOccupants ?? {}));
      if (drivingCarId) ids.add(drivingCarId);
      return objects
        .filter((o) => ids.has(o.id) && CATALOG[o.kind]?.category === 'car')
        .slice(0, MAX_CARS)
        .map((o) => ({ id: o.id, width: CATALOG[o.kind].width, length: CATALOG[o.kind].length, spots: LAMP_SPOTS[o.kind] }));
    }, [objects, drivingCarId, carOccupants]);

    const lastLamps = useRef(-1);
    /** Groups flagged with `userData.headlightsOn`: pop-up headlights follow it (objects/popupLights.ts) */
    const flagged = useRef(new Set<THREE.Object3D>());
    const lit = useRef(new Set<THREE.Object3D>());
    useFrame(() => {
      const lamps = ENV.palette.lamps;
      const on = lamps > 0.02;
      const pools = poolsRef.current;
      const heads = headsRef.current;
      const beams = beamsRef.current;
      const bulbs = bulbsRef.current;
      const tails = tailsRef.current;
      if (!pools || !heads || !beams || !bulbs || !tails) return;

      pools.visible = on;
      heads.visible = on;
      if (Math.abs(lamps - lastLamps.current) > 0.01) {
        lastLamps.current = lamps;
        assets.poolMat.opacity = 0.55 * lamps;
        assets.beamMat.opacity = 0.75 * lamps;
        assets.headMat.color.setRGB(1, 0.86, 0.62).multiplyScalar(0.35 + 2.2 * lamps);
        assets.bulbMat.color.setRGB(1, 0.97, 0.9).multiplyScalar(0.6 + 2.6 * lamps);
        assets.tailMat.color.setRGB(1, 0.12, 0.06).multiplyScalar(0.5 + 1.6 * lamps);
      }

      let n = 0;
      lit.current.clear();
      if (on) {
        for (const car of litCars) {
          const g = carGroupRefs.current[car.id];
          if (!g) continue;
          g.updateWorldMatrix(true, false);
          g.userData.headlightsOn = true;
          lit.current.add(g);
          flagged.current.add(g);
          const spots = car.spots;
          const hw = car.width * 0.36;
          const front = car.length * 0.5 - 0.02;
          const rear = -car.length * 0.5 + 0.02;
          // Headlight beam on the ground ahead (group-local, follows ramp pitch/roll)
          _local.compose(_p.set(0, 0.04, front + 6.5), _flatForward, _s.set(5.2, 13, 1));
          beams.setMatrixAt(n, _m.multiplyMatrices(g.matrixWorld, _local));
          for (let side = 0; side < 2; side++) {
            const sx = side === 0 ? hw : -hw;
            const flip = side === 0 ? 1 : -1;
            if (spots) _p.set(spots.head[0] * flip, spots.head[1], spots.head[2]);
            else _p.set(sx, 0.62, front);
            _local.compose(_p, _q.identity(), _s.setScalar(0.075));
            bulbs.setMatrixAt(n * 2 + side, _m.multiplyMatrices(g.matrixWorld, _local));
            if (spots) _p.set(spots.tail[0] * flip, spots.tail[1], spots.tail[2]);
            else _p.set(sx * 1.05, 0.78, rear);
            _local.compose(_p, _q.identity(), _s.setScalar(0.06));
            tails.setMatrixAt(n * 2 + side, _m.multiplyMatrices(g.matrixWorld, _local));
          }
          n++;
        }
      }
      flagged.current.forEach((g) => {
        if (lit.current.has(g)) return;
        g.userData.headlightsOn = false;
        flagged.current.delete(g);
      });
      beams.count = n;
      bulbs.count = n * 2;
      tails.count = n * 2;
      beams.visible = n > 0;
      bulbs.visible = n > 0;
      tails.visible = n > 0;
      if (n > 0) {
        beams.instanceMatrix.needsUpdate = true;
        bulbs.instanceMatrix.needsUpdate = true;
        tails.instanceMatrix.needsUpdate = true;
      }
    });

    return (
      <>
        <instancedMesh
          ref={poolsRef}
          args={[assets.plane, assets.poolMat, YARD_LAMPS.length]}
          frustumCulled={false}
          renderOrder={2}
        />
        <instancedMesh ref={headsRef} args={[assets.box, assets.headMat, YARD_LAMPS.length]} frustumCulled={false} />
        <instancedMesh ref={beamsRef} args={[assets.plane, assets.beamMat, MAX_CARS]} frustumCulled={false} renderOrder={2} />
        <instancedMesh ref={bulbsRef} args={[assets.sphere, assets.bulbMat, MAX_CARS * 2]} frustumCulled={false} />
        <instancedMesh ref={tailsRef} args={[assets.sphere, assets.tailMat, MAX_CARS * 2]} frustumCulled={false} />
      </>
    );
  }
);
