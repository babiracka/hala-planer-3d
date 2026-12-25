import React, { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { SceneObject } from '../../types';
import { getAudioContext, resumeOnGesture } from '../../utils/audioContext';
import { getGroundY } from '../../utils/geometry';
import { isIntroOn } from '../../intro/introStore';
import { isVisiting } from '../../sights/visit';
import { isArrested } from '../../police/arrest';
import { photo } from '../../photo/photoState';
import { getGestureEye } from '../../utils/gestureView';
import { isLocalKnockedDown } from '../../utils/playerKnockdown';
import { getScooter } from '../../kukirin/scooting';
import { landingDip, localMoves } from '../../utils/playerMoves';
import { bendLeg } from './avatarMoves';
import { CHAR_GEO, CHAR_RIG } from './characterParts';

/** Synthesizes a playful Minecraft-style crunchy chomp sound via Web Audio API */
let crunchNoiseBuf: AudioBuffer | null = null;
function playKebabChomp(isFinishGulp = false): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  resumeOnGesture();
  const t = ctx.currentTime;

  if (isFinishGulp) {
    // Classic tiny satisfied finishing "gulp / burp" pitch glide
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160, t);
    osc.frequency.exponentialRampToValueAtTime(92, t + 0.16);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    osc.connect(lp);
    lp.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.19);
    return;
  }

  // Create short crisp noise buffer once
  if (!crunchNoiseBuf || crunchNoiseBuf.sampleRate !== ctx.sampleRate) {
    const len = Math.floor(ctx.sampleRate * 0.12);
    crunchNoiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = crunchNoiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      // Granular crunchy envelope (Minecraft-like bite crackle!)
      const env = Math.sin((i / len) * Math.PI);
      const grain = i % 37 < 14 ? 1.0 : 0.35;
      ch[i] = (Math.random() * 2 - 1) * env * grain;
    }
  }

  const src = ctx.createBufferSource();
  src.buffer = crunchNoiseBuf;
  src.playbackRate.value = 0.85 + Math.random() * 0.38;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1350 + Math.random() * 900;
  bp.Q.value = 1.3;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.28, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
  src.connect(bp);
  bp.connect(g);
  g.connect(ctx.destination);
  src.start(t);

  // Crisp low pop/snap of the bite
  const pop = ctx.createOscillator();
  pop.type = 'triangle';
  pop.frequency.setValueAtTime(240 + Math.random() * 90, t);
  pop.frequency.exponentialRampToValueAtTime(78, t + 0.05);
  const pg = ctx.createGain();
  pg.gain.setValueAtTime(0.18, t);
  pg.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
  pop.connect(pg);
  pg.connect(ctx.destination);
  pop.start(t);
  pop.stop(t + 0.06);
}

/** Shared materials for the first-person avatar body & 3D kebabs */
const FP_MATS = {
  skin: new THREE.MeshStandardMaterial({ color: '#e5ae87', roughness: 0.68, metalness: 0.02 }),
  jacket: new THREE.MeshStandardMaterial({ color: '#2563eb', roughness: 0.74, metalness: 0.04 }),
  zip: new THREE.MeshStandardMaterial({ color: '#d9dde3', roughness: 0.35, metalness: 0.6 }),
  trousers: new THREE.MeshStandardMaterial({ color: '#2f3640', roughness: 0.84, metalness: 0.04 }),
  trouserCuff: new THREE.MeshStandardMaterial({ color: '#3d4652', roughness: 0.86, metalness: 0.03 }),
  boot: new THREE.MeshStandardMaterial({ color: '#22252a', roughness: 0.72, metalness: 0.08 }),
  sole: new THREE.MeshStandardMaterial({ color: '#121417', roughness: 0.92 }),
  // Kebab materials
  foil: new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.28, metalness: 0.85 }),
  pita: new THREE.MeshStandardMaterial({ color: '#d4a36a', roughness: 0.82, metalness: 0.02 }),
  meat: new THREE.MeshStandardMaterial({ color: '#5c3317', roughness: 0.78, metalness: 0.04 }),
  lettuce: new THREE.MeshStandardMaterial({ color: '#4ade80', roughness: 0.85 }),
  tomato: new THREE.MeshStandardMaterial({ color: '#ef4444', roughness: 0.55 }),
  sauce: new THREE.MeshStandardMaterial({ color: '#fef9c3', roughness: 0.35 }),
  tray: new THREE.MeshStandardMaterial({ color: '#a16207', roughness: 0.88 }),
};

