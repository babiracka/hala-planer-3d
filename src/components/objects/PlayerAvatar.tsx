import React, { forwardRef, useImperativeHandle, useRef } from 'react';
import * as THREE from 'three';
import { CHAR_GEO, CHAR_RIG } from './characterParts';
import { SoftShadow } from '../SoftShadows';

/**
 * A player in the multiplayer walkthrough, in the same rounded style and proportions as the
 * Pan Janek NPC (it is built from the same shared body-part geometries, see characterParts.ts):
 * work jacket and baseball cap in the player's colour, charcoal work trousers, black boots.
 * Faces +Z in local space (forward = (sin rotY, cos rotY) once the root is rotated by rotY).
 *
 * Geometries and materials are module-level and shared by every avatar; only the jacket/cap
 * materials are per colour (cached, at most one per palette entry).
 */

const ZIP_GEO = new THREE.BoxGeometry(0.018, 0.36, 0.012);
const COLLAR_GEO = new THREE.TorusGeometry(0.1, 0.03, 8, 18);
/** Thumb or pointing finger, starting inside the fist and going down the forearm */
const DIGIT_GEO = new THREE.CapsuleGeometry(0.015, 0.05, 6, 10).translate(0, -0.06, 0);
const { kneeDrop: KNEE, ankleDrop: ANKLE, elbowDrop: ELBOW, hipY: HIP } = CHAR_RIG;

const MAT = {
  skin: new THREE.MeshStandardMaterial({ color: '#e5ae87', roughness: 0.68, metalness: 0.02 }),
  skinBlush: new THREE.MeshStandardMaterial({ color: '#d99873', roughness: 0.72, metalness: 0.02 }),
  hair: new THREE.MeshStandardMaterial({ color: '#4a3526', roughness: 0.85, metalness: 0.02 }),
  eyeWhite: new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.3 }),
  eyeIris: new THREE.MeshStandardMaterial({ color: '#14171c', roughness: 0.25 }),
  trousers: new THREE.MeshStandardMaterial({ color: '#2f3640', roughness: 0.84, metalness: 0.04 }),
  trouserCuff: new THREE.MeshStandardMaterial({ color: '#3d4652', roughness: 0.86, metalness: 0.03 }),
  boot: new THREE.MeshStandardMaterial({ color: '#22252a', roughness: 0.72, metalness: 0.08 }),
  sole: new THREE.MeshStandardMaterial({ color: '#121417', roughness: 0.92 }),
  zip: new THREE.MeshStandardMaterial({ color: '#d9dde3', roughness: 0.35, metalness: 0.6 }),
};

const jacketMats = new Map<string, THREE.MeshStandardMaterial>();
const capMats = new Map<string, THREE.MeshStandardMaterial>();

function jacketMaterial(color: string): THREE.MeshStandardMaterial {
  let m = jacketMats.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.74, metalness: 0.03 });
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
      roughness: 0.78,
      metalness: 0.05,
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
  /** Used only by gestures, crouching and jumping (avatarMoves.ts); zero rotation = straight */
  torso: THREE.Group;
  shinL: THREE.Group;
  shinR: THREE.Group;
  footL: THREE.Group;
  footR: THREE.Group;
  foreL: THREE.Group;
  foreR: THREE.Group;
  digit: THREE.Mesh;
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

  // Every channel is written: gestures (applyMoves) add to them afterwards
  rig.legL.rotation.set(sw * legAmp, 0, 0);
  rig.legR.rotation.set(-sw * legAmp, 0, 0);
  // Elbows-out-ish: arms hang slightly away from the body, more when running
  rig.armL.rotation.set(-sw * armAmp, 0, -0.09 - run * 0.08);
  rig.armR.rotation.set(sw * armAmp, 0, 0.09 + run * 0.08);
  rig.torso.rotation.set(0, 0, 0);
  rig.shinL.rotation.x = rig.shinR.rotation.x = 0;
  rig.footL.rotation.x = rig.footR.rotation.x = 0;
  rig.foreL.rotation.x = rig.foreR.rotation.x = 0;

  const breathe = Math.sin(anim.idleT * 1.7) * 0.008 * (1 - gait);
  const bob = Math.abs(Math.cos(anim.phase)) * 0.045 * gait * (1 + run);
  rig.body.position.set(0, bob + breathe, 0);
  rig.body.rotation.x = 0.04 * gait + 0.16 * run;
  rig.body.rotation.y = sw * 0.06 * gait;

  rig.head.rotation.y = headYaw - rig.body.rotation.y;
  rig.head.rotation.z = 0;
  // Idle: look around a touch
  rig.head.rotation.x = -rig.body.rotation.x * 0.6 + Math.sin(anim.idleT * 0.45) * 0.05 * (1 - gait);
}

