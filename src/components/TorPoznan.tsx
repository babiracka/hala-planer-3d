import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type { CameraMode } from '../types';
import { HALL_ELEVATION } from '../utils/geometry';
import { MergedGeometryBuilder } from '../utils/meshMerge';
import { ENV } from '../utils/envState';
import { requestShadowMapUpdate } from '../utils/renderControl';
import { createAsphaltRoadTextures, createGrassTextures } from '../utils/textures';
import { getPoznanTravel, POZNAN_ROAD_SIGN } from '../utils/poznanTravel';
import {
  isPoznanSide,
  POZNAN_BARRIERS,
  POZNAN_BOARD,
  POZNAN_BOUNDS,
  POZNAN_CORNER_SIGNS,
  POZNAN_GANTRY,
  POZNAN_GRAVEL,
  POZNAN_GRAVEL_FROM,
  POZNAN_GRID_SLOTS,
  POZNAN_HALF_WIDTH,
  POZNAN_KERB_WIDTH,
  POZNAN_KERBS,
  POZNAN_N,
  POZNAN_PADDOCK,
  POZNAN_PIT_BUILDING,
  POZNAN_PIT_LANE,
  POZNAN_PIT_WIDTH,
  POZNAN_STAND,
  POZNAN_START,
  POZNAN_STEP,
  POZNAN_TOWER,
  POZNAN_TREES,
  poznanOffset,
} from '../utils/poznanTrack';
import { additive, makeGradientTexture } from './NightLights';
import { registerWeatherMaterials } from './WeatherEffects';

/**
 * Tor Poznań: everything that is drawn of the circuit, generated from the centreline (poznanTrack.ts).
 *
 * Built on the first visit and hidden as a whole while the camera is elsewhere, so it costs nothing at the
 * hall. Ground = one mesh per material for the whole lap; barriers and trees in chunks for frustum culling.
 */

/** World position of the group; geometry is relative to it, which keeps coordinates small */
const OX = POZNAN_START.x;
const Y0 = -HALL_ELEVATION;
/** Ground layers (m, relative to the ground), at least 2 cm apart; polygonOffset separates them far away */
const Y_GRASS = -0.16;
const Y_GRAVEL = -0.1;
const Y_PADDOCK = -0.1;
const Y_PIT = -0.07;
const Y_ROAD = -0.04;
const Y_PAINT = -0.015;

type P2 = readonly [number, number];

