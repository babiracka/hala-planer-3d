import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { reachHand, relaxMoves } from '../components/objects/avatarMoves';
import { animateAvatar, createAvatarAnimState, PlayerAvatar, type AvatarAnimState, type AvatarRig } from '../components/objects/PlayerAvatar';
import { dressOfficer, UNIFORM } from '../police/ArrestScene';
import { policeModel } from '../police/units';
import { loadTrafficPack, trafficMaterial } from '../traffic/trafficPack';
import { getGroundY } from '../utils/geometry';
import { HALINA_PLACE, halinaToWorld } from '../utils/halina';
import { chosenColor, PLAYER_PALETTE } from '../character/look';
import { useMyLook } from '../character/myLook';
import { markReflectorDirty, requestShadowMapUpdate } from '../utils/renderControl';
import { clock, eye, getIntro, setIntro, useIntroOn, type IntroView } from './introStore';
import { playRing, playWhoop } from './music';
import { ACTS } from './script';

/**
 * The actors, the police car and the camera of the opening. Everything is keyframes over `clock.t`. A place is
 * [a, b]: act 0 metres out of the station's portico and to its side, act 1 x and z in the axes of the hall at Karmelkowa (utils/halina.ts).
 */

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
const line = (t: number, a: number, b: number): number => Math.max(0, Math.min(1, (t - a) / (b - a)));

type P2 = [number, number];
/** Middle of the portico and the way out of it (city/landmarks/station.ts) */
const DOOR: P2 = [-7598, 2701.8];
const OUT: P2 = [-0.989, -0.147];
const hall = (a: number, b: number): P2 => { const { x, z } = halinaToWorld(a, b); return [x, z]; };
const world = (act: 0 | 1, a: number, b: number): P2 =>
  act ? hall(a, b) : [DOOR[0] + OUT[0] * a - OUT[1] * b, DOOR[1] + OUT[1] * a + OUT[0] * b];
/** Where the player really stands meanwhile, to have the ground around loaded */
export const STANDS: readonly [P2, P2] = [world(0, 12, 0), world(1, -6.5, 46.7)];

const [A, B] = ACTS;
const a = A.cue;
const b = B.cue;

interface Shot { from: number; eye: [number, number, number]; to?: [number, number, number]; look: [number, number, number]; lookTo?: [number, number, number]; fov: number }
/** [a, b, height above the ground] */
const SHOTS: readonly [readonly Shot[], readonly Shot[]] = [
  [
    { from: 0, eye: [62, -16, 9], to: [50, -10, 6], look: [0, 0, 9], fov: 50 },
    { from: a.ring - 2.4, eye: [19, 3.5, 1.1], to: [18, 3, 1.2], look: [10, 0, 1.5], lookTo: [14, 0, 1.4], fov: 45 },
    { from: a.phone, eye: [16.4, -1.5, 1.6], to: [16, -1.1, 1.6], look: [14, 0, 1.5], fov: 38 },
    { from: a.dead, eye: [15.6, 0.35, 1.6], to: [15.1, 0.2, 1.6], look: [14, 0, 1.56], fov: 36 },
    { from: a.cops, eye: [11, -6, 1.3], to: [11, -5.2, 1.3], look: [17, 12, 1], lookTo: [16.5, 4, 1], fov: 52 },
    { from: a.stop + 0.4, eye: [11.9, 0.9, 1.6], to: [12.2, 1, 1.6], look: [15, 0.9, 1.3], fov: 46 },
    { from: a.take, eye: [18, -2.8, 1.35], to: [17.6, -2.3, 1.4], look: [14.4, 0.8, 1.3], fov: 44 },
  ],
  [
    { from: 0, eye: [-12.5, 45, 3.4], to: [-12.2, 44, 2.2], look: [-9, 70, 0.8], lookTo: [-8.6, 52, 1], fov: 48 },
    { from: b.out - 0.5, eye: [-4.2, 45.6, 1.5], to: [-4.4, 46.2, 1.5], look: [-7.6, 51.2, 1.1], fov: 46 },
    { from: b.leave, eye: [-8.8, 54.6, 1.6], to: [-8.7, 54.2, 1.6], look: [-7.9, 47, 1.1], lookTo: [-8.4, 40, 1.1], fov: 52 },
    { from: b.sigh, eye: [-6.2, 49.1, 1.6], to: [-6.3, 49.5, 1.6], look: [-7.2, 51.2, 1.5], fov: 38 },
    { from: b.walk, eye: [-13, 52, 1.9], to: [-13, 49.5, 1.7], look: [-6.8, 50, 1.3], lookTo: [-4, 46.7, 1.5], fov: 50 },
    { from: b.title, eye: [-13, 45, 2], to: [-16.5, 43, 4.2], look: [-1, 46, 1.8], lookTo: [2, 45.5, 1.4], fov: 52 },
  ],
];

