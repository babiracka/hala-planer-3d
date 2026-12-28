import * as THREE from 'three';
import type { CarDamageRig } from '../components/objects/carDamageRig';
import { engineBayOf, fitBay } from '../engineBay/bay';
import type { EnginePart } from '../engineBay/parts';
import { engineLook } from '../engineBay/spec';
import type { SceneObject } from '../types';
import { anchorOf } from './anchors';
import { isEnginePart, isSuspensionPart, isWheel, wheelFor, type CarPart } from './partList';
import { suspensionAim, suspensionFrame, wheelAnchor } from './suspension';

/** Where a part of the engine sits in this very car, in the space of `rig.body`. Null: no such part, or no lid to look under */
export function enginePose(car: SceneObject, part: EnginePart, rig: CarDamageRig | null): THREE.Matrix4 | null {
  const lid = rig?.lid();
  const look = lid && engineLook(car);
  return (look && fitBay(lid, look).pose[part]) ?? null;
}

/** Middle of a part in the world: where one has to look and stand */
export function partPoint(car: SceneObject, part: CarPart, group: THREE.Object3D, rig: CarDamageRig | null, out: THREE.Vector3): THREE.Vector3 {
  if (isSuspensionPart(part)) return out.set(...suspensionAim(part)).applyMatrix4(suspensionFrame(car.kind, wheelFor(part), group, partFrame)).applyMatrix4(group.matrixWorld);
  if (isWheel(part)) return wheelAnchor(car.kind, part, group, out).applyMatrix4(group.matrixWorld);
  if (!isEnginePart(part)) return out.set(...anchorOf(car.kind, part)).applyMatrix4(group.matrixWorld);
  const pose = enginePose(car, part, rig);
  if (pose) return out.setFromMatrixPosition(pose).applyMatrix4(rig!.body.matrixWorld);
  const bay = engineBayOf(car.kind);
  return out.set(bay?.x ?? 0, (bay?.y ?? 1) * 0.8, bay?.z ?? 0).applyMatrix4(group.matrixWorld);
}
const partFrame = new THREE.Matrix4();
