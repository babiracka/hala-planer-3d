import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type { CameraMode } from '../types';
import { MergedGeometryBuilder } from '../utils/meshMerge';
import { ENV } from '../utils/envState';
import { requestShadowMapUpdate } from '../utils/renderControl';
import { POZNAN_ACCESS, POZNAN_ACCESS_X, POZNAN_BOUNDS, type PoznanTree } from '../utils/poznanTrack';
import { POZNAN_ROAD_SIGN } from '../utils/poznanTravel';
import {
  isAway,
  projectS67,
  S67,
  S67_BARRIERS,
  S67_CLOSURE,
  S67_EXIT_X,
  S67_JUNCTION_I,
  S67_LANES,
  S67_LINKS,
  S67_STEP,
  s67Direction,
  s67LinkDistance,
  s67Offset,
  s67SampleAtX,
  s67Section,
} from '../utils/s67';
import { resample } from '../utils/segmentBarriers';
import { SITE_BOUNDS } from '../utils/smardzowSite';
import { additive, makeGradientTexture } from './NightLights';
import {
  addSign, buildTreeGeometry, buildTrees, GroundBuilder, makeAwayMaterials, mergeSigns, OX, Y0, Y_GRASS, Y_PAINT, Y_ROAD,
  type AwayMaterials, type P2, type Sign,
} from './roadKit';
import { Circuit } from './TorPoznan';
import { registerWeatherMaterials } from './WeatherEffects';

/**
 * The S67 between the estate and Tor Poznań as it is drawn, generated from s67.ts, and the switch that shows the
 * world outside the estate at all. Nothing of it exists until somebody comes near the end of ul. Mikołaja Reja,
 * and nothing is drawn from inside the estate. The road is cut into 320 m pieces shown up to the edge of the fog.
 */

const CHUNK = 40;
const LAST = S67.length - 1;
const WHITE = '#eef0ee';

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
  x: number;
  z: number;
  road: THREE.BufferGeometry;
  paint: THREE.BufferGeometry;
  solid: THREE.BufferGeometry;
  signs: THREE.BufferGeometry | null;
  trees: THREE.InstancedMesh[];
}

function buildTreeList(from: number, to: number): PoznanTree[] {
  let seed = 6700 + from;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const out: PoznanTree[] = [];
  for (let n = 0; n < 60; n++) {
    const i = from + Math.floor(rand() * (to - from));
    const side = rand() < 0.5 ? 1 : -1;
    const [x, z] = s67Offset(i, side * (20 + rand() * 55));
    const tree = { x, z, scale: 1.3 + rand() * 1.4, tone: rand() };
    if (z < SITE_BOUNDS.Z_MAX + 12 || Math.abs(projectS67(x, z).d) < 18 || s67LinkDistance(x, z) < 6) continue;
    if (out.some((t) => Math.hypot(t.x - x, t.z - z) < 5)) continue;
    out.push(tree);
  }
  return out;
}

