import React, { forwardRef, useImperativeHandle, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { Head } from '../../character/Head';
import { readLook, type Look } from '../../character/look';
import { FIXED, outfitOf, type Outfit } from '../../character/outfit';
import { CHAR_GEO, CHAR_RIG } from './characterParts';
import { SoftShadow } from '../SoftShadows';

/**
 * A player in the multiplayer walkthrough, in the same rounded style and proportions as the
 * Pan Janek NPC (it is built from the same shared body-part geometries, see characterParts.ts):
 * by default a work jacket and baseball cap in the player's colour, charcoal work trousers, black boots. What the
 * player chose in the character editor (src/character/) replaces these.
 * Faces +Z in local space (forward = (sin rotY, cos rotY) once the root is rotated by rotY).
 *
 * Geometries and materials are module-level and shared by every avatar.
 */

const ZIP_GEO = new THREE.BoxGeometry(0.018, 0.36, 0.012);
const COLLAR_GEO = new THREE.TorusGeometry(0.1, 0.03, 8, 18);
const HOOD_GEO = new THREE.TorusGeometry(0.1, 0.05, 10, 20);
const POCKET_GEO = new THREE.BoxGeometry(0.2, 0.09, 0.03);
const BAND_GEO = new THREE.CylinderGeometry(0.228, 0.228, 0.035, 24, 1, true);
const STRIPE_GEO = new THREE.BoxGeometry(0.012, 0.3, 0.03);
/** Thumb or pointing finger, starting inside the fist and going down the forearm */
const DIGIT_GEO = new THREE.CapsuleGeometry(0.015, 0.05, 6, 10).translate(0, -0.06, 0);
const { kneeDrop: KNEE, ankleDrop: ANKLE, elbowDrop: ELBOW, hipY: HIP } = CHAR_RIG;

/** Width and depth of the trunk, and of the legs, for every `build` */
const BUILDS: ReadonlyArray<{ trunk: [number, number, number]; legs: [number, number, number] }> = [
  { trunk: [1, 1, 1], legs: [1, 1, 1] },
  { trunk: [0.88, 1, 0.86], legs: [0.86, 1, 0.86] },
  { trunk: [1.14, 1, 1.14], legs: [1.1, 1, 1.12] },
  { trunk: [1.08, 1, 1.05], legs: [1.06, 1, 1.06] },
];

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
  /** Of the top: the player's colour in the room */
  color: string;
  /** The rest of the character, as the text of character/look.ts */
  look?: string;
  /** false: outside the game's scene, which draws the contact shadows */
  grounded?: boolean;
  /** Start invisible; whoever drives the rig shows it (`rig.root.visible`) */
  hidden?: boolean;
  children?: React.ReactNode;
}

type GroupRef = React.RefObject<THREE.Group>;

/** One leg hanging from the hip: trouser thigh + calf, cuff, black work boot. side -1 = -X */
const Leg: React.FC<{
  side: 1 | -1; legRef: GroupRef; shinRef: GroupRef; footRef: GroupRef; look: Look; outfit: Outfit;
}> = ({ side, legRef, shinRef, footRef, look, outfit }) => {
  const wide = BUILDS[look.build].legs;
  const striped = look.bottom === 2;
  return (
    // YXZ: knees turn outwards first, then bend
    <group ref={legRef} position={[side * CHAR_RIG.hipX, HIP, 0]} rotation-order="YXZ">
      <mesh geometry={CHAR_GEO.thigh} material={outfit.bottom} position={[0, -0.18, 0]} scale={wide} castShadow />
      {striped && <mesh geometry={STRIPE_GEO} material={FIXED.white} position={[side * 0.1 * wide[0], -0.16, 0]} />}
      <group ref={shinRef} position={[0, -KNEE, 0]}>
        <mesh geometry={CHAR_GEO.calf} material={outfit.calf} position={[0, KNEE - 0.46, 0]} scale={wide} castShadow />
        {striped && <mesh geometry={STRIPE_GEO} material={FIXED.white} position={[side * 0.088 * wide[0], KNEE - 0.46, 0]} />}
        <mesh geometry={CHAR_GEO.cuffBand} material={outfit.cuff} position={[0, KNEE - 0.635, 0]} castShadow />
        <group ref={footRef} position={[0, -ANKLE, 0]}>
          <mesh geometry={CHAR_GEO.bootShaft} material={outfit.boot} position={[0, -0.01, 0.01]} castShadow />
          <mesh geometry={CHAR_GEO.bootToe} material={outfit.boot} position={[0, -0.025, 0.068]} rotation={[Math.PI / 2, 0, 0]} castShadow />
          <mesh geometry={CHAR_GEO.bootSole} material={FIXED.sole} position={[0, -0.068, 0.042]} rotation={[Math.PI / 2, 0, 0]} />
        </group>
      </group>
    </group>
  );
};