interface Actor { anim: AvatarAnimState; x: number; z: number; ready: boolean }
const actor = (): Actor => ({ anim: createAvatarAnimState(), x: 0, z: 0, ready: false });

/** Stands or walks somewhere: the gait follows from how far it got. `to`: the place it looks at */
function put(r: AvatarRig, s: Actor, act: 0 | 1, pa: number, pb: number, to: P2, dt: number): void {
  const [x, z] = world(act, pa, pb);
  const [lx, lz] = world(act, ...to);
  const speed = s.ready && dt > 0 ? Math.min(4, Math.hypot(x - s.x, z - s.z) / dt) : 0;
  s.x = x;
  s.z = z;
  relaxMoves(r);
  animateAvatar(r, s.anim, speed, 0, dt);
  r.root.position.set(x, getGroundY(x, z), z);
  const yaw = Math.atan2(lx - x, lz - z);
  const turn = Math.atan2(Math.sin(yaw - r.root.rotation.y), Math.cos(yaw - r.root.rotation.y));
  r.root.rotation.y += s.ready ? turn * (1 - Math.exp(-7 * dt)) : turn;
  s.ready = true;
  r.root.visible = true;
}

/** A nod with the words */
const talk = (r: AvatarRig, who: string, view: IntroView, t: number): void => {
  if (view.line?.who === who) r.head.rotation.x += Math.sin(t * 11) * 0.05 + Math.sin(t * 4.3) * 0.04;
};

function makeSuitcase(): THREE.Group {
  const g = new THREE.Group();
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.7 }));
    m.position.set(x, y, z);
    m.castShadow = true;
    g.add(m);
  };
  box(0.24, 0.48, 0.62, 0, 0.27, 0, '#7a4a24');
  for (const z of [-0.18, 0.18]) box(0.25, 0.49, 0.05, 0, 0.27, z, '#c9a26a');
  box(0.04, 0.05, 0.2, 0, 0.56, 0, '#2b2118');
  g.visible = false;
  return g;
}

/** The police estate of the traffic, on its own: that one is drawn in batches */
function makePoliceCar() {
  const root = new THREE.Group();
  root.visible = false;
  const lights = [1, -1].map((side) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.14, 0.28), new THREE.MeshBasicMaterial({ color: '#2f6bff', toneMapped: false }));
    m.position.x = side * 0.42;
    root.add(m);
    return m;
  });
  const lamp = new THREE.PointLight('#2a5cff', 0, 14, 1.6);
  lamp.position.y = 2;
  root.add(lamp);
  const pose = new THREE.InstancedBufferAttribute(new Float32Array(4), 4);
  let gone = false;
  let free = () => {};
  loadTrafficPack().then((pack) => {
    if (gone) return;
    const { geometry, map } = pack[policeModel(false)];
    const g = geometry.clone();
    g.setAttribute('lamps', new THREE.InstancedBufferAttribute(new Float32Array([1.2, 0.5, 0]), 3)).setAttribute('pose', pose);
    const material = trafficMaterial(map, true);
    const body = new THREE.InstancedMesh(g, material, 1);
    body.setMatrixAt(0, new THREE.Matrix4());
    body.setColorAt(0, new THREE.Color('#d9dce0'));
    body.frustumCulled = false;
    body.castShadow = true;
    g.computeBoundingBox();
    const top = g.boundingBox!.max.y;
    for (const l of lights) l.position.y = top - 0.03;
    root.add(body);
    free = () => { g.dispose(); material.dispose(); body.dispose(); };
  }).catch(() => { /* the officers come on foot then */ });
  return {
    root, lights, lamp, pose, x: 0, z: 0,
    dispose: () => { gone = true; free(); lights.forEach((l) => { l.geometry.dispose(); l.material.dispose(); }); },
  };
}
type Car = ReturnType<typeof makePoliceCar>;

