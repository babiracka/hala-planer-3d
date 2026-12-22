import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type { CameraMode } from '../types';
import { MergedGeometryBuilder } from '../utils/meshMerge';
import { ENV } from '../utils/envState';
import { requestShadowMapUpdate } from '../utils/renderControl';
import { isOnSite, POZNAN_FLAT } from '../city/bounds';
import { POZNAN_ACCESS, POZNAN_ACCESS_X, POZNAN_BOUNDS } from '../utils/poznanTrack';
import { POZNAN_ROAD_SIGN } from '../utils/poznanTravel';
import {
  projectS67,
  S67,
  S67_BARRIERS,
  S67_CLOSURE,
  S67_EXIT_X,
  S67_GROUND,
  S67_JUNCTION_I,
  S67_LANES,
  S67_LINKS,
  S67_STEP,
  S67_VERGE,
  S67_Y,
  s67Direction,
  s67LinkDistance,
  s67Offset,
  s67SampleAtX,
  s67Section,
} from '../utils/s67';
import { S67_PILLARS } from '../utils/s67Route';
import { resample } from '../utils/segmentBarriers';
import { additive, makeGradientTexture } from './NightLights';
import {
  addSign, GroundBuilder, makeAwayMaterials, mergeSigns, OX, Y0, Y_GRASS, Y_PAINT, Y_ROAD,
  type AwayMaterials, type P2, type Sign,
} from './roadKit';
import { Circuit } from './TorPoznan';
import { registerWeatherMaterials } from './WeatherEffects';

/**
 * The S67 between the estate and Tor Poznań as it is drawn, generated from s67.ts. Nothing of it exists until
 * somebody comes near it, and nothing is drawn from inside the estate. The road is cut into 320 m pieces, built
 * one per frame as they come out of the fog and thrown away behind. The land around it is the city's (CityTiles),
 * except for the level meadow with the circuit and the junction.
 */

const CHUNK = 40;
const LAST = S67.length - 1;
const WHITE = '#eef0ee';
/** Above the streets of the city it runs into at the start (m) */
const LIFT = 0.06;

/** Signs that stand by or over the road: which rectangle of the canvas, how big, where, facing whom */
interface RoadSignSpec {
  uv: readonly [number, number, number, number];
  w: number;
  h: number;
  y: number;
  i: number;
  d: number;
  /** Seen by cars going north (1) or south (-1) */
  to: 1 | -1;
  /** Hangs from a beam between these offsets instead of standing on two posts */
  beam?: readonly [number, number];
}

const ROW = 192 / 1024;
const UV = {
  poznan: [0, 0, 1, ROW],
  wroclaw: [0, ROW, 1, 2 * ROW],
  smardzow: [0, 2 * ROW, 1, 3 * ROW],
  exitSoon: [0, 3 * ROW, 0.5, 4 * ROW],
  exit: [0.5, 3 * ROW, 1, 4 * ROW],
  marker: [0, 4 * ROW, ROW, 5 * ROW],
  expressway: [ROW, 4 * ROW, 2 * ROW, 5 * ROW],
  closed: [0.5, 4 * ROW, 1, 5 * ROW],
} as const;

function makeRoadSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const c = canvas.getContext('2d')!;
  c.textBaseline = 'middle';
  const board = (x: number, y: number, w: number, fill: string) => {
    c.fillStyle = fill;
    c.fillRect(x, y, w, 192);
    c.strokeStyle = '#ffffff';
    c.lineWidth = 6;
    c.strokeRect(x + 9, y + 9, w - 18, 174);
  };
  const text = (t: string, x: number, y: number, size: number, max: number, align: CanvasTextAlign = 'left') => {
    c.fillStyle = '#ffffff';
    c.textAlign = align;
    c.font = `800 ${size}px Arial, sans-serif`;
    c.fillText(t, x, y, max);
  };
  /** Road number: white on red */
  const number = (x: number, y: number, w: number, h: number, size: number) => {
    c.fillStyle = '#c8161d';
    c.fillRect(x, y, w, h);
    c.strokeStyle = '#ffffff';
    c.lineWidth = 5;
    c.strokeRect(x, y, w, h);
    text('S67', x + w / 2, y + h / 2 + 3, size, w - 12, 'center');
  };
  const arrow = (x: number, y: number, angle: number) => {
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.fillStyle = '#ffffff';
    c.fillRect(-10, -20, 20, 78);
    c.beginPath();
    c.moveTo(0, -66);
    c.lineTo(42, -10);
    c.lineTo(-42, -10);
    c.fill();
    c.restore();
  };
  const GREEN = '#00693c';
  board(0, 0, 1024, GREEN);
  number(40, 50, 170, 92, 66);
  text('POZNAŃ', 250, 66, 84, 600);
  text('Tor Poznań', 250, 142, 58, 600);
  arrow(940, 100, 0);
  board(0, 192, 1024, GREEN);
  number(40, 242, 170, 92, 66);
  text('WROCŁAW', 250, 292, 104, 610);
  arrow(940, 292, 0);
  board(0, 384, 1024, '#1c5aa6');
  text('SMARDZÓW', 60, 458, 84, 760);
  text('Mikołaja Reja  •  Hala', 60, 534, 52, 760);
  arrow(940, 484, 0);
  board(0, 576, 512, GREEN);
  text('Tor Poznań', 36, 638, 70, 440);
  text('500 m', 36, 716, 58, 300);
  board(512, 576, 512, GREEN);
  text('Tor Poznań', 546, 672, 66, 330);
  arrow(945, 672, Math.PI / 4);
  number(4, 772, 184, 184, 78);
  // Expressway sign: a white car on blue
  c.fillStyle = '#1c5aa6';
  c.fillRect(192, 768, 192, 192);
  c.fillStyle = '#ffffff';
  c.fillRect(226, 858, 124, 42);
  c.beginPath();
  c.moveTo(244, 860);
  c.lineTo(262, 820);
  c.lineTo(314, 820);
  c.lineTo(332, 860);
  c.fill();
  c.fillRect(234, 900, 24, 18);
  c.fillRect(318, 900, 24, 18);
  board(512, 768, 512, '#f2b705');
  c.fillStyle = '#17181b';
  c.textAlign = 'center';
  c.font = '800 58px Arial, sans-serif';
  c.fillText('S67 POZNAŃ', 768, 832, 460);
  c.fillText('w budowie', 768, 900, 460);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

const at = (metres: number) => Math.round(metres / S67_STEP);
const SIGNS: readonly RoadSignSpec[] = [
  { uv: UV.poznan, w: 9.6, h: 1.8, y: 6.3, i: at(235), d: 7, to: 1, beam: [0, 14] },
  { uv: UV.expressway, w: 1.6, h: 1.6, y: 2.6, i: at(170), d: 14.4, to: 1 },
  { uv: UV.exitSoon, w: 6.4, h: 2.4, y: 4.2, i: s67SampleAtX(S67_EXIT_X + 500), d: 18, to: 1 },
  { uv: UV.exit, w: 6.4, h: 2.4, y: 6.4, i: s67SampleAtX(S67_EXIT_X + 30), d: 9.5, to: 1, beam: [0, 14] },
  { uv: UV.wroclaw, w: 9.6, h: 1.8, y: 6.3, i: s67SampleAtX(POZNAN_ACCESS_X + 210), d: -7, to: -1, beam: [-14, 0] },
  { uv: UV.smardzow, w: 9.6, h: 1.8, y: 6.3, i: at(420), d: -7, to: -1, beam: [-14, 0] },
  // Number plates along the way
  ...Array.from({ length: Math.floor(S67_JUNCTION_I / 50) }, (_, n) => n * 50 + 45).flatMap((i): RoadSignSpec[] => [
    { uv: UV.marker, w: 1.2, h: 1.2, y: 2.2, i, d: 14.4, to: 1 },
    { uv: UV.marker, w: 1.2, h: 1.2, y: 2.2, i, d: -14.4, to: -1 },
  ]),
];

