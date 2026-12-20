import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { DriftFxFrameData } from '../../utils/driftPhysics';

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
 * - Persistent dark rubber skid marks on the concrete yard & workshop floor
 * - Billowing white/grey tire smoke clouds emitted from slipping rear (or AWD) wheels
 */
export const DriftEffects: React.FC<{
  fxRef: React.MutableRefObject<DriftFxFrameData>;
}> = ({ fxRef }) => {
  const skidMeshRef = useRef<THREE.InstancedMesh>(null);
  const smokeMeshRef = useRef<THREE.InstancedMesh>(null);

  const skidIndex = useRef(0);
  const skidSpawnTimer = useRef(0);
  const smokeSpawnTimer = useRef(0);
  const smokeCursor = useRef(0);

  // Reusable math objects (zero GC per frame)
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const tempColor = useMemo(() => new THREE.Color(), []);

  // Pre-allocate smoke particle pool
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

  // Initialize all instances hidden below ground
  useEffect(() => {
    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    if (skidMeshRef.current) {
      for (let i = 0; i < MAX_SKID_MARKS; i++) {
        skidMeshRef.current.setMatrixAt(i, zeroMat);
        skidMeshRef.current.setColorAt(i, new THREE.Color('#14161a'));
      }
      skidMeshRef.current.instanceMatrix.needsUpdate = true;
      if (skidMeshRef.current.instanceColor) {
        skidMeshRef.current.instanceColor.needsUpdate = true;
      }
    }
    if (smokeMeshRef.current) {
      for (let i = 0; i < MAX_SMOKE_PUFFS; i++) {
        smokeMeshRef.current.setMatrixAt(i, zeroMat);
      }
      smokeMeshRef.current.instanceMatrix.needsUpdate = true;
    }
  }, []);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const fx = fxRef.current;
    const skidMesh = skidMeshRef.current;
    const smokeMesh = smokeMeshRef.current;

    if (fx.active && fx.rearWheelSlip > 0.22 && fx.speed > 1.1) {
      const cosR = Math.cos(fx.rotY);
      const sinR = Math.sin(fx.rotY);
      const halfTrack = fx.carWidth * 0.4;
      const rearAxleZ = -fx.carLength * 0.31;
      const frontAxleZ = fx.carLength * 0.31;

      const toWorld = (lx: number, lz: number): [number, number] => [
        fx.carX + lx * cosR + lz * sinR,
        fx.carZ - lx * sinR + lz * cosR,
      ];

      // 1. Spawn persistent rubber skid marks along velocity vector
      skidSpawnTimer.current += dt;
      const skidInterval = Math.max(0.018, 0.042 - fx.speed * 0.0014);
      if (skidMesh && skidSpawnTimer.current >= skidInterval) {
        skidSpawnTimer.current = 0;
        const velYaw = Math.atan2(fx.vx, fx.vz);
        const segLen = Math.max(0.24, Math.min(0.68, fx.speed * skidInterval * 1.45));
        const tireWidth = 0.21;
        const darkness = 0.08 + (1 - fx.rearWheelSlip) * 0.22; // Darker rubber at higher slip
        tempColor.setRGB(darkness, darkness, darkness + 0.015);

        const wheels: Array<[number, number]> = [
          toWorld(+halfTrack, rearAxleZ),
          toWorld(-halfTrack, rearAxleZ),
        ];

        // AWD also leaves subtle front tire tracks during heavy 4-wheel drifts
        if (fx.drivetrain === 'AWD' && fx.frontWheelSlip > 0.45) {
          wheels.push(toWorld(+halfTrack, frontAxleZ), toWorld(-halfTrack, frontAxleZ));
        }

        for (const [wx, wz] of wheels) {
          const idx = skidIndex.current;
          skidIndex.current = (idx + 1) % MAX_SKID_MARKS;

          dummy.position.set(wx, 0.016, wz);
          dummy.rotation.order = 'YXZ';
          dummy.rotation.set(-Math.PI / 2, velYaw, 0);
          dummy.scale.set(tireWidth, segLen, 1);
          dummy.updateMatrix();

          skidMesh.setMatrixAt(idx, dummy.matrix);
          skidMesh.setColorAt(idx, tempColor);
        }
        skidMesh.instanceMatrix.needsUpdate = true;
        if (skidMesh.instanceColor) skidMesh.instanceColor.needsUpdate = true;
      }

      // 2. Spawn tire smoke clouds from rear contact patches
      smokeSpawnTimer.current += dt;
      const smokeInterval = Math.max(0.022, 0.065 - fx.rearWheelSlip * 0.038);
      if (fx.rearWheelSlip > 0.3 && smokeSpawnTimer.current >= smokeInterval) {
        smokeSpawnTimer.current = 0;
        const rearWheels: Array<[number, number]> = [
          toWorld(+halfTrack, rearAxleZ),
          toWorld(-halfTrack, rearAxleZ),
        ];

        for (const [wx, wz] of rearWheels) {
          const p = puffs.current[smokeCursor.current];
          smokeCursor.current = (smokeCursor.current + 1) % MAX_SMOKE_PUFFS;

          p.alive = true;
          p.age = 0;
          p.maxAge = 0.65 + fx.rearWheelSlip * 0.6 + Math.random() * 0.25;
          p.x = wx + (Math.random() - 0.5) * 0.16;
          p.y = 0.14 + Math.random() * 0.08;
          p.z = wz + (Math.random() - 0.5) * 0.16;
          // Smoke inherits partial velocity + random turbulent spread + gentle rise
          p.vx = fx.vx * 0.14 + (Math.random() - 0.5) * 0.9;
          p.vy = 0.55 + fx.rearWheelSlip * 0.65 + Math.random() * 0.35;
          p.vz = fx.vz * 0.14 + (Math.random() - 0.5) * 0.9;
          p.baseScale = 0.18 + fx.rearWheelSlip * 0.16;
          p.rotX = Math.random() * Math.PI;
          p.rotY = Math.random() * Math.PI;
          p.rotZ = Math.random() * Math.PI;
        }
      }
    }

    // 3. Animate active smoke puffs
    if (smokeMesh) {
      let anyUpdated = false;
      for (let i = 0; i < MAX_SMOKE_PUFFS; i++) {
        const p = puffs.current[i];
        if (!p.alive) continue;

        anyUpdated = true;
        p.age += dt;
        if (p.age >= p.maxAge) {
          p.alive = false;
          dummy.position.set(0, -10, 0);
          dummy.scale.set(0, 0, 0);
          dummy.updateMatrix();
          smokeMesh.setMatrixAt(i, dummy.matrix);
          continue;
        }

        const t = p.age / p.maxAge; // 0..1
        // Slow horizontal drag, gentle rise
        p.vx *= Math.max(0, 1 - 2.2 * dt);
        p.vz *= Math.max(0, 1 - 2.2 * dt);
        p.x += p.vx * dt;
        p.y += p.vy * (1 - t * 0.5) * dt;
        p.z += p.vz * dt;
        p.rotY += 0.6 * dt;

        // Grow quickly then shrink gently away at the end of life (since InstancedMesh shares opacity)
        const envelope = t < 0.72 ? 0.5 + t * 2.2 : (1 - t) / 0.28 * 2.08;
        const s = Math.max(0.001, p.baseScale * envelope);

        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.order = 'XYZ';
        dummy.rotation.set(p.rotX, p.rotY, p.rotZ);
        dummy.scale.set(s * 1.15, s * 0.85, s * 1.15);
        dummy.updateMatrix();
        smokeMesh.setMatrixAt(i, dummy.matrix);
      }

      if (anyUpdated) {
        smokeMesh.instanceMatrix.needsUpdate = true;
      }
    }
  });

  return (
    <group>
      {/* Persistent dark tire skid marks on the floor */}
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

      {/* Billowing tire smoke clouds */}
      <instancedMesh
        ref={smokeMeshRef}
        args={[undefined, undefined, MAX_SMOKE_PUFFS]}
        frustumCulled={false}
      >
        <dodecahedronGeometry args={[0.5, 1]} />
        <meshStandardMaterial
          color="#e2e8f0"
          roughness={0.96}
          metalness={0}
          transparent
          opacity={0.38}
          depthWrite={false}
        />
      </instancedMesh>
    </group>
  );
};