function putCar(c: Car, act: 0 | 1, pa: number, pb: number, yaw: number, t: number): void {
  const [x, z] = world(act, pa, pb);
  const step = Math.hypot(x - c.x, z - c.z);
  c.pose.setX(0, step < 3 ? c.pose.getX(0) + step : 0);
  c.pose.needsUpdate = true;
  c.x = x;
  c.z = z;
  c.root.position.set(x, getGroundY(x, z), z);
  c.root.rotation.y = yaw;
  c.root.visible = true;
  const on = (t * 1000) % 640;
  c.lights[0].visible = on < 230;
  c.lights[1].visible = on > 320 && on < 550;
  c.lamp.intensity = c.lights[0].visible || c.lights[1].visible ? 30 : 0;
}

interface Cast { ty: AvatarRig; glina: AvatarRig; partner: AvatarRig; phone: THREE.Object3D; bag: THREE.Object3D; car: Car; actors: Actor[] }

function carry(c: Cast, r: AvatarRig): void {
  const { x, y, z } = r.root.position;
  const yaw = r.root.rotation.y;
  // Next to the right hand, which is at -X
  c.bag.position.set(x - Math.cos(yaw) * 0.42, y + 0.16, z + Math.sin(yaw) * 0.42);
  c.bag.rotation.y = yaw;
  reachHand(r, true, 0.42, 0.82, 0.02, 1, 0, -0.5, 1);
}

function playStation(c: Cast, view: IntroView, t: number, dt: number): void {
  const { ty, glina, partner } = c;
  const seized = t > a.take + 2;
  const said = t >= a.stop;
  put(ty, c.actors[0], 0, track(t, [0, 1.6], [a.ring - 0.6, 14]), 0, said ? [15.6, 1.9] : t > a.cops + 0.5 ? [17, 12] : [40, 0], dt);
  // The phone in the left hand, at the ear
  const call = track(t, [a.ring + 0.5, 0], [a.phone, 1], [a.cops + 0.3, 1], [a.cops + 1, 0]);
  reachHand(ty, false, 0.17, 1.56, 0.06, 1, -0.7, 0, call);
  c.phone.visible = call > 0.3;
  ty.head.rotation.x += track(t, [a.dead + 1, 0], [a.dead + 2, 0.45], [a.cops - 2, 0.45], [a.cops - 1.2, 0]);
  talk(ty, 'ty', view, t);

  c.car.root.visible = false;
  // Along the front of the station, towards smaller `b`
  if (t > a.cops) putCar(c.car, 0, 18.5, track(t, [a.cops - 1.5, 48], [a.stop - 0.3, 5.5]), Math.atan2(OUT[1], -OUT[0]), t);

  const here = t > a.stop - 0.2;
  glina.root.visible = partner.root.visible = false;
  if (here) {
    put(glina, c.actors[1], 0, track(t, [a.stop - 0.2, 17.2], [a.stop + 1.4, 15.3]), track(t, [a.stop - 0.2, 4.4], [a.stop + 1.4, 1.5]), [14, 0], dt);
    put(partner, c.actors[2], 0, track(t, [a.stop, 17.2], [a.stop + 1.8, 16.6]), track(t, [a.stop, 6.4], [a.stop + 1.8, 2.4]), [14, 0], dt);
    // A finger at the suspect, then the hand for the suitcase
    reachHand(glina, true, 0.14, 1.32, 0.44, 0.4, -1, 0, track(t, [a.stop + 0.6, 0], [a.stop + 1.1, 1], [a.stop + 2.6, 1], [a.stop + 3, 0]));
    for (const right of [true, false]) reachHand(partner, right, 0.24, 0.98, 0.1, 1, 0, -1, 1);
    talk(glina, 'glina', view, t);
  }
  c.bag.visible = true;
  if (seized) carry(c, glina);
  else carry(c, ty);
}

