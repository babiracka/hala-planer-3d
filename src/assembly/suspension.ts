import * as THREE from 'three';
import { Solid } from '../engineBay/geometry';
import type { ObjectKind } from '../types';
import { getWheelRig, wheelSide } from '../utils/wheelRig';
import { anchorOf } from './anchors';
import { WHEELS, type SuspensionPart, type Wheel } from './partList';

type Point = readonly [number, number, number];
type Shape = 'strut' | 'arm' | 'hub';
const STEEL = '#858d97';
const CAST = '#444b55';
const RUBBER = '#23262b';
const SPRING = '#a93129';
const CHROME = '#ccd1d9';

export const suspensionMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.63, metalness: 0.28 });
const shapes = new Map<Shape, THREE.BufferGeometry>();
export const suspensionShape = (part: SuspensionPart): 'strut' | 'arm' => part.startsWith('strut') ? 'strut' : 'arm';

// Model, mount and bolt coordinates are relative to the hub, with +X facing out of the arch.
const STRUT_LOW: Point = [-0.082, -0.024, -0.024];
const STRUT_TOP: Point = [-0.205, 0.29, -0.024];
const ARM_OUT: Point = [-0.05, -0.115, 0.035];
const ARM_FRONT: Point = [-0.37, -0.143, 0.165];
const ARM_REAR: Point = [-0.37, -0.14, -0.14];

export const suspensionMounts = (part: SuspensionPart): readonly Point[] =>
  suspensionShape(part) === 'strut' ? [STRUT_TOP, STRUT_LOW] : [ARM_FRONT, ARM_REAR, ARM_OUT];
export const suspensionAim = (part: SuspensionPart): Point =>
  suspensionShape(part) === 'strut' ? [-0.095, 0.143, -0.024] : [-0.09, -0.113, 0.065];

function strut(): Solid {
  const low = new THREE.Vector3(...STRUT_LOW);
  const top = new THREE.Vector3(...STRUT_TOP);
  const axis = top.clone().sub(low);
  const length = axis.length();
  axis.normalize();
  const frame = new THREE.Matrix4().makeRotationFromQuaternion(
    new THREE.Quaternion().setFromUnitVectors(THREE.Object3D.DEFAULT_UP, axis)
  ).setPosition(low);
  const turns = 5;
  const coils = Array.from({ length: 41 }, (_, i): Point => {
    const t = i / 40;
    const angle = turns * Math.PI * 2 * t;
    return [Math.cos(angle) * 0.054, 0.115 + (length - 0.15) * t, Math.sin(angle) * 0.054];
  });
  return new Solid()
    .rod([0, 0, 0], [0, 0.185, 0], 0.024, CAST, frame)
    .rod([0, 0.174, 0], [0, length, 0], 0.012, CHROME, frame)
    .rod([0, 0.105, 0], [0, 0.116, 0], 0.062, STEEL, frame)
    .rod([0, length - 0.035, 0], [0, length - 0.022, 0], 0.057, STEEL, frame)
    .rod([0, length - 0.023, 0], [0, length + 0.012, 0], 0.039, RUBBER, frame)
    .tube(coils, 0.008, SPRING, frame)
    .rod([-0.025, 0, 0], [0.026, 0, 0], 0.025, CAST, frame);
}

function arm(): Solid {
  const arm = new Solid()
    .rod(ARM_FRONT, ARM_OUT, 0.025, STEEL, undefined, 0.021, 7)
    .rod(ARM_REAR, ARM_OUT, 0.021, CAST, undefined, 0.025, 7)
    .rod([ARM_OUT[0], ARM_OUT[1] - 0.019, ARM_OUT[2]], [ARM_OUT[0], ARM_OUT[1] + 0.027, ARM_OUT[2]], 0.031, CAST);
  for (const [x, y, z] of [ARM_FRONT, ARM_REAR]) {
    arm.rod([x, y, z - 0.04], [x, y, z + 0.04], 0.029, CAST)
      .rod([x, y, z - 0.044], [x, y, z + 0.044], 0.019, RUBBER);
  }
  return arm;
}

function hub(): Solid {
  return new Solid()
    .rod([-0.142, 0, 0], [-0.083, 0, 0], 0.083, CAST)
    .rod([-0.083, 0, 0], [-0.07, 0, 0], 0.121, STEEL, undefined, 0.121, 24)
    .rod([-0.07, 0, 0], [-0.039, 0, 0], 0.059, CAST)
    .rod([-0.039, 0, 0], [-0.025, 0, 0], 0.029, CHROME)
    .box(0.06, 0.071, 0.046, [-0.08, 0.05, -0.107], CAST);
}

export function suspensionGeometry(shape: Shape): THREE.BufferGeometry {
  let geometry = shapes.get(shape);
  if (!geometry) {
    const model = (shape === 'strut' ? strut() : shape === 'arm' ? arm() : hub()).done();
    geometry = model.geometry.translate(model.at.x, model.at.y, model.at.z);
    shapes.set(shape, geometry);
  }
  return geometry;
}

/** The live hub in car space, including wheel offsets and the lift elevation. */
export function wheelAnchor(kind: ObjectKind, wheel: Wheel, group: THREE.Object3D | null, out: THREE.Vector3): THREE.Vector3 {
  if (group) {
    const pivot = getWheelRig(group)?.wheels[WHEELS.indexOf(wheel)]?.pivot;
    if (pivot) return group.worldToLocal(pivot.getWorldPosition(out));
  }
  return out.set(...anchorOf(kind, wheel));
}

const hubPosition = new THREE.Vector3();
export function suspensionFrame(kind: ObjectKind, wheel: Wheel, group: THREE.Object3D | null, out: THREE.Matrix4): THREE.Matrix4 {
  return out.makeScale(wheelSide(WHEELS.indexOf(wheel)), 1, 1).setPosition(wheelAnchor(kind, wheel, group, hubPosition));
}
