import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ObjectKind } from '../../types';
import { CockpitKit } from '../../utils/cockpitKit';
import { getCarSeats, type SeatSpec } from '../../utils/carSeats';
import { getCockpitSpec } from '../../utils/cockpitSpecs';
import { CHAR_RIG } from './characterParts';
import type { AvatarRig } from './PlayerAvatar';

/**
 * The player avatar sitting in a car: at the wheel, or as a passenger with the hands on the lap.
 *
 * The figure is baked from a mounted <PlayerAvatar> at rest, so it always looks like the one on foot,
 * whatever that component is made of and whatever the player wears. ~45 meshes become 7 with one shared material: legs (posed once
 * per car model), upper body, head, and two arms of two segments that follow the steering wheel.
 *
 * Car space as in cockpitSpecs.ts: +X = driver side, +Z = front, Y = 0 on the ground.
 */

type Vec3 = [number, number, number];

/** The same joints as the avatar on foot bends at (avatarMoves.ts) */
const {
  hipY, hipX, shoulderY, shoulderX, headY, headZ,
  kneeDrop: THIGH, ankleDrop: SHIN, elbowDrop: UPPER_ARM,
} = CHAR_RIG;
const FOREARM = 0.23;
/** The avatar's arms are short for its height; sitting at a wheel they are drawn at natural length */
const ARM_LENGTH = 1.25;
const MAX_ARM_STRETCH = 1.6;
/** How far the hands go round with the wheel (rad) and at which steering angle (rad) */
const HAND_TURN = 0.85;
const FULL_STEER = 0.6;

const DRIVER_MATERIAL = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.74, metalness: 0.03 });

interface Figure {
  thigh: [THREE.BufferGeometry, THREE.BufferGeometry];
  shin: [THREE.BufferGeometry, THREE.BufferGeometry];
  foot: [THREE.BufferGeometry, THREE.BufferGeometry];
  torso: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  upperArm: [THREE.BufferGeometry, THREE.BufferGeometry];
  forearm: [THREE.BufferGeometry, THREE.BufferGeometry];
  /** Bent for every seat somebody dressed like this has sat in */
  legs: Map<SeatSpec, THREE.BufferGeometry>;
}

/** Sides are indexed 0 = -X (the driver's right), 1 = +X */
const SIDES: readonly number[] = [-1, 1];
const DOWN = new THREE.Vector3(0, -1, 0);
const ORIGIN = new THREE.Vector3();
const KNEE_HINT = new THREE.Vector3(0, 1, 0.25);

/** By colour and look. A figure is about 0.4 MB and a room has few of them, so they stay */
const figures = new Map<string, Figure>();
const figureKey = (color: string, look: string): string => `${color}|${look}`;

export const isFigureBaked = (color: string, look: string): boolean => figures.has(figureKey(color, look));