function playYard(c: Cast, view: IntroView, t: number, dt: number): void {
  const { ty, glina, partner } = c;
  const away = t - b.leave;
  putCar(c.car, 1, -9, away > 0 ? 51.5 - 1.8 * away * away : track(t, [-3, 92], [b.out - 0.8, 51.5]), Math.PI + HALINA_PLACE.rotY, t);
  c.car.root.visible = away < 3.4;
  glina.root.visible = partner.root.visible = c.bag.visible = c.phone.visible = false;
  ty.root.visible = false;
  if (t < b.out - 0.5) return;
  const walking = t >= b.walk;
  const walked = line(t, b.walk, b.title - 1.4);
  if (walking) put(ty, c.actors[0], 1, -7.2 + 0.7 * walked, 51.2 - 4.5 * walked, walked < 1 ? [-6.5, 40] : [8, 46.7], dt);
  else {
    put(ty, c.actors[0], 1, track(t, [b.out - 0.5, -7.9], [b.out + 0.6, -7.2]), 51.2, t < b.leave ? [-9, 50.6] : t < b.sigh ? [-8.8, 30] : [-5.5, 48.5], dt);
    // Thrown out, then a hand after the suitcase, then on the face
    ty.torso.rotation.x = track(t, [b.out - 0.5, 0.7], [b.out + 0.7, 0]);
    reachHand(ty, true, 0.2, 1.5, 0.44, 0.4, -1, 0, track(t, [b.leave + 1, 0], [b.leave + 1.5, 1], [b.sigh - 0.6, 1], [b.sigh - 0.1, 0]));
    const palm = track(t, [b.sigh + 0.1, 0], [b.sigh + 0.6, 1], [b.sigh + 1.7, 1], [b.sigh + 2.2, 0]);
    reachHand(ty, true, 0.03, 1.515, 0.22, 0.7, -1, 0.2, palm);
    ty.head.rotation.x += 0.3 * palm;
    talk(ty, 'ty', view, t);
  }
}

