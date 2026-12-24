import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { reachHand, relaxMoves } from '../components/objects/avatarMoves';
import { getCarDamageRig } from '../components/objects/carDamageRig';
import { CHAR_RIG } from '../components/objects/characterParts';
import { animateAvatar, createAvatarAnimState, PlayerAvatar, type AvatarAnimState, type AvatarRig } from '../components/objects/PlayerAvatar';
import { photo } from '../photo/photoState';
import { getCarDamage } from '../utils/carDamage';
import { getGroundY } from '../utils/geometry';
import type { MultiplayerPlayer } from '../utils/multiplayer';
import { assignPlayerColors, PLAYER_PALETTE } from '../utils/playerColors';
import { markReflectorDirty, requestShadowMapUpdate } from '../utils/renderControl';
import { arrestTime, getStage, isArrested, isCrowded, stagePoint, stepArrest, T, type Stage } from './arrest';

/**
 * Two officers run up, one drags the driver out, pushes them against the car and handcuffs them. All of it is keyframes
 * next to the car's side: `out` = metres from it, `along` = towards the front, `turn` = 0 looks where the car
 * does, a quarter turn looks away from it.
 */

export const UNIFORM = '#1c2a4a';
const QUARTER = Math.PI / 2;

type Key = readonly [at: number, value: number];
/** Value of a keyframe track at `t`, eased between two of them */
function track(t: number, ...keys: Key[]): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [b, w] = keys[i];
    if (t >= b) continue;
    const [a, v] = keys[i - 1];
    const k = (t - a) / (b - a);
    return v + (w - v) * k * k * (3 - 2 * k);
  }
  return keys[keys.length - 1][1];
}

interface Actor { anim: AvatarAnimState; x: number; z: number; ready: boolean }
const actor = (): Actor => ({ anim: createAvatarAnimState(), x: 0, z: 0, ready: false });

/** Stands or walks somewhere: the gait follows from how far it got */
function put(s: Stage, r: AvatarRig, a: Actor, out: number, along: number, turn: number, dt: number): void {
  const [x, z] = stagePoint(s, out, along);
  const speed = a.ready && dt > 0 ? Math.min(6, Math.hypot(x - a.x, z - a.z) / dt) : 0;
  a.x = x;
  a.z = z;
  a.ready = true;
  relaxMoves(r);
  animateAvatar(r, a.anim, speed, 0, dt);
  r.root.position.set(x, getGroundY(x, z, s.y + 0.4), z);
  r.root.rotation.y = s.yaw + s.side * turn;
  r.root.scale.setScalar(1);
  r.root.visible = true;
}

/** Both hands at the same height in front (or, z < 0, behind) */
function hands(r: AvatarRig, x: number, y: number, z: number, w: number): void {
  const back = z < 0;
  for (const right of [true, false]) reachHand(r, right, x, y, z, 1, back ? 0 : -1, back ? -0.7 : -0.2, w);
}