interface PlayerAvatarProps {
  color: string;
  /** Start invisible; whoever drives the rig shows it (`rig.root.visible`) */
  hidden?: boolean;
  children?: React.ReactNode;
}

const EYE_X = [-0.044, 0.044];

type GroupRef = React.RefObject<THREE.Group>;

/** One leg hanging from the hip: trouser thigh + calf, cuff, black work boot. side -1 = -X */
const Leg: React.FC<{ side: 1 | -1; legRef: GroupRef; shinRef: GroupRef; footRef: GroupRef }> = ({
  side, legRef, shinRef, footRef,
}) => (
  // YXZ: knees turn outwards first, then bend
  <group ref={legRef} position={[side * CHAR_RIG.hipX, HIP, 0]} rotation-order="YXZ">
    <mesh geometry={CHAR_GEO.thigh} material={MAT.trousers} position={[0, -0.18, 0]} castShadow />
    <group ref={shinRef} position={[0, -KNEE, 0]}>
      <mesh geometry={CHAR_GEO.calf} material={MAT.trousers} position={[0, KNEE - 0.46, 0]} castShadow />
      <mesh geometry={CHAR_GEO.cuffBand} material={MAT.trouserCuff} position={[0, KNEE - 0.635, 0]} castShadow />
      <group ref={footRef} position={[0, -ANKLE, 0]}>
        <mesh geometry={CHAR_GEO.bootShaft} material={MAT.boot} position={[0, -0.01, 0.01]} castShadow />
        <mesh geometry={CHAR_GEO.bootToe} material={MAT.boot} position={[0, -0.025, 0.068]} rotation={[Math.PI / 2, 0, 0]} castShadow />
        <mesh geometry={CHAR_GEO.bootSole} material={MAT.sole} position={[0, -0.068, 0.042]} rotation={[Math.PI / 2, 0, 0]} />
      </group>
    </group>
  </group>
);

/** One arm hanging from the shoulder: jacket sleeve + bare hand. side -1 = -X (the right hand) */
const Arm: React.FC<{
  side: 1 | -1;
  armRef: GroupRef;
  foreRef: GroupRef;
  digitRef?: React.RefObject<THREE.Mesh>;
  jacket: THREE.Material;
}> = ({ side, armRef, foreRef, digitRef, jacket }) => (
  <group ref={armRef} position={[side * CHAR_RIG.shoulderX, CHAR_RIG.shoulderY, 0]}>
    <mesh geometry={CHAR_GEO.shoulder} material={jacket} castShadow />
    <mesh geometry={CHAR_GEO.upperArm} material={jacket} position={[side * 0.02, -0.14, 0]} castShadow />
    <group ref={foreRef} position={[0, -ELBOW, 0]}>
      <mesh geometry={CHAR_GEO.forearm} material={jacket} position={[side * 0.025, ELBOW - 0.33, 0.02]} rotation={[-0.12, 0, 0]} castShadow />
      <mesh geometry={CHAR_GEO.hand} material={MAT.skin} position={[side * 0.025, ELBOW - 0.465, 0.035]} scale={[0.85, 1.15, 0.9]} castShadow />
      {digitRef && (
        <mesh ref={digitRef} geometry={DIGIT_GEO} material={MAT.skin} position={[side * 0.025, ELBOW - 0.465, 0.035]} visible={false} />
      )}
    </group>
  </group>
);

