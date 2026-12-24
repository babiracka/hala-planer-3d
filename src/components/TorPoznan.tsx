import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { POZNAN_KART } from '../utils/kartLine';
import { KART_COURSES } from '../utils/kartTimer';
import { MergedGeometryBuilder } from '../utils/meshMerge';
import { ENV } from '../utils/envState';
import { requestShadowMapUpdate } from '../utils/renderControl';
import {
  POZNAN_ACCESS,
  POZNAN_ACCESS_HALF_WIDTH,
  POZNAN_BARRIERS,
  POZNAN_BOARD,
  POZNAN_CORNER_SIGNS,
  POZNAN_GANTRY,
  POZNAN_GRAVEL,
  POZNAN_GRAVEL_FROM,
  POZNAN_GRID_SLOTS,
  POZNAN_HALF_WIDTH,
  POZNAN_KART_BARRIERS,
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
  projectPoznan,
} from '../utils/poznanTrack';
import { resample } from '../utils/segmentBarriers';
import { additive, makeGradientTexture } from './NightLights';
import { addKartStart, addKartTrack, addKartTyres } from './kartKit';
import {
  addGuardrail, addJersey, addSign, BarBuilder, barrierEnds, buildTreeGeometry, buildTrees, GroundBuilder, mergeSigns, OX, OZ, Y0, Y_GRAVEL, Y_PADDOCK, Y_PAINT, Y_PIT, Y_ROAD,
  type AwayMaterials, type P2, type Sign,
} from './roadKit';

/**
 * Tor Poznań: everything that is drawn of the circuit, generated from the centreline (poznanTrack.ts).
 *
 * Built when the player comes near and thrown away behind them (PoznanWorld.tsx), so it costs nothing at the hall. Ground = one mesh per material for the whole lap; barriers and trees in chunks for frustum culling.
 */

const ACCESS = resample(POZNAN_ACCESS, 8);
const beside = { s: 0, d: 0, i: -1 };