const ZIP_GEO = new THREE.BoxGeometry(0.018, 0.36, 0.012);

/** Stylized 3D kebab roll (silver foil base + toasted lavash/pita + meat, lettuce, tomato & garlic sauce) */
const KebabMesh: React.FC<{
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: [number, number, number];
}> = React.memo(({
  position = [0, 0, 0] as [number, number, number],
  rotation = [0, 0, 0] as [number, number, number],
  scale = [1, 1, 1] as [number, number, number],
}) => (
  <group position={position} rotation={rotation} scale={scale}>
    {/* Crinkled silver foil bottom half */}
    <mesh position={[0, -0.055, 0]} castShadow material={FP_MATS.foil}>
      <cylinderGeometry args={[0.042, 0.036, 0.11, 12]} />
    </mesh>
    {/* Golden toasted pita/tortilla upper half */}
    <mesh position={[0, 0.045, 0]} castShadow material={FP_MATS.pita}>
      <cylinderGeometry args={[0.044, 0.042, 0.11, 12]} />
    </mesh>
    {/* Crispy kebab meat filling */}
    <mesh position={[0, 0.102, 0]} material={FP_MATS.meat}>
      <sphereGeometry args={[0.036, 10, 8]} />
    </mesh>
    {/* Fresh lettuce & tomato bits */}
    <mesh position={[0.018, 0.112, 0.014]} material={FP_MATS.lettuce}>
      <sphereGeometry args={[0.016, 8, 8]} />
    </mesh>
    <mesh position={[-0.016, 0.11, -0.012]} material={FP_MATS.lettuce}>
      <sphereGeometry args={[0.015, 8, 8]} />
    </mesh>
    <mesh position={[-0.012, 0.116, 0.015]} material={FP_MATS.tomato}>
      <sphereGeometry args={[0.012, 8, 8]} />
    </mesh>
    {/* Garlic sauce drizzle on top */}
    <mesh position={[0.004, 0.122, -0.002]} scale={[1.2, 0.45, 1.0]} material={FP_MATS.sauce}>
      <sphereGeometry args={[0.016, 8, 8]} />
    </mesh>
  </group>
));

/**
 * 3D kebab platter appearing on the sofa's wooden coffee table whenever the player sits down.
 */
export const SofaKebabPlatter: React.FC<{
  sofa: SceneObject | null;
  kebabsRemaining: number;
}> = React.memo(({ sofa, kebabsRemaining }) => {
  if (!sofa) return null;

  // Coffee table in FurnitureModel.tsx (kind === 'sofa') sits at local (0.42, 0.425, 0.42)
  const cos = Math.cos(sofa.rotationY);
  const sin = Math.sin(sofa.rotationY);
  const tx = sofa.x + 0.42 * cos + 0.42 * sin;
  const tz = sofa.z - 0.42 * sin + 0.42 * cos;
  const ty = getGroundY(tx, tz) + 0.43;

  return (
    <group position={[tx, ty, tz]} rotation={[0, sofa.rotationY, 0]}>
      {/* Warm craft-paper tray on the coffee table */}
      <mesh position={[0, 0.008, 0]} receiveShadow castShadow material={FP_MATS.tray}>
        <boxGeometry args={[0.42, 0.016, 0.56]} />
      </mesh>
      {/* Small garlic & spicy sauce cups */}
      <mesh position={[0.14, 0.028, -0.18]} castShadow material={FP_MATS.sauce}>
        <cylinderGeometry args={[0.028, 0.022, 0.036, 10]} />
      </mesh>
      <mesh position={[0.14, 0.028, -0.08]} castShadow material={FP_MATS.tomato}>
        <cylinderGeometry args={[0.028, 0.022, 0.036, 10]} />
      </mesh>

      {/* Up to 3 kebabs resting on the tray */}
      {kebabsRemaining >= 1 && (
        <KebabMesh position={[-0.06, 0.055, -0.14]} rotation={[Math.PI / 2, 0.15, 1.38]} />
      )}
      {kebabsRemaining >= 2 && (
        <KebabMesh position={[-0.04, 0.055, 0.02]} rotation={[Math.PI / 2, -0.1, 1.58]} />
      )}
      {kebabsRemaining >= 3 && (
        <KebabMesh position={[-0.05, 0.055, 0.17]} rotation={[Math.PI / 2, 0.22, 1.48]} />
      )}
    </group>
  );
});

