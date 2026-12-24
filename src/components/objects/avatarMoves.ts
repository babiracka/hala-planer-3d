import * as THREE from 'three';
import { createJumpArc, gestureDef, landingDip, startJump, stepJump, type GestureId, type JumpArc, type PlayerMovesView } from '../../utils/playerMoves';
import { headroomAt } from '../../utils/walkCollision';
import { CHAR_RIG } from './characterParts';
import type { AvatarAnimState, AvatarRig } from './PlayerAvatar';

/**
 * Gestures, crouching and jumping on the procedural avatar: a layer applied on top of
 * `animateAvatar` every frame. A gesture only says where the hands go (torso space, metres),
 * how deep the knees bend and how torso and head lean; two-bone IK does the rest.
 * No allocation: everything goes through the module-level `P`.
 *
 * The avatar faces +Z, so its right hand is `armL` (the one at -X).
 */

/** Per-avatar state, for ourselves and for every other player */
export interface AvatarMoves {
  crouch: number;
  gesture: GestureId | null;
  gestureStartMs: number;
  /** Gesture weight, eased in and out */
  w: number;
  jump: JumpArc;
  /** In-the-air pose weight */
  air: number;
  /** Last jump counter seen, null until the first packet */
  jumpsSeen: number | null;
}

export function createAvatarMoves(): AvatarMoves {
  return { crouch: 0, gesture: null, gestureStartMs: 0, w: 0, jump: createJumpArc(), air: 0, jumpsSeen: null };
}

export function resetAvatarMoves(m: AvatarMoves): void {
  m.crouch = m.w = m.air = 0;
  m.gesture = null;
  m.jump.h = m.jump.v = m.jump.landT = 0;
  m.jump.airborne = false;
  m.jumpsSeen = null;
}

function setGesture(m: AvatarMoves, id: GestureId | null, startMs: number, dt: number): void {
  // Packets carry the elapsed time: only a clearly different start is a new gesture
  if (id && (id !== m.gesture || Math.abs(startMs - m.gestureStartMs) > 400)) {
    if (id !== m.gesture) m.w = Math.min(m.w, 0.3);
    m.gesture = id;
    m.gestureStartMs = startMs;
  }
  m.w += ((id ? 1 : 0) - m.w) * (1 - Math.exp(-(id ? 9 : 11) * dt));
  if (!id && m.w < 0.01) {
    m.w = 0;
    m.gesture = null;
  }
}

/** Our own body: jump and crouch are already simulated, only the gesture needs easing */
export function followLocalMoves(m: AvatarMoves, local: PlayerMovesView, dt: number): void {
  m.crouch = local.crouch;
  m.jump.h = local.jump.h;
  m.jump.airborne = local.jump.airborne;
  m.jump.landT = local.jump.landT;
  setGesture(m, local.gesture, local.gestureStartMs, dt);
}

/** Another player, from their latest packet (received `receivedMs`). True while something is moving */
export function followRemoteMoves(
  m: AvatarMoves,
  packet: { crouch?: boolean; jump?: number; emote?: GestureId; emoteT?: number },
  receivedMs: number, x: number, z: number, dt: number
): boolean {
  const down = packet.crouch ? 1 : 0;
  m.crouch += (down - m.crouch) * (1 - Math.exp(-13 * dt));
  const jumps = packet.jump ?? 0;
  if (m.jumpsSeen !== null && jumps !== m.jumpsSeen) startJump(m.jump);
  m.jumpsSeen = jumps;
  if (m.jump.airborne || m.jump.landT > 0) stepJump(m.jump, dt, Math.max(0, headroomAt(x, z) - 1.8));

  let id = packet.emote ?? null;
  const startMs = receivedMs - (packet.emoteT ?? 0);
  // The last packet may have been lost: end on time anyway
  if (id && performance.now() - startMs > gestureDef(id).duration * 1000) id = null;
  setGesture(m, id, startMs, dt);
  return m.w > 0 || m.jump.airborne || m.jump.landT > 0 || Math.abs(down - m.crouch) > 0.01;
}