/** Collects horizontal quads with vertex colours and world-space UVs */
class GroundBuilder {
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
      else this.uv.push((p[n][0] - OX) / this.tile, p[n][1] / this.tile);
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

function buildGround() {
  const road = new GroundBuilder(12);
  const paint = new GroundBuilder(1);
  const base = new GroundBuilder(1);

  const W = POZNAN_HALF_WIDTH;
  for (let i = 0; i < POZNAN_N; i++) {
    const s0 = i * POZNAN_STEP;
    road.quad(poznanOffset(i, -W), poznanOffset(i, W), poznanOffset(i + 1, W), poznanOffset(i + 1, -W), Y_ROAD, '#dadada', [s0, s0 + POZNAN_STEP]);
    for (const s of [1, -1]) paint.strip(i, s * (W - 0.3), s * (W - 0.12), s * (W - 0.3), s * (W - 0.12), Y_PAINT, '#eef0ee');

    // Kerbs: red and white teeth, rising a little towards the grass
    for (const [bit, s] of [[1, 1], [2, -1]] as const) {
      if (!(POZNAN_KERBS[i] & bit)) continue;
      const a = [poznanOffset(i, s * (W - 0.05)), poznanOffset(i, s * (W + POZNAN_KERB_WIDTH))];
      const b = [poznanOffset(i + 1, s * (W - 0.05)), poznanOffset(i + 1, s * (W + POZNAN_KERB_WIDTH))];
      const mix = (p: P2, q: P2, t: number): P2 => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      for (let k = 0; k < 4; k++) {
        paint.quad(
          mix(a[0], b[0], k / 4), mix(a[1], b[1], k / 4), mix(a[1], b[1], (k + 1) / 4), mix(a[0], b[0], (k + 1) / 4),
          [Y_PAINT, 0.05, 0.05, Y_PAINT], k % 2 ? '#e9ebe9' : '#c5211f'
        );
      }
    }

    // Gravel traps, raked in slightly different shades
    const j = (i + 1) % POZNAN_N;
    for (const [arr, s] of [[POZNAN_GRAVEL.right, 1], [POZNAN_GRAVEL.left, -1]] as const) {
      if (!arr[i] || !arr[j]) continue;
      const from = POZNAN_GRAVEL_FROM;
      for (let k = 0; k < 3; k++) {
        const at = (edge: number, t: number) => s * (from + (edge - from) * t);
        base.strip(i, at(arr[i], k / 3), at(arr[i], (k + 1) / 3), at(arr[j], k / 3), at(arr[j], (k + 1) / 3), Y_GRAVEL,
          ['#b9a479', '#c2ae84', '#b19c72'][(i + k) % 3]);
      }
    }
  }

  // Pit lane with its white edges, paddock slab
  const hw = POZNAN_PIT_WIDTH / 2;
  for (let i = 0; i < POZNAN_PIT_LANE.length - 1; i++) {
    const [ax, az] = POZNAN_PIT_LANE[i];
    const [bx, bz] = POZNAN_PIT_LANE[i + 1];
    road.quad([ax - hw, az], [ax + hw, az], [bx + hw, bz], [bx - hw, bz], Y_PIT, '#c9c9c9', [az, bz]);
  }
  const pad = POZNAN_PADDOCK;
  base.rect(pad.xMin, pad.xMax, pad.zMin, pad.zMax, Y_PADDOCK, '#9a9c99');
  const laneX = POZNAN_PIT_LANE[3][0];
  paint.rect(laneX + hw - 0.15, laneX + hw, -135 + POZNAN_START.z, 145 + POZNAN_START.z, Y_PAINT, '#e6e7e3');
  for (let z = -84; z <= 30; z += 6) paint.rect(laneX + hw + 0.3, laneX + hw + 5.5, POZNAN_START.z + z, POZNAN_START.z + z + 0.12, Y_PAINT, '#e6e7e3');

  // Chequered start line and the painted grid (the straight runs along -Z here)
  const { x: sx, z: sz } = POZNAN_START;
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 15; c++) {
      const x = sx - W + c * 0.8;
      paint.rect(x, x + 0.8, sz + r * 0.8 - 0.8, sz + r * 0.8, Y_PAINT + 0.004, (r + c) % 2 ? '#f2f3f1' : '#17181b');
    }
  }
  for (const { d, back } of POZNAN_GRID_SLOTS) {
    const x = sx + d;
    const z = sz + back;
    paint.rect(x - 1.25, x + 1.25, z - 0.12, z, Y_PAINT, '#eef0ee');
    for (const e of [-1.25, 1.13]) paint.rect(x + e, x + e + 0.12, z, z + 2, Y_PAINT, '#eef0ee');
  }
  return { road: road.build(), paint: paint.build(), base: base.build() };
}

/** Lap chunk length (samples): barriers of ~510 m of track per mesh */
const CHUNK = 85;

function buildBarriers(): THREE.BufferGeometry[] {
  const chunks = Array.from({ length: Math.ceil(POZNAN_N / CHUNK) }, () => new MergedGeometryBuilder());
  POZNAN_BARRIERS.forEach((b, n) => {
    const out = chunks[Math.floor(b.i / CHUNK)];
    const dx = b.x1 - b.x0;
    const dz = b.z1 - b.z0;
    const len = Math.hypot(dx, dz);
    const rot = Math.atan2(dx, dz);
    const x = (b.x0 + b.x1) / 2 - OX;
    const z = (b.z0 + b.z1) / 2;
    if (b.kind === 'rail') {
      out.addBox(0.1, 0.34, len, x, 0.58, z, n % 2 ? '#a9afb5' : '#b4bac0', 0, rot, 0);
      out.addBox(0.12, 0.75, 0.12, b.x0 - OX, 0.3, b.z0, '#6f767d', 0, rot, 0);
    } else if (b.kind === 'tire') {
      // Stacked tyres behind a painted conveyor belt
      out.addBox(1.05, 0.85, len + 0.1, x, 0.35, z, '#1b1d21', 0, rot, 0);
      out.addBox(1.12, 0.3, len + 0.1, x, 0.5, z, n % 2 ? '#e3e5e4' : '#c5211f', 0, rot, 0);
    } else {
      out.addBox(0.5, 1.1, len, x, 0.45, z, '#b9bdc0', 0, rot, 0);
      out.addBox(0.52, 0.2, len, x, 0.9, z, n % 2 ? '#e3e5e4' : '#c5211f', 0, rot, 0);
    }
  });
  return chunks.map((c) => c.build());
}