interface FirstPersonAvatarProps {
  visible: boolean;
  sittingSofa: SceneObject | null;
  /** Monotonic trigger counter incremented each time the user clicks "Zjedz kebaba" */
  eatKebabSeq: number;
}

const EAT_DURATION_SEC = 3.8;

const { kneeDrop: KNEE, ankleDrop: ANKLE } = CHAR_RIG;

/** One leg with a knee and an ankle (bent only when crouching or jumping) */
const FpLeg: React.FC<{ x: number; legRef: React.RefObject<THREE.Group>; shinRef: React.RefObject<THREE.Group>; footRef: React.RefObject<THREE.Group> }> = ({
  x, legRef, shinRef, footRef,
}) => (
  <group ref={legRef} position={[x, CHAR_RIG.hipY, 0]}>
    <mesh geometry={CHAR_GEO.thigh} material={FP_MATS.trousers} position={[0, -0.18, 0]} />
    <group ref={shinRef} position={[0, -KNEE, 0]}>
      <mesh geometry={CHAR_GEO.calf} material={FP_MATS.trousers} position={[0, KNEE - 0.46, 0]} />
      <mesh geometry={CHAR_GEO.cuffBand} material={FP_MATS.trouserCuff} position={[0, KNEE - 0.635, 0]} />
      <group ref={footRef} position={[0, -ANKLE, 0]}>
        <mesh geometry={CHAR_GEO.bootShaft} material={FP_MATS.boot} position={[0, -0.01, 0.01]} />
        <mesh geometry={CHAR_GEO.bootToe} material={FP_MATS.boot} position={[0, -0.025, 0.068]} rotation={[Math.PI / 2, 0, 0]} />
        <mesh geometry={CHAR_GEO.bootSole} material={FP_MATS.sole} position={[0, -0.068, 0.042]} rotation={[Math.PI / 2, 0, 0]} />
      </group>
    </group>
  </group>
);

/** Scratch for `bendLeg` */
const bones = { leg: null! as THREE.Object3D, shin: null! as THREE.Object3D, foot: null! as THREE.Object3D };

/**
 * First-person local player avatar body (headless so it never blocks the camera):
 * - Walking: lets you see your own jacket, swinging arms/hands, trousers & stepping boots when looking down.
 * - Sitting on sofa: sits naturally on the cushion with legs forward; raising & eating a kebab in your right hand!
 */