function buildChunk(from: number, to: number, treeGeom: THREE.BufferGeometry, mats: AwayMaterials): Chunk {
  const road = new GroundBuilder(12);
  const paint = new GroundBuilder(1);
  const solid = new MergedGeometryBuilder();
  const signs: Sign[] = [];

  const strip = (b: GroundBuilder, i: number, d0: number, d1: number, e0: number, e1: number, y: number, color: string, along?: P2) =>
    b.quad(s67Offset(i, d0), s67Offset(i, d1), s67Offset(i + 1, e1), s67Offset(i + 1, e0), y, color, along);
  const line = (i: number, d: number, e: number) => {
    const p = s67Offset(i, d);
    if (s67LinkDistance(p[0], p[1]) > 0.2) strip(paint, i, d - 0.08, d + 0.08, e - 0.08, e + 0.08, Y_PAINT, WHITE);
  };
  for (let i = from; i < to; i++) {
    const a = s67Section(i);
    const b = s67Section(i + 1);
    const along: P2 = [i * S67_STEP, (i + 1) * S67_STEP];
    if (b.inner < 0.05) {
      strip(road, i, -a.outer, a.outer, -b.outer, b.outer, Y_ROAD, '#dadada', along);
    } else {
      for (const s of [1, -1]) strip(road, i, s * a.inner, s * a.outer, s * b.inner, s * b.outer, Y_ROAD, '#dadada', along);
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
    const len = Math.hypot(dx, dz);
    const rot = Math.atan2(dx, dz);
    const x = (b.x0 + b.x1) / 2 - OX;
    const z = (b.z0 + b.z1) / 2;
    if (b.kind === 'rail') {
      solid.addBox(0.1, 0.34, len, x, 0.58, z, '#aeb4ba', 0, rot, 0);
      solid.addBox(0.12, 0.75, 0.12, b.x0 - OX, 0.3, b.z0, '#6f767d', 0, rot, 0);
      if (n % 4 === 0) solid.addBox(0.13, 0.1, 0.13, b.x0 - OX, 0.8, b.z0, '#d8482f', 0, rot, 0);
    } else if (b.kind === 'wall') {
      solid.addBox(0.56, 0.4, len + 0.05, x, 0.1, z, '#a9adaf', 0, rot, 0);
      solid.addBox(0.26, 0.7, len + 0.05, x, 0.55, z, '#b9bdc0', 0, rot, 0);
    } else {
      solid.addBox(1.05, 0.95, len, x, 0.4, z, '#1b1d21', 0, rot, 0);
      for (let k = 0; k < 6; k++) {
        const t = (k + 0.5) / 6;
        solid.addBox(1.12, 0.34, len / 6, b.x0 + dx * t - OX, 0.6, b.z0 + dz * t, k % 2 ? '#e3e5e4' : '#c5211f', 0, rot, 0);
      }
    }
  });
  for (const [x, z] of LAMPS) {
    const p = projectS67(x, z);
    if (p.i >= from && p.i < to) solid.addCylinder(0.07, 0.12, LAMP_H, 6, x - OX, LAMP_H / 2 - 0.2, z, '#6b7279');
  }

  for (const s of SIGNS) {
    if (s.i < from || s.i >= to) continue;
    const [tx, tz] = s67Direction(s.i);
    const rot = Math.atan2(-tx * s.to, -tz * s.to);
    const [x, z] = s67Offset(s.i, s.d);
    addSign(signs, s.w, s.h, x - OX + Math.sin(rot) * 0.16, s.y, z + Math.cos(rot) * 0.16, rot, ...s.uv);
    solid.addBox(s.w, s.h, 0.08, x - OX, s.y, z, '#7d858c', 0, rot, 0);
    const posts = s.beam ?? [s.d - s.w * 0.36, s.d + s.w * 0.36];
    const top = s.beam ? s.y + s.h / 2 : s.y;
    for (const d of posts) {
      const [px, pz] = s67Offset(s.i, d);
      solid.addBox(s.beam ? 0.3 : 0.1, top + 0.2, s.beam ? 0.3 : 0.1, px - OX, top / 2 - 0.1, pz, '#6b7279', 0, rot, 0);
    }
    if (s.beam) {
      const [mx, mz] = s67Offset(s.i, (s.beam[0] + s.beam[1]) / 2);
      solid.addBox(Math.abs(s.beam[1] - s.beam[0]), 0.3, 0.3, mx - OX, top, mz, '#6b7279', 0, rot, 0);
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
        road.quad(off(n, -half), off(n, half), off(n + 1, half), off(n + 1, -half), Y_ROAD - 0.012 * (k + 1), '#d2d2d2', [way, way + len]);
        way += len;
        const marks = k === 0 && n % 2 ? [half - 0.25, 0.25 - half, 0] : [half - 0.25, 0.25 - half];
        for (const d of marks) {
          const p = off(n, d);
          const m = projectS67(p[0], p[1]);
          if (Math.abs(m.d) < 12.2 && k !== 2) continue;
          if (s67LinkDistance(p[0], p[1], S67_LINKS[k].name) < 0.2) continue;
          paint.quad(off(n, d - 0.07), off(n, d + 0.07), off(n + 1, d + 0.07), off(n + 1, d - 0.07), Y_PAINT, WHITE);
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
  const mid = S67[Math.floor((from + to) / 2)];
  return {
    x: mid[0], z: mid[1], road: road.build(), paint: paint.build(), solid: solid.build(),
    signs: signs.length ? mergeSigns(signs) : null,
    trees: buildTrees(buildTreeList(from, to), treeGeom, mats.trees),
  };
}

/** How far the meadow reaches past the road and the circuit: beyond the thinnest fog */
const PAD = 620;

function buildMeadow(): THREE.BufferGeometry {
  const B = POZNAN_BOUNDS;
  const x0 = Math.min(B.X_MIN, S67[LAST][0]) - PAD;
  const z1 = Math.max(...S67.map((p) => p[1])) + PAD;
  const b = new GroundBuilder(6);
  // The estate has its own meadow up to x = -300 and z = 330
  b.rect(x0, S67[0][0] + PAD, 329, z1, Y_GRASS);
  b.rect(x0, -299, B.Z_MIN - PAD, 329, Y_GRASS);
  return b.build();
}

const World: React.FC = () => {
  const root = useRef<(THREE.Group | null)[]>([]);
  const circuit = useRef<THREE.Group>(null);
  const lampsOn = useRef<THREE.Group>(null);
  const [withCircuit, setWithCircuit] = useState(false);

  const a = useMemo(() => {
    const mats = makeAwayMaterials();
    const signMat = new THREE.MeshStandardMaterial({ map: makeRoadSignTexture(), roughness: 0.55 });
    const treeGeom = buildTreeGeometry();
    const chunks: Chunk[] = [];
    for (let i = 0; i < LAST; i += CHUNK) chunks.push(buildChunk(i, Math.min(LAST, i + CHUNK), treeGeom, mats));

    // Gantry over the end of ul. Mikołaja Reja
    const s = POZNAN_ROAD_SIGN;
    const mid = (s.x0 + s.x1) / 2 - OX;
    const frame = new MergedGeometryBuilder();
    for (const x of [s.x0, s.x1]) frame.addBox(0.24, 6, 0.24, x - OX, 3, s.z, '#59616a');
    frame.addBox(s.x1 - s.x0, 0.18, 0.18, mid, 5.9, s.z, '#59616a');
    const boards: Sign[] = [];
    addSign(boards, 8, 1.5, mid, 5.05, s.z - 0.08, Math.PI, ...UV.poznan);
    addSign(boards, 8, 1.5, mid, 5.05, s.z + 0.08, 0, ...UV.smardzow);

    const poolTex = makeGradientTexture('pool');
    const poolMat = additive(poolTex, '#ffd9a8');
    const headMat = new THREE.MeshBasicMaterial({ color: '#ffe9c8', toneMapped: false });
    const plane = new THREE.PlaneGeometry(1, 1);
    const head = new THREE.BoxGeometry(0.8, 0.14, 0.8);
    const pools = new THREE.InstancedMesh(plane, poolMat, LAMPS.length);
    const heads = new THREE.InstancedMesh(head, headMat, LAMPS.length);
    const m = new THREE.Matrix4();
    const flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    LAMPS.forEach(([x, z], i) => {
      pools.setMatrixAt(i, m.compose(new THREE.Vector3(x - OX, 0.03, z), flat, new THREE.Vector3(54, 54, 1)));
      heads.setMatrixAt(i, m.makeTranslation(x - OX, LAMP_H - 0.2, z));
    });
    pools.computeBoundingSphere();
    heads.computeBoundingSphere();
    return {
      mats, signMat, treeGeom, chunks, meadow: buildMeadow(), frame: frame.build(), boards: mergeSigns(boards),
      poolTex, poolMat, headMat, plane, head, pools, heads,
    };
  }, []);

  useEffect(() => {
    const m = a.mats;
    const unregister = registerWeatherMaterials({ ground: [m.road, m.paint, m.base], grass: [m.grass, m.trees], roof: [m.solid] });
    requestShadowMapUpdate(2);
    return () => {
      unregister();
      for (const c of a.chunks) [c.road, c.paint, c.solid, c.signs, ...c.trees].forEach((g) => g?.dispose());
      a.signMat.map?.dispose();
      Object.values(m).forEach((mat) => mat.dispose());
      [a.signMat, a.treeGeom, a.meadow, a.frame, a.boards, a.poolTex, a.poolMat, a.headMat, a.plane, a.head, a.pools, a.heads]
        .forEach((d) => d.dispose());
    };
  }, [a]);

  useFrame(({ camera }) => {
    const { x, z } = camera.position;
    const reach = ENV.palette.fogFar + (CHUNK * S67_STEP) / 2 + 20;
    a.chunks.forEach((c, i) => {
      const g = root.current[i];
      if (g) g.visible = Math.hypot(c.x - x, c.z - z) < reach;
    });
    const B = POZNAN_BOUNDS;
    const toCircuit = Math.hypot(Math.max(B.X_MIN - x, 0, x - B.X_MAX), Math.max(B.Z_MIN - z, 0, z - B.Z_MAX));
    if (circuit.current) circuit.current.visible = toCircuit < ENV.palette.fogFar;
    // Built early, on the first metres of the S67, long before it can be seen
    if (!withCircuit && isAway(x, z)) setWithCircuit(true);
    const k = ENV.palette.lamps;
    if (lampsOn.current) lampsOn.current.visible = k > 0.02;
    a.poolMat.opacity = k * 0.42;
    a.headMat.color.setRGB(1.6 * k, 1.4 * k, 1.1 * k);
  });

  return (
    <>
      <group position={[OX, Y0, 0]}>
        <mesh geometry={a.meadow} material={a.mats.grass} receiveShadow />
        <mesh geometry={a.frame} material={a.mats.solid} castShadow />
        <mesh geometry={a.boards} material={a.signMat} />
        {a.chunks.map((c, i) => (
          <group key={i} ref={(g) => { root.current[i] = g; }}>
            <mesh geometry={c.road} material={a.mats.road} receiveShadow />
            <mesh geometry={c.paint} material={a.mats.paint} receiveShadow />
            <mesh geometry={c.solid} material={a.mats.solid} castShadow receiveShadow />
            {c.signs && <mesh geometry={c.signs} material={a.signMat} />}
            {c.trees.map((t, n) => (
              <primitive key={n} object={t} />
            ))}
          </group>
        ))}
        <group ref={lampsOn}>
          <primitive object={a.pools} />
          <primitive object={a.heads} />
        </group>
      </group>
      <group ref={circuit}>{withCircuit && <Circuit mats={a.mats} />}</group>
    </>
  );
};

/** Outside the hall and close enough to the end of Reja to see the road, or already on it */
function inSight(x: number, z: number): boolean {
  if (isAway(x, z)) return true;
  return (x > 25 || z > 240) && Math.hypot(x - S67[0][0], z - S67[0][1]) < 330;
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
