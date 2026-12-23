import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { facadeMaterial } from './facades';
import { patchPavement } from './paveTexture';

/** The few materials all city tiles share: one draw call each per tile */

/** Low-poly tree about 7 m tall: a trunk and two lumps of leaves */
function treeGeometry(): THREE.BufferGeometry {
  const paint = (geo: THREE.BufferGeometry, hex: string) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const c = new THREE.Color(hex);
    const n = g.attributes.position.count;
    g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => c.toArray()[i % 3]), 3));
    g.deleteAttribute('uv');
    return g;
  };
  const trunk = new THREE.CylinderGeometry(0.14, 0.22, 2.6, 5, 1, true).translate(0, 1.3, 0);
  const crown = new THREE.IcosahedronGeometry(2.1, 0).scale(1, 1.15, 1).translate(0, 4.2, 0);
  const lump = new THREE.IcosahedronGeometry(1.5, 0).rotateY(0.8).translate(0.9, 3.4, 0.7);
  const g = mergeGeometries([paint(trunk, '#5b4a3a'), paint(crown, '#4d6b34'), paint(lump, '#5b7a3d')])!;
  g.computeVertexNormals();
  return g;
}

export interface CityMaterials {
  base: THREE.Material;
  overlay: THREE.Material;
  buildings: THREE.MeshLambertMaterial;
  trees: THREE.Material;
  treeGeometry: THREE.BufferGeometry;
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
    trees: new THREE.MeshLambertMaterial({ vertexColors: true }),
    treeGeometry: treeGeometry(),
  };
  // Bridges and embankments are part of the building mesh
  patchPavement(shared.base);
  patchPavement(shared.overlay, 'stones');
  patchPavement(shared.buildings, 'windows');
  return shared;
}
