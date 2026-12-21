import React, { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { getGroundY } from '../../utils/geometry';
import { SpriteLabel } from '../ui/SpriteLabel';

interface PatrolWaypoint {
  x: number;
  z: number;
  pauseSec: number;
  /** Only visit this waypoint when the hall entry gate is open */
  requiresGateOpen?: boolean;
}

const PATROL_ROUTE: PatrolWaypoint[] = [
  { x: -6.2, z: 7.25, pauseSec: 2.8 }, // In front of our hall gate
  { x: 4.2, z: 7.25, pauseSec: 3.2, requiresGateOpen: true }, // Walks up the ramp into the hall corridor
  { x: -6.2, z: 7.25, pauseSec: 0.4 }, // Back out onto the plaza
  { x: -8.5, z: 22.0, pauseSec: 2.0 }, // West along the main concrete plaza
  { x: -11.0, z: 45.0, pauseSec: 3.0 }, // Watching the central drift courtyard
  { x: -27.0, z: 46.0, pauseSec: 3.2 }, // Strolls into the central courtyard
  { x: -11.0, z: 62.0, pauseSec: 1.8 }, // Loops toward the portiernia
  { x: -6.5, z: 73.5, pauseSec: 2.8 }, // Checks by the gatehouse
  { x: -8.0, z: 34.0, pauseSec: 1.5 }, // Walks back east across the plaza
  { x: -8.2, z: -8.5, pauseSec: 2.6 }, // Inspects the eastern bay
  { x: -6.5, z: 1.5, pauseSec: 1.0 }, // Returns toward our hall ramp
];

interface PanJanekProps {
  gateOpen: boolean;
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
}

/**
 * Autonomous NPC "Pan Janek" — stylized low-poly mechanic in black baseball cap,
 * iconic thick mustache, dark long-sleeve shirt, denim overalls with brass buckles,
 * rolled cuffs, wrench & shop rag in pockets, patrolling the Smardzów yard & hall.
 */
export const PanJanek: React.FC<PanJanekProps> = React.memo(({ gateOpen, carGroupRefs }) => {
  const rootRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Group>(null);
  const rightLegRef = useRef<THREE.Group>(null);

  const gateOpenRef = useRef(gateOpen);
  gateOpenRef.current = gateOpen;

  // Mutable 60 FPS AI state (zero React re-renders)
  const ai = useRef({
    x: -6.2,
    z: 7.25,
    rotY: Math.PI / 2,
    waypointIdx: 1,
    pauseTimer: 1.8,
    walkPhase: 0,
    idlePhase: 0,
    dodging: false,
  });

  // Shared materials for low draw-call overhead
  const mats = useMemo(() => {
    return {
      skin: new THREE.MeshStandardMaterial({ color: '#e6b18a', roughness: 0.72, metalness: 0.02 }),
      cap: new THREE.MeshStandardMaterial({ color: '#1e2026', roughness: 0.78, metalness: 0.06 }),
      hair: new THREE.MeshStandardMaterial({ color: '#b4bac2', roughness: 0.85, metalness: 0.02 }),
      mustache: new THREE.MeshStandardMaterial({ color: '#3b3d42', roughness: 0.85, metalness: 0.02 }),
      eye: new THREE.MeshStandardMaterial({ color: '#14161a', roughness: 0.35 }),
      shirt: new THREE.MeshStandardMaterial({ color: '#24272d', roughness: 0.82, metalness: 0.04 }),
      denim: new THREE.MeshStandardMaterial({ color: '#3b5982', roughness: 0.84, metalness: 0.05 }),
      denimPocket: new THREE.MeshStandardMaterial({ color: '#334d72', roughness: 0.86, metalness: 0.05 }),
      denimCuff: new THREE.MeshStandardMaterial({ color: '#6b85a8', roughness: 0.84, metalness: 0.04 }),
      brass: new THREE.MeshStandardMaterial({ color: '#c89d4c', roughness: 0.32, metalness: 0.78 }),
      boot: new THREE.MeshStandardMaterial({ color: '#222428', roughness: 0.75, metalness: 0.08 }),
      sole: new THREE.MeshStandardMaterial({ color: '#131518', roughness: 0.92 }),
      wrench: new THREE.MeshStandardMaterial({ color: '#b8c2cc', roughness: 0.28, metalness: 0.82 }),
      rag: new THREE.MeshStandardMaterial({ color: '#cfc5b4', roughness: 0.92 }),
    };
  }, []);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const root = rootRef.current;
    if (!root) return;

    const st = ai.current;
    st.idlePhase += dt;

    // 1. Check if any car is close so Pan Janek steps aside & reacts instead of getting run over
    let dodgeX = 0;
    let dodgeZ = 0;
    let nearestCarDistSq = 18.0; // ~4.24 m awareness radius
    const cars = carGroupRefs.current;
    for (const id in cars) {
      const grp = cars[id];
      if (!grp) continue;
      const dx = st.x - grp.position.x;
      const dz = st.z - grp.position.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < nearestCarDistSq && dSq > 0.01) {
        nearestCarDistSq = dSq;
        const d = Math.sqrt(dSq);
        dodgeX = dx / d;
        dodgeZ = dz / d;
      }
    }

    let isMoving = false;
    let moveSpeed = 1.42;

    if (nearestCarDistSq < 11.5) {
      // Step briskly out of the car's way!
      st.dodging = true;
      moveSpeed = 2.35;
      const nx = st.x + dodgeX * moveSpeed * dt;
      const nz = st.z + dodgeZ * moveSpeed * dt;
      // Keep him outside solid walls (simple safe clamp on plaza)
      if (nx > -48 && nx < 22 && nz > -50 && nz < 82) {
        st.x = nx;
        st.z = nz;
      }
      const targetYaw = Math.atan2(dodgeX, dodgeZ);
      const diff = Math.atan2(Math.sin(targetYaw - st.rotY), Math.cos(targetYaw - st.rotY));
      st.rotY += diff * Math.min(1, dt * 8);
      isMoving = true;
    } else {
      st.dodging = false;

      // Skip indoor hall waypoint if gate is closed
      let wp = PATROL_ROUTE[st.waypointIdx];
      if (wp.requiresGateOpen && !gateOpenRef.current) {
        st.waypointIdx = (st.waypointIdx + 1) % PATROL_ROUTE.length;
        wp = PATROL_ROUTE[st.waypointIdx];
      }

      if (st.pauseTimer > 0) {
        st.pauseTimer -= dt;
      } else {
        const dx = wp.x - st.x;
        const dz = wp.z - st.z;
        const dist = Math.hypot(dx, dz);

        if (dist < 0.35) {
          st.pauseTimer = wp.pauseSec;
          st.waypointIdx = (st.waypointIdx + 1) % PATROL_ROUTE.length;
        } else {
          const step = Math.min(dist, moveSpeed * dt);
          st.x += (dx / dist) * step;
          st.z += (dz / dist) * step;

          const targetYaw = Math.atan2(dx, dz);
          const diff = Math.atan2(Math.sin(targetYaw - st.rotY), Math.cos(targetYaw - st.rotY));
          st.rotY += diff * Math.min(1, dt * 5.5);
          isMoving = true;
        }
      }
    }

    // 2. Ground-following height (walks smoothly up/down the 80 cm hall ramp!)
    const groundY = getGroundY(st.x, st.z);
    root.position.set(st.x, groundY, st.z);
    root.rotation.y = st.rotY;

    // 3. Articulated walk / idle / dodge animation
    if (isMoving) {
      st.walkPhase += dt * (st.dodging ? 11.5 : 7.4);
      const swing = Math.sin(st.walkPhase);
      const bob = Math.abs(Math.cos(st.walkPhase)) * 0.032;

      if (bodyRef.current) {
        bodyRef.current.position.y = bob;
        bodyRef.current.rotation.z = swing * 0.03;
      }
      if (leftLegRef.current) leftLegRef.current.rotation.x = swing * 0.52;
      if (rightLegRef.current) rightLegRef.current.rotation.x = -swing * 0.52;

      if (st.dodging) {
        // Raises arms slightly in surprise when dodging a drifting car
        if (leftArmRef.current) {
          leftArmRef.current.rotation.x = -0.75 + swing * 0.25;
          leftArmRef.current.rotation.z = 0.38;
        }
        if (rightArmRef.current) {
          rightArmRef.current.rotation.x = -0.75 - swing * 0.25;
          rightArmRef.current.rotation.z = -0.38;
        }
      } else {
        if (leftArmRef.current) {
          leftArmRef.current.rotation.x = -swing * 0.42;
          leftArmRef.current.rotation.z = 0.08;
        }
        if (rightArmRef.current) {
          rightArmRef.current.rotation.x = swing * 0.42;
          rightArmRef.current.rotation.z = -0.08;
        }
      }
      if (headRef.current) {
        headRef.current.rotation.y *= 0.88;
      }
    } else {
      // Relaxed idle breathing & looking around the yard
      const relax = Math.min(1, dt * 8);
      if (bodyRef.current) {
        bodyRef.current.position.y = Math.sin(st.idlePhase * 2.1) * 0.008;
        bodyRef.current.rotation.z *= 1 - relax;
      }
      if (leftLegRef.current) leftLegRef.current.rotation.x *= 1 - relax;
      if (rightLegRef.current) rightLegRef.current.rotation.x *= 1 - relax;
      if (leftArmRef.current) {
        leftArmRef.current.rotation.x *= 1 - relax;
        leftArmRef.current.rotation.z += (0.09 - leftArmRef.current.rotation.z) * relax;
      }
      if (rightArmRef.current) {
        rightArmRef.current.rotation.x *= 1 - relax;
        rightArmRef.current.rotation.z += (-0.09 - rightArmRef.current.rotation.z) * relax;
      }
      if (headRef.current) {
        headRef.current.rotation.y = Math.sin(st.idlePhase * 1.15) * 0.42;
      }
    }
  });

  return (
    <group ref={rootRef} position={[-6.2, 0, 7.25]}>
      {/* Floating name label */}
      <SpriteLabel position={[0, 2.08, 0]} text="Pan Janek" subtext="Mechanik" height={0.42} />

      <group ref={bodyRef}>
        {/* ==================== LEGS & WORK BOOTS ==================== */}
        {/* Left leg (+X) */}
        <group ref={leftLegRef} position={[0.125, 0.78, 0]}>
          {/* Denim trouser leg */}
          <mesh position={[0, -0.32, 0]} castShadow material={mats.denim}>
            <cylinderGeometry args={[0.105, 0.092, 0.62, 10]} />
          </mesh>
          {/* Side cargo pocket */}
          <mesh position={[0.095, -0.22, 0]} material={mats.denimPocket}>
            <boxGeometry args={[0.03, 0.14, 0.11]} />
          </mesh>
          {/* Rolled-up lighter denim cuff */}
          <mesh position={[0, -0.63, 0]} castShadow material={mats.denimCuff}>
            <cylinderGeometry args={[0.098, 0.098, 0.075, 10]} />
          </mesh>
          {/* Work boot */}
          <mesh position={[0, -0.71, 0.035]} castShadow material={mats.boot}>
            <boxGeometry args={[0.135, 0.11, 0.25]} />
          </mesh>
          {/* Thick boot sole */}
          <mesh position={[0, -0.765, 0.038]} material={mats.sole}>
            <boxGeometry args={[0.145, 0.032, 0.265]} />
          </mesh>
        </group>

        {/* Right leg (-X) */}
        <group ref={rightLegRef} position={[-0.125, 0.78, 0]}>
          <mesh position={[0, -0.32, 0]} castShadow material={mats.denim}>
            <cylinderGeometry args={[0.105, 0.092, 0.62, 10]} />
          </mesh>
          <mesh position={[-0.095, -0.22, 0]} material={mats.denimPocket}>
            <boxGeometry args={[0.03, 0.14, 0.11]} />
          </mesh>
          <mesh position={[0, -0.63, 0]} castShadow material={mats.denimCuff}>
            <cylinderGeometry args={[0.098, 0.098, 0.075, 10]} />
          </mesh>
          <mesh position={[0, -0.71, 0.035]} castShadow material={mats.boot}>
            <boxGeometry args={[0.135, 0.11, 0.25]} />
          </mesh>
          <mesh position={[0, -0.765, 0.038]} material={mats.sole}>
            <boxGeometry args={[0.145, 0.032, 0.265]} />
          </mesh>
        </group>

        {/* ==================== TORSO, DARK SHIRT & DENIM OVERALLS ==================== */}
        {/* Pelvis / hips in denim */}
        <mesh position={[0, 0.85, 0]} castShadow material={mats.denim}>
          <boxGeometry args={[0.45, 0.22, 0.29]} />
        </mesh>

        {/* Stout dark long-sleeve shirt torso */}
        <mesh position={[0, 1.15, 0]} castShadow material={mats.shirt}>
          <cylinderGeometry args={[0.23, 0.245, 0.48, 12]} />
        </mesh>
        {/* Slight friendly mechanic belly curve */}
        <mesh position={[0, 1.02, 0.06]} scale={[1.05, 0.92, 0.85]} castShadow material={mats.denim}>
          <sphereGeometry args={[0.225, 12, 10]} />
        </mesh>

        {/* Denim overalls front bib */}
        <mesh position={[0, 1.14, 0.145]} castShadow material={mats.denim}>
          <boxGeometry args={[0.31, 0.34, 0.14]} />
        </mesh>
        {/* Front chest pocket + flap + brass snap button */}
        <mesh position={[0, 1.15, 0.222]} material={mats.denimPocket}>
          <boxGeometry args={[0.19, 0.13, 0.025]} />
        </mesh>
        <mesh position={[0, 1.2, 0.236]} material={mats.brass}>
          <cylinderGeometry args={[0.012, 0.012, 0.01, 10]} />
        </mesh>

        {/* Overalls back panel */}
        <mesh position={[0, 1.05, -0.145]} castShadow material={mats.denim}>
          <boxGeometry args={[0.34, 0.26, 0.11]} />
        </mesh>

        {/* Front shoulder straps + brass buckles */}
        {[-0.125, 0.125].map((sx, idx) => (
          <group key={idx}>
            <mesh position={[sx, 1.32, 0.155]} rotation={[0.16, 0, 0]} material={mats.denim}>
              <boxGeometry args={[0.055, 0.19, 0.028]} />
            </mesh>
            {/* Brass buckle */}
            <mesh position={[sx, 1.29, 0.172]} material={mats.brass}>
              <boxGeometry args={[0.062, 0.042, 0.016]} />
            </mesh>
            {/* Top shoulder strap wrap */}
            <mesh position={[sx, 1.4, 0.0]} material={mats.denim}>
              <boxGeometry args={[0.058, 0.032, 0.28]} />
            </mesh>
            {/* Back Y-strap */}
            <mesh
              position={[sx * 0.65, 1.28, -0.16]}
              rotation={[-0.15, 0, sx > 0 ? 0.32 : -0.32]}
              material={mats.denim}
            >
              <boxGeometry args={[0.055, 0.24, 0.028]} />
            </mesh>
          </group>
        ))}

        {/* Chrome open-end wrench poking out of back-right pocket */}
        <group position={[-0.14, 0.91, -0.195]} rotation={[0.18, 0.1, -0.22]}>
          <mesh material={mats.wrench}>
            <boxGeometry args={[0.022, 0.18, 0.01]} />
          </mesh>
          <mesh position={[0, 0.095, 0]} material={mats.wrench}>
            <torusGeometry args={[0.024, 0.008, 8, 12, Math.PI * 1.45]} />
          </mesh>
        </group>

        {/* Beige shop rag hanging out of left hip pocket */}
        <mesh position={[0.235, 0.82, -0.05]} rotation={[0.12, 0, -0.18]} castShadow material={mats.rag}>
          <boxGeometry args={[0.045, 0.2, 0.11]} />
        </mesh>

        {/* ==================== ARMS & HANDS ==================== */}
        {/* Left arm (+X) */}
        <group ref={leftArmRef} position={[0.295, 1.33, 0]} rotation={[0, 0, 0.09]}>
          <mesh position={[0.02, -0.22, 0]} castShadow material={mats.shirt}>
            <cylinderGeometry args={[0.072, 0.06, 0.44, 10]} />
          </mesh>
          {/* Hand */}
          <mesh position={[0.02, -0.47, 0.01]} castShadow material={mats.skin}>
            <boxGeometry args={[0.075, 0.11, 0.085]} />
          </mesh>
        </group>

        {/* Right arm (-X) */}
        <group ref={rightArmRef} position={[-0.295, 1.33, 0]} rotation={[0, 0, -0.09]}>
          <mesh position={[-0.02, -0.22, 0]} castShadow material={mats.shirt}>
            <cylinderGeometry args={[0.072, 0.06, 0.44, 10]} />
          </mesh>
          {/* Hand */}
          <mesh position={[-0.02, -0.47, 0.01]} castShadow material={mats.skin}>
            <boxGeometry args={[0.075, 0.11, 0.085]} />
          </mesh>
        </group>

        {/* ==================== HEAD, MUSTACHE & BLACK BASEBALL CAP ==================== */}
        <group ref={headRef} position={[0, 1.47, 0.02]}>
          {/* Neck */}
          <mesh position={[0, -0.02, 0]} material={mats.skin}>
            <cylinderGeometry args={[0.075, 0.085, 0.09, 10]} />
          </mesh>
          {/* Head */}
          <mesh position={[0, 0.11, 0]} scale={[0.96, 1.06, 0.98]} castShadow material={mats.skin}>
            <sphereGeometry args={[0.138, 14, 12]} />
          </mesh>
          {/* Ears */}
          <mesh position={[0.132, 0.1, -0.01]} material={mats.skin}>
            <sphereGeometry args={[0.028, 8, 8]} />
          </mesh>
          <mesh position={[-0.132, 0.1, -0.01]} material={mats.skin}>
            <sphereGeometry args={[0.028, 8, 8]} />
          </mesh>
          {/* Grey side & back hair peeking under the cap */}
          <mesh position={[0, 0.125, -0.045]} material={mats.hair}>
            <sphereGeometry args={[0.125, 12, 10]} />
          </mesh>
          {/* Nose */}
          <mesh position={[0, 0.105, 0.138]} material={mats.skin}>
            <sphereGeometry args={[0.024, 8, 8]} />
          </mesh>
          {/* Eyes */}
          <mesh position={[0.046, 0.135, 0.12]} material={mats.eye}>
            <sphereGeometry args={[0.014, 8, 8]} />
          </mesh>
          <mesh position={[-0.046, 0.135, 0.12]} material={mats.eye}>
            <sphereGeometry args={[0.014, 8, 8]} />
          </mesh>
          {/* Grey eyebrows */}
          <mesh position={[0.046, 0.162, 0.122]} rotation={[0, 0, -0.08]} material={mats.hair}>
            <boxGeometry args={[0.042, 0.014, 0.014]} />
          </mesh>
          <mesh position={[-0.046, 0.162, 0.122]} rotation={[0, 0, 0.08]} material={mats.hair}>
            <boxGeometry args={[0.042, 0.014, 0.014]} />
          </mesh>
          {/* Iconic thick Pan Janek mustache */}
          <mesh position={[0, 0.072, 0.134]} rotation={[0.12, 0, 0]} material={mats.mustache}>
            <boxGeometry args={[0.108, 0.032, 0.032]} />
          </mesh>
          <mesh position={[0.052, 0.062, 0.128]} rotation={[0, 0.25, -0.45]} material={mats.mustache}>
            <boxGeometry args={[0.034, 0.022, 0.024]} />
          </mesh>
          <mesh position={[-0.052, 0.062, 0.128]} rotation={[0, -0.25, 0.45]} material={mats.mustache}>
            <boxGeometry args={[0.034, 0.022, 0.024]} />
          </mesh>

          {/* Black baseball cap crown */}
          <mesh position={[0, 0.175, -0.005]} scale={[1.03, 0.85, 1.05]} castShadow material={mats.cap}>
            <sphereGeometry args={[0.142, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58]} />
          </mesh>
          {/* Cap brim / visor */}
          <mesh position={[0, 0.18, 0.145]} rotation={[0.14, 0, 0]} castShadow material={mats.cap}>
            <cylinderGeometry args={[0.11, 0.115, 0.014, 14]} />
          </mesh>
          {/* Cap top button */}
          <mesh position={[0, 0.296, -0.005]} material={mats.cap}>
            <sphereGeometry args={[0.015, 8, 8]} />
          </mesh>
        </group>
      </group>
    </group>
  );
});
