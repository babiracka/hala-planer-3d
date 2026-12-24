import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { facadeMaterial } from './facades';
import { patchPavement } from './paveTexture';

/** The few materials all city tiles share: one draw call each per tile */

const phone = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

/** Middle of the crown: its light falls as on one round shape */
const CROWN_Y = 3.9;

/** Tree about 7 m tall: a trunk and a crown of four lumps. `leafMaterial` breaks up their edges */
function treeGeometry(): THREE.BufferGeometry {
  const paint = (geo: THREE.BufferGeometry, hex: string, middle: readonly number[] | null) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.computeVertexNormals();
    const [pos, normal, c] = [g.attributes.position, g.attributes.normal, new THREE.Color(hex)];
    const color = new Float32Array(pos.count * 3);
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      // Little light gets in under the crown
      const shade = middle ? 0.6 + 0.5 * THREE.MathUtils.smoothstep(pos.getY(i), 2, 5.5) : 1;
      color.set([c.r * shade, c.g * shade, c.b * shade], i * 3);
      if (!middle) continue;
      // Half that of its own lump, whose rim the leaves break up
      v.set(pos.getX(i), (pos.getY(i) - CROWN_Y) * 0.8, pos.getZ(i)).normalize().multiplyScalar(0.6);
      v.set(v.x + pos.getX(i) - middle[0], v.y + pos.getY(i) - middle[1], v.z + pos.getZ(i) - middle[2]).normalize();
      normal.setXYZ(i, v.x, v.y, v.z);
    }
    g.setAttribute('color', new THREE.BufferAttribute(color, 3));
    g.deleteAttribute('uv');
    return g;
  };
  const lump = (r: number, x: number, y: number, z: number, hex: string, detail = 0) => paint(new THREE.IcosahedronGeometry(r, detail).rotateY(x * 3 + z).rotateX(z).scale(1, 0.95, 1).translate(x, y, z), hex, [x, y, z]);
  return mergeGeometries([
    paint(new THREE.CylinderGeometry(0.12, 0.22, 2.8, 5, 1, true).translate(0, 1.4, 0), '#5b4a3a', null),
    lump(1.95, 0.05, 4.6, 0, '#4f6f35', phone ? 0 : 1), lump(1.45, 1, 3.6, 0.55, '#587a3b'), lump(1.4, -0.85, 3.5, 0.75, '#4a6a32'), lump(1.45, -0.1, 3.7, -1.1, '#54743a'),
  ])!;
}

/** Leaves on the crowns: light and dark clumps, and a ragged edge. Phones keep the plain lumps */
function leafMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  if (phone) return m;
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLeaf;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLeaf = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vLeaf;
float leafDice(vec3 p) { p = fract(p * vec3(0.1031, 0.103, 0.0973) + 0.37); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  // Bark and needles are not green enough to pass; the trunk ends below the crown
  float leafy = step(vColor.r * 1.2, vColor.g) * step(1.9, vLeaf.y);
  float leafFar = length(vViewPosition);
  float leafSharp = 1.0 - smoothstep(45.0, 140.0, leafFar);
  vec3 leafAt = vLeaf + 0.09 * sin(vLeaf.yzx * 11.0);
  float leafFine = leafDice(floor(leafAt * 7.0)), leafWide = leafDice(floor(leafAt * 2.6) + 9.0);
  diffuseColor.rgb *= 1.0 + leafy * ((leafFine - 0.5) * 0.7 * leafSharp + (leafWide - 0.5) * 0.35);
  if (leafy > 0.5 && leafSharp > 0.0) {
    // Seen edge on, the crown lets the sky through between its leaves
    float edge = abs(dot(normalize(vNormal), normalize(vViewPosition)));
    if ((0.25 + leafFine * 0.5) * leafSharp > edge) discard;
  }`);
  };
  m.customProgramCacheKey = () => 'city-leaves';
  return m;
}

/** Spruce about 9 m tall in 16 triangles: there are thousands of them */
function spruceGeometry(): THREE.BufferGeometry {
  const parts: Array<[THREE.BufferGeometry, string]> = [
    [new THREE.ConeGeometry(1.75, 5.2, 6, 1, true).translate(0, 3.7, 0), '#465c3c'],
    [new THREE.ConeGeometry(1.2, 4.6, 5, 1, true).rotateY(0.5).translate(0, 6.6, 0), '#546b49'],
    [new THREE.CylinderGeometry(0.13, 0.2, 1.6, 3, 1, true).translate(0, 0.7, 0), '#53443a'],
  ];
  return mergeGeometries(parts.map(([geo, hex]) => {
    const g = geo.toNonIndexed();
    g.computeVertexNormals();
    const c = new THREE.Color(hex).toArray();
    g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: g.attributes.position.count * 3 }, (_, i) => c[i % 3]), 3));
    g.deleteAttribute('uv');
    return g;
  }))!;
}

export interface CityMaterials {
  base: THREE.Material;
  overlay: THREE.Material;
  buildings: THREE.MeshLambertMaterial;
  trees: THREE.Material;
  treeGeometry: THREE.BufferGeometry;
  /** The mountains: roads that are not part of a tile, and their trees */
  road: THREE.MeshLambertMaterial;
  spruceGeometry: THREE.BufferGeometry;
}

let shared: CityMaterials | null = null;

/** Created when the player first leaves for the city */
export function getCityMaterials(): CityMaterials {
  if (shared) return shared;
  shared = {
    base: new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4 }),
    // Painted straight over the base in the order of its triangles: roads over lawns over estates, no z-fighting.
    // The base is pushed back a little, so that only hills in front hide the paint
    overlay: new THREE.MeshLambertMaterial({ vertexColors: true, depthWrite: false }),
    buildings: facadeMaterial(),
    trees: leafMaterial(),
    treeGeometry: treeGeometry(),
    road: new THREE.MeshLambertMaterial({ vertexColors: true }),
    spruceGeometry: spruceGeometry(),
  };
  patchPavement(shared.road);
  // Bridges and embankments are part of the building mesh
  patchPavement(shared.base);
  patchPavement(shared.overlay, 'stones', true);
  patchPavement(shared.buildings, 'windows');
  return shared;
}