const STRAIGHT_LAMPS = 9;
/** Lamp masts: along the start straight, the paddock and next to every corner sign */
const LAMPS: ReadonlyArray<P2> = [
  ...Array.from({ length: STRAIGHT_LAMPS }, (_, i): P2 => [POZNAN_START.x - 27, POZNAN_START.z - 200 + i * 50]),
  ...Array.from({ length: 5 }, (_, i): P2 => [POZNAN_PADDOCK.xMax - 14, POZNAN_START.z - 100 + i * 50]),
  ...POZNAN_CORNER_SIGNS.map((s): P2 => [s.x, s.z]),
];
const LAMP_H = 9;

function buildBuildings(): THREE.BufferGeometry {
  const b = new MergedGeometryBuilder();
  const at = (r: { xMin: number; xMax: number; zMin: number; zMax: number }) => ({
    x: (r.xMin + r.xMax) / 2 - OX, z: (r.zMin + r.zMax) / 2, w: r.xMax - r.xMin, d: r.zMax - r.zMin,
  });

  // Garages: white block, blue band, roller doors towards the pit lane, terrace on the roof
  const pit = at(POZNAN_PIT_BUILDING);
  const pitFront = pit.x - pit.w / 2;
  b.addBox(pit.w, 4.6, pit.d, pit.x, 2.2, pit.z, '#dfe2e2');
  b.addBox(pit.w + 1.6, 0.35, pit.d + 0.6, pit.x - 0.5, 4.6, pit.z, '#24507f');
  b.addBox(0.08, 1, pit.d, pitFront - 1.2, 5.3, pit.z, '#8fa3b3');
  for (let z = -pit.d / 2 + 3; z < pit.d / 2; z += 6) {
    b.addBox(0.12, 3.1, 4.6, pitFront - 0.03, 1.5, pit.z + z, '#7d858c');
    b.addBox(0.14, 0.35, 4.6, pitFront - 0.04, 3.4, pit.z + z, '#c5211f');
  }

  // Race control tower with a glazed top floor
  const t = at(POZNAN_TOWER);
  b.addBox(t.w, 11, t.d, t.x, 5.4, t.z, '#d6d9da');
  b.addBox(t.w + 1.4, 2.8, t.d + 1.4, t.x, 12.3, t.z, '#2c4256');
  b.addBox(t.w + 2.4, 0.4, t.d + 2.4, t.x, 13.9, t.z, '#24507f');
  for (const y of [3.2, 6.4, 9.2]) b.addBox(0.1, 1.1, t.d - 2, t.x - t.w / 2, y, t.z, '#2c4256');

  // Grandstand: steps rising away from the track, seats in club-neutral blue and white, a roof on posts
  const s = at(POZNAN_STAND);
  const rows = 8;
  for (let r = 0; r < rows; r++) {
    const x = s.x + s.w / 2 - 1 - r * 1.6;
    const h = 1 + r * 0.62;
    b.addBox(1.6, h, s.d, x, h / 2 - 0.05, s.z, '#a4a9ac');
    for (let c = 0; c < 6; c++) {
      b.addBox(0.5, 0.42, s.d / 6 - 1.4, x - 0.2, h + 0.18, s.z - s.d / 2 + (c + 0.5) * (s.d / 6), (r + c) % 3 ? '#2f64a0' : '#e4e7e8');
    }
  }
  b.addBox(s.w + 1, 0.25, s.d + 1, s.x, 9.2, s.z, '#c9ced1', 0, 0, 0.05);
  for (let z = -s.d / 2 + 1; z <= s.d / 2; z += (s.d - 2) / 6) b.addBox(0.3, 9.2, 0.3, s.x - s.w / 2 + 0.5, 4.5, s.z + z, '#7d858c');

  // Start gantry, board frame, sign posts, lamp masts
  const g0 = at(POZNAN_GANTRY[0]);
  const g1 = at(POZNAN_GANTRY[1]);
  for (const g of [g0, g1]) b.addBox(g.w, 6.4, g.d, g.x, 3.1, g.z, '#3a4048');
  b.addBox(g1.x - g0.x, 1.5, 0.3, (g0.x + g1.x) / 2, 5.6, g0.z, '#20252b');
  const board = at(POZNAN_BOARD);
  b.addBox(0.3, 5.4, board.d + 0.3, board.x, 4, board.z, '#2a3037');
  for (const z of [-7, 0, 7]) b.addBox(0.4, 4, 0.4, board.x, 1.5, board.z + z, '#3a4048');
  for (const c of POZNAN_CORNER_SIGNS) b.addBox(0.1, 2.2, 0.1, c.x - OX, 1, c.z, '#5b6269');
  for (const [x, z] of LAMPS) b.addCylinder(0.07, 0.12, LAMP_H, 6, x - OX, LAMP_H / 2 - 0.2, z, '#6b7279');
  return b.build();
}