export const FirstPersonAvatar: React.FC<FirstPersonAvatarProps> = React.memo(({
  visible,
  sittingSofa,
  eatKebabSeq,
}) => {
  const { camera } = useThree();
  const rootRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const legLRef = useRef<THREE.Group>(null);
  const legRRef = useRef<THREE.Group>(null);
  const shinLRef = useRef<THREE.Group>(null);
  const shinRRef = useRef<THREE.Group>(null);
  const footLRef = useRef<THREE.Group>(null);
  const footRRef = useRef<THREE.Group>(null);
  const armLRef = useRef<THREE.Group>(null);
  const armRRef = useRef<THREE.Group>(null);
  const fpEatGroupRef = useRef<THREE.Group>(null);
  const handKebabRef = useRef<THREE.Group>(null);

  const stateRef = useRef({
    prevX: 0,
    prevZ: 0,
    initialized: false,
    walkPhase: 0,
    smoothSpeed: 0,
    idleT: 0,
    lastEatSeq: 0,
    eatTimer: 0,
    lastChompStep: -1,
    playedFinishGulp: false,
  });

  const forwardVec = useMemo(() => new THREE.Vector3(), []);
  const camFwd = useMemo(() => new THREE.Vector3(), []);
  const camRight = useMemo(() => new THREE.Vector3(), []);
  const camUp = useMemo(() => new THREE.Vector3(), []);

  useFrame((_, delta) => {
    const root = rootRef.current;
    if (!root) return;
    // Knocked down or making a gesture: the whole body is shown from outside instead
    if (!visible || photo.active || isLocalKnockedDown() || getGestureEye() || isArrested() || isIntroOn() || isVisiting() || getScooter()) {
      root.visible = false;
      if (fpEatGroupRef.current) fpEatGroupRef.current.visible = false;
      return;
    }
    root.visible = true;

    const dt = Math.min(delta, 0.05);
    const st = stateRef.current;
    st.idleT += dt;

    // Trigger kebab eating animation when eatKebabSeq increments
    if (eatKebabSeq !== st.lastEatSeq) {
      st.lastEatSeq = eatKebabSeq;
      if (eatKebabSeq > 0) {
        st.eatTimer = EAT_DURATION_SEC;
        st.lastChompStep = -1;
        st.playedFinishGulp = false;
      }
    }
    if (st.eatTimer > 0) {
      st.eatTimer = Math.max(0, st.eatTimer - dt);
    }

    camera.getWorldDirection(forwardVec);
    forwardVec.y = 0;
    if (forwardVec.lengthSq() > 1e-6) forwardVec.normalize();
    const lookYaw = Math.atan2(forwardVec.x, forwardVec.z);

    if (sittingSofa) {
      // Seated pose cleanly below & behind the camera so looking down never clips inside the torso!
      const groundY = getGroundY(camera.position.x, camera.position.z);
      root.position.set(
        camera.position.x - forwardVec.x * 0.2,
        groundY - 0.5,
        camera.position.z - forwardVec.z * 0.2
      );
      root.rotation.set(0, lookYaw, 0);

      if (bodyRef.current) {
        bodyRef.current.position.y = Math.sin(st.idleT * 1.6) * 0.004;
        bodyRef.current.rotation.set(0, 0, 0);
      }
      // Legs bent forward on the sofa seat
      if (legLRef.current) legLRef.current.rotation.set(-1.38, 0.06, 0);
      if (legRRef.current) legRRef.current.rotation.set(-1.38, -0.06, 0);
      for (const j of [shinLRef, shinRRef, footLRef, footRRef]) j.current?.rotation.set(0, 0, 0);

      // Left arm rests relaxed beside the hip
      if (armLRef.current) {
        armLRef.current.rotation.set(-0.35, 0, -0.14);
      }

      // First-person camera-anchored right hand + kebab right in front of your face/eyes!
      const eating = st.eatTimer > 0;
      if (armRRef.current) {
        armRRef.current.visible = !eating;
        armRRef.current.rotation.set(-0.35, 0, 0.14);
      }
      if (fpEatGroupRef.current && handKebabRef.current) {
        if (eating) {
          const u = 1 - st.eatTimer / EAT_DURATION_SEC; // 0..1
          let lift = 0;
          let bitePull = 0;
          let kebabScaleY = 1.0;

          if (u < 0.18) {
            const p = u / 0.18;
            lift = p * p * (3 - 2 * p);
          } else if (u < 0.85) {
            lift = 1;
            const bitePhase = ((u - 0.18) / 0.67) * 3; // 3 clear bites
            const biteIdx = Math.floor(bitePhase);
            const localBite = bitePhase - biteIdx;
            bitePull = Math.sin(localBite * Math.PI);
            const remaining = Math.max(0, 1 - (biteIdx + (localBite > 0.55 ? 1 : 0)) / 3);
            kebabScaleY = remaining;

            // Play 9 rhythmic Minecraft-style crunchy chomps across the 3 bites!
            const chompStep = Math.floor(((u - 0.18) / 0.67) * 9);
            if (chompStep !== st.lastChompStep && chompStep >= 0 && chompStep < 9) {
              st.lastChompStep = chompStep;
              playKebabChomp(false);
            }
          } else {
            const p = (u - 0.85) / 0.15;
            lift = 1 - p * p * (3 - 2 * p);
            kebabScaleY = 0;
            if (!st.playedFinishGulp) {
              st.playedFinishGulp = true;
              playKebabChomp(true);
            }
          }

          // Place hand + kebab right in front of the player's eyes/mouth in camera space!
          camera.getWorldDirection(camFwd);
          camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
          camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);

          const distFwd = 0.36 - bitePull * 0.11;
          const offRight = 0.11 - bitePull * 0.055;
          const offUp = -0.34 + lift * 0.24 + bitePull * 0.055;

          fpEatGroupRef.current.visible = true;
          fpEatGroupRef.current.position
            .copy(camera.position)
            .addScaledVector(camFwd, distFwd)
            .addScaledVector(camRight, offRight)
            .addScaledVector(camUp, offUp);
          fpEatGroupRef.current.quaternion.copy(camera.quaternion);
          fpEatGroupRef.current.rotateX(-0.22 + bitePull * 0.28);
          fpEatGroupRef.current.rotateZ(0.18 - bitePull * 0.1);

          handKebabRef.current.visible = kebabScaleY > 0.05;
          handKebabRef.current.scale.set(1, Math.max(0.01, kebabScaleY), 1);
        } else {
          fpEatGroupRef.current.visible = false;
          handKebabRef.current.visible = false;
        }
      }
      return;
    }

    // === ON-FOOT FIRST-PERSON BODY ===
    if (fpEatGroupRef.current) fpEatGroupRef.current.visible = false;
    if (armRRef.current) armRRef.current.visible = true;
    const px = camera.position.x;
    const pz = camera.position.z;
    if (!st.initialized) {
      st.prevX = px;
      st.prevZ = pz;
      st.initialized = true;
    }
    const instSpeed = dt > 0 ? Math.hypot(px - st.prevX, pz - st.prevZ) / dt : 0;
    st.prevX = px;
    st.prevZ = pz;
    st.smoothSpeed += (instSpeed - st.smoothSpeed) * (1 - Math.exp(-10 * dt));

    const groundY = getGroundY(px, pz);
    // Offset slightly behind camera so looking forward is unobstructed while looking down shows your body & feet
    root.position.set(px - forwardVec.x * 0.2, groundY - 0.04 + localMoves.jump.h, pz - forwardVec.z * 0.2);
    root.rotation.set(0, lookYaw, 0);

    const gait = Math.min(1, st.smoothSpeed / 1.6);
    const run = Math.min(1, Math.max(0, (st.smoothSpeed - 3.6) / 2.6));
    st.walkPhase = (st.walkPhase + st.smoothSpeed * dt * 4.4) % (Math.PI * 2);
    const sw = Math.sin(st.walkPhase);

    if (bodyRef.current) {
      bodyRef.current.position.y = Math.abs(Math.cos(st.walkPhase)) * 0.032 * gait + Math.sin(st.idleT * 1.8) * 0.006 * (1 - gait);
      bodyRef.current.rotation.set(0.03 * gait, sw * 0.04 * gait, 0);
    }
    if (legLRef.current) legLRef.current.rotation.set(sw * 0.55 * gait, 0, 0);
    if (legRRef.current) legRRef.current.rotation.set(-sw * 0.55 * gait, 0, 0);
    if (armLRef.current) armLRef.current.rotation.set(-sw * 0.45 * gait, 0, -0.11 - run * 0.06);
    if (armRRef.current) armRRef.current.rotation.set(sw * 0.45 * gait, 0, 0.11 + run * 0.06);
    if (handKebabRef.current) handKebabRef.current.visible = false;

    // Crouching, landing and jumping: hips down, knees bent, the feet stay on the ground
    const { crouch, jump } = localMoves;
    const drop = Math.max(0.5 * crouch, 0.08 * landingDip(jump));
    if (bodyRef.current) bodyRef.current.position.y -= drop;
    const step = sw * 0.15 * gait * crouch;
    const bend = Math.min(1, crouch * 2 + landingDip(jump));
    const tuck = jump.airborne ? Math.min(1, jump.h * 5) : 0;
    for (const side of [1, -1]) {
      const leg = (side > 0 ? legLRef : legRRef).current;
      const shin = (side > 0 ? shinLRef : shinRRef).current;
      const foot = (side > 0 ? footLRef : footRRef).current;
      if (!leg || !shin || !foot) continue;
      shin.rotation.x = 0.9 * tuck;
      foot.rotation.x = 0;
      leg.rotation.x -= 0.6 * tuck;
      if (bend > 0) {
        bones.leg = leg;
        bones.shin = shin;
        bones.foot = foot;
        bendLeg(bones, drop, 0.12 * crouch - side * step, 0, bend);
      }
    }
    // Arms in front of the knees
    if (armLRef.current) armLRef.current.rotation.x -= 0.6 * crouch + 0.5 * tuck;
    if (armRRef.current) armRRef.current.rotation.x -= 0.6 * crouch + 0.5 * tuck;
  });

  return (
    <>
      <group ref={rootRef} visible={false}>
      <group ref={bodyRef}>
        {/* Left leg (+X), right leg (-X) */}
        <FpLeg x={CHAR_RIG.hipX} legRef={legLRef} shinRef={shinLRef} footRef={footLRef} />
        <FpLeg x={-CHAR_RIG.hipX} legRef={legRRef} shinRef={shinRRef} footRef={footRRef} />

        {/* Torso & work jacket (headless & collarless so camera never clips inside hollow neck!) */}
        <mesh geometry={CHAR_GEO.hips} material={FP_MATS.trousers} position={[0, 0.86, 0]} scale={[1.12, 0.78, 0.82]} />
        <mesh geometry={CHAR_GEO.chest} material={FP_MATS.jacket} position={[0, 1.12, 0]} scale={[1.06, 0.92, 0.8]} />
        <mesh geometry={ZIP_GEO} material={FP_MATS.zip} position={[0, 1.1, 0.168]} />

        {/* Left Arm (+X) */}
        <group ref={armLRef} position={[CHAR_RIG.shoulderX, CHAR_RIG.shoulderY - 0.04, 0]}>
          <mesh geometry={CHAR_GEO.shoulder} material={FP_MATS.jacket} />
          <mesh geometry={CHAR_GEO.upperArm} material={FP_MATS.jacket} position={[0.02, -0.14, 0]} />
          <mesh geometry={CHAR_GEO.forearm} material={FP_MATS.jacket} position={[0.025, -0.33, 0.02]} rotation={[-0.12, 0, 0]} />
          <mesh geometry={CHAR_GEO.hand} material={FP_MATS.skin} position={[0.025, -0.465, 0.035]} scale={[0.85, 1.15, 0.9]} />
        </group>

        {/* Right Arm (-X) */}
        <group ref={armRRef} position={[-CHAR_RIG.shoulderX, CHAR_RIG.shoulderY - 0.04, 0]}>
          <mesh geometry={CHAR_GEO.shoulder} material={FP_MATS.jacket} />
          <mesh geometry={CHAR_GEO.upperArm} material={FP_MATS.jacket} position={[-0.02, -0.14, 0]} />
          <mesh geometry={CHAR_GEO.forearm} material={FP_MATS.jacket} position={[-0.025, -0.33, 0.02]} rotation={[-0.12, 0, 0]} />
          <mesh geometry={CHAR_GEO.hand} material={FP_MATS.skin} position={[-0.025, -0.465, 0.035]} scale={[0.85, 1.15, 0.9]} />
        </group>
      </group>
      </group>

      {/* Camera-space first-person right hand + kebab viewmodel (right in front of your face while eating!) */}
      <group ref={fpEatGroupRef} visible={false}>
        {/* Sleeve forearm coming from bottom-right */}
        <mesh position={[0.04, -0.16, 0.08]} rotation={[0.55, 0, 0.25]} material={FP_MATS.jacket}>
          <capsuleGeometry args={[0.044, 0.16, 8, 12]} />
        </mesh>
        {/* Hand gripping the silver foil base of the kebab */}
        <mesh position={[0, -0.045, 0.01]} scale={[0.95, 1.05, 0.95]} material={FP_MATS.skin}>
          <sphereGeometry args={[0.046, 12, 10]} />
        </mesh>
        {/* Kebab shrinking bite by bite right in front of your face! */}
        <group ref={handKebabRef} position={[0, 0.02, 0]} visible={false}>
          <KebabMesh />
        </group>
      </group>
    </>
  );
});
