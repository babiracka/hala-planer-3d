import React, { forwardRef, useImperativeHandle, useRef } from 'react';
import * as THREE from 'three';

/**
 * Low-poly "block" person (~1.78 m) built from boxes: cap + jacket in the player's colour,
 * dark trousers, shoes, skin-tone head and hands, two dot eyes so facing is readable.
 * Faces +Z in local space (forward = (sin rotY, cos rotY) once the root is rotated by rotY).
 *
 * Geometries and materials are module-level and shared by every avatar; only the jacket/cap
 * materials are per colour (cached, at most one per palette entry).
 */

const HIP_Y = 0.9;
const SHOULDER_Y = 1.45;
const SHOULDER_X = 0.3;

/** Box whose top face sits at the local origin: rotating its group swings it like a limb */
function hangingBox(w: number, h: number, d: number, dz = 0): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(0, -h / 2, dz);
  return g;
}

const GEO = {
  leg: hangingBox(0.17, 0.82, 0.19),
  shoe: (() => {
    const g = new THREE.BoxGeometry(0.18, 0.09, 0.28);
    g.translate(0, -0.855, 0.04);
    return g;
  })(),
  pelvis: new THREE.BoxGeometry(0.42, 0.16, 0.24),
  torso: new THREE.BoxGeometry(0.48, 0.58, 0.27),
  zip: new THREE.BoxGeometry(0.03, 0.5, 0.01),
  arm: hangingBox(0.13, 0.56, 0.15),
  hand: (() => {
    const g = new THREE.BoxGeometry(0.11, 0.12, 0.12);
    g.translate(0, -0.62, 0);
    return g;
  })(),
  neck: new THREE.BoxGeometry(0.12, 0.08, 0.12),
  head: new THREE.BoxGeometry(0.25, 0.27, 0.26),
  eye: new THREE.BoxGeometry(0.04, 0.04, 0.01),
  cap: new THREE.BoxGeometry(0.27, 0.09, 0.28),
  brim: new THREE.BoxGeometry(0.24, 0.02, 0.13),
};

const MAT = {
  skin: new THREE.MeshStandardMaterial({ color: '#e0b48f', roughness: 0.75 }),
  trousers: new THREE.MeshStandardMaterial({ color: '#2b3442', roughness: 0.85 }),
  shoes: new THREE.MeshStandardMaterial({ color: '#1a1a1d', roughness: 0.6 }),
  eyes: new THREE.MeshStandardMaterial({ color: '#16181c', roughness: 0.4 }),
  zip: new THREE.MeshStandardMaterial({ color: '#d9dde3', roughness: 0.35, metalness: 0.6 }),
};

const jacketMats = new Map<string, THREE.MeshStandardMaterial>();
const capMats = new Map<string, THREE.MeshStandardMaterial>();

function jacketMaterial(color: string): THREE.MeshStandardMaterial {
  let m = jacketMats.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.7 });
    jacketMats.set(color, m);
  }
  return m;
}

function capMaterial(color: string): THREE.MeshStandardMaterial {
  let m = capMats.get(color);
  if (!m) {
    // Slightly darker than the jacket, so cap and jacket read as two garments
    m = new THREE.MeshStandardMaterial({
      color: new THREE.Color(color).multiplyScalar(0.72),
      roughness: 0.8,
    });
    capMats.set(color, m);
  }
  return m;
}

/** Parts the animator moves every frame */
export interface AvatarRig {
  root: THREE.Group;
  body: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  head: THREE.Group;
}

export interface AvatarAnimState {
  /** Gait phase (rad), advanced proportionally to distance walked */
  phase: number;
  /** Low-passed ground speed (m/s) */
  speed: number;
  /** Idle breathing clock (s) */
  idleT: number;
}

export function createAvatarAnimState(): AvatarAnimState {
  return { phase: 0, speed: 0, idleT: Math.random() * 10 };
}

/**
 * Procedural gait: limbs swing like pendulums with amplitude proportional to speed (walk → run),
 * the body bobs twice per stride and leans forward when running. At rest: slow breathing sway.
 * `headYaw` = where the player looks relative to the body (rad). No allocation.
 */
