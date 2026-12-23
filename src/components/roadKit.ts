import * as THREE from 'three';
import { HALL_ELEVATION } from '../utils/geometry';
import { MergedGeometryBuilder } from '../utils/meshMerge';
import { createAsphaltRoadTextures, createGrassTextures } from '../utils/textures';
import { POZNAN_BARRIERS, POZNAN_START, poznanOffset, type PoznanTree } from '../utils/poznanTrack';
import { S67_BARRIERS } from '../utils/s67';
import type { SegmentBarrier } from '../utils/segmentBarriers';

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

/** Bars with sloping ends and upright walls: what follows the road up and down */
export class BarBuilder {
  private pos: number[] = [];
  private col: number[] = [];
  private c = new THREE.Color();

  private quad(p: number[][], color: string): void {
    this.c.set(color);
    for (const n of [0, 1, 2, 0, 2, 3]) {
      this.pos.push(...p[n]);
      this.col.push(this.c.r, this.c.g, this.c.b);
    }
  }

  /** From (x0, z0) to (x1, z1), `w` wide, between heights `lo` and `hi` at each end */
  bar(x0: number, z0: number, lo0: number, hi0: number, x1: number, z1: number, lo1: number, hi1: number, w: number, color: string, under = false): void {
    const l = Math.hypot(x1 - x0, z1 - z0) || 1;
    const nx = (-(z1 - z0) / l) * (w / 2);
    const nz = ((x1 - x0) / l) * (w / 2);
    const at = (e: number, s: number, y: number) => [(e ? x1 : x0) + nx * s - OX, y, (e ? z1 : z0) + nz * s];
    this.quad([at(0, 1, lo0), at(1, 1, lo1), at(1, 1, hi1), at(0, 1, hi0)], color);
    this.quad([at(1, -1, lo1), at(0, -1, lo0), at(0, -1, hi0), at(1, -1, hi1)], color);
    this.quad([at(0, 1, hi0), at(1, 1, hi1), at(1, -1, hi1), at(0, -1, hi0)], color);
    if (under) this.quad([at(0, -1, lo0), at(1, -1, lo1), at(1, 1, lo1), at(0, 1, lo0)], color);
  }

  /**
   * Cross-section drawn along (x0, z0)-(x1, z1): points are [metres right of the line, height], listed upwards on
   * the right and downwards on the left. `flip` mirrors it to the other side. One colour per face.
   */
  profile(x0: number, z0: number, y0: number, x1: number, z1: number, y1: number, pts: ReadonlyArray<P2>, colors: readonly string[], flip = false): void {
    const l = Math.hypot(x1 - x0, z1 - z0) || 1;
    const f = flip ? -1 : 1;
    const nx = (-(z1 - z0) / l) * f;
    const nz = ((x1 - x0) / l) * f;
    const a = ([u, h]: P2) => [x0 + nx * u - OX, y0 + h, z0 + nz * u];
    const b = ([u, h]: P2) => [x1 + nx * u - OX, y1 + h, z1 + nz * u];
    for (let k = 0; k < pts.length - 1; k++) {
      const [p, q] = [pts[k], pts[k + 1]];
      this.quad(flip ? [a(q), b(q), b(p), a(p)] : [a(p), b(p), b(q), a(q)], colors[k % colors.length]);
    }
  }

  /** Upright box, `len` along the direction (tx, tz) and `w` across it */
  post(x: number, z: number, lo: number, hi: number, tx: number, tz: number, len: number, w: number, color: string): void {
    const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, t]) => [x - OX + (tx * s * len - tz * t * w) / 2, z + (tz * s * len + tx * t * w) / 2]);
    for (let k = 0; k < 4; k++) {
      const [p, q] = [c[k], c[(k + 1) % 4]];
      this.quad([[q[0], lo, q[1]], [p[0], lo, p[1]], [p[0], hi, p[1]], [q[0], hi, q[1]]], color);
    }
    this.quad([c[3], c[2], c[1], c[0]].map(([px, pz]) => [px, hi, pz]), color);
  }

  /** Closes the end of a symmetric `profile`, seen from the direction (tx, tz) */
  cap(x: number, z: number, y: number, tx: number, tz: number, pts: ReadonlyArray<P2>, color: string): void {
    const a = ([u, h]: P2) => [x - tz * u - OX, y + h, z + tx * u];
    for (let k = 0; k < pts.length / 2 - 1; k++) {
      const m = pts.length - 1 - k;
      this.quad([a(pts[k]), a(pts[m]), a(pts[m - 1]), a(pts[k + 1])], color);
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return g;
  }
}

// --- road barriers ------------------------------------------------------------
/** Steel W-beam: [towards the road, height] from the bottom edge to the top one */
const BEAM: ReadonlyArray<P2> = [[0.02, 0.44], [0.1, 0.48], [0.1, 0.54], [0.03, 0.575], [0.03, 0.615], [0.1, 0.65], [0.1, 0.71], [0.02, 0.75]];
const BEAM_BACK: ReadonlyArray<P2> = [...BEAM].reverse().map(([u, h]): P2 => [u - 0.012, h]);
const STEEL = ['#c3c5c4', '#dcdedc', '#b4b6b5', '#989b9b', '#c3c5c4', '#dcdedc', '#d2d4d2'];
const STEEL_BACK = ['#aeb1b0'];
const POST = '#9b9e9d';
const POST_GAP = 4;
/** Concrete New Jersey barrier: wide foot, sloping sides, narrow top */
const JERSEY: ReadonlyArray<P2> = [
  [0.29, -0.15], [0.29, 0.08], [0.16, 0.33], [0.085, 0.9], [-0.085, 0.9], [-0.16, 0.33], [-0.29, 0.08], [-0.29, -0.15],
];
const CONCRETE = ['#a3a6a5', '#b0b3b1', '#b9bbb8', '#c3c5c2', '#b9bbb8', '#b0b3b1', '#a3a6a5'];