// --- legs -----------------------------------------------------------------------------------

const THIGH = CHAR_RIG.kneeDrop;
const SHIN = CHAR_RIG.ankleDrop;
const LEG = THIGH + SHIN;

interface LegBones {
  leg: THREE.Object3D;
  shin: THREE.Object3D;
  foot: THREE.Object3D;
}

/**
 * Bend a leg so that with the hips lowered by `drop` the sole stays flat, `footZ` ahead of the hip
 * and `lift` above the ground. `w` blends from the pose already set.
 */
export function bendLeg(b: LegBones, drop: number, footZ: number, lift: number, w: number): void {
  const v = Math.max(0.05, LEG - drop - lift);
  const d = Math.min(LEG - 1e-4, Math.hypot(v, footZ));
  const toFoot = Math.atan2(footZ, v);
  const hip = Math.acos(clamp1((THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d)));
  const knee = Math.PI - Math.acos(clamp1((THIGH * THIGH + SHIN * SHIN - d * d) / (2 * THIGH * SHIN)));
  const thighX = -(toFoot + hip);
  b.leg.rotation.x += (thighX - b.leg.rotation.x) * w;
  b.shin.rotation.x += (knee - b.shin.rotation.x) * w;
  b.foot.rotation.x += (-(thighX + knee) - b.foot.rotation.x) * w;
}

function clamp1(v: number): number {
  return Math.max(-1, Math.min(1, v));
}

// --- arms -----------------------------------------------------------------------------------

const UPPER = CHAR_RIG.elbowDrop;
const FORE = 0.23;

interface Hand {
  w: number;
  /** Target, x = outwards on its own side */
  x: number;
  y: number;
  z: number;
  /** Where the elbow points, x = outwards */
  px: number;
  py: number;
  pz: number;
}

const _t = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();

function reach(arm: THREE.Object3D, fore: THREE.Object3D, side: 1 | -1, h: Hand, w: number): void {
  if (w <= 0) return;
  _t.set(side * (h.x - CHAR_RIG.shoulderX), h.y - CHAR_RIG.shoulderY, h.z);
  const d = Math.max(0.08, Math.min(UPPER + FORE - 0.003, _t.length()));
  _t.normalize();
  _pole.set(side * h.px, h.py, h.pz);
  _pole.addScaledVector(_t, -_pole.dot(_t)).normalize();
  const shoulder = Math.acos(clamp1((UPPER * UPPER + d * d - FORE * FORE) / (2 * UPPER * d)));
  const elbow = Math.PI - Math.acos(clamp1((UPPER * UPPER + FORE * FORE - d * d) / (2 * UPPER * FORE)));
  // The arm hangs along -Y and the elbow folds the forearm towards +Z
  _y.copy(_t).multiplyScalar(-Math.cos(shoulder)).addScaledVector(_pole, -Math.sin(shoulder));
  _z.copy(_t).multiplyScalar(Math.sin(shoulder)).addScaledVector(_pole, -Math.cos(shoulder));
  _x.crossVectors(_y, _z);
  arm.quaternion.slerp(_q.setFromRotationMatrix(_m.makeBasis(_x, _y, _z)), w);
  fore.rotation.x += (-elbow - fore.rotation.x) * w;
}

const _hand: Hand = { w: 1, x: 0, y: 0, z: 0, px: 0, py: -1, pz: 0 };
/** A hand to a place in torso space (m, x = outwards), for scenes with their own poses; p = where the elbow points */
export function reachHand(
  rig: AvatarRig, right: boolean, x: number, y: number, z: number, px: number, py: number, pz: number, w: number
): void {
  put(_hand, x, y, z, px, py, pz);
  reach(right ? rig.armL : rig.armR, right ? rig.foreL : rig.foreR, right ? -1 : 1, _hand, w);
}

// --- gestures ------------------------------------------------------------------------------

const hand = (): Hand => ({ w: 0, x: 0, y: 0, z: 0, px: 0, py: -1, pz: 0 });