/** Merge the meshes of an avatar of this colour and look per body segment, each relative to its joint */
export function bakeFigure(rig: AvatarRig, color: string, look: string): void {
  if (isFigureBaked(color, look)) return;
  rig.root.updateWorldMatrix(true, true);
  const toRoot = rig.root.matrixWorld.clone().invert();
  const parts = new Map<string, THREE.BufferGeometry[]>();
  const paint = new THREE.Color();
  // Innermost joint a mesh hangs from. The avatar's "L" is its -X side, the driver's right
  const joints = new Map<THREE.Object3D, [string, Vec3]>([[rig.head, ['head', [0, headY, headZ]]]]);
  const limbs = [
    [rig.legL, rig.shinL, rig.footL, rig.armL, rig.foreL],
    [rig.legR, rig.shinR, rig.footR, rig.armR, rig.foreR],
  ];
  limbs.forEach(([leg, shin, foot, arm, fore], i) => {
    const x = SIDES[i] * hipX;
    const ax = SIDES[i] * shoulderX;
    joints.set(leg, [`thigh${i}`, [x, hipY, 0]]);
    joints.set(shin, [`shin${i}`, [x, hipY - THIGH, 0]]);
    joints.set(foot, [`foot${i}`, [x, hipY - THIGH - SHIN, 0]]);
    joints.set(arm, [`upperArm${i}`, [ax, shoulderY, 0]]);
    // The forearm's offsets put the hand in line with the elbow
    joints.set(fore, [`forearm${i}`, [ax + SIDES[i] * 0.025, shoulderY - UPPER_ARM, 0.035]]);
  });

  rig.body.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.visible) return;
    const g = mesh.geometry.clone();
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    }
    g.applyMatrix4(mesh.matrixWorld.clone().premultiply(toRoot));

    let key = 'torso';
    let joint: Vec3 = [0, hipY, 0];
    for (let p: THREE.Object3D | null = mesh; p && p !== rig.body; p = p.parent) {
      const found = joints.get(p);
      if (found) {
        [key, joint] = found;
        break;
      }
    }
    g.translate(-joint[0], -joint[1], -joint[2]);

    paint.copy((mesh.material as THREE.MeshStandardMaterial).color);
    const n = g.getAttribute('position').count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) paint.toArray(colors, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const part = parts.get(key);
    if (part) part.push(g);
    else parts.set(key, [g]);
  });

  const take = (key: string): THREE.BufferGeometry => {
    const part = parts.get(key);
    const geometry = (part && mergeGeometries(part, false)) || new THREE.BufferGeometry();
    part?.forEach((g) => g.dispose());
    if (part) geometry.computeBoundingSphere();
    return geometry;
  };
  const pair = (key: string): [THREE.BufferGeometry, THREE.BufferGeometry] => [take(`${key}0`), take(`${key}1`)];
  figures.set(figureKey(color, look), {
    thigh: pair('thigh'), shin: pair('shin'), foot: pair('foot'),
    torso: take('torso'), head: take('head'),
    upperArm: pair('upperArm'), forearm: pair('forearm'),
    legs: new Map(),
  });
}

const _dir = new THREE.Vector3();
const _bend = new THREE.Vector3();

/** Two-bone IK: middle joint between `from` and `to`, bent towards `hint` */
function middleJoint(from: THREE.Vector3, to: THREE.Vector3, a: number, b: number, hint: THREE.Vector3, out: THREE.Vector3): void {
  _dir.subVectors(to, from);
  const d = Math.min(_dir.length(), (a + b) * 0.999);
  _dir.normalize();
  const along = (a * a - b * b + d * d) / (2 * d);
  _bend.copy(hint).addScaledVector(_dir, -hint.dot(_dir)).normalize();
  out.copy(from).addScaledVector(_dir, along).addScaledVector(_bend, Math.sqrt(Math.max(0, a * a - along * along)));
}

/** A passenger's knee above the hip-to-foot line, relative to the hip (m) */
function legJoints(seat: SeatSpec, floorY: number, driver: boolean, ankle: THREE.Vector3, knee: THREE.Vector3): void {
  const s = seat.scale;
  const reach = (THIGH + SHIN) * s;
  const drop = seat.hip[1] - (floorY + 0.1 * s);
  if (driver) {
    ankle.set(0, -drop, Math.sqrt(Math.max(0.01, (reach * 0.93) ** 2 - drop * drop)));
  } else {
    ankle.set(0, -drop, THIGH * s + 0.05);
    // A high bench: the feet hang above the floor
    if (ankle.length() > reach * 0.97) ankle.setLength(reach * 0.97);
  }
  middleJoint(ORIGIN, ankle, THIGH * s, SHIN * s, KNEE_HINT, knee);
}