/** One canvas for every sign: the name board on top, corner numbers 1 to 14 below */
function makeSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#173a63';
  c.fillRect(0, 0, 1024, 256);
  c.fillStyle = '#c5211f';
  c.fillRect(0, 222, 1024, 34);
  c.fillStyle = '#ffffff';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = '900 150px Arial, sans-serif';
  c.fillText('TOR POZNAŃ', 512, 98, 980);
  c.font = '700 36px Arial, sans-serif';
  c.fillText('PRZEŹMIEROWO  •  4083 m', 512, 194);
  c.font = '900 92px Arial, sans-serif';
  for (let n = 0; n < 14; n++) {
    const x = (n % 7) * 146;
    const y = 256 + Math.floor(n / 7) * 128;
    c.fillStyle = '#f4f5f3';
    c.fillRect(x, y, 146, 128);
    c.strokeStyle = '#c5211f';
    c.lineWidth = 10;
    c.strokeRect(x + 7, y + 7, 132, 114);
    c.fillStyle = '#15181c';
    c.fillText(String(n + 1), x + 73, y + 68);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

interface Sign {
  plane: THREE.BufferGeometry;
  /** Rectangle of the sign canvas: left, top, right, bottom (0..1, y down) */
  uv: readonly [number, number, number, number];
}

/** Plane facing +Z before rotation, showing a rectangle of the sign canvas */
function addSign(out: Sign[], w: number, h: number, x: number, y: number, z: number, rotY: number, u0: number, v0: number, u1: number, v1: number): void {
  const plane = new MergedGeometryBuilder({ vertexColors: false, keepUv: true }).addPlane(w, h, x, y, z, undefined, 0, rotY, 0).build();
  out.push({ plane, uv: [u0, v0, u1, v1] });
}

function mergeSigns(signs: Sign[]): THREE.BufferGeometry {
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

function buildSigns(): THREE.BufferGeometry {
  const parts: Sign[] = [];
  const z = POZNAN_START.z;
  // Gantry (both ways) and the big board opposite the garages
  addSign(parts, 5.8, 1.4, 0, 5.6, z + 0.17, 0, 0, 0, 1, 0.5);
  addSign(parts, 5.8, 1.4, 0, 5.6, z - 0.17, Math.PI, 0, 0, 1, 0.5);
  addSign(parts, 19.6, 4.9, POZNAN_BOARD.xMax - OX + 0.02, 4.1, (POZNAN_BOARD.zMin + POZNAN_BOARD.zMax) / 2, Math.PI / 2, 0, 0, 1, 0.5);
  for (const s of POZNAN_CORNER_SIGNS) {
    const n = s.corner - 1;
    const u = (n % 7) * (146 / 1024);
    const v = 0.5 + Math.floor(n / 7) * 0.25;
    addSign(parts, 1.5, 1.3, s.x - OX + Math.sin(s.rotY) * 0.08, 2.4, s.z + Math.cos(s.rotY) * 0.08, s.rotY, u, v, u + 146 / 1024, v + 0.25);
  }
  return mergeSigns(parts);
}

function buildTreeGeometry(): THREE.BufferGeometry {
  const b = new MergedGeometryBuilder();
  b.addCylinder(0.14, 0.24, 2.6, 5, 0, 1.1, 0, '#6a5038');
  // Pine-like: this is the wood around Przeźmierowo, a tall trunk with the crown on top
  b.addCylinder(0, 1.7, 2.4, 7, 0, 3.1, 0, '#e8efe4');
  b.addCylinder(0, 1.3, 2.1, 7, 0, 4.4, 0, '#ffffff');
  b.addCylinder(0, 0.85, 1.7, 6, 0, 5.6, 0, '#f3f8ef');
  return b.build();
}

/** Trees grouped into map squares, one instanced mesh each, so squares out of view are skipped */
function buildTrees(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.InstancedMesh[] {
  const cells = new Map<string, (typeof POZNAN_TREES)[number][]>();
  for (const t of POZNAN_TREES) {
    const key = `${Math.floor((t.x - OX) / 300)}|${Math.floor(t.z / 300)}`;
    cells.set(key, [...(cells.get(key) ?? []), t]);
  }
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const col = new THREE.Color();
  return [...cells.values()].map((list) => {
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    list.forEach((t, i) => {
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

function pbr(tex: { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture }, layer: number, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map: tex.map, normalMap: tex.normalMap, roughnessMap: tex.roughnessMap, roughness: 0.96,
    polygonOffset: true, polygonOffsetFactor: layer, polygonOffsetUnits: layer * 4, ...extra,
  });
}

/** How far the meadow reaches past the region: just beyond the fog */
const MEADOW_PAD = 520;

const Circuit: React.FC = () => {
  const lampsOn = useRef<THREE.Group>(null);

  const a = useMemo(() => {
    const ground = buildGround();
    const flat = (layer: number) =>
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: layer, polygonOffsetUnits: layer * 4 });
    const mats = {
      grass: pbr(createGrassTextures(1, 1), 3, { roughness: 0.98 }),
      road: pbr(createAsphaltRoadTextures(1), -1, { vertexColors: true }),
      base: flat(0),
      paint: flat(-2),
      solid: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }),
      trees: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }),
      signs: new THREE.MeshStandardMaterial({ map: makeSignTexture(), roughness: 0.6 }),
    };
    // The meadow's UVs are in metres / 6, like the lawns of the estate
    const B = POZNAN_BOUNDS;
    const meadow = new GroundBuilder(6);
    meadow.rect(B.X_MIN - MEADOW_PAD, B.X_MAX + MEADOW_PAD, B.Z_MIN - MEADOW_PAD, B.Z_MAX + MEADOW_PAD, Y_GRASS);
    const treeGeom = buildTreeGeometry();
    const poolTex = makeGradientTexture('pool');
    return {
      ground, mats, meadow: meadow.build(), barriers: buildBarriers(), buildings: buildBuildings(), signs: buildSigns(),
      treeGeom, trees: buildTrees(treeGeom, mats.trees), poolTex, poolMat: additive(poolTex, '#ffd9a8'),
      headMat: new THREE.MeshBasicMaterial({ color: '#ffe9c8', toneMapped: false }),
      plane: new THREE.PlaneGeometry(1, 1), head: new THREE.BoxGeometry(0.7, 0.14, 0.7),
    };
  }, []);

  const lamps = useMemo(() => {
    const pools = new THREE.InstancedMesh(a.plane, a.poolMat, LAMPS.length);
    const heads = new THREE.InstancedMesh(a.head, a.headMat, LAMPS.length);
    const m = new THREE.Matrix4();
    const flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    LAMPS.forEach(([x, z], i) => {
      // Along the start straight the light has to reach across the track
      const size = i < STRAIGHT_LAMPS ? 72 : 46;
      pools.setMatrixAt(i, m.compose(new THREE.Vector3(x - OX, 0.03, z), flat, new THREE.Vector3(size, size, 1)));
      heads.setMatrixAt(i, m.makeTranslation(x - OX, LAMP_H - 0.2, z));
    });
    pools.computeBoundingSphere();
    heads.computeBoundingSphere();
    return { pools, heads };
  }, [a]);

  useEffect(() => {
    const m = a.mats;
    const unregister = registerWeatherMaterials({ ground: [m.road, m.paint, m.base], grass: [m.grass, m.trees], roof: [m.solid] });
    requestShadowMapUpdate(2);
    return () => {
      unregister();
      Object.values(a.ground).forEach((g) => g.dispose());
      [a.meadow, a.buildings, a.signs, a.treeGeom, a.plane, a.head, ...a.barriers].forEach((g) => g.dispose());
      m.signs.map?.dispose();
      Object.values(m).forEach((mat) => mat.dispose());
      [a.poolTex, a.poolMat, a.headMat, ...a.trees, lamps.pools, lamps.heads].forEach((d) => d.dispose());
    };
  }, [a, lamps]);

  useFrame(() => {
    const k = ENV.palette.lamps;
    if (!lampsOn.current) return;
    lampsOn.current.visible = k > 0.02;
    a.poolMat.opacity = k * 0.4;
    a.headMat.color.setRGB(1.6 * k, 1.4 * k, 1.1 * k);
  });

  return (
    <group position={[OX, Y0, 0]}>
      <mesh geometry={a.meadow} material={a.mats.grass} receiveShadow />
      <mesh geometry={a.ground.base} material={a.mats.base} receiveShadow />
      <mesh geometry={a.ground.road} material={a.mats.road} receiveShadow />
      <mesh geometry={a.ground.paint} material={a.mats.paint} receiveShadow />
      <mesh geometry={a.buildings} material={a.mats.solid} castShadow receiveShadow />
      <mesh geometry={a.signs} material={a.mats.signs} />
      {a.barriers.map((g, i) => (
        <mesh key={i} geometry={g} material={a.mats.solid} castShadow receiveShadow />
      ))}
      {a.trees.map((t, i) => (
        <primitive key={i} object={t} />
      ))}
      <group ref={lampsOn}>
        <primitive object={lamps.pools} />
        <primitive object={lamps.heads} />
      </group>
    </group>
  );
};