/** What the current gesture wants, rewritten for every avatar */
const P = {
  right: hand(),
  left: hand(),
  drop: 0,
  lean: 0,
  twist: 0,
  roll: 0,
  sway: 0,
  splay: 0,
  footZ: 0,
  liftR: 0,
  liftL: 0,
  headX: 0,
  headY: 0,
  headZ: 0,
  /** Extra mesh at the right hand */
  digit: 0 as 0 | 1 | 2,
};
const THUMB = 1;
const FINGER = 2;

function clearPose(): void {
  P.right.w = P.left.w = 0;
  P.drop = P.lean = P.twist = P.roll = P.sway = P.splay = P.footZ = 0;
  P.liftR = P.liftL = P.headX = P.headY = P.headZ = 0;
  P.digit = 0;
}

function put(h: Hand, x: number, y: number, z: number, px: number, py: number, pz: number): void {
  h.w = 1;
  h.x = x;
  h.y = y;
  h.z = z;
  h.px = px;
  h.py = py;
  h.pz = pz;
}

const ease = (t: number, from: number, to: number): number => {
  const k = Math.max(0, Math.min(1, (t - from) / (to - from)));
  return k * k * (3 - 2 * k);
};

const POSES: Record<GestureId, (t: number, pitch: number) => void> = {
  wave: (t) => {
    const s = Math.sin(t * 10);
    put(P.right, 0.46 + 0.12 * s, 1.63, 0.12, 1, -0.7, -0.1);
    P.roll = 0.05;
    P.headZ = -0.1;
    P.twist = 0.08;
  },
  thumb: (t) => {
    const punch = ease(t, 0.15, 0.4) - 0.35 * ease(t, 0.4, 0.6);
    put(P.right, 0.24, 1.2 + 0.05 * punch, 0.2 + 0.14 * punch, 0.35, -1, -0.2);
    P.digit = THUMB;
    P.headX = 0.12 * Math.max(0, Math.sin((t - 0.4) * 7)) * (1 - ease(t, 1.3, 1.7));
    P.lean = 0.04;
  },
  clap: (t) => {
    const open = Math.abs(Math.sin(t * 9));
    put(P.right, 0.04 + 0.15 * open, 1.22 + 0.03 * open, 0.33, 1, -0.8, 0);
    put(P.left, 0.04 + 0.15 * open, 1.24 - 0.02 * open, 0.33, 1, -0.8, 0);
    P.headX = 0.05 * Math.sin(t * 4.5);
    P.lean = 0.05;
  },
  dance: (t) => {
    const w = t * Math.PI * 2; // two beats a second
    const s = Math.sin(w);
    const beat = Math.abs(Math.cos(w));
    P.sway = 0.07 * s;
    P.twist = 0.28 * s;
    P.roll = -0.1 * s;
    P.drop = 0.05 + 0.07 * beat;
    P.liftR = 0.09 * Math.max(0, s);
    P.liftL = 0.09 * Math.max(0, -s);
    P.splay = 0.15;
    P.headX = 0.14 * beat;
    P.headZ = 0.08 * s;
    if (t % 6 < 3) {
      // Disco: one hand to the ceiling, the other on the hip, then swap
      const up = ease(s, -0.5, 0.5);
      put(P.right, 0.3 + 0.12 * up, 1.0 + 0.7 * up, 0.12 + 0.1 * (1 - up), 1, -0.4, -0.2);
      put(P.left, 0.42 - 0.12 * up, 1.7 - 0.7 * up, 0.12 + 0.1 * up, 1, -0.4, -0.2);
    } else {
      // Both arms rolling in front
      const r = t * 11;
      put(P.right, 0.1, 1.24 + 0.09 * Math.sin(r), 0.27 + 0.07 * Math.cos(r), 1, -0.5, 0);
      put(P.left, 0.1, 1.24 - 0.09 * Math.sin(r), 0.27 - 0.07 * Math.cos(r), 1, -0.5, 0);
    }
  },
  squat: (t) => {
    P.drop = 0.44;
    P.lean = 0.42;
    P.splay = 0.5;
    P.footZ = 0.1;
    // Elbows on the knees; every now and then a sunflower seed goes to the mouth
    const c = t % 2.4;
    const bite = ease(c, 0.7, 1.1) - ease(c, 1.4, 1.8);
    put(P.right, 0.17 - 0.12 * bite, 1.05 + 0.44 * bite, 0.32 - 0.1 * bite, 1, -0.6, 0.1);
    put(P.left, 0.14, 1.03, 0.33, 1, -0.6, 0.1);
    P.headX = -0.45 + 0.08 * bite;
    P.headY = 0.35 * Math.sin(t * 0.9);
  },
  facepalm: (t) => {
    const on = ease(t, 0.1, 0.45);
    put(P.right, 0.12 - 0.09 * on, 1.3 + 0.215 * on, 0.24 - 0.02 * on, 0.7, -1, 0.2);
    put(P.left, 0.23, 0.98, 0.06, 1, 0, -0.5);
    P.headX = 0.32 * on;
    P.headY = 0.13 * Math.sin((t - 0.8) * 5) * ease(t, 0.8, 1.1) * (1 - ease(t, 2.4, 2.8));
    P.lean = 0.12 * on;
  },
  point: (t, pitch) => {
    const jab = 0.03 * Math.max(0, Math.sin(t * 6)) * (1 - ease(t, 1.4, 1.8));
    const p = Math.max(-0.9, Math.min(0.9, pitch));
    const r = 0.44 + jab;
    put(P.right, 0.2, CHAR_RIG.shoulderY + r * Math.sin(p), r * Math.cos(p), 0.4, -1, 0);
    P.digit = FINGER;
    P.headX = -p * 0.8;
    P.twist = 0.15;
    P.headY = -0.15;
  },
  come: (t) => {
    // Palm up, the forearm folds back towards the chest
    const c = 0.5 - 0.5 * Math.cos(t * 7.5);
    put(P.right, 0.25 - 0.05 * c, 1.16 + 0.24 * c, 0.4 - 0.2 * c, 0.35, -1, 0);
    P.headZ = -0.1;
    P.headX = -0.06 * c;
    P.lean = 0.05 - 0.07 * c;
  },
  push: (t) => {
    // Both hands on the car, leaning in, a heave on every beat
    const heave = Math.max(0, Math.sin((t * Math.PI * 2) / 0.6));
    put(P.right, 0.22, 1.12, 0.42 + 0.05 * heave, 0.3, 0, -1);
    put(P.left, 0.22, 1.12, 0.42 + 0.05 * heave, 0.3, 0, -1);
    P.lean = 0.42 + 0.1 * heave;
    P.drop = 0.12 - 0.05 * heave;
    P.liftR = 0.05 * Math.max(0, Math.sin((t * Math.PI) / 0.6));
    P.liftL = 0.05 * Math.max(0, -Math.sin((t * Math.PI) / 0.6));
    P.headX = -0.25;
  },
  cut: (t) => {
    // Down on the haunches, both hands on a grinder under the sill
    const shake = 0.012 * Math.sin(t * 70);
    const reach = 0.04 * Math.sin((t * Math.PI * 2) / 1.2);
    P.drop = 0.44;
    P.lean = 0.62;
    P.splay = 0.45;
    P.footZ = 0.1;
    put(P.right, 0.12, 0.82 + shake, 0.46 + reach, 0.8, -0.4, 0);
    put(P.left, 0.08, 0.86 - shake, 0.4 + reach, 0.8, -0.4, 0);
    P.headX = 0.1;
    // A look over the shoulder now and then
    P.headY = 0.7 * (ease(t % 5, 3.6, 3.9) - ease(t % 5, 4.5, 4.8));
  },
};

