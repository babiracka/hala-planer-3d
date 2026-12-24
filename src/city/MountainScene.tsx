import React, { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CameraMode } from '../types';
import { HALL_ELEVATION } from '../utils/geometry';
import { isInArea } from './bounds';
import { getCityMaterials } from './cityMaterials';
import { decodeFar } from './farTerrain';
import { createFarTerrain, type FarTerrainMesh } from './farTerrainMesh';
import { mountainView } from './mountainView';
import { F_LAST, F_SETTS, F_VILLAGE, roadPiece, roadRails, type MountainRoad } from './mountainRoad';
import { areaUrl, CLOSED_HALF, getMountains, type MountainRegion } from './mountains';
import { LAYER, MESH_STEP, PLAIN, UV_STEP } from './tileMesh';

/**
 * What is drawn in the mountains besides the tiles: the road with its verges, crash barriers and closed ends, cut
 * into ~190 m pieces built one per frame near the camera, and the far terrain. Nothing exists elsewhere.
 */
const PIECE = 64;
const NEAR = 620;
const DROP = 800;
/** The texture of the pavement repeats after that many metres: pieces moved by a multiple of it join without a seam */
const REPEAT = 100;
const Y0 = -HALL_ELEVATION;

const rgb = (hex: string) => new THREE.Color(hex).toArray().map((v) => Math.round(v * 255));
const ASPHALT = rgb('#6f6e6c');
const SETTS = rgb('#7f7a75');
/** From the edge of the asphalt outwards: dust, verge, ditch, lip, slope, rim, skirt */
const SIDE = ['#857c66', '#7e7d5c', '#69704b', '#6f7a4e', '#6c794b', '#6b7a49', '#6b7a49'].map(rgb);

interface Span { from: number; to: number; x: number; z: number; r: number }
interface Piece { group: THREE.Group; dispose: () => void }

/** Pieces end where the surface changes, so a vertex never has to mix two of them */
function spansOf(r: MountainRoad): Span[] {
  const out: Span[] = [];
  for (let from = 0; from < r.n - 1;) {
    // The next section belongs to another road
    if (r.flags[from] & F_LAST) { from++; continue; }
    let to = from + 1;
    while (to < r.n - 1 && to - from < PIECE && !(r.flags[to] & F_LAST) && ((r.flags[to] ^ r.flags[from]) & F_SETTS) === 0) to++;
    const mid = (from + to) >> 1;
    let far = 0;
    for (let i = from; i <= to; i++) far = Math.max(far, Math.hypot(r.xz[i * 2] - r.xz[mid * 2], r.xz[i * 2 + 1] - r.xz[mid * 2 + 1]));
    out.push({ from, to, x: r.xz[mid * 2], z: r.xz[mid * 2 + 1], r: far });
    from = to;
  }
  return out;
}

let roadMaterial: THREE.Material | null = null;
let railMaterial: THREE.MeshLambertMaterial | null = null;
let paintMaterial: THREE.MeshLambertMaterial | null = null;

function roadGeometry(r: MountainRoad, { from, to }: Span): { geometry: THREE.BufferGeometry; origin: THREE.Vector3 } {
  const p = roadPiece(r, from, to);
  const origin = new THREE.Vector3(Math.round(p.origin[0] / REPEAT) * REPEAT, p.origin[1], Math.round(p.origin[2] / REPEAT) * REPEAT);
  const [ox, oz] = [p.origin[0] - origin.x, p.origin[2] - origin.z];
  const n = p.pos.length / 3;
  const cols = n / (to - from + 1);
  const setts = (r.flags[from] & F_SETTS) !== 0;
  const pos = new Float32Array(n * 3);
  const color = new Uint8Array(n * 4);
  const uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = (p.pos[i * 3] + ox) / MESH_STEP;
    pos[i * 3 + 1] = p.pos[i * 3 + 1] / MESH_STEP;
    pos[i * 3 + 2] = (p.pos[i * 3 + 2] + oz) / MESH_STEP;
    const col = i % cols;
    const road = col < 3;
    const c = road ? (setts ? SETTS : ASPHALT) : SIDE[col >= cols - 2 ? 6 : (col - 3) % 6];
    color.set(c, i * 4);
    color[i * 4 + 3] = PLAIN - (road ? (setts ? LAYER.setts : LAYER.asphalt) : LAYER.grass);
    // Distance from the axis and half the width: wheel tracks
    uv[i * 2] = p.uv[i * 2 + 1] / UV_STEP;
    uv[i * 2 + 1] = r.half[from + Math.floor(i / cols)] / UV_STEP;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(p.normal, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 4, true));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(new THREE.BufferAttribute(p.index, 1));
  geometry.computeBoundingSphere();
  return { geometry, origin };
}

/** Collects quads around an origin */
class Quads {
  private pos: number[] = [];
  private col: number[] = [];

  constructor(private o: THREE.Vector3) {}