/** Lamps: in the median of the S67, beside the road where there is none, along the access road */
const LAMP_H = 10;
const LAMPS: ReadonlyArray<P2> = [
  ...Array.from({ length: Math.floor(S67_JUNCTION_I / 6) + 2 }, (_, n): P2 => {
    const i = n * 6 + 3;
    return s67Section(i).inner > 1 ? S67[i] : s67Offset(i, 7);
  }).filter(([x, z]) => s67LinkDistance(x, z) > 1),
  ...resample([[POZNAN_ACCESS_X - 7, POZNAN_ACCESS[POZNAN_ACCESS.length - 2][1] + 20], [POZNAN_ACCESS_X - 7, S67_LINKS[0].pts[S67_LINKS[0].pts.length - 1][1] - 20]], 62),
];

interface Chunk {
  group: THREE.Group;
  dispose: () => void;
}

/** What all pieces share */
interface Kit {
  mats: AwayMaterials;
  sign: THREE.Material;
  pool: THREE.Material;
  head: THREE.Material;
  poolGeometry: THREE.BufferGeometry;
  headGeometry: THREE.BufferGeometry;
}

/** Bars with sloping ends and upright walls: what follows the road up and down */
class BarBuilder {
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

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return g;
  }
}

const SLAB = 1.1;