export function animateAvatar(
  rig: AvatarRig,
  anim: AvatarAnimState,
  groundSpeed: number,
  headYaw: number,
  dt: number
): void {
  anim.speed += (groundSpeed - anim.speed) * (1 - Math.exp(-8 * dt));
  const s = anim.speed;
  // Stride ~1.4 m walking, longer when running: phase advances by 2π per stride
  const stride = 1.3 + Math.min(s, 6) * 0.12;
  anim.phase = (anim.phase + (s * dt * Math.PI * 2) / stride) % (Math.PI * 2);
  anim.idleT += dt;

  const gait = Math.min(s / 1.4, 1); // 0 = idle, 1 = full walk
  const run = Math.min(Math.max((s - 2.5) / 3, 0), 1); // 0 = walk, 1 = sprint
  const legAmp = gait * (0.55 + run * 0.35);
  const armAmp = gait * (0.45 + run * 0.55);
  const sw = Math.sin(anim.phase);

  rig.legL.rotation.x = sw * legAmp;
  rig.legR.rotation.x = -sw * legAmp;
  rig.armL.rotation.x = -sw * armAmp;
  rig.armR.rotation.x = sw * armAmp;
  // Elbows-out-ish: arms hang slightly away from the body, more when running
  rig.armL.rotation.z = -0.06 - run * 0.08;
  rig.armR.rotation.z = 0.06 + run * 0.08;

  const breathe = Math.sin(anim.idleT * 1.7) * 0.008 * (1 - gait);
  const bob = Math.abs(Math.cos(anim.phase)) * 0.045 * gait * (1 + run);
  rig.body.position.y = bob + breathe;
  rig.body.rotation.x = 0.04 * gait + 0.16 * run;
  rig.body.rotation.y = sw * 0.06 * gait;

  rig.head.rotation.y = headYaw - rig.body.rotation.y;
  // Idle: look around a touch
  rig.head.rotation.x = -rig.body.rotation.x * 0.6 + Math.sin(anim.idleT * 0.45) * 0.05 * (1 - gait);
}

interface PlayerAvatarProps {
  color: string;
  children?: React.ReactNode;
}

/** The avatar mesh. Position/rotation of the root and limb poses are driven via the rig ref. */
export const PlayerAvatar = forwardRef<AvatarRig, PlayerAvatarProps>(({ color, children }, ref) => {
  const root = useRef<THREE.Group>(null!);
  const body = useRef<THREE.Group>(null!);
  const legL = useRef<THREE.Group>(null!);
  const legR = useRef<THREE.Group>(null!);
  const armL = useRef<THREE.Group>(null!);
  const armR = useRef<THREE.Group>(null!);
  const head = useRef<THREE.Group>(null!);

  useImperativeHandle(
    ref,
    () => ({
      root: root.current,
      body: body.current,
      legL: legL.current,
      legR: legR.current,
      armL: armL.current,
      armR: armR.current,
      head: head.current,
    }),
    []
  );

  const jacket = jacketMaterial(color);
  const cap = capMaterial(color);

  return (
    <group ref={root}>
      <group ref={body}>
        {/* Legs hang from the hips, so rotating their group swings them */}
        <group ref={legL} position={[-0.11, HIP_Y, 0]}>
          <mesh geometry={GEO.leg} material={MAT.trousers} castShadow />
          <mesh geometry={GEO.shoe} material={MAT.shoes} castShadow />
        </group>
        <group ref={legR} position={[0.11, HIP_Y, 0]}>
          <mesh geometry={GEO.leg} material={MAT.trousers} castShadow />
          <mesh geometry={GEO.shoe} material={MAT.shoes} castShadow />
        </group>

        <mesh geometry={GEO.pelvis} material={MAT.trousers} position={[0, HIP_Y + 0.04, 0]} castShadow />
        <mesh geometry={GEO.torso} material={jacket} position={[0, HIP_Y + 0.38, 0]} castShadow />
        <mesh geometry={GEO.zip} material={MAT.zip} position={[0, HIP_Y + 0.38, 0.137]} />

        <group ref={armL} position={[-SHOULDER_X, SHOULDER_Y, 0]}>
          <mesh geometry={GEO.arm} material={jacket} castShadow />
          <mesh geometry={GEO.hand} material={MAT.skin} castShadow />
        </group>
        <group ref={armR} position={[SHOULDER_X, SHOULDER_Y, 0]}>
          <mesh geometry={GEO.arm} material={jacket} castShadow />
          <mesh geometry={GEO.hand} material={MAT.skin} castShadow />
        </group>

        <mesh geometry={GEO.neck} material={MAT.skin} position={[0, 1.52, 0]} />
        <group ref={head} position={[0, 1.56, 0]}>
          <mesh geometry={GEO.head} material={MAT.skin} position={[0, 0.135, 0]} castShadow />
          <mesh geometry={GEO.eye} material={MAT.eyes} position={[-0.06, 0.16, 0.131]} />
          <mesh geometry={GEO.eye} material={MAT.eyes} position={[0.06, 0.16, 0.131]} />
          <mesh geometry={GEO.cap} material={cap} position={[0, 0.29, 0]} castShadow />
          <mesh geometry={GEO.brim} material={cap} position={[0, 0.255, 0.18]} castShadow />
        </group>
      </group>
      {children}
    </group>
  );
});
PlayerAvatar.displayName = 'PlayerAvatar';
