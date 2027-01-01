/// <reference types="vite/client" />
import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { CATALOG, SceneObject } from '../../types';
import {
  applyCarImpact,
  CarDamageState,
  forEachCarDamage,
  peekCarDamage,
  pruneCarDamage,
  repairCar,
} from '../../utils/carDamage';
import {
  debrisCount,
  debugDebris,
  setDebrisContainer,
  setDebrisWallTest,
  stepDebris,
} from '../../utils/carDebris';
import { checkWallDrivingCollision } from '../../utils/turningPath';
import { markReflectorDirty, requestMovingShadow, requestShadowMapUpdate } from '../../utils/renderControl';
import { getCarDamageRig, lastDeformTiming } from './carDamageRig';
import { clearLooseTires, syncTireOff } from './looseTires';
import { setDebrisPoseProvider } from '../../utils/damageSync';
import { applyFlatTirePose } from '../../utils/flatTirePose';

/** Once the player has sat down, cut the car up for its first dent: done at the impact, the picture would stop for it (ms) */
const PREPARE_MS = 700;

interface CarDamageLayerProps {
  objects: SceneObject[];
  drivingCarId: string | null;
  gateOpen: boolean;
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
}

/**
 * Scene-level half of the car damage system:
 * - owns the debris container and steps the debris integrator every frame,
 * - keeps every car model's damage rig in line with the damage store (version check, so
 *   remounted / kind-changed models pick their state up again),
 * - forgets damage of cars that were removed from the layout.
 */
export const CarDamageLayer: React.FC<CarDamageLayerProps> = ({ objects, drivingCarId, gateOpen, carGroupRefs }) => {
  const containerRef = useRef<THREE.Group>(null);
  const three = useThree();
  const threeRef = useRef(three);
  threeRef.current = three;
  const lastRefresh = useRef(0);

  useEffect(() => {
    const g = containerRef.current;
    setDebrisContainer(g);
    return () => {
      clearLooseTires(true);
      setDebrisContainer(null);
    };
  }, []);

  useEffect(() => {
    setDebrisWallTest((x, z) => checkWallDrivingCollision(x, z, 0, 0.2, 0.2, gateOpen));
    return () => setDebrisWallTest(null);
  }, [gateOpen]);

  useEffect(() => {
    const cars: Array<{ id: string; kind: SceneObject['kind'] }> = [];
    for (const o of objects) if (CATALOG[o.kind].category === 'car') cars.push(o);
    pruneCarDamage(cars);
  }, [objects]);

  useEffect(() => {
    if (!drivingCarId) return;
    // Again until the model is there
    const timer = window.setInterval(() => {
      const group = carGroupRefs.current[drivingCarId];
      const rig = group ? getCarDamageRig(group, performance.now()) : null;
      if (!rig) return;
      window.clearInterval(timer);
      rig.prepare();
    }, PREPARE_MS);
    return () => window.clearInterval(timer);
  }, [drivingCarId, carGroupRefs]);

  // Multiplayer snapshots: where this player's detached parts lie (damageSync.ts)
  useEffect(() => {
    setDebrisPoseProvider((carId, partIndex) => {
      const group = carGroupRefs.current[carId];
      const rig = group ? getCarDamageRig(group, performance.now()) : null;
      return rig ? rig.detachedPartPose(partIndex) : null;
    });
    return () => setDebrisPoseProvider(null);
  }, [carGroupRefs]);

  // One stable callback for forEach, so the per-frame loop allocates nothing
  const frame = useMemo(() => ({ nowMs: 0, nowSec: 0 }), []);
  const syncOne = useMemo(
    () => (state: CarDamageState, carId: string) => {
      const group = carGroupRefs.current[carId];
      if (!group) return;
      const rig = getCarDamageRig(group, frame.nowMs);
      if (rig && rig.syncedVersion !== state.version) rig.sync(state, frame.nowSec);
      if (rig && rig.syncedTires !== state.flatTires && applyFlatTirePose(group, state.flatTires)) {
        rig.syncedTires = state.flatTires;
        requestShadowMapUpdate(1);
        markReflectorDirty();
      }
      syncTireOff(state, carId, group, frame.nowSec);
    },
    [carGroupRefs, frame]
  );

  useFrame((_, delta) => {
    frame.nowMs = performance.now();
    frame.nowSec = frame.nowMs / 1000;
    forEachCarDamage(syncOne);
    clearLooseTires();
    if (stepDebris(delta) && frame.nowMs - lastRefresh.current > 33) {
      lastRefresh.current = frame.nowMs;
      requestMovingShadow();
      markReflectorDirty();
    }
  });

  // Dev console hooks for checking zones and thresholds without driving
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const api = {
      state: (id: string) => {
        const s = peekCarDamage(id);
        return s ? { kind: s.kind, health: Array.from(s.health), status: Array.from(s.status), zone: Array.from(s.zoneDamage), dents: s.dentCount } : null;
      },
      hit: (id: string, localDirX: number, localDirZ: number, speed: number) => {
        const o = objects.find((x) => x.id === id);
        if (!o) return false;
        const c = Math.cos(o.rotationY);
        const s = Math.sin(o.rotationY);
        const wx = localDirX * c + localDirZ * s;
        const wz = -localDirX * s + localDirZ * c;
        return applyCarImpact(id, o.kind, localDirX, localDirZ, speed, performance.now() / 1000, 0, 0, wx, wz);
      },
      repair: (id: string) => repairCar(id),
      explode: (id: string, distance = 0.6) => {
        const g = carGroupRefs.current[id];
        const rig = g ? getCarDamageRig(g, 0) : null;
        rig?.debugExplode(distance);
        requestShadowMapUpdate(1);
        return rig ? rig.partNames() : null;
      },
      debrisCount,
      debris: debugDebris,
      /** Last dent pass timing (ms): split build + vertex deform */
      deformTiming: () => ({ ...lastDeformTiming }),
      /** Draw calls of the last rendered frame */
      calls: () => threeRef.current.gl.info.render.calls,
      pose: (id: string) => {
        const g = carGroupRefs.current[id];
        return g ? { x: g.position.x, y: g.position.y, z: g.position.z, rotY: g.rotation.y } : null;
      },
      /** Point the orbit camera at a car: yaw in degrees around it (0 = from the front) */
      look: (id: string, yawDeg = 30, dist = 6, height = 2.5) => {
        const g = carGroupRefs.current[id];
        if (!g) return false;
        const { camera, controls } = threeRef.current;
        const yaw = g.rotation.y + (yawDeg * Math.PI) / 180;
        camera.position.set(g.position.x + Math.sin(yaw) * dist, g.position.y + height, g.position.z + Math.cos(yaw) * dist);
        const c = controls as unknown as { target?: THREE.Vector3; update?: () => void } | null;
        if (c?.target) {
          c.target.set(g.position.x, g.position.y + 0.7, g.position.z);
          c.update?.();
        } else {
          camera.lookAt(g.position.x, g.position.y + 0.7, g.position.z);
        }
        requestShadowMapUpdate(1);
        return true;
      },
      cars: () => objects.filter((o) => CATALOG[o.kind].category === 'car').map((o) => `${o.id}:${o.kind}`),
    };
    (window as unknown as { __carDamage?: typeof api }).__carDamage = api;
  }, [objects, carGroupRefs]);

  return <group ref={containerRef} name="car-debris" />;
};