const ALL_BARRIERS: readonly SegmentBarrier[] = [...S67_BARRIERS, ...POZNAN_BARRIERS];
const endKey = (x: number, z: number) => `${x.toFixed(2)}|${z.toFixed(2)}`;
const starts = new Set(ALL_BARRIERS.map((b) => endKey(b.x0, b.z0)));
const ends = new Set(ALL_BARRIERS.map((b) => endKey(b.x1, b.z1)));
/** Does another barrier pass within a metre? The rails of the S67 and of the circuit overlap where they meet */
const touches = (self: SegmentBarrier, x: number, z: number) => ALL_BARRIERS.some((b) => {
  if (b === self) return false;
  const [dx, dz] = [b.x1 - b.x0, b.z1 - b.z0];
  const t = Math.max(0, Math.min(1, ((x - b.x0) * dx + (z - b.z0) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - b.x0 - dx * t, z - b.z0 - dz * t) < 1;
});
/** Which ends of a barrier no other one carries on from */
export const barrierEnds = (b: SegmentBarrier): [boolean, boolean] => [
  !ends.has(endKey(b.x0, b.z0)) && !touches(b, b.x0, b.z0),
  !starts.has(endKey(b.x1, b.z1)) && !touches(b, b.x1, b.z1),
];

/** Crash barrier on posts, its beam towards the road; a free end runs down into the ground as on real roads */
export function addGuardrail(out: BarBuilder, b: SegmentBarrier, y0: number, y1: number, [free0, free1]: readonly [boolean, boolean], reflector: boolean): void {
  const side = b.side ?? 1;
  const flip = side > 0;
  const len = Math.hypot(b.x1 - b.x0, b.z1 - b.z0);
  const [tx, tz] = [(b.x1 - b.x0) / len, (b.z1 - b.z0) / len];
  const alone = free0 && free1; // too short to come up again
  const [ya, yb] = [y0 - (free0 && !alone ? 0.8 : 0), y1 - (free1 && !alone ? 0.8 : 0)];
  out.profile(b.x0, b.z0, ya, b.x1, b.z1, yb, BEAM, STEEL, flip);
  out.profile(b.x0, b.z0, ya, b.x1, b.z1, yb, BEAM_BACK, STEEL_BACK, flip);
  /** Point `s` m along the rail, `u` m towards the road */
  const at = (s: number, u: number): P2 => [b.x0 + tx * s + tz * side * u, b.z0 + tz * s - tx * side * u];
  const n = Math.max(1, Math.round(len / POST_GAP));
  for (let k = 0; k < n; k++) {
    const t = (k + 0.5) / n;
    const [ground, beam] = [y0 + (y1 - y0) * t, ya + (yb - ya) * t];
    if (beam + 0.72 < ground + 0.1) continue;
    out.post(...at(len * t, -0.08), ground - 0.35, beam + 0.72, tx, tz, 0.06, 0.12, POST);
    out.post(...at(len * t, 0), beam + 0.5, beam + 0.69, tx, tz, 0.12, 0.05, POST);
    if (reflector && k === 0) out.post(...at(len * t, 0.05), beam + 0.565, beam + 0.625, tx, tz, 0.1, 0.05, '#e0321c');
  }
}

/** Precast concrete barrier: a dark joint at the start of every piece. `top` paints the upper part */
export function addJersey(out: BarBuilder, b: SegmentBarrier, y0: number, y1: number, [free0, free1]: readonly [boolean, boolean], top?: string): void {
  const len = Math.hypot(b.x1 - b.x0, b.z1 - b.z0);
  const n = Math.max(1, Math.round(len / 6));
  const colors = top ? CONCRETE.map((c, k) => (k > 1 && k < 5 ? top : c)) : CONCRETE;
  const piece = (t: number, u: number, col: readonly string[]) => {
    const p = (v: number) => [b.x0 + (b.x1 - b.x0) * v, b.z0 + (b.z1 - b.z0) * v, y0 + (y1 - y0) * v] as const;
    out.profile(...p(t), ...p(u), JERSEY, col);
  };
  const joint = 0.04 / len;
  for (let k = 0; k < n; k++) {
    piece(k / n, k / n + joint, ['#55585a']);
    piece(k / n + joint, (k + 1) / n, colors);
  }
  const [tx, tz] = [(b.x1 - b.x0) / len, (b.z1 - b.z0) / len];
  if (free0) out.cap(b.x0, b.z0, y0, -tx, -tz, JERSEY, CONCRETE[1]);
  if (free1) out.cap(b.x1, b.z1, y1, tx, tz, JERSEY, CONCRETE[1]);
}