function playSuspect(s: Stage, r: AvatarRig, a: Actor, cuffs: THREE.Object3D, t: number, dt: number): void {
  const { seat } = s;
  const hip = seat ? seat.hip[2] : 0;
  if (seat) {
    const inside = seat.hip[0] * s.side - s.edge;
    put(s, r, a,
      track(t, [T.grab, inside], [T.out, 1], [3.2, 1], [T.slam, 0.36], [T.up, 0.36], [6.6, 1]),
      track(t, [T.grab, hip], [T.out, hip - 0.4], [T.slam, hip - 1], [T.up, hip - 1], [6.6, hip - 1.25]),
      track(t, [T.grab, 0], [2.6, QUARTER], [T.out, QUARTER], [T.slam, 3 * QUARTER], [T.up, 3 * QUARTER], [6.6, Math.PI - 0.35]),
      dt);
    // Folded up on the seat, and dragged out of it
    const sit = track(t, [T.grab, 1], [2.6, 0]);
    r.root.scale.setScalar(1 + (seat.scale - 1) * sit);
    r.root.position.y += (seat.hip[1] - CHAR_RIG.hipY * seat.scale) * sit;
    r.legL.rotation.x += (-1.4 - r.legL.rotation.x) * sit;
    r.legR.rotation.x += (-1.4 - r.legR.rotation.x) * sit;
    r.shinL.rotation.x = r.shinR.rotation.x = 1.1 * sit;
    // Pulled by the jacket: arms first
    const pulled = track(t, [T.grab, 0], [2.2, 1], [T.out, 1], [T.slam, 0]);
    hands(r, 0.2, 1.3, 0.4, pulled);
    r.torso.rotation.x = track(t, [T.grab, 0], [2.3, 0.6], [T.out, 0.35], [3.3, 0.15], [T.slam, 0.95], [T.up, 0.95], [6.6, 0.12]);
    // Palms on the car until the officer takes them
    hands(r, 0.32, 1.35, 0.32, track(t, [3.2, 0], [T.slam, 1], [4.2, 1], [4.6, 0]));
  } else {
    put(s, r, a, 0, track(t, [T.up, 0], [6.6, -0.25]), track(t, [T.up, 3 * QUARTER], [6.6, Math.PI - 0.35]), dt);
    r.torso.rotation.x = track(t, [T.slam, 0], [4.2, 0.3], [T.up, 0.3], [6.6, 0.12]);
    // Hands up
    const up = track(t, [0.2, 0], [0.7, 1], [T.slam, 1], [4.6, 0]);
    for (const right of [true, false]) reachHand(r, right, 0.4, 1.68, 0.08, 1, -0.5, 0, up);
  }
  hands(r, 0.05, 0.98, -0.24, track(t, [4.2, 0], [4.8, 1]));
  r.head.rotation.x = track(t, [T.slam, 0], [4, -0.2], [T.up, -0.2], [T.busted, 0.42]);
  r.head.rotation.y = track(t, [T.slam, 0], [4, 0.7], [T.up, 0.7], [T.busted, 0]);
  cuffs.visible = t >= T.cuff;
  cuffs.children[1].visible = cuffs.children[2].visible = t >= T.cuff + 0.4;
}

/** The one who does the work */
function playOfficer(s: Stage, r: AvatarRig, a: Actor, t: number, dt: number): void {
  const hip = s.seat ? s.seat.hip[2] : 0;
  if (s.seat) {
    put(s, r, a,
      // From behind along the car, clear of the camera
      track(t, [0, 1.5], [1.4, 1.1], [T.grab, 0.75], [T.out, 1.65], [T.slam, 0.98], [T.up, 0.98], [6.5, 0.95]),
      track(t, [0, hip - 5.6], [1.4, hip - 0.5], [T.out, hip - 0.45], [T.slam, hip - 1], [T.up, hip - 1], [6.5, hip - 0.62]),
      track(t, [1, -0.1], [1.4, -QUARTER], [T.up, -QUARTER], [6.4, -Math.PI - 0.2]),
      dt);
    r.torso.rotation.x = track(t, [T.door, 0], [T.grab, 0.55], [2.3, 0.1], [T.out, -0.1], [T.slam, 0.35], [4.3, 0.2], [T.up, 0.2], [6.4, 0.05]);
    hands(r, 0.16, 1.22, 0.42, track(t, [1.4, 0], [1.7, 1], [4.1, 1], [4.4, 0]));
  } else {
    put(s, r, a,
      track(t, [0, 4.6], [1.6, 1.5], [2.2, 1.5], [3.2, 0.6], [T.up, 0.6], [6.5, 0]),
      track(t, [0, -3.4], [1.6, -0.6], [2.2, -0.6], [3.2, 0], [T.up, 0], [6.5, 0.4]),
      track(t, [1, -0.8], [1.6, -QUARTER], [T.up, -QUARTER], [6.4, -Math.PI - 0.2]),
      dt);
    r.torso.rotation.x = track(t, [T.slam, 0], [4.3, 0.2], [T.up, 0.2], [6.4, 0.05]);
  }
  // At the wrists; small jerks while the cuffs close
  const jerk = t > T.cuff - 0.1 && t < T.cuff + 0.6 ? Math.sin(t * 45) * 0.012 : 0;
  hands(r, 0.09, 1 + jerk, 0.34, track(t, [4, 0], [4.4, 1]));
  // One hand moves up to the shoulder
  reachHand(r, true, 0.2, 1.34, 0.36, 1, -1, 0, track(t, [T.up, 0], [6.4, 1]));
  r.head.rotation.x = track(t, [4, 0], [4.4, 0.35], [T.up, 0.35], [6.4, 0]);
}

