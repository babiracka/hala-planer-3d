import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { CAR_DRIFT_SPECS, DriftFxFrameData, DrivetrainType } from '../../utils/driftPhysics';
import { getGroundY } from '../../utils/geometry';
import { effectsAmount } from '../../utils/graphicsSettings';
import { renderOrigin, renderOriginVersion } from '../../utils/renderOrigin';
import { getSurfaceAt, SURFACE_PARAMS } from '../../utils/surfaces';
import { workGroundUnderCar } from '../../utils/softGround';
import { RemoteCarLiveState } from '../../utils/multiplayer';
import { CATALOG, SceneObject } from '../../types';

const MAX_SKID_MARKS = 720;
const MAX_SMOKE_PUFFS = 150;
/** Slip (0..1) from which a wheel leaves marks / smoke */
const REAR_MARK_SLIP = 0.22;
const REAR_SMOKE_SLIP = 0.3;
const FRONT_SLIP = 0.45;
/** Other players' cars leave ruts this near to us (m) */
const RUT_REACH = 150;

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
 * - Billowing white/grey tire smoke clouds emitted from each wheel that slips
 */
export const DriftEffects: React.FC<{
  fxRef: React.MutableRefObject<DriftFxFrameData>;
  remoteCarStatesRef?: React.MutableRefObject<Map<string, RemoteCarLiveState>>;
  objects?: SceneObject[];
}> = React.memo(({ fxRef, remoteCarStatesRef, objects }) => {
  const skidMeshRef = useRef<THREE.InstancedMesh>(null);
  const smokeMeshRef = useRef<THREE.InstancedMesh>(null);

  const origin = useRef(0);
  const skidIndex = useRef(0);
  const localTimers = useRef({ skid: 0, smoke: 0 });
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

  useFrame(({ camera }, delta) => {
    if (origin.current !== renderOriginVersion()) {
      // Another region: the marks and the smoke left behind are out of sight anyway
      origin.current = renderOriginVersion();
      skidIndex.current = smokeCursor.current = activePuffCount.current = 0;
      puffs.current.forEach((p) => { p.alive = false; });
      for (const mesh of [skidMeshRef.current, smokeMeshRef.current]) {
        if (!mesh) continue;
        mesh.count = 0;
        mesh.position.set(renderOrigin.x, 0, renderOrigin.z);
      }
    }
    const fx = fxRef.current;
    const onGround = fx.active && !fx.airborne;
    const remoteMap = remoteCarStatesRef?.current;
    const hasRemote = Boolean(remoteMap && remoteMap.size > 0);
    // O(1) instant early-out when not drifting and no smoke puffs are alive
    if (!onGround && !hasRemote && activePuffCount.current === 0) return;

    const dt = Math.min(delta, 0.05);
    const skidMesh = skidMeshRef.current;
    const smokeMesh = smokeMeshRef.current;

    const stampSkid = (wx: number, wz: number, velYaw: number, segLen: number, slip: number) => {
      const sp = SURFACE_PARAMS[getSurfaceAt(wx, wz)];
      if (!skidMesh || sp.fx === 'water') return;
      const idx = skidIndex.current;
      skidIndex.current = (idx + 1) % MAX_SKID_MARKS;
      // Surface-tinted marks: black rubber on floor/concrete/asphalt, light scuffs on gravel, brown ruts on grass
      const fade = (1 - Math.min(1, slip)) * (sp.fx === 'rubber' ? 0.22 : 0.08);
      tempColor.setRGB(sp.markR + fade, sp.markG + fade, sp.markB + fade + 0.01);
      dummy.position.set(wx - renderOrigin.x, getGroundY(wx, wz) + 0.016, wz - renderOrigin.z);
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
    const smokeAmount = effectsAmount();
    const spawnPuff = (wx: number, wz: number, slip: number, vx: number, vz: number) => {
      if (smokeAmount < 1 && Math.random() >= smokeAmount) return;
      const sp = SURFACE_PARAMS[getSurfaceAt(wx, wz)];
      if (sp.fx === 'water') return; // splashes: CarParticles.tsx
      const idx = smokeCursor.current;
      const p = puffs.current[idx];
      smokeCursor.current = (smokeCursor.current + 1) % MAX_SMOKE_PUFFS;
      if (!p.alive) activePuffCount.current += 1;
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

    // Marks and smoke come only from the wheels that really slip (an open diff lights up just one)
    const emitWheels = (
      x: number,
      z: number,
      rotY: number,
      width: number,
      length: number,
      slip: ArrayLike<number>,
      drivetrain: DrivetrainType,
      vx: number,
      vz: number,
      speed: number,
      timers: { skid: number; smoke: number },
      slowdown: number
    ) => {
      const front = Math.max(slip[0], slip[1]);
      const rear = Math.max(slip[2], slip[3]);
      if (speed <= 0.6 || (rear <= REAR_MARK_SLIP && front <= FRONT_SLIP)) return;
      const cosR = Math.cos(rotY);
      const sinR = Math.sin(rotY);

      timers.skid += dt;
      const skidInterval = Math.max(0.018, 0.042 - speed * 0.0014) * slowdown;
      const marks = Boolean(skidMesh) && speed > 1.1 && timers.skid >= skidInterval;
      if (marks) timers.skid = 0;

      timers.smoke += dt;
      const amount = SURFACE_PARAMS[getSurfaceAt(x, z)].puffAmount;
      const smoke = timers.smoke >= (Math.max(0.016, 0.065 - Math.max(front, rear) * 0.038) * slowdown) / amount;
      if (smoke) timers.smoke = 0;
      if (!marks && !smoke) return;

      const velYaw = speed > 0.4 ? Math.atan2(vx, vz) : rotY;
      const segLen = Math.max(0.24, Math.min(1.5, speed * skidInterval * 1.45));
      for (let i = 0; i < 4; i++) {
        const isFront = i < 2;
        const s = slip[i];
        const side = (i & 1 ? -1 : 1) * width * 0.4;
        const along = (isFront ? 1 : -1) * length * 0.31;
        const wx = x + side * cosR + along * sinR;
        const wz = z - side * sinR + along * cosR;
        if (marks && s > (isFront ? FRONT_SLIP : REAR_MARK_SLIP)) {
          stampSkid(wx, wz, velYaw, segLen, s);
          skidDirty = true;
        }
        if (smoke && s > (isFront ? FRONT_SLIP : REAR_SMOKE_SLIP) && (!isFront || drivetrain !== 'RWD')) {
          spawnPuff(wx, wz, s, vx, vz);
        }
      }
    };

    if (onGround) {
      emitWheels(
        fx.carX, fx.carZ, fx.rotY, fx.carWidth, fx.carLength,
        fx.wheelSlip, fx.drivetrain, fx.vx, fx.vz, fx.speed, localTimers.current, 1
      );
    }

    // Driving fast over gravel / grass leaves a light dust or spray trail even without sliding
    if (onGround && fx.speed > 5 && fx.rearWheelSlip <= 0.3) {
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
        if (!rc.wheelSlip || rc.speed <= 0.6) return;

        let timers = remoteFxTimers.current.get(carId);
        if (!timers) {
          timers = { skid: 0, smoke: 0 };
          remoteFxTimers.current.set(carId, timers);
        }

        const kind = objList?.find((o) => o.id === carId)?.kind;
        const spec = kind ? CATALOG[kind] : null;
        if (spec && Math.hypot(rc.interpX - camera.position.x, rc.interpZ - camera.position.z) < RUT_REACH) {
          workGroundUnderCar(rc.interpX, rc.interpZ, rc.interpRotY, spec.width, spec.length, rc.wheelSlip, rc.speed, dt);
        }
        emitWheels(
          rc.interpX, rc.interpZ, rc.interpRotY, spec?.width ?? 1.72, spec?.length ?? 4.1,
          rc.wheelSlip, (kind && CAR_DRIFT_SPECS[kind]?.drivetrain) || 'RWD', rc.vx, rc.vz, rc.speed, timers, 1.2
        );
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

        dummy.position.set(p.x - renderOrigin.x, p.y, p.z - renderOrigin.z);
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
