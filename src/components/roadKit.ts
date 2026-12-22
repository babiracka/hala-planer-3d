import * as THREE from 'three';
import { HALL_ELEVATION } from '../utils/geometry';
import { MergedGeometryBuilder } from '../utils/meshMerge';
import { createAsphaltRoadTextures, createGrassTextures } from '../utils/textures';
import { POZNAN_START, poznanOffset, type PoznanTree } from '../utils/poznanTrack';

/** Building blocks shared by the S67 (S67Road.tsx) and Tor Poznań (TorPoznan.tsx) */

/** World position of the group; geometry is relative to it, which keeps coordinates small */
export const OX = POZNAN_START.x;
export const Y0 = -HALL_ELEVATION;
/** Ground layers (m, relative to the ground), at least 2 cm apart; polygonOffset separates them far away */
export const Y_GRASS = -0.16;
export const Y_GRAVEL = -0.1;
export const Y_PADDOCK = -0.1;
export const Y_PIT = -0.07;
export const Y_ROAD = -0.04;
export const Y_PAINT = -0.015;

export type P2 = readonly [number, number];

/** Collects horizontal quads with vertex colours and world-space UVs */
export class GroundBuilder {
  private pos: number[] = [];
  private uv: number[] = [];
  private col: number[] = [];
  private c = new THREE.Color();

  constructor(private tile: number) {}

  /**
   * Corners in world X/Z, any winding; heights per corner or one for all. `along` = the way of the road at
   * a-b and at c-d (m): then the texture runs along it and only its unmarked band is used, as on Tor Krzywa.
   */
  quad(
    a: P2, b: P2, c: P2, d: P2, y: number | readonly [number, number, number, number], color = '#ffffff',
    along?: readonly [number, number]
  ): void {
    this.c.set(color);
    const p = [a, b, c, d];
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    // Counter-clockwise seen from above
    for (const n of area < 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) {
      this.pos.push(p[n][0] - OX, typeof y === 'number' ? y : y[n], p[n][1]);
      if (along) this.uv.push(along[n < 2 ? 0 : 1] / this.tile, n === 0 || n === 3 ? 0.1 : 0.4);
      else this.uv.push((p[n][0] - OX) / this.tile, -p[n][1] / this.tile);
      this.col.push(this.c.r, this.c.g, this.c.b);
    }
  }

  rect(x0: number, x1: number, z0: number, z1: number, y: number, color?: string): void {
    this.quad([x0, z0], [x1, z0], [x1, z1], [x0, z1], y, color);
  }

  /** Strip beside the centreline between samples i and i + 1, from offset d0 to d1 (both ends may differ) */
  strip(i: number, a0: number, a1: number, b0: number, b1: number, y: number, color?: string): void {
    this.quad(poznanOffset(i, a0), poznanOffset(i, a1), poznanOffset(i + 1, b1), poznanOffset(i + 1, b0), y, color);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return g;
  }
}

export interface Sign {
  plane: THREE.BufferGeometry;
  /** Rectangle of the sign canvas: left, top, right, bottom (0..1, y down) */
  uv: readonly [number, number, number, number];
}

/** Plane facing +Z before rotation, showing a rectangle of the sign canvas */
export function addSign(out: Sign[], w: number, h: number, x: number, y: number, z: number, rotY: number, u0: number, v0: number, u1: number, v1: number): void {
  const plane = new MergedGeometryBuilder({ vertexColors: false, keepUv: true }).addPlane(w, h, x, y, z, undefined, 0, rotY, 0).build();
  out.push({ plane, uv: [u0, v0, u1, v1] });
}

export function mergeSigns(signs: Sign[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  for (const { plane: g, uv: [u0, v0, u1, v1] } of signs) {
    const src = g.getAttribute('uv');
    pos.push(...(g.getAttribute('position').array as Float32Array));
    nor.push(...(g.getAttribute('normal').array as Float32Array));
    for (let i = 0; i < src.count; i++) uv.push(u0 + (u1 - u0) * src.getX(i), 1 - v1 + (v1 - v0) * src.getY(i));
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return out;
}

export function buildTreeGeometry(): THREE.BufferGeometry {
  const b = new MergedGeometryBuilder();
  b.addCylinder(0.14, 0.24, 2.6, 5, 0, 1.1, 0, '#6a5038');
  // Pine-like: this is the wood around Przeźmierowo, a tall trunk with the crown on top
  b.addCylinder(0, 1.7, 2.4, 7, 0, 3.1, 0, '#e8efe4');
  b.addCylinder(0, 1.3, 2.1, 7, 0, 4.4, 0, '#ffffff');
  b.addCylinder(0, 0.85, 1.7, 6, 0, 5.6, 0, '#f3f8ef');
  return b.build();
}

/** Trees grouped into map squares, one instanced mesh each, so squares out of view are skipped */
export function buildTrees(list: readonly PoznanTree[], geometry: THREE.BufferGeometry, material: THREE.Material): THREE.InstancedMesh[] {
  const cells = new Map<string, PoznanTree[]>();
  for (const t of list) {
    const key = `${Math.floor((t.x - OX) / 300)}|${Math.floor(t.z / 300)}`;
    cells.set(key, [...(cells.get(key) ?? []), t]);
  }
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const col = new THREE.Color();
  return [...cells.values()].map((cell) => {
    const mesh = new THREE.InstancedMesh(geometry, material, cell.length);
    cell.forEach((t, i) => {
      q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, t.tone * 6.28);
      m.compose(p.set(t.x - OX, 0, t.z), q, s.set(t.scale, t.scale * (0.9 + t.tone * 0.4), t.scale));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, col.setHSL(0.27 + t.tone * 0.05, 0.32, 0.2 + t.tone * 0.08));
    });
    mesh.castShadow = true;
    mesh.computeBoundingSphere();
    return mesh;
  });
}

export function pbr(tex: { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture }, layer: number, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map: tex.map, normalMap: tex.normalMap, roughnessMap: tex.roughnessMap, roughness: 0.96,
    polygonOffset: true, polygonOffsetFactor: layer, polygonOffsetUnits: layer * 4, ...extra,
  });
}


export type AwayMaterials = ReturnType<typeof makeAwayMaterials>;

/** One set of materials for the road and the circuit: nothing new to compile when the circuit comes into view */
export function makeAwayMaterials() {
  const flat = (layer: number) =>
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: layer, polygonOffsetUnits: layer * 4 });
  return {
    grass: pbr(createGrassTextures(1, 1), 5, { roughness: 0.98 }),
    road: pbr(createAsphaltRoadTextures(1), -1, { vertexColors: true }),
    base: flat(0),
    paint: flat(-2),
    solid: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }),
    trees: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }),
  };
}