/** Gantry over ul. Mikołaja Reja where the way to Tor Poznań begins; drawn only from nearby */
const RoadSign: React.FC = () => {
  const ref = useRef<THREE.Group>(null);
  const { frame, board, mats } = useMemo(() => {
    const s = POZNAN_ROAD_SIGN;
    const mid = (s.x0 + s.x1) / 2;
    const b = new MergedGeometryBuilder();
    for (const x of [s.x0, s.x1]) b.addBox(0.24, 6, 0.24, x, 3, 0, '#59616a');
    b.addBox(s.x1 - s.x0, 0.18, 0.18, mid, 5.9, 0, '#59616a');
    const parts: Sign[] = [];
    addSign(parts, 5.6, 1.4, mid, 5.1, 0.06, 0, 0, 0, 1, 0.5);
    addSign(parts, 5.6, 1.4, mid, 5.1, -0.06, Math.PI, 0, 0, 1, 0.5);
    return {
      frame: b.build(),
      board: mergeSigns(parts),
      mats: {
        frame: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }),
        board: new THREE.MeshStandardMaterial({ map: makeSignTexture(), roughness: 0.6 }),
      },
    };
  }, []);
  useFrame(({ camera }) => {
    if (ref.current) {
      ref.current.visible = Math.abs(camera.position.z - POZNAN_ROAD_SIGN.z) < 170 && Math.abs(camera.position.x - 34) < 170;
    }
  });
  return (
    <group ref={ref} position={[0, Y0, POZNAN_ROAD_SIGN.z]} visible={false}>
      <mesh geometry={frame} material={mats.frame} castShadow />
      <mesh geometry={board} material={mats.board} />
    </group>
  );
};

export const TorPoznan: React.FC<{ cameraMode: CameraMode }> = React.memo(({ cameraMode }) => {
  const [built, setBuilt] = useState(false);
  const ref = useRef<THREE.Group>(null);
  useFrame(({ camera }) => {
    const here = cameraMode === 'walkthrough' && isPoznanSide(camera.position.x, camera.position.z);
    if (!built && (here || getPoznanTravel().trip === 'track')) setBuilt(true);
    if (ref.current) ref.current.visible = here;
  });
  return (
    <>
      <RoadSign />
      <group ref={ref} visible={false}>{built && <Circuit />}</group>
    </>
  );
});