/** Legs down to the floor (and the seat, if the car has none), in car space. They never move. */
function getLegs(f: Figure, seat: SeatSpec, kind: ObjectKind, driver: boolean): THREE.BufferGeometry {
  let legs = f.legs.get(seat);
  if (legs) return legs;
  const { shell, scale } = getCockpitSpec(kind);
  const s = seat.scale;
  const list: THREE.BufferGeometry[] = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const size = new THREE.Vector3(s, s, s);
  const add = (part: THREE.BufferGeometry, at: THREE.Vector3, dir: THREE.Vector3) => {
    q.setFromUnitVectors(DOWN, dir);
    list.push(part.clone().applyMatrix4(m.compose(at, q, size)));
  };
  const ankleAt = new THREE.Vector3();
  const kneeAt = new THREE.Vector3();
  legJoints(seat, shell.floorY * scale[1], driver, ankleAt, kneeAt);
  SIDES.forEach((side, i) => {
    const hip = new THREE.Vector3(seat.hip[0] + side * hipX * s, seat.hip[1], seat.hip[2]);
    const ankle = ankleAt.clone().add(hip);
    const knee = kneeAt.clone().add(hip);
    add(f.thigh[i], hip, new THREE.Vector3().subVectors(knee, hip).normalize());
    add(f.shin[i], knee, new THREE.Vector3().subVectors(ankle, knee).normalize());
    // Sole resting on a pedal, or flat on the floor
    add(f.foot[i], ankle, driver ? new THREE.Vector3(0, -0.88, 0.48).normalize() : DOWN);
  });
  if (seat.seat) {
    // Low back, no headrest: the chase camera looks at the driver from behind
    const k = new CockpitKit();
    k.at([seat.hip[0], seat.hip[1] - 0.15, seat.hip[2] + 0.88 - s], [0, 0, 0], () => k.seat(0.5, shell.seat, shell.seatInsert, false, 0.34));
    const { matte } = k.bake();
    if (matte) list.push(matte);
  }
  // The kit's parts have no index
  const flat = list.map((g) => (g.index ? g.toNonIndexed() : g));
  legs = mergeGeometries(flat, false) ?? new THREE.BufferGeometry();
  for (const g of [...list, ...flat]) g.dispose();
  legs.computeBoundingSphere();
  f.legs.set(seat, legs);
  return legs;
}

const _s = new THREE.Vector3();
const _g = new THREE.Vector3();
const _e = new THREE.Vector3();
const _d = new THREE.Vector3();
const _hint = new THREE.Vector3();

/** Between the eyes of whoever sits in `seat`, in car space */
export function getSeatEye(seat: SeatSpec, out: THREE.Vector3): THREE.Vector3 {
  return out.set(0, headY - hipY + 0.136, headZ + 0.116).applyAxisAngle(X_AXIS, -seat.recline)
    .multiplyScalar(seat.scale).add(_s.set(...seat.hip));
}

/** One seated player. `root` lives in the space of the car's sprung body. */
export class SeatedDriver {
  readonly root = new THREE.Group();
  /** Between the eyes, in car space */
  readonly eye = new THREE.Vector3();
  private readonly seat: SeatSpec;
  /** Hip-centred, avatar units */
  private readonly figure = new THREE.Group();
  private readonly torso: THREE.Mesh;
  private readonly head: THREE.Mesh;
  private readonly upperArms: THREE.Mesh[];
  private readonly forearms: THREE.Mesh[];
  /** Where each hand rests on the lap (figure's space); null at the wheel */
  private readonly lap: THREE.Vector3[] | null = null;
  /** Steering wheel in the figure's space */
  private readonly wheel = new THREE.Vector3();
  private readonly wheelRadius: number;
  private readonly wheelTilt: number;
  private posedSteer = NaN;
  private posedLean = NaN;
  private posedLook = NaN;