function buildChunk(from: number, to: number, kit: Kit): Chunk {
  const road = new GroundBuilder(12);
  const paint = new GroundBuilder(1);
  const bars = new BarBuilder();
  const solid = new MergedGeometryBuilder();
  const signs: Sign[] = [];
  const mid = Math.floor((from + to) / 2);

  // The bridge itself, or where it runs low the sides of its embankment
  for (let i = from; i < to; i++) {
    const [p, q] = [S67[i], S67[i + 1]];
    const w = (n: number) => s67Section(n).outer + S67_VERGE;
    const [y0, y1] = [S67_Y[i] - 0.06, S67_Y[i + 1] - 0.06];
    const [g0, g1] = [S67_GROUND[i], S67_GROUND[i + 1]];
    if (y0 - g0 < 0.1 && y1 - g1 < 0.1) continue;
    const low = Math.min(y0 - g0, y1 - g1) < 3.4;
    bars.bar(p[0], p[1], low ? Math.min(g0 - 1.5, y0 - SLAB) : y0 - SLAB, y0, q[0], q[1], low ? Math.min(g1 - 1.5, y1 - SLAB) : y1 - SLAB, y1, w(i) + w(i + 1), '#9b9d9c', !low);
  }
  for (let n = 0; n < S67_PILLARS.length; n += 2) {
    const i = Math.round(S67_PILLARS[n] / S67_STEP);
    if (i < from || i >= to) continue;
    const [tx, tz] = s67Direction(i);
    const top = S67_Y[i] - SLAB;
    const foot = S67_PILLARS[n + 1] - 1.5;
    if (top - foot < 2) continue;
    const [x, z] = S67[i];
    solid.addBox(1.6, top - 0.8 - foot, 5, x - OX, (top - 0.8 + foot) / 2, z, '#a5a7a5', 0, Math.atan2(tx, tz) + Math.PI / 2, 0);
    solid.addBox(1.8, 0.9, 20, x - OX, top - 0.4, z, '#a5a7a5', 0, Math.atan2(tx, tz) + Math.PI / 2, 0);
  }

  const strip = (b: GroundBuilder, i: number, d0: number, d1: number, e0: number, e1: number, y: number, color: string, along?: P2) =>
    b.quad(s67Offset(i, d0), s67Offset(i, d1), s67Offset(i + 1, e1), s67Offset(i + 1, e0), [S67_Y[i] + y, S67_Y[i] + y, S67_Y[i + 1] + y, S67_Y[i + 1] + y], color, along);
  const line = (i: number, d: number, e: number) => {
    const p = s67Offset(i, d);
    if (s67LinkDistance(p[0], p[1]) > 0.2) strip(paint, i, d - 0.08, d + 0.08, e - 0.08, e + 0.08, LIFT + Y_PAINT, WHITE);
  };
  for (let i = from; i < to; i++) {
    const a = s67Section(i);
    const b = s67Section(i + 1);
    const along: P2 = [i * S67_STEP, (i + 1) * S67_STEP];
    if (b.inner < 0.05) {
      strip(road, i, -a.outer, a.outer, -b.outer, b.outer, LIFT + Y_ROAD, '#dadada', along);
    } else {
      for (const s of [1, -1]) strip(road, i, s * a.inner, s * a.outer, s * b.inner, s * b.outer, LIFT + Y_ROAD, '#dadada', along);
    }
    // Lines move over together with the splitting carriageways
    const edge = (c: typeof a) => 3.3 + (S67_LANES.outer - 3.3) * (c.inner / 2);
    for (const s of [1, -1]) {
      line(i, s * edge(a), s * edge(b));
      if (a.inner > 0.4) line(i, s * (a.inner + 0.4), s * (b.inner + 0.4));
      if (a.inner > 1.98 && i % 2) line(i, s * S67_LANES.middle, s * S67_LANES.middle);
    }
    if (a.inner < 0.4 && i % 2) line(i, 0, 0);
  }

  S67_BARRIERS.forEach((b, n) => {
    if (b.i < from || b.i >= to) return;
    const dx = b.x1 - b.x0;
    const dz = b.z1 - b.z0;
    // Rails are listed by the sample they end at, the median by the one it starts from
    const first = b.kind === 'rail' ? Math.max(0, b.i - 1) : b.i;
    const [y0, y1] = [S67_Y[first], S67_Y[b.i === S67_JUNCTION_I ? first : Math.min(LAST, first + 1)]];
    const bar = (lo: number, hi: number, w: number, color: string) => bars.bar(b.x0, b.z0, y0 + lo, y0 + hi, b.x1, b.z1, y1 + lo, y1 + hi, w, color);
    if (b.kind === 'rail') {
      bar(0.41, 0.75, 0.1, '#aeb4ba');
      solid.addBox(0.12, 0.85, 0.12, b.x0 - OX, y0 + 0.25, b.z0, '#6f767d', 0, Math.atan2(dx, dz), 0);
      if (n % 4 === 0) solid.addBox(0.13, 0.1, 0.13, b.x0 - OX, y0 + 0.8, b.z0, '#d8482f', 0, Math.atan2(dx, dz), 0);
    } else if (b.kind === 'wall') {
      bar(-0.1, 0.3, 0.56, '#a9adaf');
      bar(0.3, 0.9, 0.26, '#b9bdc0');
    } else {
      bar(-0.1, 0.88, 1.05, '#1b1d21');
      for (let k = 0; k < 6; k++) {
        const [t, u] = [k / 6, (k + 1) / 6];
        bars.bar(b.x0 + dx * t, b.z0 + dz * t, y0 + 0.43, y0 + 0.77, b.x0 + dx * u, b.z0 + dz * u, y0 + 0.43, y0 + 0.77, 1.12, k % 2 ? '#e3e5e4' : '#c5211f');
      }
    }
  });
  const lamps: THREE.Vector3[] = [];
  for (const [x, z] of LAMPS) {
    const p = projectS67(x, z);
    const i = p.i < 0 && from <= S67_JUNCTION_I && S67_JUNCTION_I < to ? S67_JUNCTION_I : p.i;
    if (i < from || i >= to) continue;
    solid.addCylinder(0.07, 0.12, LAMP_H, 6, x - OX, S67_Y[i] + LAMP_H / 2 - 0.2, z, '#6b7279');
    lamps.push(new THREE.Vector3(x - S67[mid][0], S67_Y[i], z - S67[mid][1]));
  }

  for (const s of SIGNS) {
    if (s.i < from || s.i >= to) continue;
    const Y = S67_Y[s.i];
    const [tx, tz] = s67Direction(s.i);
    const rot = Math.atan2(-tx * s.to, -tz * s.to);
    const [x, z] = s67Offset(s.i, s.d);
    addSign(signs, s.w, s.h, x - OX + Math.sin(rot) * 0.16, Y + s.y, z + Math.cos(rot) * 0.16, rot, ...s.uv);
    solid.addBox(s.w, s.h, 0.08, x - OX, Y + s.y, z, '#7d858c', 0, rot, 0);
    const posts = s.beam ?? [s.d - s.w * 0.36, s.d + s.w * 0.36];
    const top = s.beam ? s.y + s.h / 2 : s.y;
    for (const d of posts) {
      const [px, pz] = s67Offset(s.i, d);
      solid.addBox(s.beam ? 0.3 : 0.1, top + 0.2, s.beam ? 0.3 : 0.1, px - OX, Y + top / 2 - 0.1, pz, '#6b7279', 0, rot, 0);
    }
    if (s.beam) {
      const [mx, mz] = s67Offset(s.i, (s.beam[0] + s.beam[1]) / 2);
      solid.addBox(Math.abs(s.beam[1] - s.beam[0]), 0.3, 0.3, mx - OX, Y + top, mz, '#6b7279', 0, rot, 0);
    }
  }

  // The junction with everything that belongs to it sits in one piece
  if (from <= S67_JUNCTION_I && S67_JUNCTION_I < to) {
    S67_LINKS.forEach(({ pts, half }, k) => {
      const off = (n: number, d: number): P2 => {
        const p = pts[Math.max(0, n - 1)];
        const q = pts[Math.min(pts.length - 1, n + 1)];
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
        return [pts[n][0] - ((q[1] - p[1]) / l) * d, pts[n][1] + ((q[0] - p[0]) / l) * d];
      };
      let way = 0;
      for (let n = 0; n < pts.length - 1; n++) {
        const len = Math.hypot(pts[n + 1][0] - pts[n][0], pts[n + 1][1] - pts[n][1]);
        road.quad(off(n, -half), off(n, half), off(n + 1, half), off(n + 1, -half), LIFT + Y_ROAD - 0.012 * (k + 1), '#d2d2d2', [way, way + len]);
        way += len;
        const marks = k === 0 && n % 2 ? [half - 0.25, 0.25 - half, 0] : [half - 0.25, 0.25 - half];
        for (const d of marks) {
          const p = off(n, d);
          const m = projectS67(p[0], p[1]);
          if (Math.abs(m.d) < 12.2 && k !== 2) continue;
          if (s67LinkDistance(p[0], p[1], S67_LINKS[k].name) < 0.2) continue;
          paint.quad(off(n, d - 0.07), off(n, d + 0.07), off(n + 1, d + 0.07), off(n + 1, d - 0.07), LIFT + Y_PAINT, WHITE);
        }
      }
    });
    const c = S67_CLOSURE;
    addSign(signs, 6.4, 2.4, c.x + 0.8 - OX, 2.5, (c.z0 + c.z1) / 2, Math.PI / 2, ...UV.closed);
    // On the way out of the circuit
    const wz = S67_LINKS[0].pts[S67_LINKS[0].pts.length - 1][1] - 90;
    addSign(signs, 6.4, 1.2, POZNAN_ACCESS_X - 10 - OX, 2.9, wz - 0.1, Math.PI, ...UV.wroclaw);
    for (const x of [-12.5, -7.5]) solid.addBox(0.12, 3.2, 0.12, POZNAN_ACCESS_X + x - OX, 1.5, wz, '#6b7279');
  }

  // Everything is moved next to the origin of its own group: far from the hall floats are too coarse
  const [mx, mz] = S67[mid];
  const group = new THREE.Group();
  group.position.set(mx, Y0, mz);
  const owned: Array<{ dispose: () => void }> = [];
  const add = (g: THREE.BufferGeometry, material: THREE.Material, castShadow: boolean) => {
    g.translate(OX - mx, 0, -mz);
    const mesh = new THREE.Mesh(g, material);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    owned.push(g);
    group.add(mesh);
  };
  add(road.build(), kit.mats.road, false);
  add(paint.build(), kit.mats.paint, false);
  add(bars.build(), kit.mats.solid, true);
  add(solid.build(), kit.mats.solid, true);
  if (signs.length) add(mergeSigns(signs), kit.sign, false);
  if (lamps.length) {
    const lit = new THREE.Group();
    lit.name = 'lit';
    const pools = new THREE.InstancedMesh(kit.poolGeometry, kit.pool, lamps.length);
    const heads = new THREE.InstancedMesh(kit.headGeometry, kit.head, lamps.length);
    const m = new THREE.Matrix4();
    const flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    lamps.forEach((p, i) => {
      pools.setMatrixAt(i, m.compose(new THREE.Vector3(p.x, p.y + 0.12, p.z), flat, new THREE.Vector3(24, 54, 1)));
      heads.setMatrixAt(i, m.makeTranslation(p.x, p.y + LAMP_H - 0.2, p.z));
    });
    lit.add(pools, heads);
    owned.push(pools, heads);
    group.add(lit);
  }
  return { group, dispose: () => owned.forEach((o) => o.dispose()) };
}