/** The avatar mesh. Position/rotation of the root and limb poses are driven via the rig ref. */
export const PlayerAvatar = forwardRef<AvatarRig, PlayerAvatarProps>(({ color, hidden = false, children }, ref) => {
  const root = useRef<THREE.Group>(null!);
  const body = useRef<THREE.Group>(null!);
  const legL = useRef<THREE.Group>(null!);
  const legR = useRef<THREE.Group>(null!);
  const armL = useRef<THREE.Group>(null!);
  const armR = useRef<THREE.Group>(null!);
  const head = useRef<THREE.Group>(null!);
  const torso = useRef<THREE.Group>(null!);
  const shinL = useRef<THREE.Group>(null!);
  const shinR = useRef<THREE.Group>(null!);
  const footL = useRef<THREE.Group>(null!);
  const footR = useRef<THREE.Group>(null!);
  const foreL = useRef<THREE.Group>(null!);
  const foreR = useRef<THREE.Group>(null!);
  const digit = useRef<THREE.Mesh>(null!);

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
      torso: torso.current,
      shinL: shinL.current,
      shinR: shinR.current,
      footL: footL.current,
      footR: footR.current,
      foreL: foreL.current,
      foreR: foreR.current,
      digit: digit.current,
    }),
    []
  );

  const jacket = jacketMaterial(color);
  const cap = capMaterial(color);

  return (
    <group ref={root} visible={!hidden}>
      {/* Soft contact shadow under the boots: follows the avatar around and hides with it */}
      <SoftShadow targetRef={root} rx={0.36} rz={0.34} opacity={0.44} />
      <group ref={body}>
        <Leg side={-1} legRef={legL} shinRef={shinL} footRef={footL} />
        <Leg side={1} legRef={legR} shinRef={shinR} footRef={footR} />

        {/* Everything above the hips leans about them */}
        <group ref={torso} position={[0, HIP, 0]}>
        <group position={[0, -HIP, 0]}>
        {/* Hips in trousers, jacket over chest and belly (slimmer than Pan Janek's belly) */}
        <mesh geometry={CHAR_GEO.hips} material={MAT.trousers} position={[0, 0.86, 0]} scale={[1.12, 0.72, 0.8]} castShadow />
        <mesh geometry={CHAR_GEO.chest} material={jacket} position={[0, 1.18, -0.005]} scale={[1.1, 1.0, 0.8]} castShadow />
        <mesh geometry={CHAR_GEO.belly} material={jacket} position={[0, 1.0, 0.02]} scale={[1.02, 0.92, 0.78]} castShadow />
        <mesh geometry={ZIP_GEO} material={MAT.zip} position={[0, 1.1, 0.172]} rotation={[-0.08, 0, 0]} />
        <mesh geometry={COLLAR_GEO} material={jacket} position={[0, 1.41, 0.0]} rotation={[Math.PI / 2, 0, 0]} castShadow />

        <Arm side={-1} armRef={armL} foreRef={foreL} digitRef={digit} jacket={jacket} />
        <Arm side={1} armRef={armR} foreRef={foreR} jacket={jacket} />

        <group ref={head} position={[0, CHAR_RIG.headY, CHAR_RIG.headZ]}>
          <mesh geometry={CHAR_GEO.neck} material={MAT.skin} position={[0, -0.02, 0]} />
          <mesh geometry={CHAR_GEO.head} material={MAT.skin} position={[0, 0.115, 0]} scale={[0.97, 1.07, 0.98]} castShadow />
          <mesh geometry={CHAR_GEO.chin} material={MAT.skin} position={[0, 0.02, 0.065]} scale={[1.05, 0.8, 0.9]} />
          <mesh geometry={CHAR_GEO.ear} material={MAT.skin} position={[0.132, 0.105, -0.008]} scale={[0.65, 1.15, 0.85]} />
          <mesh geometry={CHAR_GEO.ear} material={MAT.skin} position={[-0.132, 0.105, -0.008]} scale={[0.65, 1.15, 0.85]} />
          <mesh geometry={CHAR_GEO.hairBack} material={MAT.hair} position={[0, 0.125, -0.045]} scale={[1.04, 0.92, 0.96]} />
          <mesh geometry={CHAR_GEO.hairSide} material={MAT.hair} position={[0.115, 0.135, 0.02]} />
          <mesh geometry={CHAR_GEO.hairSide} material={MAT.hair} position={[-0.115, 0.135, 0.02]} />
          <mesh geometry={CHAR_GEO.nose} material={MAT.skinBlush} position={[0, 0.105, 0.135]} scale={[1.0, 0.92, 1.0]} />
          {EYE_X.map((ex) => (
            <group key={ex} position={[ex, 0.136, 0.116]}>
              <mesh geometry={CHAR_GEO.eyeWhite} material={MAT.eyeWhite} scale={[1.1, 0.85, 0.7]} />
              <mesh geometry={CHAR_GEO.pupil} material={MAT.eyeIris} position={[0, 0, 0.009]} />
            </group>
          ))}
          <mesh geometry={CHAR_GEO.eyebrow} material={MAT.hair} position={[0.046, 0.164, 0.122]} rotation={[0, 0, -0.14]} />
          <mesh geometry={CHAR_GEO.eyebrow} material={MAT.hair} position={[-0.046, 0.164, 0.122]} rotation={[0, 0, 0.14]} />

          {/* Baseball cap in the player's colour */}
          <mesh geometry={CHAR_GEO.capDome} material={cap} position={[0, 0.172, -0.005]} scale={[1.04, 0.88, 1.06]} castShadow />
          <mesh geometry={CHAR_GEO.capBrim} material={cap} position={[0, 0.175, 0.145]} rotation={[0.18, 0, 0]} scale={[1.05, 0.18, 1.05]} castShadow />
          <mesh geometry={CHAR_GEO.capButton} material={cap} position={[0, 0.296, -0.005]} />
          <mesh geometry={CHAR_GEO.capStrap} material={cap} position={[0, 0.175, -0.145]} />
        </group>
        </group>
        </group>
      </group>
      {children}
    </group>
  );
});
PlayerAvatar.displayName = 'PlayerAvatar';