// --- the layer ------------------------------------------------------------------------------

/** Undo everything only this layer writes (before a pose that doesn't know about these joints) */
export function relaxMoves(rig: AvatarRig): void {
  for (const j of [rig.torso, rig.foreL, rig.foreR, rig.shinL, rig.shinR, rig.footL, rig.footR]) j.rotation.set(0, 0, 0);
  rig.digit.visible = false;
}

const legL: LegBones = { leg: null!, shin: null!, foot: null! };
const legR: LegBones = { leg: null!, shin: null!, foot: null! };

/** Call right after `animateAvatar`, which writes every channel this one adds to. `pitch` = look up/down */
export function applyMoves(rig: AvatarRig, m: AvatarMoves, anim: AvatarAnimState, pitch: number, dt: number): void {
  m.air += ((m.jump.airborne ? 1 : 0) - m.air) * (1 - Math.exp(-14 * dt));
  const c = m.crouch;
  const dip = landingDip(m.jump);
  if (m.w === 0 && c < 0.002 && dip === 0 && m.air < 0.002) {
    rig.digit.visible = false;
    return;
  }

  clearPose();
  const w = m.gesture ? m.w : 0;
  if (m.gesture) POSES[m.gesture]((performance.now() - m.gestureStartMs) / 1000, pitch);

  // Hips and legs
  const drop = Math.max(0.42 * c, P.drop * w, 0.12 * dip);
  const legW = Math.max(Math.min(1, c * 1.5), w, dip);
  rig.body.position.y -= drop;
  rig.body.position.x = P.sway * w;
  const gait = Math.min(anim.speed / 1.4, 1) * c;
  const step = Math.sin(anim.phase) * 0.17 * gait;
  const lift = Math.cos(anim.phase) * 0.07 * gait;
  legL.leg = rig.legL;
  legL.shin = rig.shinL;
  legL.foot = rig.footL;
  legR.leg = rig.legR;
  legR.shin = rig.shinR;
  legR.foot = rig.footR;
  const footZ = P.footZ * w + 0.06 * c;
  bendLeg(legL, drop, footZ - step, Math.max(0, -lift) + P.liftR * w, legW);
  bendLeg(legR, drop, footZ + step, Math.max(0, lift) + P.liftL * w, legW);
  const splay = Math.max(P.splay * w, 0.2 * c);
  // The feet stay put while the hips sway
  const under = (-P.sway * w) / LEG;
  rig.legL.rotation.y = -splay;
  rig.legR.rotation.y = splay;
  rig.legL.rotation.z = under;
  rig.legR.rotation.z = under;

  // Knees up and arms out in the air
  const a = m.air;
  rig.legL.rotation.x -= 0.75 * a;
  rig.shinL.rotation.x += 1.15 * a;
  rig.legR.rotation.x -= 0.25 * a;
  rig.shinR.rotation.x += 0.8 * a;
  rig.footL.rotation.x += 0.3 * a;
  rig.footR.rotation.x += 0.35 * a;

  rig.armL.rotation.x -= 0.45 * c + 0.5 * a;
  rig.armR.rotation.x -= 0.45 * c + 0.5 * a;
  rig.armL.rotation.z -= 0.75 * a;
  rig.armR.rotation.z += 0.75 * a;
  rig.foreL.rotation.x = -0.75 * c - 0.5 * a;
  rig.foreR.rotation.x = -0.75 * c - 0.5 * a;

  // Torso and head
  const lean = 0.5 * c * (1 - w) + P.lean * w;
  rig.torso.rotation.set(lean, P.twist * w, P.roll * w);
  rig.head.rotation.x += -0.42 * c * (1 - w) + P.headX * w;
  rig.head.rotation.y += P.headY * w;
  rig.head.rotation.z = P.headZ * w;

  // Hands
  reach(rig.armL, rig.foreL, -1, P.right, P.right.w * w);
  reach(rig.armR, rig.foreR, 1, P.left, P.left.w * w);
  rig.digit.visible = P.digit !== 0 && w > 0.4;
  if (P.digit === THUMB) {
    rig.digit.rotation.x = -Math.PI / 2;
    rig.digit.scale.set(1.35, 1.1, 1.35);
  } else if (P.digit === FINGER) {
    rig.digit.rotation.x = 0;
    rig.digit.scale.set(1, 1.25, 1);
  }
}
