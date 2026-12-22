import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { DriftFxFrameData } from '../../utils/driftPhysics';
import { getGroundY } from '../../utils/geometry';
import { getSurfaceAt, SURFACE_PARAMS } from '../../utils/surfaces';
import { RemoteCarLiveState } from '../../utils/multiplayer';
import { CATALOG, SceneObject } from '../../types';

const MAX_SKID_MARKS = 720;
const MAX_SMOKE_PUFFS = 150;

interface SmokePuff {
  alive: boolean;
  age: number;
  maxAge: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  baseScale: number;
  rotX: number;
  rotY: number;
  rotZ: number;
}

/**
 * High-performance zero-allocation 3D drift visual effects:
 * - O(1) idle early-out when not drifting and no smoke puffs are alive
 * - Persistent dark rubber skid marks on the concrete yard & workshop floor
 * - Billowing white/grey tire smoke clouds emitted from slipping rear (or AWD) wheels
 */
export const DriftEffects: React.FC<{
  fxRef: React.MutableRefObject<DriftFxFrameData>;
  remoteCarStatesRef?: React.MutableRefObject<Map<string, RemoteCarLiveState>>;
  objects?: SceneObject[];
}> = React.memo(({ fxRef, remoteCarStatesRef, objects }) => {
  const skidMeshRef = useRef<THREE.InstancedMesh>(null);
  const smokeMeshRef = useRef<THREE.InstancedMesh>(null);

  const skidIndex = useRef(0);
  const skidSpawnTimer = useRef(0);
  const smokeSpawnTimer = useRef(0);
  const frontSpinTimer = useRef(0);
  const rollDustTimer = useRef(0);
  const smokeCursor = useRef(0);
  const activePuffCount = useRef(0);
  const remoteFxTimers = useRef<Map<string, { skid: number; smoke: number }>>(new Map());
  const objectsRef = useRef(objects);
  objectsRef.current = objects;

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const tempColor = useMemo(() => new THREE.Color(), []);

  const puffs = useRef<SmokePuff[]>(
    Array.from({ length: MAX_SMOKE_PUFFS }, () => ({
      alive: false,
      age: 0,
      maxAge: 1,
      x: 0,
      y: -10,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      baseScale: 0.25,
      rotX: 0,
      rotY: 0,
      rotZ: 0,
    }))
  );

  useEffect(() => {
    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    const initColor = new THREE.Color('#14161a');
    if (skidMeshRef.current) {
      for (let i = 0; i < MAX_SKID_MARKS; i++) {
        skidMeshRef.current.setMatrixAt(i, zeroMat);
        skidMeshRef.current.setColorAt(i, initColor);
      }
      // Nothing stamped yet: draw 0 instances. `count` (not `visible`) keeps the shader compiled,
      // so the first drift does not hitch.
      skidMeshRef.current.count = 0;
      skidMeshRef.current.instanceMatrix.needsUpdate = true;
      if (skidMeshRef.current.instanceColor) {
        skidMeshRef.current.instanceColor.needsUpdate = true;
      }
    }
    if (smokeMeshRef.current) {
      const smokeInit = new THREE.Color('#e2e8f0');
      for (let i = 0; i < MAX_SMOKE_PUFFS; i++) {
        smokeMeshRef.current.setMatrixAt(i, zeroMat);
        smokeMeshRef.current.setColorAt(i, smokeInit);
      }
      smokeMeshRef.current.count = 0;
      smokeMeshRef.current.instanceMatrix.needsUpdate = true;
      if (smokeMeshRef.current.instanceColor) {
        smokeMeshRef.current.instanceColor.needsUpdate = true;
      }
      // instanceColor was added after the material's first compile -> force a shader rebuild
      const mat = smokeMeshRef.current.material as THREE.Material;
      mat.needsUpdate = true;
    }
  }, []);

  useFrame((_, delta) => {
    const fx = fxRef.current;
    const remoteMap = remoteCarStatesRef?.current;
    const hasRemote = Boolean(remoteMap && remoteMap.size > 0);
    // O(1) instant early-out when not drifting and no smoke puffs are alive
    if (!fx.active && !hasRemote && activePuffCount.current === 0) return;

    const dt = Math.min(delta, 0.05);
    const skidMesh = skidMeshRef.current;
    const smokeMesh = smokeMeshRef.current;

    const stampSkid = (wx: number, wz: number, velYaw: number, segLen: number, slip: number) => {
      if (!skidMesh) return;
      const idx = skidIndex.current;
      skidIndex.current = (idx + 1) % MAX_SKID_MARKS;
      // Surface-tinted marks: black rubber on floor/concrete/asphalt, light scuffs on gravel, brown ruts on grass
      const sp = SURFACE_PARAMS[getSurfaceAt(wx, wz)];
      const fade = (1 - Math.min(1, slip)) * (sp.fx === 'rubber' ? 0.22 : 0.08);
      tempColor.setRGB(sp.markR + fade, sp.markG + fade, sp.markB + fade + 0.01);
      dummy.position.set(wx, getGroundY(wx, wz) + 0.016, wz);
      dummy.rotation.order = 'YXZ';
      dummy.rotation.set(-Math.PI / 2, velYaw, 0);
      dummy.scale.set(sp.fx === 'rubber' ? 0.21 : 0.26, segLen, 1);
      dummy.updateMatrix();
      skidMesh.setMatrixAt(idx, dummy.matrix);
      skidMesh.setColorAt(idx, tempColor);
      if (skidMesh.count <= idx) skidMesh.count = idx + 1;
      // Upload only the stamped instance, not the whole 720-mark buffer
      skidMesh.instanceMatrix.addUpdateRange(idx * 16, 16);
      skidMesh.instanceColor?.addUpdateRange(idx * 3, 3);
    };

    let smokeColorDirty = false;
    const spawnPuff = (wx: number, wz: number, slip: number, vx: number, vz: number) => {
      const idx = smokeCursor.current;
      const p = puffs.current[idx];
      smokeCursor.current = (smokeCursor.current + 1) % MAX_SMOKE_PUFFS;
      if (!p.alive) activePuffCount.current += 1;
      const sp = SURFACE_PARAMS[getSurfaceAt(wx, wz)];
      p.alive = true;
      p.age = 0;
      p.x = wx + (Math.random() - 0.5) * 0.16;
      p.y = getGroundY(wx, wz) + 0.14 + Math.random() * 0.08;
      p.z = wz + (Math.random() - 0.5) * 0.16;
      if (sp.fx === 'dust') {
        // Low, wide, lingering dust cloud trailing behind the car
        p.maxAge = 1.0 + slip * 0.9 + Math.random() * 0.4;
        p.vx = vx * 0.22 + (Math.random() - 0.5) * 1.2;
        p.vy = 0.3 + slip * 0.35 + Math.random() * 0.2;
        p.vz = vz * 0.22 + (Math.random() - 0.5) * 1.2;
        p.baseScale = 0.26 + slip * 0.24;
      } else if (sp.fx === 'mud') {
        // Small dark clods of mud & torn turf, short-lived and close to the ground
        p.y -= 0.06;
        p.maxAge = 0.35 + slip * 0.3 + Math.random() * 0.15;
        p.vx = -vx * 0.08 + (Math.random() - 0.5) * 1.6;
        p.vy = 0.25 + Math.random() * 0.45;
        p.vz = -vz * 0.08 + (Math.random() - 0.5) * 1.6;
        p.baseScale = 0.08 + slip * 0.07;
      } else {
        p.maxAge = 0.65 + slip * 0.6 + Math.random() * 0.25;
        p.vx = vx * 0.14 + (Math.random() - 0.5) * 0.9;
        p.vy = 0.55 + slip * 0.65 + Math.random() * 0.35;
        p.vz = vz * 0.14 + (Math.random() - 0.5) * 0.9;
        p.baseScale = (0.18 + slip * 0.16) * (sp.puffAmount > 1.2 ? 1.2 : 1);
      }
      if (smokeMesh) {
        tempColor.setRGB(sp.puffR, sp.puffG, sp.puffB);
        smokeMesh.setColorAt(idx, tempColor);
        smokeColorDirty = true;
      }
      p.rotX = Math.random() * Math.PI;
      p.rotY = Math.random() * Math.PI;
      p.rotZ = Math.random() * Math.PI;
    };

    let skidDirty = false;

    if (fx.active && fx.rearWheelSlip > 0.22 && fx.speed > 1.1) {
      const cosR = Math.cos(fx.rotY);
      const sinR = Math.sin(fx.rotY);
      const halfTrack = fx.carWidth * 0.4;
      const rearAxleZ = -fx.carLength * 0.31;
      const frontAxleZ = fx.carLength * 0.31;

      const rearLX = fx.carX + halfTrack * cosR + rearAxleZ * sinR;
      const rearLZ = fx.carZ - halfTrack * sinR + rearAxleZ * cosR;
      const rearRX = fx.carX - halfTrack * cosR + rearAxleZ * sinR;
      const rearRZ = fx.carZ + halfTrack * sinR + rearAxleZ * cosR;

      skidSpawnTimer.current += dt;
      const skidInterval = Math.max(0.018, 0.042 - fx.speed * 0.0014);
      if (skidMesh && skidSpawnTimer.current >= skidInterval) {
        skidSpawnTimer.current = 0;
        const velYaw = Math.atan2(fx.vx, fx.vz);
        const segLen = Math.max(0.24, Math.min(0.68, fx.speed * skidInterval * 1.45));
        stampSkid(rearLX, rearLZ, velYaw, segLen, fx.rearWheelSlip);
        stampSkid(rearRX, rearRZ, velYaw, segLen, fx.rearWheelSlip);

        if (fx.drivetrain === 'AWD' && fx.frontWheelSlip > 0.45) {
          stampSkid(
            fx.carX + halfTrack * cosR + frontAxleZ * sinR,
            fx.carZ - halfTrack * sinR + frontAxleZ * cosR,
            velYaw,
            segLen,
            fx.rearWheelSlip
          );
          stampSkid(
            fx.carX - halfTrack * cosR + frontAxleZ * sinR,
            fx.carZ + halfTrack * sinR + frontAxleZ * cosR,
            velYaw,
            segLen,
            fx.rearWheelSlip
          );
        }
        skidDirty = true;
      }

      smokeSpawnTimer.current += dt;
      const rearAmount = SURFACE_PARAMS[getSurfaceAt(fx.carX + rearAxleZ * sinR, fx.carZ + rearAxleZ * cosR)].puffAmount;
      const smokeInterval = Math.max(0.016, 0.065 - fx.rearWheelSlip * 0.038) / rearAmount;
      if (fx.rearWheelSlip > 0.3 && smokeSpawnTimer.current >= smokeInterval) {
        smokeSpawnTimer.current = 0;
        spawnPuff(rearLX, rearLZ, fx.rearWheelSlip, fx.vx, fx.vz);
        spawnPuff(rearRX, rearRZ, fx.rearWheelSlip, fx.vx, fx.vz);
      }
    }

    // FWD wheelspin on loose ground: front wheels dig in and throw dirt
    if (fx.active && fx.drivetrain === 'FWD' && fx.frontWheelSlip > 0.4 && fx.speed > 0.6) {
      const cosR = Math.cos(fx.rotY);
      const sinR = Math.sin(fx.rotY);
      const halfTrack = fx.carWidth * 0.4;
      const frontAxleZ = fx.carLength * 0.31;
      frontSpinTimer.current += dt;
      if (frontSpinTimer.current >= 0.05) {
        frontSpinTimer.current = 0;
        const flx = fx.carX + halfTrack * cosR + frontAxleZ * sinR;
        const flz = fx.carZ - halfTrack * sinR + frontAxleZ * cosR;
        const frx = fx.carX - halfTrack * cosR + frontAxleZ * sinR;
        const frz = fx.carZ + halfTrack * sinR + frontAxleZ * cosR;
        spawnPuff(flx, flz, fx.frontWheelSlip, fx.vx, fx.vz);
        spawnPuff(frx, frz, fx.frontWheelSlip, fx.vx, fx.vz);
      }
    }

    // Driving fast over gravel / grass leaves a light dust or spray trail even without sliding
    if (fx.active && fx.speed > 5 && fx.rearWheelSlip <= 0.3) {
      const cosR = Math.cos(fx.rotY);
      const sinR = Math.sin(fx.rotY);
      const rearAxleZ = -fx.carLength * 0.31;
      const rx = fx.carX + rearAxleZ * sinR;
      const rz = fx.carZ + rearAxleZ * cosR;
      const ht = fx.carWidth * 0.4;
      // Check each rear wheel on its own; only wheels on loose ground throw dust / spray
      const rlx = rx + ht * cosR;
      const rlz = rz - ht * sinR;
      const rrx = rx - ht * cosR;
      const rrz = rz + ht * sinR;
      const leftLoose = SURFACE_PARAMS[getSurfaceAt(rlx, rlz)].fx !== 'rubber';
      const rightLoose = SURFACE_PARAMS[getSurfaceAt(rrx, rrz)].fx !== 'rubber';
      if (leftLoose || rightLoose) {
        rollDustTimer.current += dt;
        if (rollDustTimer.current >= 0.11 - Math.min(0.05, fx.speed * 0.003)) {
          rollDustTimer.current = 0;
          const useLeft = leftLoose && (!rightLoose || Math.random() < 0.5);
          if (useLeft) spawnPuff(rlx, rlz, 0.15, fx.vx, fx.vz);
          else spawnPuff(rrx, rrz, 0.15, fx.vx, fx.vz);
        }
      }
    }

    // Remote multiplayer cars drift smoke & skid marks
    if (remoteMap && remoteMap.size > 0) {
      const objList = objectsRef.current;
      remoteMap.forEach((rc, carId) => {
        const slip = rc.isDrifting ? Math.max(0.65, rc.rearWheelSlip) : rc.rearWheelSlip;
        if (slip <= 0.24 || rc.speed <= 1.0) return;

        let timers = remoteFxTimers.current.get(carId);
        if (!timers) {
          timers = { skid: 0, smoke: 0 };
          remoteFxTimers.current.set(carId, timers);
        }

        const carObj = objList?.find((o) => o.id === carId);
        const spec = carObj ? CATALOG[carObj.kind] : null;
        const halfTrack = (spec?.width ?? 1.72) * 0.4;
        const rearAxleZ = -(spec?.length ?? 4.1) * 0.31;
        const cosR = Math.cos(rc.interpRotY);
        const sinR = Math.sin(rc.interpRotY);
        const rearLX = rc.interpX + halfTrack * cosR + rearAxleZ * sinR;
        const rearLZ = rc.interpZ - halfTrack * sinR + rearAxleZ * cosR;
        const rearRX = rc.interpX - halfTrack * cosR + rearAxleZ * sinR;
        const rearRZ = rc.interpZ + halfTrack * sinR + rearAxleZ * cosR;

        timers.skid += dt;
        const skidInterval = Math.max(0.024, 0.048 - rc.speed * 0.0012);
        if (skidMesh && timers.skid >= skidInterval) {
          timers.skid = 0;
          const velYaw = Math.hypot(rc.vx, rc.vz) > 0.4 ? Math.atan2(rc.vx, rc.vz) : rc.interpRotY;
          const segLen = Math.max(0.24, Math.min(0.68, rc.speed * skidInterval * 1.45));
          stampSkid(rearLX, rearLZ, velYaw, segLen, slip);
          stampSkid(rearRX, rearRZ, velYaw, segLen, slip);
          skidDirty = true;
        }

        timers.smoke += dt;
        const smokeInterval = Math.max(0.03, 0.072 - slip * 0.036);
        if (timers.smoke >= smokeInterval) {
          timers.smoke = 0;
          spawnPuff(rearLX, rearLZ, slip, rc.vx, rc.vz);
          spawnPuff(rearRX, rearRZ, slip, rc.vx, rc.vz);
        }
      });
    }

    if (smokeColorDirty && smokeMesh?.instanceColor) {
      smokeMesh.instanceColor.needsUpdate = true;
    }

    if (skidDirty && skidMesh) {
      skidMesh.instanceMatrix.needsUpdate = true;
      if (skidMesh.instanceColor) skidMesh.instanceColor.needsUpdate = true;
    }

    // 3. Animate active smoke puffs (skipped completely when activePuffCount === 0)
    if (smokeMesh && activePuffCount.current > 0) {
      let anyUpdated = false;
      let lastAlive = -1;
      const drag = Math.max(0, 1 - 2.2 * dt);
      for (let i = 0; i < MAX_SMOKE_PUFFS; i++) {
        const p = puffs.current[i];
        if (!p.alive) continue;

        anyUpdated = true;
        p.age += dt;
        if (p.age >= p.maxAge) {
          p.alive = false;
          activePuffCount.current = Math.max(0, activePuffCount.current - 1);
          dummy.position.set(0, -10, 0);
          dummy.scale.set(0, 0, 0);
          dummy.updateMatrix();
          smokeMesh.setMatrixAt(i, dummy.matrix);
          continue;
        }

        lastAlive = i;
        const t = p.age / p.maxAge;
        p.vx *= drag;
        p.vz *= drag;
        p.x += p.vx * dt;
        p.y += p.vy * (1 - t * 0.5) * dt;
        p.z += p.vz * dt;
        p.rotY += 0.6 * dt;

        const envelope = t < 0.72 ? 0.5 + t * 2.2 : ((1 - t) / 0.28) * 2.08;
        const s = Math.max(0.001, p.baseScale * envelope);

        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.order = 'XYZ';
        dummy.rotation.set(p.rotX, p.rotY, p.rotZ);
        dummy.scale.set(s * 1.15, s * 0.85, s * 1.15);
        dummy.updateMatrix();
        smokeMesh.setMatrixAt(i, dummy.matrix);
      }

      smokeMesh.count = lastAlive + 1;
      if (anyUpdated) {
        smokeMesh.instanceMatrix.needsUpdate = true;
      }
    }
  });

  return (
    <group>
      <instancedMesh
        ref={skidMeshRef}
        args={[undefined, undefined, MAX_SKID_MARKS]}
        frustumCulled={false}
      >
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial
          color="#ffffff"
          transparent
          opacity={0.56}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-2}
        />
      </instancedMesh>

      <instancedMesh
        ref={smokeMeshRef}
        args={[undefined, undefined, MAX_SMOKE_PUFFS]}
        frustumCulled={false}
      >
        <dodecahedronGeometry args={[0.5, 1]} />
        <meshStandardMaterial
          color="#ffffff"
          roughness={0.96}
          metalness={0}
          transparent
          opacity={0.38}
          depthWrite={false}
        />
      </instancedMesh>
    </group>
  );
});
