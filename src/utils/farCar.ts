import * as THREE from 'three';
import { normalLayers } from './carBatch';
import { CAR_LIGHTS_NAME } from './carLights';

/**
 * Another player's car far away: about ten pixels long, yet some fifty draw calls. From here on it is one
 * box with a cabin in the car's colour; its lamps stay, at night they are what one sees.
 */
export const FAR_CAR = { from: 220, until: 195 } as const;

const NAME = 'far-car';
/** Meshes are taken off every camera instead of `visible`, which has other owners (culling, damage, cockpit) */
const HIDDEN = 0;
const hidden = () => HIDDEN;

const geometry = (() => {
  const body = new THREE.BoxGeometry(1, 0.46, 1).translate(0, 0.4, 0);
  const cabin = new THREE.BoxGeometry(0.84, 0.36, 0.46).translate(0, 0.8, -0.06);
  const position: number[] = [];
  const normal: number[] = [];
  const color: number[] = [];
  for (const [part, shade] of [[body, 1], [cabin, 0.16]] as const) {
    const g = part.toNonIndexed();
    position.push(...g.attributes.position.array);
    normal.push(...g.attributes.normal.array);
    for (let i = 0; i < g.attributes.position.count * 3; i++) color.push(shade);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  return out;
})();
const material = new Map<string, THREE.MeshStandardMaterial>();

function boxMaterial(color: string): THREE.MeshStandardMaterial {
  let m = material.get(color);
  if (!m) material.set(color, (m = new THREE.MeshStandardMaterial({ color, vertexColors: true, roughness: 0.45, metalness: 0.2 })));
  return m;
}

function maskModel(o: THREE.Object3D, mask: (o: THREE.Object3D) => number): void {
  if (o.name === CAR_LIGHTS_NAME || o.name === NAME) return;
  if ((o as THREE.Mesh).isMesh) o.layers.mask = mask(o);
  for (const c of o.children) maskModel(c, mask);
}

/** Call again now and then while far: models finish loading late */
export function showFarCar(group: THREE.Group, size: { width: number; height: number; length: number }, color: string): void {
  let box = group.children.find((c) => c.name === NAME) as THREE.Mesh | undefined;
  if (!box) {
    box = new THREE.Mesh(geometry, boxMaterial(color));
    box.name = NAME;
    box.scale.set(size.width, size.height, size.length);
    box.raycast = () => undefined;
    group.add(box);
  }
  box.material = boxMaterial(color);
  maskModel(group, hidden);
}

export function showNearCar(group: THREE.Group): void {
  const box = group.children.find((c) => c.name === NAME);
  if (!box) return;
  group.remove(box);
  maskModel(group, normalLayers);
}
