import * as THREE from 'three';
import { facadeMaterial } from './facades';
import { patchPavement } from './paveTexture';

/** The few materials all city tiles share: one draw call each per tile */

export interface CityMaterials {
  base: THREE.Material;
  overlay: THREE.Material;
  buildings: THREE.MeshLambertMaterial;
  /** The mountains: roads that are not part of a tile */
  road: THREE.MeshLambertMaterial;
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
    road: new THREE.MeshLambertMaterial({ vertexColors: true }),
  };
  patchPavement(shared.road, 'stones');
  // Bridges and embankments are part of the building mesh
  patchPavement(shared.base);
  patchPavement(shared.overlay, 'stones', true);
  patchPavement(shared.buildings, 'windows');
  return shared;
}