  add(a: number[], b: number[], c: number[], d: number[], color: number[]): void {
    for (const p of [a, b, c, a, c, d]) {
      this.pos.push(p[0] - this.o.x, p[1] - this.o.y, p[2] - this.o.z);
      this.col.push(color[0] / 255, color[1] / 255, color[2] / 255);
    }
  }

  build(): THREE.BufferGeometry | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return g;
  }
}

const STEEL = rgb('#9aa0a3');
const POST = rgb('#7b8083');
const WHITE = rgb('#d8d8d4');
const RED = rgb('#c23a2c');
const CONCRETE = rgb('#a5a29b');
/** Section of the beam: height above the verge, and how far towards the road (m) */
const BEAM = [[0.74, 0], [0.66, 0.07], [0.58, 0.01], [0.5, 0.07], [0.42, 0]];

function railGeometry(region: MountainRegion, { from, to }: Span, origin: THREE.Vector3, rails: ReturnType<typeof roadRails>): THREE.BufferGeometry | null {
  const q = new Quads(origin);
  const { road } = region.index;
  for (const rail of rails) {
    const sign = rail.side ? -1 : 1; // towards the road, along the normal (-dz, dx)
    for (let k = Math.max(0, from - rail.from); k < rail.pts.length && rail.from + k <= to; k++) {
      const i = rail.from + k;
      const y = region.index.heightAt(rail.pts[k][0], rail.pts[k][1]);
      if (Number.isNaN(y)) continue;
      const at = (j: number, h: number, out: number, along = 0): number[] => {
        const s = rail.from + j;
        const [px, pz] = rail.pts[j];
        const [dx, dz] = [road.dir[s * 2], road.dir[s * 2 + 1]];
        return [px - dz * sign * out + dx * along, h, pz + dx * sign * out + dz * along];
      };
      if (k + 1 < rail.pts.length && i < to) {
        const y1 = region.index.heightAt(rail.pts[k + 1][0], rail.pts[k + 1][1]);
        if (!Number.isNaN(y1)) for (let b = 1; b < BEAM.length; b++) {
          const [[h0, o0], [h1, o1]] = [BEAM[b - 1], BEAM[b]];
          q.add(at(k, y + h0, o0), at(k, y + h1, o1), at(k + 1, y1 + h1, o1), at(k + 1, y1 + h0, o0), STEEL);
        }
      }
      if (i < to || i === road.n - 1 || road.flags[i] & F_LAST) {
        const [a, b, c, d] = [[-0.13, -0.05], [-0.01, -0.05], [-0.01, 0.05], [-0.13, 0.05]];
        for (const [m, n] of [[a, b], [b, c], [c, d], [d, a]]) q.add(at(k, y + 0.7, m[0], m[1]), at(k, y - 0.6, m[0], m[1]), at(k, y - 0.6, n[0], n[1]), at(k, y + 0.7, n[0], n[1]), POST);
      }
    }
  }
  return q.build();
}

/** Broken line along the axis, 2 m every 6 m; none on setts or among houses */
function paintGeometry(r: MountainRoad, { from, to }: Span, origin: THREE.Vector3): THREE.BufferGeometry | null {
  const q = new Quads(origin);
  for (let i = from; i < to; i++) {
    if (i % 2 || r.flags[i] & (F_SETTS | F_VILLAGE)) continue;
    const at = (t: number, d: number): number[] => {
      const mix = (a: ArrayLike<number>, k: number, m: number) => a[k] + (a[k + m] - a[k]) * t;
      const [dx, dz] = [mix(r.dir, i * 2, 2), mix(r.dir, i * 2 + 1, 2)];
      return [mix(r.xz, i * 2, 2) - dz * d, mix(r.y, i, 1) + mix(r.bank, i, 1) * d + 0.012, mix(r.xz, i * 2 + 1, 2) + dx * d];
    };
    q.add(at(0, -0.06), at(0, 0.06), at(0.67, 0.06), at(0.67, -0.06), WHITE);
  }
  return q.build();
}

/** Concrete blocks across the road with red and white boards */
function closureGeometry(region: MountainRegion, i: number, origin: THREE.Vector3): THREE.BufferGeometry {
  const { road } = region.index;
  const q = new Quads(origin);
  const [x, z, dx, dz] = [road.xz[i * 2], road.xz[i * 2 + 1], road.dir[i * 2], road.dir[i * 2 + 1]];
  const slab = (d0: number, d1: number, y0: number, y1: number, half: number, base: number, color: number[]) => {
    const p = (d: number, u: number, y: number) => [x - dz * d + dx * u, base + y, z + dx * d + dz * u];
    for (const u of [half, -half]) q.add(p(d0, u, y0), p(d1, u, y0), p(d1, u, y1), p(d0, u, y1), color);
    q.add(p(d0, -half, y1), p(d1, -half, y1), p(d1, half, y1), p(d0, half, y1), color);
    for (const d of [d0, d1]) q.add(p(d, -half, y0), p(d, half, y0), p(d, half, y1), p(d, -half, y1), color);
  };
  for (let d = -CLOSED_HALF; d < CLOSED_HALF; d += 2) {
    const h = region.index.heightAt(x - dz * (d + 1), z + dx * (d + 1));
    const base = Number.isNaN(h) ? road.y[i] : h;
    slab(d + 0.04, d + 1.96, -0.5, 0.85, 0.28, base, CONCRETE);
    for (let k = 0; k < 4; k++) slab(d + 0.04 + k * 0.48, d + 0.52 + k * 0.48, 1.0, 1.35, 0.04, base, k % 2 ? WHITE : RED);
    slab(d + 0.95, d + 1.05, 0.8, 1.35, 0.03, base, POST);
  }
  return q.build()!;
}