/** Does the kart track leave or join here? */
function onKartTrack(i: number, d: number): boolean {
  const [x, z] = poznanOffset(i, d);
  return Math.abs(POZNAN_KART.line.project(x, z, beside).d) < POZNAN_KART.half + 1;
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
      if (!(POZNAN_KERBS[i] & bit) || onKartTrack(i, s * W)) continue;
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

  // Kart track: just under the circuit, without its lines where the two are one
  addKartTrack(road, paint, POZNAN_KART, Y_ROAD - 0.02, Y_PAINT, '#d2d2d2', (x, z) => Math.abs(projectPoznan(x, z, beside).d) > W);
  addKartStart(paint, KART_COURSES['poznan-kart'].lap, KART_COURSES['poznan-kart'].start, POZNAN_KART.half, Y_PAINT + 0.004);

  // Pit lane with its white edges, paddock slab
  const hw = POZNAN_PIT_WIDTH / 2;
  for (let i = 0; i < POZNAN_PIT_LANE.length - 1; i++) {
    const [ax, az] = POZNAN_PIT_LANE[i];
    const [bx, bz] = POZNAN_PIT_LANE[i + 1];
    road.quad([ax - hw, az], [ax + hw, az], [bx + hw, bz], [bx - hw, bz], Y_PIT, '#c9c9c9', [az, bz]);
  }
  // Road in, level across the straight between turns 13 and 14; no lines where it crosses
  for (let i = 0; i < ACCESS.length - 1; i++) {
    const side = (n: number, d: number): P2 => {
      const p = ACCESS[Math.max(0, n - 1)];
      const q = ACCESS[Math.min(ACCESS.length - 1, n + 1)];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      return [ACCESS[n][0] - ((q[1] - p[1]) / l) * d, ACCESS[n][1] + ((q[0] - p[0]) / l) * d];
    };
    const h = POZNAN_ACCESS_HALF_WIDTH;
    road.quad(side(i, -h), side(i, h), side(i + 1, h), side(i + 1, -h), Y_PIT - 0.015, '#cfcfcf', [i * 8, i * 8 + 8]);
    if (Math.abs(projectPoznan(ACCESS[i][0], ACCESS[i][1], beside).d) < W + 6) continue;
    for (const d of [h - 0.25, 0.25 - h]) paint.quad(side(i, d - 0.07), side(i, d + 0.07), side(i + 1, d + 0.07), side(i + 1, d - 0.07), Y_PAINT, '#eef0ee');
    if (i % 2) paint.quad(side(i, -0.07), side(i, 0.07), side(i + 1, 0.07), side(i + 1, -0.07), Y_PAINT, '#eef0ee');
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
  const bars = chunks.map(() => new BarBuilder());
  POZNAN_BARRIERS.forEach((b, n) => {
    const out = chunks[Math.floor(b.i / CHUNK)];
    const dx = b.x1 - b.x0;
    const dz = b.z1 - b.z0;
    const len = Math.hypot(dx, dz);
    const rot = Math.atan2(dx, dz);
    const x = (b.x0 + b.x1) / 2 - OX;
    const z = (b.z0 + b.z1) / 2 - OZ;
    if (b.kind === 'rail') {
      addGuardrail(bars[Math.floor(b.i / CHUNK)], b, 0, 0, barrierEnds(b), n % 3 === 0);
    } else if (b.kind === 'tire') {
      // Stacked tyres behind a painted conveyor belt
      out.addBox(1.05, 0.85, len + 0.1, x, 0.35, z, '#1b1d21', 0, rot, 0);
      out.addBox(1.12, 0.3, len + 0.1, x, 0.5, z, n % 2 ? '#e3e5e4' : '#c5211f', 0, rot, 0);
    } else {
      addJersey(bars[Math.floor(b.i / CHUNK)], b, 0, 0, barrierEnds(b), n % 2 ? '#e3e5e4' : '#c5211f');
    }
  });
  const kart = new MergedGeometryBuilder();
  addKartTyres(kart, POZNAN_KART_BARRIERS, OX, OZ, 0.85);
  return [...chunks, ...bars, kart].map((c) => c.build()).filter((g) => g.hasAttribute('position') && g.getAttribute('position').count > 0);
}

const STRAIGHT_LAMPS = 9;
/** Lamp masts: along the start straight, the paddock and next to every corner sign */
const LAMPS: ReadonlyArray<P2> = [
  ...Array.from({ length: STRAIGHT_LAMPS }, (_, i): P2 => [POZNAN_START.x - 27, POZNAN_START.z - 200 + i * 50]),
  ...Array.from({ length: 5 }, (_, i): P2 => [POZNAN_PADDOCK.xMax - 14, POZNAN_START.z - 100 + i * 50]),
  ...POZNAN_CORNER_SIGNS.map((s): P2 => [s.x, s.z]),
];
const LAMP_H = 9;
/** Welcome board beside the road in, facing cars that arrive */
const ENTRANCE = { x: POZNAN_START.x + 317, z: POZNAN_START.z + 474 };

function buildBuildings(): THREE.BufferGeometry {
  const b = new MergedGeometryBuilder();
  const at = (r: { xMin: number; xMax: number; zMin: number; zMax: number }) => ({
    x: (r.xMin + r.xMax) / 2 - OX, z: (r.zMin + r.zMax) / 2 - OZ, w: r.xMax - r.xMin, d: r.zMax - r.zMin,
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
  for (const x of [-3, 3]) b.addBox(0.2, 4.2, 0.2, ENTRANCE.x - OX + x, 2, ENTRANCE.z - OZ, '#3a4048');
  for (const c of POZNAN_CORNER_SIGNS) b.addBox(0.1, 2.2, 0.1, c.x - OX, 1, c.z - OZ, '#5b6269');
  for (const [x, z] of LAMPS) b.addCylinder(0.07, 0.12, LAMP_H, 6, x - OX, LAMP_H / 2 - 0.2, z - OZ, '#6b7279');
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

function buildSigns(): THREE.BufferGeometry {
  const parts: Sign[] = [];
  const z = POZNAN_START.z - OZ;
  // Gantry (both ways) and the big board opposite the garages
  addSign(parts, 5.8, 1.4, 0, 5.6, z + 0.17, 0, 0, 0, 1, 0.5);
  addSign(parts, 5.8, 1.4, 0, 5.6, z - 0.17, Math.PI, 0, 0, 1, 0.5);
  addSign(parts, 19.6, 4.9, POZNAN_BOARD.xMax - OX + 0.02, 4.1, (POZNAN_BOARD.zMin + POZNAN_BOARD.zMax) / 2 - OZ, Math.PI / 2, 0, 0, 1, 0.5);
  // Welcome board beside the road in
  addSign(parts, 7.2, 1.8, ENTRANCE.x - OX, 3.4, ENTRANCE.z - OZ + 0.12, 0, 0, 0, 1, 0.5);
  for (const s of POZNAN_CORNER_SIGNS) {
    const n = s.corner - 1;
    const u = (n % 7) * (146 / 1024);
    const v = 0.5 + Math.floor(n / 7) * 0.25;
    addSign(parts, 1.5, 1.3, s.x - OX + Math.sin(s.rotY) * 0.08, 2.4, s.z - OZ + Math.cos(s.rotY) * 0.08, s.rotY, u, v, u + 146 / 1024, v + 0.25);
  }
  return mergeSigns(parts);
}

export const Circuit: React.FC<{ mats: AwayMaterials }> = React.memo(({ mats }) => {
  const lampsOn = useRef<THREE.Group>(null);

  const a = useMemo(() => {
    const ground = buildGround();
    const signMat = new THREE.MeshStandardMaterial({ map: makeSignTexture(), roughness: 0.6 });
    const treeGeom = buildTreeGeometry();
    const poolTex = makeGradientTexture('pool');
    return {
      ground, signMat, barriers: buildBarriers(), buildings: buildBuildings(), signs: buildSigns(),
      treeGeom, trees: buildTrees(POZNAN_TREES, treeGeom, mats.trees), poolTex, poolMat: additive(poolTex, '#ffd9a8'),
      headMat: new THREE.MeshBasicMaterial({ color: '#ffe9c8', toneMapped: false }),
      plane: new THREE.PlaneGeometry(1, 1), head: new THREE.BoxGeometry(0.7, 0.14, 0.7),
    };
  }, [mats]);

  const lamps = useMemo(() => {
    const pools = new THREE.InstancedMesh(a.plane, a.poolMat, LAMPS.length);
    const heads = new THREE.InstancedMesh(a.head, a.headMat, LAMPS.length);
    const m = new THREE.Matrix4();
    const flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    LAMPS.forEach(([x, z], i) => {
      // Along the start straight the light has to reach across the track
      const size = i < STRAIGHT_LAMPS ? 72 : 46;
      pools.setMatrixAt(i, m.compose(new THREE.Vector3(x - OX, 0.03, z - OZ), flat, new THREE.Vector3(size, size, 1)));
      heads.setMatrixAt(i, m.makeTranslation(x - OX, LAMP_H - 0.2, z - OZ));
    });
    pools.computeBoundingSphere();
    heads.computeBoundingSphere();
    return { pools, heads };
  }, [a]);

  useEffect(() => {
    requestShadowMapUpdate(2);
    return () => {
      Object.values(a.ground).forEach((g) => g.dispose());
      [a.buildings, a.signs, a.treeGeom, a.plane, a.head, ...a.barriers].forEach((g) => g.dispose());
      a.signMat.map?.dispose();
      [a.signMat, a.poolTex, a.poolMat, a.headMat, ...a.trees, lamps.pools, lamps.heads].forEach((d) => d.dispose());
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
    <group position={[OX, Y0, OZ]}>
      <mesh geometry={a.ground.base} material={mats.base} receiveShadow />
      <mesh geometry={a.ground.road} material={mats.road} receiveShadow />
      <mesh geometry={a.ground.paint} material={mats.paint} receiveShadow />
      <mesh geometry={a.buildings} material={mats.solid} castShadow receiveShadow />
      <mesh geometry={a.signs} material={a.signMat} />
      {a.barriers.map((g, i) => (
        <mesh key={i} geometry={g} material={mats.solid} castShadow receiveShadow />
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
});
