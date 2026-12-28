import * as THREE from 'three';
import type { CarDamageRig } from '../components/objects/carDamageRig';
import type { SceneObject } from '../types';
import { getWheelRig } from '../utils/wheelRig';
import { anchorOf, PANELS, seatHole } from './anchors';
import { isSuspensionPart, isWheel, WHEELS, wheelFor, type CarPart } from './partList';
import { suspensionFrame, suspensionGeometry, suspensionMaterial, suspensionShape } from './suspension';

/** Copies of what is drawn under `root`, in the space of `space` */
function copyMeshes(root: THREE.Object3D, space: THREE.Object3D): THREE.Mesh[] {
  root.updateWorldMatrix(true, true);
  space.updateWorldMatrix(true, false);
  const back = space.matrixWorld.clone().invert();
  const out: THREE.Mesh[] = [];
  root.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const copy = new THREE.Mesh(m.geometry, m.material);
    copy.matrixAutoUpdate = false;
    copy.matrix.multiplyMatrices(back, m.matrixWorld);
    out.push(copy);
  });
  return out;
}
const CUSHION = new THREE.MeshStandardMaterial({ color: '#2a2c31', roughness: 0.9 });
const plainSeat = ([x, y, z]: readonly [number, number, number]): THREE.Mesh[] => [
  new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.5).translate(x, y - 0.15, z), CUSHION),
  new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.62, 0.13).rotateX(-0.2).translate(x, y + 0.18, z - 0.27), CUSHION),
];

/** The meshes of a body part where they sit in the car (car space). Null: the car has not loaded yet */
export function bodyPartInCar(car: SceneObject, part: CarPart, group: THREE.Object3D, rig: CarDamageRig | null): { meshes: THREE.Mesh[] } | null {
  let meshes: THREE.Mesh[] = [];
  if (isWheel(part)) {
    const w = getWheelRig(group)?.wheels[WHEELS.indexOf(part)];
    if (!w) return null;
    // The pivot is hidden: from inside it nothing is
    meshes = copyMeshes(w.static, group);
  } else if (isSuspensionPart(part)) {
    const mesh = new THREE.Mesh(suspensionGeometry(suspensionShape(part)), suspensionMaterial);
    mesh.matrixAutoUpdate = false;
    suspensionFrame(car.kind, wheelFor(part), group, mesh.matrix);
    mesh.castShadow = mesh.receiveShadow = true;
    meshes = [mesh];
  } else if (part === 'seatL' || part === 'seatR') {
    if (!rig) return null;
    meshes = rig.seatMeshes(seatHole(car.kind, part));
    if (!meshes.length) meshes = plainSeat(anchorOf(car.kind, part));
  } else {
    if (!rig) return null;
    meshes = (PANELS[part] ?? []).flatMap((i) => rig.partMeshes(i));
    if (!meshes.length) return null;
  }
  for (const m of meshes) m.raycast = () => {};
  return { meshes };
}

/** Turned as it lies on the floor, middle at the origin */
export function bodyPartObject(car: SceneObject, part: CarPart, group: THREE.Object3D, rig: CarDamageRig | null): THREE.Group | null {
  const made = bodyPartInCar(car, part, group, rig);
  if (!made) return null;
  const turned = new THREE.Group();
  if (isWheel(part) || part.startsWith('strut') || part === 'doorL' || part === 'doorR') turned.rotation.z = Math.PI / 2;
  const inner = new THREE.Group();
  inner.add(...made.meshes);
  // Meshes share the vertices of the whole car: only those of their own triangles count
  inner.position.copy(drawnBox(inner).getCenter(new THREE.Vector3())).negate();
  turned.add(inner);
  const out = new THREE.Group();
  out.add(turned);
  return out;
}

const _p = new THREE.Vector3();
export function drawnBox(root: THREE.Object3D): THREE.Box3 {
  const box = new THREE.Box3();
  root.updateWorldMatrix(true, true);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    const pos = m.isMesh && m.geometry.getAttribute('position');
    if (!pos) return;
    const index = m.geometry.index;
    const count = index ? index.count : pos.count;
    for (let i = 0; i < count; i++) box.expandByPoint(_p.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(m.matrixWorld));
  });
  return box;
}