/** Hips, chest and belly with what is on them */
const Trunk: React.FC<{ look: Look; outfit: Outfit }> = ({ look, outfit }) => (
  <group scale={BUILDS[look.build].trunk}>
    {/* Jacket over chest and belly (slimmer than Pan Janek's belly) */}
    <mesh geometry={CHAR_GEO.hips} material={outfit.bottom} position={[0, 0.86, 0]} scale={[1.12, 0.72, 0.8]} castShadow />
    <mesh geometry={CHAR_GEO.chest} material={outfit.top} position={[0, 1.18, -0.005]} scale={[1.1, 1.0, 0.8]} castShadow />
    <mesh geometry={CHAR_GEO.belly} material={outfit.top} position={[0, 1.0, 0.02]} scale={[1.02, 0.92, 0.78]} castShadow />
    {look.build === 3 && <mesh geometry={CHAR_GEO.belly} material={outfit.top} position={[0, 1.02, 0.09]} scale={[0.98, 0.86, 0.82]} castShadow />}
    {look.top === 0 && look.build !== 3 && <mesh geometry={ZIP_GEO} material={FIXED.zip} position={[0, 1.1, 0.172]} rotation={[-0.08, 0, 0]} />}
    {look.top === 1 && (
      <>
        <mesh geometry={HOOD_GEO} material={outfit.sleeve} position={[0, 1.4, -0.05]} rotation={[Math.PI / 2 - 0.35, 0, 0]} scale={[1.1, 1.15, 1]} castShadow />
        <mesh geometry={POCKET_GEO} material={outfit.hat} position={[0, 0.98, look.build === 3 ? 0.258 : 0.18]} />
      </>
    )}
    {look.top === 3 && [1.02, 1.16].map((y) => (
      <mesh key={y} geometry={BAND_GEO} material={FIXED.reflective} position={[0, y, look.build === 3 ? 0.04 : 0.008]} scale={[1.02, 1, look.build === 3 ? 1.02 : 0.83]} />
    ))}
    <mesh geometry={COLLAR_GEO} material={outfit.sleeve} position={[0, 1.41, 0.0]} rotation={[Math.PI / 2, 0, 0]} castShadow />
  </group>
);

/** One arm hanging from the shoulder: jacket sleeve + bare hand. side -1 = -X (the right hand) */
const Arm: React.FC<{
  side: 1 | -1;
  armRef: GroupRef;
  foreRef: GroupRef;
  digitRef?: React.RefObject<THREE.Mesh>;
  outfit: Outfit;
}> = ({ side, armRef, foreRef, digitRef, outfit }) => (
  <group ref={armRef} position={[side * CHAR_RIG.shoulderX, CHAR_RIG.shoulderY, 0]}>
    <mesh geometry={CHAR_GEO.shoulder} material={outfit.sleeve} castShadow />
    <mesh geometry={CHAR_GEO.upperArm} material={outfit.sleeve} position={[side * 0.02, -0.14, 0]} castShadow />
    <group ref={foreRef} position={[0, -ELBOW, 0]}>
      <mesh geometry={CHAR_GEO.forearm} material={outfit.forearm} position={[side * 0.025, ELBOW - 0.33, 0.02]} rotation={[-0.12, 0, 0]} castShadow />
      <mesh geometry={CHAR_GEO.hand} material={outfit.skin} position={[side * 0.025, ELBOW - 0.465, 0.035]} scale={[0.85, 1.15, 0.9]} castShadow />
      {digitRef && (
        <mesh ref={digitRef} geometry={DIGIT_GEO} material={outfit.skin} position={[side * 0.025, ELBOW - 0.465, 0.035]} visible={false} />
      )}
    </group>
  </group>
);

/** The avatar mesh. Position/rotation of the root and limb poses are driven via the rig ref. */
export const PlayerAvatar = forwardRef<AvatarRig, PlayerAvatarProps>(({ color, look: text = '', grounded = true, hidden = false, children }, ref) => {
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

  // Changing clothes keeps the joints: whoever drives the rig holds on to them
  const look = useMemo(() => readLook(text), [text]);
  const outfit = useMemo(() => outfitOf(look, color), [look, color]);

  return (
    <group ref={root} visible={!hidden}>
      {/* Soft contact shadow under the boots: follows the avatar around and hides with it */}
      {grounded && <SoftShadow targetRef={root} rx={0.36} rz={0.34} opacity={0.44} />}
      <group ref={body}>
        <Leg side={-1} legRef={legL} shinRef={shinL} footRef={footL} look={look} outfit={outfit} />
        <Leg side={1} legRef={legR} shinRef={shinR} footRef={footR} look={look} outfit={outfit} />

        {/* Everything above the hips leans about them */}
        <group ref={torso} position={[0, HIP, 0]}>
        <group position={[0, -HIP, 0]}>
        <Trunk look={look} outfit={outfit} />

        <Arm side={-1} armRef={armL} foreRef={foreL} digitRef={digit} outfit={outfit} />
        <Arm side={1} armRef={armR} foreRef={foreR} outfit={outfit} />

        <group ref={head} position={[0, CHAR_RIG.headY, CHAR_RIG.headZ]}>
          <Head look={look} outfit={outfit} />
        </group>
        </group>
        </group>
      </group>
      {children}
    </group>
  );
});
PlayerAvatar.displayName = 'PlayerAvatar';