const Players: React.FC = () => {
  const look = useMyLook();
  const [ty, glina, partner] = [useRef<AvatarRig>(null), useRef<AvatarRig>(null), useRef<AvatarRig>(null)];
  const car = useMemo(makePoliceCar, []);
  const bag = useMemo(makeSuitcase, []);
  const phone = useMemo(() => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.15, 0.07), new THREE.MeshStandardMaterial({ color: '#10141c', roughness: 0.3 }));
    m.visible = false;
    return m;
  }, []);
  const state = useRef({ act: -1, last: 0, shadow: 0, actors: [] as Actor[] });

  useEffect(() => {
    const added = [dressOfficer(glina.current!), dressOfficer(partner.current!)];
    // At the left ear
    phone.position.set(0.155, 0.1, 0.02);
    phone.rotation.x = -0.35;
    ty.current!.head.add(phone);
    return () => { added.forEach((o) => o.removeFromParent()); phone.removeFromParent(); };
  }, [phone]);
  useEffect(() => () => {
    car.dispose();
    bag.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); o.material.dispose(); } });
    phone.geometry.dispose();
    phone.material.dispose();
    requestShadowMapUpdate(2);
  }, [car, bag, phone]);

  useFrame((_, delta) => {
    const view = getIntro();
    const s = state.current;
    if (view.phase !== 'play') { s.act = -1; return; }
    if (s.act !== view.act) {
      s.act = view.act;
      s.last = 0;
      s.actors = [actor(), actor(), actor()];
    }
    const act = ACTS[view.act];
    // The words go on by themselves: after a stutter the picture catches up with them
    clock.t += Math.min(delta, 0.5);
    const { t } = clock;
    const passed = (at: number): boolean => s.last < at && t >= at;
    if (view.act === 0 && passed(a.ring)) playRing();
    if (view.act === 0 && passed(a.ring + 0.9)) playRing();
    if ((view.act === 0 && passed(a.cops)) || (view.act === 1 && passed(b.leave))) playWhoop();
    s.last = t;

    const cast: Cast = { ty: ty.current!, glina: glina.current!, partner: partner.current!, phone, bag, car, actors: s.actors };
    const dt = Math.min(delta, 0.1);
    (view.act ? playYard : playStation)(cast, view, t, dt);

    setIntro({
      line: act.lines.find((l) => t >= l.at && t < l.end) ?? null,
      card: view.act === 0 ? (t < 4.5 ? 'place' : null) : t >= b.passed ? 'passed' : t >= b.title ? 'title' : null,
      dark: t > act.end - 0.4,
    });
    const now = performance.now();
    if (now - s.shadow > 50) {
      s.shadow = now;
      requestShadowMapUpdate(1);
      markReflectorDirty();
    }
  });

  return (
    <>
      <PlayerAvatar ref={ty} color={chosenColor(look) ?? PLAYER_PALETTE[0]} look={look} hidden />
      <PlayerAvatar ref={glina} color={UNIFORM} hidden />
      <PlayerAvatar ref={partner} color={UNIFORM} hidden />
      <primitive object={car.root} />
      <primitive object={bag} />
    </>
  );
};

export const IntroScene: React.FC = () => (useIntroOn() ? <Players /> : null);

const _look = new THREE.Vector3();
const mix = (p: readonly number[], q: readonly number[], k: number, i: number): number => p[i] + (q[i] - p[i]) * k;

/** Call right after the walkthrough's own `useFrame`, like `useArrestCamera` */
export function useIntroCamera(): void {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const giveBack = (): void => {
    if (!eye.applied) return;
    eye.applied = false;
    camera.position.copy(eye.eye);
    camera.quaternion.copy(eye.quat);
    camera.fov = eye.fov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  };
  useFrame(giveBack, -1000);

  useFrame(() => {
    const { phase, act } = getIntro();
    if (phase !== 'play') return;
    eye.eye.copy(camera.position);
    eye.quat.copy(camera.quaternion);
    eye.fov = camera.fov;
    eye.applied = true;

    const { t } = clock;
    const shots = SHOTS[act];
    let i = shots.length - 1;
    while (i > 0 && shots[i].from > t) i--;
    const s = shots[i];
    const k = line(t, s.from, shots[i + 1]?.from ?? ACTS[act].end);
    const [ea, eb, eh] = [0, 1, 2].map((n) => mix(s.eye, s.to ?? s.eye, k, n));
    const [la, lb, lh] = [0, 1, 2].map((n) => mix(s.look, s.lookTo ?? s.look, k, n));
    const [ex, ez] = world(act, ea, eb);
    const [lx, lz] = world(act, la, lb);
    // Heights count from the ground of the scene, not from whatever is under the camera
    const [gx, gz] = STANDS[act];
    const ground = getGroundY(gx, gz);
    camera.position.set(ex, Math.max(ground + eh, getGroundY(ex, ez) + 0.3), ez);
    camera.lookAt(_look.set(lx, ground + lh, lz));
    camera.fov = s.fov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  });

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => giveBack, []);
}