  /** `seatIndex` 0 = at the wheel. The figure has to be baked before */
  constructor(kind: ObjectKind, color: string, look: string, seatIndex = 0) {
    const f = figures.get(figureKey(color, look))!;
    const spec = getCockpitSpec(kind);
    const seats = getCarSeats(kind);
    const seat = seats[seatIndex] ?? seats[0];
    const driver = seat === seats[0];
    this.seat = seat;
    const mesh = (g: THREE.BufferGeometry) => new THREE.Mesh(g, DRIVER_MATERIAL);
    this.torso = mesh(f.torso);
    this.head = mesh(f.head);
    this.head.position.set(0, headY - hipY, headZ);
    this.torso.add(this.head);
    this.upperArms = f.upperArm.map(mesh);
    this.forearms = f.forearm.map(mesh);
    this.figure.position.set(...seat.hip);
    this.figure.scale.setScalar(seat.scale);
    this.figure.add(this.torso, ...this.upperArms, ...this.forearms);
    this.root.add(mesh(getLegs(f, seat, kind, driver)), this.figure);
    this.root.matrixAutoUpdate = false;
    this.root.visible = false;

    const [wx, wy, wz] = seat.wheel ?? [0, 1, 2].map((i) => spec.wheel.pos[i] * spec.scale[i]);
    this.wheel.set(wx, wy, wz).sub(this.figure.position).divideScalar(seat.scale);
    this.wheelRadius = spec.wheel.radius / seat.scale;
    this.wheelTilt = spec.wheel.tilt;
    if (!driver) {
      const knee = new THREE.Vector3();
      legJoints(seat, spec.shell.floorY * spec.scale[1], false, new THREE.Vector3(), knee);
      knee.multiplyScalar(0.72 / seat.scale);
      this.lap = SIDES.map((side) => new THREE.Vector3(side * (hipX + 0.02), knee.y + 0.1, knee.z));
    }
    this.pose(0, 0);
    getSeatEye(seat, this.eye);
  }

  /**
   * `steer`: front wheels (rad, + = left). `lean`: sideways tilt of the torso (rad).
   * `look`: a passenger's head turned from straight ahead (rad, + = left). No allocation.
   */
  pose(steer: number, lean: number, look = 0): void {
    if (
      Math.abs(steer - this.posedSteer) < 0.002 && Math.abs(lean - this.posedLean) < 0.001 &&
      Math.abs(look - this.posedLook) < 0.005
    ) return;
    this.posedLook = look;
    this.posedSteer = steer;
    this.posedLean = lean;
    const turn = Math.max(-1, Math.min(1, steer / FULL_STEER));
    this.torso.rotation.set(-this.seat.recline, 0, lean);
    // Eyes stay level and look into the bend
    this.head.rotation.set(this.seat.recline, this.lap ? look : turn * 0.35, -lean * 0.7);
    this.torso.updateMatrix();
    const phi = -turn * HAND_TURN;
    for (let i = 0; i < 2; i++) {
      const side = SIDES[i];
      _s.set(side * shoulderX, shoulderY - hipY, 0).applyMatrix4(this.torso.matrix);
      // Hands at a quarter to three, a touch lower
      const a = phi + (side > 0 ? -0.12 : Math.PI + 0.12);
      if (this.lap) _g.copy(this.lap[i]);
      else {
        _g.set(Math.cos(a) * this.wheelRadius, Math.sin(a) * this.wheelRadius, -0.02)
          .applyAxisAngle(X_AXIS, this.wheelTilt).add(this.wheel);
      }
      const stretch = Math.max(
        ARM_LENGTH,
        Math.min(MAX_ARM_STRETCH, _s.distanceTo(_g) / ((UPPER_ARM + FOREARM) * 0.985))
      );
      _hint.set(side * 0.35, -1, -0.1);
      middleJoint(_s, _g, UPPER_ARM * stretch, FOREARM * stretch, _hint, _e);
      const upper = this.upperArms[i];
      upper.position.copy(_s);
      upper.quaternion.setFromUnitVectors(DOWN, _d.subVectors(_e, _s).normalize());
      upper.scale.y = stretch;
      const fore = this.forearms[i];
      fore.position.copy(_e);
      fore.quaternion.setFromUnitVectors(DOWN, _d.subVectors(_g, _e).normalize());
      fore.scale.y = stretch;
    }
  }
}

const X_AXIS = new THREE.Vector3(1, 0, 0);
