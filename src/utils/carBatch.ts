import * as THREE from 'three';

/**
 * Car models have dozens of small parts that differ only in plain colour and gloss. Those go into the vertices,
 * so that all of them are drawn in one or two calls and look the same. In the body the parts themselves stay in
 * the scene without being drawn: lamps, damage and the cockpit look for them by their material.
 */
const NAME = 'car-batch';
/** What every plain part of a car model reflects of its surroundings (GlbCarModel) */
const CAR_REFLECTION = 0.45;

/** Colour and gloss come from the geometry. A class, so that copies (the ghost's) keep the shader changes */
class CarBatchMaterial extends THREE.MeshStandardMaterial {
  onBeforeCompile(shader: THREE.WebGLProgramParametersWithUniforms): void {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 gloss;\nvarying vec2 vGloss;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGloss = gloss;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGloss;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vGloss.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vGloss.y;');
  }

  customProgramCacheKey(): string {
    return NAME;
  }
}

/** By the drawn side and the strength of the reflections */
const materials = new Map<string, CarBatchMaterial>();

/** Those with the given strength: their owner gives them the environment map */
export const batchMaterials = (reflection = CAR_REFLECTION): THREE.MeshStandardMaterial[] =>
  [...materials.values()].filter((m) => m.envMapIntensity === reflection);

/** Can the part be drawn from its colour and gloss alone? */
export function isPlainPart<T extends { geometry: THREE.BufferGeometry; material: THREE.Material }>(part: T, reflection = CAR_REFLECTION): part is T & PlainPart {
  const m = part.material as THREE.MeshStandardMaterial;
  return (
    m.isMeshStandardMaterial && Boolean(part.geometry.attributes.normal) && !m.transparent && m.alphaTest === 0 && m.envMapIntensity === reflection &&
    !m.map && !m.normalMap && !m.roughnessMap && !m.metalnessMap && !m.emissiveMap && !m.aoMap &&
    (m.emissiveIntensity === 0 || m.emissive.getHex() === 0)
  );
}

export interface PlainPart {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
}

/** One geometry out of many plain parts that share the drawn side and the strength of the reflections */
export function mergePlainParts(parts: PlainPart[]): PlainPart {
  const { side, envMapIntensity } = parts[0].material;
  let vertices = 0;
  let corners = 0;
  for (const { geometry: g } of parts) {
    vertices += g.attributes.position.count;
    corners += g.index ? g.index.count : g.attributes.position.count;
  }
  const position = new Float32Array(vertices * 3);
  const normal = new Float32Array(vertices * 3);
  const color = new Float32Array(vertices * 3);
  const gloss = new Float32Array(vertices * 2);
  const index = vertices > 65535 ? new Uint32Array(corners) : new Uint16Array(corners);
  let v = 0;
  let c = 0;
  for (const { geometry: g, material: m } of parts) {
    const pos = g.attributes.position;
    const nrm = g.attributes.normal;
    const count = g.index ? g.index.count : pos.count;
    for (let i = 0; i < count; i++) index[c++] = v + (g.index ? g.index.getX(i) : i);
    for (let i = 0; i < pos.count; i++, v++) {
      position.set([pos.getX(i), pos.getY(i), pos.getZ(i)], v * 3);
      normal.set([nrm.getX(i), nrm.getY(i), nrm.getZ(i)], v * 3);
      m.color.toArray(color, v * 3);
      gloss[v * 2] = m.roughness;
      gloss[v * 2 + 1] = m.metalness;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geometry.setAttribute('gloss', new THREE.BufferAttribute(gloss, 2));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const key = `${side}|${envMapIntensity}`;
  let material = materials.get(key);
  if (!material) materials.set(key, (material = new CarBatchMaterial({ name: NAME, side, vertexColors: true, envMapIntensity })));
  return { geometry, material };
}

/** Left out by whoever works on the parts one by one */
export const isCarBatch = (o: THREE.Object3D): boolean => o.userData.carBatch === 'whole';
const isSource = (o: THREE.Object3D) => o.userData.carBatch === 'part';

/** Marks the meshes and draws the batch instead of its parts */
export function markBatch(whole: THREE.Mesh[], parts: THREE.Mesh[]): void {
  for (const m of whole) m.userData.carBatch = 'whole';
  for (const m of parts) {
    m.userData.carBatch = 'part';
    m.layers.disableAll();
  }
}

/** Layers of a mesh when its car is drawn normally */
export const normalLayers = (o: THREE.Object3D): number => (isSource(o) ? 0 : 1);

/** The cockpit hides and cuts single parts of the body: there they are drawn one by one */
export function setBodyBatched(body: THREE.Object3D, on: boolean): void {
  for (const o of body.children) {
    if (isCarBatch(o)) o.layers.mask = on ? 1 : 0;
    else if (isSource(o)) o.layers.mask = on ? 0 : 1;
  }
}