/** The one who watches, past the open door */
function playPartner(s: Stage, r: AvatarRig, a: Actor, t: number, dt: number): void {
  const hip = s.seat ? s.seat.hip[2] : 0;
  put(s, r, a,
    track(t, [0, 5.2], [1.6, 2.3], [T.up, 2.3], [7, 1.9]),
    track(t, [0, hip + 3.6], [1.6, hip + 1.2], [T.up, hip + 1.2], [7, hip + 0.5]),
    track(t, [0, -2.4], [T.busted, -2.5]),
    dt);
  const aim = track(t, [1, 0], [1.5, 1], [5.3, 1], [T.up, 0]);
  reachHand(r, true, 0.14, 1.3, 0.44, 0.4, -1, 0, aim);
  r.digit.visible = aim > 0.4;
  r.digit.rotation.x = 0;
  r.digit.scale.set(1, 1.25, 1);
  // Thumbs in the belt
  hands(r, 0.24, 0.98, 0.1, track(t, [5.4, 0], [6.2, 1]));
}

// --- uniform and handcuffs --------------------------------------------------------------------

let badge: THREE.Material | null = null;
function badgeMaterial(): THREE.Material {
  if (badge) return badge;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#dfe6ee';
  g.fillRect(0, 0, 256, 64);
  g.fillStyle = '#16213c';
  g.font = '900 50px Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('POLICJA', 128, 35, 236);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  // Reflective: it shines a little by itself
  badge = new THREE.MeshStandardMaterial({ map, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.25, roughness: 0.5 });
  return badge;
}
const BADGE_GEO = new THREE.PlaneGeometry(0.27, 0.07);
const BELT_GEO = new THREE.TorusGeometry(0.2, 0.026, 8, 24).rotateX(QUARTER);
const BELT = new THREE.MeshStandardMaterial({ color: '#0c0e12', roughness: 0.6 });
const CUFF_GEO = new THREE.TorusGeometry(0.043, 0.011, 8, 18);
const LINK_GEO = new THREE.CapsuleGeometry(0.008, 0.05, 4, 8).rotateZ(QUARTER);
const STEEL = new THREE.MeshStandardMaterial({ color: '#dfe5ea', roughness: 0.22, metalness: 0.85, emissive: '#4b5563', emissiveIntensity: 0.4 });

/** The upper body leans about the hips; its first child has the figure's own axes */
const chestOf = (r: AvatarRig): THREE.Object3D => r.torso.children[0];

export function dressOfficer(r: AvatarRig): THREE.Object3D {
  const g = new THREE.Group();
  const back = new THREE.Mesh(BADGE_GEO, badgeMaterial());
  back.position.set(0, 1.25, -0.176);
  back.rotation.y = Math.PI;
  const front = new THREE.Mesh(BADGE_GEO, badgeMaterial());
  front.scale.setScalar(0.62);
  front.position.set(0, 1.27, 0.182);
  const belt = new THREE.Mesh(BELT_GEO, BELT);
  belt.position.y = 0.91;
  belt.scale.z = 0.85;
  g.add(back, front, belt);
  chestOf(r).add(g);
  return g;
}