function makePiece(region: MountainRegion, span: Span, rails: ReturnType<typeof roadRails>): Piece {
  if (!roadMaterial) {
    roadMaterial = getCityMaterials().road;
    railMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    paintMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4, depthWrite: false });
  }
  const { geometry, origin } = roadGeometry(region.index.road, span);
  const group = new THREE.Group();
  group.position.set(origin.x, origin.y + Y0, origin.z);
  const owned: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry | null, material: THREE.Material, order: number, casts: boolean): THREE.Mesh | null => {
    if (!g) return null;
    const mesh = new THREE.Mesh(g, material);
    mesh.renderOrder = order;
    mesh.receiveShadow = true;
    mesh.castShadow = casts;
    owned.push(g);
    group.add(mesh);
    return mesh;
  };
  add(geometry, roadMaterial, -18, false)!.scale.setScalar(MESH_STEP);
  add(paintGeometry(region.index.road, span, origin), paintMaterial!, -17, false);
  const steel = [railGeometry(region, span, origin, rails), ...region.ends.filter((i) => i >= span.from && i < span.to).map((i) => closureGeometry(region, i, origin))].filter((g): g is THREE.BufferGeometry => g !== null);
  if (steel.length) {
    add(steel.length > 1 ? mergeGeometries(steel) : steel[0], railMaterial!, 0, true);
    if (steel.length > 1) steel.forEach((g) => g.dispose());
  }
  group.updateMatrixWorld(true);
  group.traverse((o) => { o.matrixAutoUpdate = false; });
  return { group, dispose: () => owned.forEach((g) => g.dispose()) };
}

export const Mountains: React.FC<{ cameraMode: CameraMode }> = ({ cameraMode }) => {
  const root = useRef<THREE.Group>(null);
  const state = useRef<{ spans: Span[]; rails: ReturnType<typeof roadRails>; live: Map<number, Piece>; far: FarTerrainMesh | null; farAsked: boolean; region: MountainRegion | null }>(
    { spans: [], rails: [], live: new Map(), far: null, farAsked: false, region: null });

  const clear = () => {
    const s = state.current;
    s.live.forEach((p) => { root.current?.remove(p.group); p.dispose(); });
    s.live.clear();
    if (s.far) { root.current?.remove(s.far.mesh); s.far.dispose(); s.far = null; }
    s.farAsked = false;
    s.region = null;
    s.spans = [];
    s.rails = [];
  };
  useEffect(() => clear, []);

  useFrame(({ camera }) => {
    const s = state.current;
    const { x, z } = camera.position;
    const region = getMountains();
    const here = region && cameraMode === 'walkthrough' && isInArea(region.area, x, z) ? region : null;
    if (s.region !== here) { clear(); s.region = here; }
    if (!region || !here) return;
    if (!s.farAsked) {
      s.farAsked = true;
      fetch(areaUrl(region.area.dir, `far.bin?${region.version}`)).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); }).then((b) => {
        if (!root.current || s.region !== region || s.far) return;
        s.far = createFarTerrain(decodeFar(b));
        s.far.mesh.position.y = Y0;
        s.far.mesh.updateMatrix();
        root.current.add(s.far.mesh);
      }).catch(() => window.setTimeout(() => { if (s.region === region) s.farAsked = false; }, 5000));
    }
    if (s.far) {
      s.far.mesh.visible = mountainView.open > 0.01;
      s.far.setHaze(mountainView.haze);
    }
    if (!s.spans.length) { s.spans = spansOf(region.index.road); s.rails = roadRails(region.index.road); }
    let next = -1;
    let best = NEAR;
    s.spans.forEach((p, i) => {
      const d = Math.hypot(p.x - x, p.z - z) - p.r;
      const piece = s.live.get(i);
      if (piece && d > DROP) { root.current!.remove(piece.group); piece.dispose(); s.live.delete(i); }
      else if (!piece && d < best) { best = d; next = i; }
    });
    if (next >= 0) {
      const piece = makePiece(region, s.spans[next], s.rails);
      s.live.set(next, piece);
      root.current!.add(piece.group);
    }
  });

  return <group ref={root} name="mountains" />;
};