const World: React.FC = () => {
  const root = useRef<THREE.Group>(null);
  const meadow = useRef<THREE.Mesh>(null);
  const circuit = useRef<THREE.Group>(null);
  const [withCircuit, setWithCircuit] = useState(false);

  const a = useMemo(() => {
    const mats = makeAwayMaterials();
    const signMat = new THREE.MeshStandardMaterial({ map: makeRoadSignTexture(), roughness: 0.55 });

    // Gantry over the end of ul. Mikołaja Reja
    const s = POZNAN_ROAD_SIGN;
    const mid = (s.x0 + s.x1) / 2;
    const frame = new MergedGeometryBuilder();
    for (const x of [s.x0, s.x1]) frame.addBox(0.24, 6, 0.24, x, 3, s.z, '#59616a');
    frame.addBox(s.x1 - s.x0, 0.18, 0.18, mid, 5.9, s.z, '#59616a');
    const boards: Sign[] = [];
    addSign(boards, 8, 1.5, mid, 5.05, s.z - 0.08, Math.PI, ...UV.poznan);
    addSign(boards, 8, 1.5, mid, 5.05, s.z + 0.08, 0, ...UV.smardzow);

    const grass = new GroundBuilder(6);
    grass.rect(POZNAN_FLAT[0], POZNAN_FLAT[2], POZNAN_FLAT[1], POZNAN_FLAT[3], Y_GRASS, '#ffd9b0'); // the tone of the fields around
    const poolTex = makeGradientTexture('pool');
    const kit: Kit = {
      mats, sign: signMat, pool: additive(poolTex, '#ffd9a8'), head: new THREE.MeshBasicMaterial({ color: '#ffe9c8', toneMapped: false }),
      poolGeometry: new THREE.PlaneGeometry(1, 1), headGeometry: new THREE.BoxGeometry(0.8, 0.14, 0.8),
    };
    return { kit, signMat, poolTex, frame: frame.build(), boards: mergeSigns(boards), meadow: grass.build(), chunks: new Map<number, Chunk>() };
  }, []);

  useEffect(() => {
    const m = a.kit.mats;
    const unregister = registerWeatherMaterials({ ground: [m.road, m.paint, m.base], grass: [m.grass, m.trees], roof: [m.solid] });
    requestShadowMapUpdate(2);
    return () => {
      unregister();
      a.chunks.forEach((c) => { c.group.removeFromParent(); c.dispose(); });
      a.chunks.clear();
      a.signMat.map?.dispose();
      Object.values(m).forEach((mat) => mat.dispose());
      [a.signMat, a.poolTex, a.frame, a.boards, a.meadow, a.kit.pool, a.kit.head, a.kit.poolGeometry, a.kit.headGeometry].forEach((d) => d.dispose());
    };
  }, [a]);

  useFrame(({ camera }) => {
    const { x, z } = camera.position;
    const half = (CHUNK * S67_STEP) / 2;
    const reach = ENV.palette.fogFar + half + 20;
    const k = ENV.palette.lamps;
    let nearest = Infinity;
    let next = -1;
    for (let i = 0; i < LAST; i += CHUNK) {
      const mid = S67[Math.floor((i + Math.min(LAST, i + CHUNK)) / 2)];
      const d = Math.hypot(mid[0] - x, mid[1] - z);
      const c = a.chunks.get(i);
      if (!c) {
        if (d < reach + 90 && d < nearest) { nearest = d; next = i; }
        continue;
      }
      c.group.visible = d < reach;
      const lit = c.group.children[c.group.children.length - 1];
      if (lit.name === 'lit') lit.visible = k > 0.02;
      if (d > reach + 400) { c.group.removeFromParent(); c.dispose(); a.chunks.delete(i); }
    }
    if (next >= 0 && root.current) {
      const c = buildChunk(next, Math.min(LAST, next + CHUNK), a.kit);
      a.chunks.set(next, c);
      root.current.add(c.group);
      requestShadowMapUpdate(1);
    }
    const B = POZNAN_BOUNDS;
    const toCircuit = Math.hypot(Math.max(B.X_MIN - x, 0, x - B.X_MAX), Math.max(B.Z_MIN - z, 0, z - B.Z_MAX));
    if (circuit.current) circuit.current.visible = toCircuit < ENV.palette.fogFar;
    if (meadow.current) meadow.current.visible = toCircuit < ENV.palette.fogFar + 900;
    // Built early, a good while before it can be seen
    if (!withCircuit && toCircuit < 1500) setWithCircuit(true);
    (a.kit.pool as THREE.MeshBasicMaterial).opacity = k * 0.42;
    (a.kit.head as THREE.MeshBasicMaterial).color.setRGB(1.6 * k, 1.4 * k, 1.1 * k);
  });

  return (
    <>
      <group ref={root} />
      <group position={[0, Y0, 0]}>
        <mesh geometry={a.frame} material={a.kit.mats.solid} castShadow />
        <mesh geometry={a.boards} material={a.signMat} />
      </group>
      <mesh ref={meadow} position={[OX, Y0, 0]} geometry={a.meadow} material={a.kit.mats.grass} receiveShadow visible={false} />
      <group ref={circuit}>{withCircuit && <Circuit mats={a.kit.mats} />}</group>
    </>
  );
};

/** Outside the hall's surroundings and close enough to the road or the circuit to see them */
function inSight(x: number, z: number): boolean {
  if (isOnSite(x, z)) return (x > 25 || z > 240) && Math.hypot(x - S67[0][0], z - S67[0][1]) < 330;
  const B = POZNAN_BOUNDS;
  if (Math.hypot(Math.max(B.X_MIN - x, 0, x - B.X_MAX), Math.max(B.Z_MIN - z, 0, z - B.Z_MAX)) < 1500) return true;
  for (let i = 0; i < LAST; i += CHUNK) if (Math.hypot(S67[i][0] - x, S67[i][1] - z) < 900) return true;
  return false;
}

export const AwayWorld: React.FC<{ cameraMode: CameraMode }> = React.memo(({ cameraMode }) => {
  const [built, setBuilt] = useState(false);
  const ref = useRef<THREE.Group>(null);
  useFrame(({ camera }) => {
    const here = cameraMode === 'walkthrough' && inSight(camera.position.x, camera.position.z);
    if (here && !built) setBuilt(true);
    if (ref.current) ref.current.visible = here;
  });
  return (
    <group ref={ref} visible={false}>
      {built && <World />}
    </group>
  );
});