function makeCuffs(r: AvatarRig): THREE.Object3D {
  const g = new THREE.Group();
  for (const x of [-0.05, 0.05]) {
    const ring = new THREE.Mesh(CUFF_GEO, STEEL);
    ring.position.set(x, 0, 0);
    ring.rotation.x = QUARTER - 0.3;
    g.add(ring);
  }
  g.add(new THREE.Mesh(LINK_GEO, STEEL));
  g.position.set(0, 1.03, -0.235);
  g.visible = false;
  chestOf(r).add(g);
  return g;
}

interface Props {
  players: MultiplayerPlayer[];
  localPeerId: string | null;
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
}

export const ArrestScene: React.FC<Props> = ({ players, localPeerId, carGroupRefs }) => {
  const [suspect, officer, partner] = [useRef<AvatarRig>(null), useRef<AvatarRig>(null), useRef<AvatarRig>(null)];
  const cuffs = useRef<THREE.Object3D | null>(null);
  const actors = useMemo(() => [actor(), actor(), actor()], []);
  /** The scene played last, to put everything back after it */
  const played = useRef<Stage | null>(null);
  const lastShadow = useRef(0);
  const color = useMemo(
    () => (localPeerId && assignPlayerColors(players)[localPeerId]) || PLAYER_PALETTE[0],
    [players, localPeerId]
  );

  useEffect(() => {
    const added = [dressOfficer(officer.current!), dressOfficer(partner.current!), makeCuffs(suspect.current!)];
    cuffs.current = added[2];
    return () => added.forEach((o) => o.removeFromParent());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const door = (s: Stage, angle: number): void => {
    const group = s.car && carGroupRefs.current[s.car.id];
    if (!s.car || !group) return;
    getCarDamageRig(group, performance.now())?.swingDoor(getCarDamage(s.car.id, s.car.kind), performance.now() / 1000, s.side === 1, angle);
  };

  useFrame((_, delta) => {
    const [su, of, pa] = [suspect.current, officer.current, partner.current];
    if (!su || !of || !pa || !cuffs.current) return;
    const s = getStage();
    if (played.current && played.current !== s) {
      door(played.current, 0);
      played.current = null;
      for (const r of [su, of, pa]) r.root.visible = false;
      requestShadowMapUpdate(2);
    }
    if (!s) return;
    if (!played.current) actors.forEach((a) => { a.ready = false; });
    played.current = s;
    stepArrest();

    // The car may still roll its last few centimetres
    const group = s.car && carGroupRefs.current[s.car.id];
    if (group) {
      s.x = group.position.x;
      s.y = group.position.y;
      s.z = group.position.z;
      s.yaw = group.rotation.y;
    }
    const t = arrestTime();
    const dt = Math.min(delta, 0.05);
    playSuspect(s, su, actors[0], cuffs.current, t, dt);
    playOfficer(s, of, actors[1], t, dt);
    playPartner(s, pa, actors[2], t, dt);
    // Until then the figure at the wheel is the usual one
    su.root.visible = !s.seat || t >= T.grab;
    door(s, track(t, [T.door - 0.1, 0.01], [T.grab, 1.15]));

    const now = performance.now();
    if (now - lastShadow.current > 50) {
      lastShadow.current = now;
      requestShadowMapUpdate(1);
      markReflectorDirty();
    }
  });

  return (
    <>
      <PlayerAvatar ref={suspect} color={color} hidden />
      <PlayerAvatar ref={officer} color={UNIFORM} hidden />
      <PlayerAvatar ref={partner} color={UNIFORM} hidden />
    </>
  );
};

// --- camera -----------------------------------------------------------------------------------

/** From, to: `out`, height, `along` (from the hips) of the camera; what it looks at; field of view */
interface Shot { from: number; eye: [number, number, number]; to: [number, number, number]; look: [number, number, number]; fov: number }
const SHOTS: readonly Shot[] = [
  { from: 0, eye: [4.4, 0.8, -3.4], to: [3.6, 0.9, -3], look: [0.3, 1, 0], fov: 52 },
  { from: T.door + 0.15, eye: [2.3, 1.55, -3.2], to: [2.1, 1.5, -3], look: [0.7, 0.95, -0.5], fov: 48 },
  { from: 4.1, eye: [1.7, 1.75, -2.4], to: [1.45, 1.6, -2.15], look: [0.6, 1, -0.95], fov: 40 },
  { from: T.up, eye: [2.6, 1.2, -4.6], to: [2.1, 1.25, -3.9], look: [0.95, 1.12, -1.1], fov: 42 },
];

const view = { applied: false, fov: 60, eye: new THREE.Vector3(), quat: new THREE.Quaternion() };
const _look = new THREE.Vector3();
const _at = new THREE.Vector3();

/** Our own eyes while the camera is at the scene, else null */
export const getArrestEye = (): { eye: THREE.Vector3; quat: THREE.Quaternion } | null => (view.applied ? view : null);

/** Call right after the walkthrough's own `useFrame`: replaces its camera for this render, and gives it back before the next frame */
export function useArrestCamera(): void {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;

  const giveBack = (): void => {
    if (!view.applied) return;
    view.applied = false;
    camera.position.copy(view.eye);
    camera.quaternion.copy(view.quat);
    camera.fov = view.fov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  };
  useFrame(giveBack, -1000);

  useFrame(() => {
    const s = getStage();
    if (!s || !isArrested() || photo.active) return;
    view.eye.copy(camera.position);
    view.quat.copy(camera.quaternion);
    view.fov = camera.fov;
    view.applied = true;

    const t = arrestTime();
    let i = SHOTS.length - 1;
    while (i > 0 && SHOTS[i].from > t) i--;
    const shot = SHOTS[i];
    const end = SHOTS[i + 1]?.from ?? T.end;
    const k = Math.min(1, (t - shot.from) / (end - shot.from));
    const hip = s.seat ? s.seat.hip[2] : 0;
    const mix = (n: 0 | 1 | 2): number => shot.eye[n] + (shot.to[n] - shot.eye[n]) * k;
    // On foot everybody stands about a step closer to the middle
    const near = s.seat ? 0 : -0.5;
    const [lx, lz] = stagePoint(s, shot.look[0] + near, hip + (s.seat ? shot.look[2] : shot.look[2] * 0.3));
    const [ex, ez] = stagePoint(s, mix(0), hip + (s.seat ? mix(2) : mix(2) + 0.7));
    const ground = getGroundY(lx, lz, s.y + 0.4);
    _look.set(lx, ground + shot.look[1], lz);
    // Not from behind a wall or from inside a car: closer then
    const far = Math.hypot(ex - lx, ez - lz);
    let room = Math.min(far, 1.2);
    while (room < far) {
      const [x, z] = [lx + ((ex - lx) * (room + 0.2)) / far, lz + ((ez - lz) * (room + 0.2)) / far];
      if (isCrowded(x, z, 0.25)) break;
      room = Math.min(far, room + 0.2);
    }
    _at.set(lx + ((ex - lx) * room) / far, 0, lz + ((ez - lz) * room) / far);
    // Higher the closer it has to be, to keep the faces in the picture
    _at.y = Math.max(ground + mix(1) + (far - room) * 0.25, getGroundY(_at.x, _at.z, s.y + 0.4) + 0.3);
    camera.position.copy(_at);
    camera.lookAt(_look);
    // A jolt when the driver hits the car
    const jolt = s.car && t > T.slam && t < T.slam + 0.35 ? (1 - (t - T.slam) / 0.35) * 0.012 : 0;
    camera.rotateZ(Math.sin(t * 70) * jolt);
    camera.fov = shot.fov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  });

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => giveBack, []);
}
