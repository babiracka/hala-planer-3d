import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { MergedGeometryBuilder } from '../utils/meshMerge';
import { HALL_ELEVATION } from '../utils/geometry';
import { isInKrzywa } from '../city/bounds';
import { KRZYWA_ORIGIN, KRZYWA_PLATE } from '../city/krzywaSite';
import type { CameraMode } from '../types';
import {
  getTorKrzywaKerbStrips,
  getTorKrzywaPropsLayout,
  RACE_TRACK_ACCESS,
  RACE_TRACK_ACCESS_WIDTH,
  RACE_TRACK_LINES,
  RACE_TRACK_ROAD_WIDTH,
  RACE_TRACK_ROADS,
  RACE_TRACK_RUNWAY,
  TOR_KRZYWA_BUILDING,
  TOR_KRZYWA_FINISH_LINE,
} from '../utils/raceTrack';
import { requestShadowMapUpdate } from '../utils/renderControl';
import { flatPolygon, flatRibbon, mergeFlat } from '../utils/siteGeometry';
import type { Point2 } from '../utils/smardzowSite';
import { createAsphaltRoadTextures, createGrassTextures, createYardConcreteTextures } from '../utils/textures';
import { Nearby } from './PoznanWorld';
import { pbr } from './roadKit';
import { registerWeatherMaterials } from './WeatherEffects';
import { getTrackTimerSnapshot } from '../utils/trackTimer';
import { AvatarRig, PlayerAvatar } from './objects/PlayerAvatar';

/**
 * Everything is drawn in a group standing at KRZYWA_ORIGIN and measured from it: 98 km away 32-bit coordinates of the
 * world would be a centimetre apart.
 */
const { x: KX, z: KZ } = KRZYWA_ORIGIN;
const local = (pts: readonly Point2[]): Point2[] => pts.map(([x, z]) => [x - KX, z - KZ]);
const BUILDING = { ...TOR_KRZYWA_BUILDING, x: TOR_KRZYWA_BUILDING.x - KX, z: TOR_KRZYWA_BUILDING.z - KZ };
const localLayout = () => {
  const at = <T extends { x: number; z: number }>(list: readonly T[]): T[] => list.map((p) => ({ ...p, x: p.x - KX, z: p.z - KZ }));
  const { walls, barrels, tireStacks, cones } = getTorKrzywaPropsLayout();
  return {
    walls: walls.map((w) => ({ ...w, x0: w.x0 - KX, x1: w.x1 - KX, z0: w.z0 - KZ, z1: w.z1 - KZ })),
    barrels: at(barrels), tireStacks: at(tireStacks), cones: at(cones),
  };
};

/** Builds a single unit red-white cone geometry (pivot at base y=0) for InstancedMesh */
function buildConeUnitGeometry(): THREE.BufferGeometry {
  const b = new MergedGeometryBuilder({ vertexColors: true, keepUv: false });
  b.addBox(0.36, 0.04, 0.36, 0, 0.02, 0, '#18181b');
  b.addCylinder(0.11, 0.145, 0.17, 7, 0, 0.125, 0, '#ef4444');
  b.addCylinder(0.075, 0.11, 0.15, 7, 0, 0.285, 0, '#f8fafc');
  b.addCylinder(0.035, 0.075, 0.18, 7, 0, 0.45, 0, '#ef4444');
  return b.build();
}

/**
 * Track props span ~180 x 700 m. One merged mesh for all of them could never be frustum culled,
 * so the whole track was drawn in the main pass, the mirrors AND the shadow map even from inside
 * the hall. Props are bucketed into square cells instead, one merged mesh per cell.
 */
const CHUNK_SIZE = 110;
/** Long walls are emitted in pieces of this length so every piece lands in its own cell */
const WALL_PIECE_LEN = 36;

class ChunkedGeometryBuilder {
  private cells = new Map<string, MergedGeometryBuilder>();

  at(x: number, z: number): MergedGeometryBuilder {
    const key = `${Math.floor(x / CHUNK_SIZE)},${Math.floor(z / CHUNK_SIZE)}`;
    let cell = this.cells.get(key);
    if (!cell) {
      cell = new MergedGeometryBuilder({ vertexColors: true, keepUv: false });
      this.cells.set(key, cell);
    }
    return cell;
  }

  build(): THREE.BufferGeometry[] {
    return Array.from(this.cells.values(), (cell) => cell.build());
  }
}

/** Adds a 200L motorsport plastic/steel barrel (beczka) with high-vis reflective band */
function addBarrel(
  b: MergedGeometryBuilder,
  x: number,
  y0: number,
  z: number,
  color: '#1d4ed8' | '#dc2626' | '#e2e8f0' = '#1d4ed8'
): void {
  b.addCylinder(0.3, 0.3, 0.88, 10, x, y0 + 0.44, z, color);
  b.addCylinder(0.312, 0.312, 0.14, 10, x, y0 + 0.46, z, color === '#e2e8f0' ? '#dc2626' : '#f8fafc');
  b.addCylinder(0.308, 0.308, 0.045, 10, x, y0 + 0.86, z, '#111827');
  b.addCylinder(0.308, 0.308, 0.045, 10, x, y0 + 0.03, z, '#111827');
}

/** Adds a stacked pair of black motorsport tires at (x, y0, z) */
function addTireStack(b: MergedGeometryBuilder, x: number, y0: number, z: number, stacks = 2): void {
  for (let s = 0; s < stacks; s++) {
    const cy = y0 + 0.16 + s * 0.31;
    b.addCylinder(0.36, 0.36, 0.29, 8, x, cy, z, s % 2 === 0 ? '#181b20' : '#22262e');
  }
}

/** Adds a realistic stepped/beveled FIA-style raised kerb block (tarka) */
function addRealisticKerbBlock(
  b: MergedGeometryBuilder,
  cx: number,
  y0: number,
  cz: number,
  width: number,
  length: number,
  rotY: number,
  isRed: boolean
): void {
  const mainCol = isRed ? '#d92626' : '#f1f5f9';
  const bevelCol = isRed ? '#b91c1c' : '#cbd5e1';
  b.addBox(width * 0.72, 0.092, length * 0.94, cx, y0 + 0.046, cz, mainCol, 0, rotY, 0);
  b.addBox(width * 1.04, 0.042, length * 0.98, cx, y0 + 0.021, cz, bevelCol, 0, rotY, 0);
  b.addBox(width * 0.52, 0.024, length * 0.42, cx, y0 + 0.102, cz, mainCol, 0, rotY, 0);
}

/** Adds a continuous segmented tire-wall barrier along a 2D line */
function addTireWallLine(
  chunks: ChunkedGeometryBuilder,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  y0: number,
  withConcreteFront = false
): void {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  if (len < 0.5) return;
  const rotY = Math.atan2(dx, dz);

  const pieces = Math.ceil(len / WALL_PIECE_LEN);
  const pieceLen = len / pieces;
  for (let i = 0; i < pieces; i++) {
    const t = (i + 0.5) / pieces;
    const mx = x0 + dx * t;
    const mz = z0 + dz * t;
    const b = chunks.at(mx, mz);
    b.addBox(0.72, 0.36, pieceLen, mx, y0 + 0.18, mz, '#171a1f', 0, rotY, 0);
    b.addBox(0.68, 0.36, pieceLen, mx, y0 + 0.54, mz, '#20242c', 0, rotY, 0);
  }

  const steps = Math.max(2, Math.floor(len / 2.2));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = x0 + dx * t;
    const pz = z0 + dz * t;
    const b = chunks.at(px, pz);
    b.addCylinder(0.36, 0.36, 0.14, 7, px, y0 + 0.78, pz, '#15181d');
    if (withConcreteFront) {
      const nx = -dz / len;
      const nz = dx / len;
      b.addBox(0.55, 0.72, 0.85, px + nx * 0.72, y0 + 0.36, pz + nz * 0.72, '#8b929a', 0, rotY, 0);
    }
  }
}

/** Adds a low concrete motorsport sponsor wall along a 2D line */
function addAdWallLine(chunks: ChunkedGeometryBuilder, x0: number, z0: number, x1: number, z1: number, y0: number): void {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  if (len < 1) return;
  const rotY = Math.atan2(dx, dz);
  const pieces = Math.ceil(len / WALL_PIECE_LEN);
  for (let i = 0; i < pieces; i++) {
    const t = (i + 0.5) / pieces;
    const mx = x0 + dx * t;
    const mz = z0 + dz * t;
    chunks.at(mx, mz).addBox(0.32, 1.35, len / pieces, mx, y0 + 0.68, mz, '#cbd5e1', 0, rotY, 0);
  }
  const panelCount = Math.max(2, Math.floor(len / 14));
  for (let i = 0; i < panelCount; i++) {
    const t = (i + 0.5) / panelCount;
    const px = x0 + dx * t;
    const pz = z0 + dz * t;
    const col = i % 3 === 0 ? '#111827' : i % 3 === 1 ? '#dc2626' : '#1e3a5f';
    chunks.at(px, pz).addBox(0.36, 0.95, 7.5, px, y0 + 0.72, pz, col, 0, rotY, 0);
  }
}

interface ConeRuntimeState {
  x: number;
  z: number;
  knocked: boolean;
  knockedAtMs: number;
  knockedAtLap: number;
  fallDirX: number;
  fallDirZ: number;
  fallProgress: number; // 0 = upright, 1 = lying flat
  slideDist: number;
}

const MULTIPLAYER_CONE_RESET_MS = 180_000; // 3 minutes in multiplayer
const SINGLEPLAYER_FALLBACK_RESET_MS = 180_000;

const SPECTATOR_COLORS = ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b', '#a855f7'] as const;

interface TorKrzywaPropsInput {
  carGroupRefs?: React.MutableRefObject<Record<string, THREE.Group | null>>;
  inMultiplayer?: boolean;
}

/**
 * 5 cheering spectators standing on the 2nd-floor balcony of the Tor Krzywa organizer building
 * whenever a car is driving on the track (reuses the exact same PlayerAvatar figures as walkthrough).
 */
const TorKrzywaBalconyCrowd: React.FC<{
  carGroupRefs?: React.MutableRefObject<Record<string, THREE.Group | null>>;
}> = React.memo(({ carGroupRefs }) => {
  const crowdRef = useRef<THREE.Group>(null);
  const rigRefs = useRef<Array<AvatarRig | null>>([null, null, null, null, null]);
  const prevCarPosRef = useRef<Record<string, { x: number; z: number }>>({});
  const cheerHoldRef = useRef(0);
  const phaseRef = useRef(0);

  const bld = BUILDING;
  const balconyY = -HALL_ELEVATION - 0.05 + 2.9;
  const balconyZ = bld.z - bld.depth / 2 + 0.65;

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const crowd = crowdRef.current;
    if (!crowd) return;

    // Detect if any car is currently driving on Tor Krzywa (moving, or lap timer running)
    let carActiveOnTrack = getTrackTimerSnapshot().phase === 'running';
    if (!carActiveOnTrack && carGroupRefs) {
      const cars = carGroupRefs.current;
      const prevMap = prevCarPosRef.current;
      for (const id in cars) {
        const grp = cars[id];
        if (!grp) continue;
        const cx = grp.position.x;
        const cz = grp.position.z;
        const prev = prevMap[id];
        if (prev) {
          const speed = dt > 0 ? Math.hypot(cx - prev.x, cz - prev.z) / dt : 0;
          prev.x = cx;
          prev.z = cz;
          if (speed > 0.8 && isInKrzywa(cx, cz)) {
            carActiveOnTrack = true;
          }
        } else {
          prevMap[id] = { x: cx, z: cz };
        }
      }
    }

    if (carActiveOnTrack) {
      cheerHoldRef.current = 4.0; // Keep cheering for 4s after brief stops
    } else if (cheerHoldRef.current > 0) {
      cheerHoldRef.current = Math.max(0, cheerHoldRef.current - dt);
    }

    const visible = cheerHoldRef.current > 0;
    if (crowd.visible !== visible) {
      crowd.visible = visible;
    }
    if (!visible) return;

    phaseRef.current += dt;
    const t = phaseRef.current;

    for (let i = 0; i < 5; i++) {
      const rig = rigRefs.current[i];
      if (!rig) continue;
      const p = t * (5.2 + i * 0.45) + i * 1.35;
      const jump = Math.max(0, Math.sin(p)) * 0.22;
      const waveL = Math.sin(p * 1.5) * 0.35;
      const waveR = Math.cos(p * 1.5 + 0.7) * 0.35;

      rig.body.position.y = jump;
      rig.body.rotation.z = Math.sin(p * 0.5) * 0.08;
      // Both arms raised high overhead waving enthusiastically!
      rig.armL.rotation.x = -2.65 + waveL;
      rig.armR.rotation.x = -2.65 + waveR;
      rig.armL.rotation.z = -0.35 - Math.abs(waveL) * 0.4;
      rig.armR.rotation.z = 0.35 + Math.abs(waveR) * 0.4;
      // Happy jump kick in legs
      rig.legL.rotation.x = -jump * 1.4;
      rig.legR.rotation.x = jump * 1.1;
      rig.head.rotation.y = Math.sin(p * 0.4) * 0.25;
      rig.head.rotation.x = -0.1 + Math.sin(p) * 0.1;
    }
  });

  return (
    <group ref={crowdRef} visible={false}>
      {SPECTATOR_COLORS.map((color, i) => {
        const sx = bld.x - 3.6 + i * 1.8;
        return (
          <group key={i} position={[sx, balconyY, balconyZ]} rotation={[0, Math.PI, 0]}>
            <PlayerAvatar
              ref={(el) => {
                rigRefs.current[i] = el;
              }}
              color={color}
            />
          </group>
        );
      })}
    </group>
  );
});

/**
 * Tor Krzywa track infrastructure & dynamic props:
 * - Raised 3D beveled FIA kerbs (tarki) synced 1:1 with Surface.Kerb physics & rumble audio
 * - Bouncy tire walls, barrels & ad walls
 * - Knockable red-white cones (InstancedMesh): fall over when hit, reset after 2 laps (or 3 min in MP)
 * - 2-storey organizer building with checkered roof + 5 cheering balcony spectators + 5 flagpoles
 */
const TorKrzywaProps: React.FC<TorKrzywaPropsInput> = React.memo(({
  carGroupRefs,
  inMultiplayer = false,
}) => {
  const y0 = -HALL_ELEVATION - 0.05;
  const layout = useMemo(localLayout, []);

  const { solidGeoms, flatGeom, coneUnitGeom } = useMemo(() => {
    const chunks = new ChunkedGeometryBuilder();
    const flat = new MergedGeometryBuilder({ vertexColors: true, keepUv: false });

    // 1. REALISTIC RAISED BEVELED FIA KERBS (TARKI)
    const kerbStrips = getTorKrzywaKerbStrips();
    let stripeCounter = 0;
    const targetBlockLen = 1.55;

    for (const strip of kerbStrips) {
      const pts = local(strip.pts);
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, az] = pts[i];
        const [bx, bz] = pts[i + 1];
        const dx = bx - ax;
        const dz = bz - az;
        const segLen = Math.hypot(dx, dz);
        if (segLen < 0.25) continue;
        const rotY = Math.atan2(dx, dz);
        const count = Math.max(1, Math.round(segLen / targetBlockLen));
        const stepLen = segLen / count;
        for (let k = 0; k < count; k++) {
          const t = (k + 0.5) / count;
          const kx = ax + dx * t;
          const kz = az + dz * t;
          addRealisticKerbBlock(chunks.at(kx, kz), kx, y0, kz, strip.width, stepLen, rotY, stripeCounter++ % 2 === 0);
        }
      }
    }

    // 2. TIRE WALLS, AD WALLS, BARRELS & TIRE STACKS
    for (const w of layout.walls) {
      if (w.kind === 'tire_wall') {
        addTireWallLine(chunks, w.x0, w.z0, w.x1, w.z1, y0, Boolean(w.withConcreteFront));
      } else {
        addAdWallLine(chunks, w.x0, w.z0, w.x1, w.z1, y0);
      }
    }
    for (const barrel of layout.barrels) {
      addBarrel(chunks.at(barrel.x, barrel.z), barrel.x, y0, barrel.z, barrel.color);
    }
    for (const stack of layout.tireStacks) {
      addTireStack(chunks.at(stack.x, stack.z), stack.x, y0, stack.z, stack.stacks);
    }

    // 3. ORGANIZER BUILDING (2-storey black pavilion with checkered roof terrace)
    const bld = BUILDING;
    const b = chunks.at(bld.x, bld.z);
    b.addBox(bld.width, 2.7, bld.depth, bld.x, y0 + 1.35, bld.z, '#14171d');
    b.addBox(bld.width + 0.08, 0.34, bld.depth + 0.08, bld.x, y0 + 2.75, bld.z, '#1f242d');
    b.addBox(bld.width * 0.72, 0.65, 0.08, bld.x, y0 + 1.35, bld.z - bld.depth / 2 - 0.03, '#e2e8f0');
    b.addBox(3.4, 0.45, 0.08, bld.x - 3.0, y0 + 4.85, bld.z - bld.depth / 2 - 0.04, '#dc2626');
    const postXs = [-bld.width / 2 + 0.15, -bld.width / 6, bld.width / 6, bld.width / 2 - 0.15];
    const postZs = [-bld.depth / 2 + 0.15, bld.depth / 2 - 0.15];
    for (const px of postXs) {
      for (const pz of postZs) {
        b.addBox(0.16, 2.55, 0.16, bld.x + px, y0 + 4.05, bld.z + pz, '#181c24');
      }
    }
    b.addBox(bld.width, 0.08, 0.08, bld.x, y0 + 3.85, bld.z - bld.depth / 2 + 0.12, '#334155');
    b.addBox(bld.width, 0.08, 0.08, bld.x, y0 + 3.85, bld.z + bld.depth / 2 - 0.12, '#334155');
    b.addBox(0.08, 0.08, bld.depth, bld.x - bld.width / 2 + 0.12, y0 + 3.85, bld.z, '#334155');
    b.addBox(0.08, 0.08, bld.depth, bld.x + bld.width / 2 - 0.12, y0 + 3.85, bld.z, '#334155');
    b.addBox(bld.width + 0.12, 0.18, bld.depth + 0.12, bld.x, y0 + bld.height - 0.09, bld.z, '#111318');
    const cols = 8;
    const rows = 4;
    const tileW = bld.width / cols;
    const tileD = bld.depth / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const tx = bld.x - bld.width / 2 + (c + 0.5) * tileW;
        const tz = bld.z - bld.depth / 2 + (r + 0.5) * tileD;
        const isWhite = (r + c) % 2 === 0;
        b.addBox(tileW * 0.98, 0.05, tileD * 0.98, tx, y0 + bld.height + 0.025, tz, isWhite ? '#f8fafc' : '#111827');
      }
    }

    // 4. 5 TALL WHITE FLAGPOLES WITH RACING FLAGS (spaced along X = 100.5..118.1, leaving X = 119..129 exit open!)
    for (let f = 0; f < 5; f++) {
      const fx = 100.5 + f * 4.4;
      const fz = 263.5;
      b.addCylinder(0.06, 0.08, 8.2, 6, fx, y0 + 4.1, fz, '#f1f5f9');
      const isCheckered = f % 2 === 1;
      b.addBox(0.06, 2.8, 0.95, fx, y0 + 6.4, fz - 0.52, isCheckered ? '#e2e8f0' : '#111827');
      if (isCheckered) {
        b.addBox(0.08, 0.9, 0.45, fx, y0 + 6.9, fz - 0.3, '#0f172a');
        b.addBox(0.08, 0.9, 0.45, fx, y0 + 5.9, fz - 0.72, '#0f172a');
      } else {
        b.addBox(0.08, 0.45, 0.75, fx, y0 + 6.8, fz - 0.52, '#dc2626');
      }
    }

    // 5. FLAT MARKINGS: WHITE SLIP PLATE + RED START/FINISH LINE ON ROUNDABOUT
    flat.addBox(6.2, 0.02, 34.0, 111.5, y0 + 0.02, 146.0, '#e5e7eb', 0, 0.13, 0);

    const fl = TOR_KRZYWA_FINISH_LINE;
    const flDx = fl.x2 - fl.x1;
    const flDz = fl.z2 - fl.z1;
    const flLen = Math.hypot(flDx, flDz);
    const flRotY = Math.atan2(flDx, flDz);
    const flMx = (fl.x1 + fl.x2) * 0.5 - KX;
    const flMz = (fl.z1 + fl.z2) * 0.5 - KZ;
    flat.addBox(0.65, 0.025, flLen, flMx, y0 + 0.025, flMz, '#ef4444', 0, flRotY, 0);
    const flNx = -flDz / flLen;
    const flNz = flDx / flLen;
    flat.addBox(0.14, 0.025, flLen, flMx + flNx * 0.42, y0 + 0.024, flMz + flNz * 0.42, '#f8fafc', 0, flRotY, 0);
    flat.addBox(0.14, 0.025, flLen, flMx - flNx * 0.42, y0 + 0.024, flMz - flNz * 0.42, '#f8fafc', 0, flRotY, 0);

    return {
      solidGeoms: chunks.build(),
      flatGeom: flat.build(),
      coneUnitGeom: buildConeUnitGeometry(),
    };
  }, [layout, y0]);

  useEffect(() => {
    return () => {
      for (const g of solidGeoms) g.dispose();
      flatGeom.dispose();
      coneUnitGeom.dispose();
    };
  }, [solidGeoms, flatGeom, coneUnitGeom]);

  const solidMat = useMemo(
    () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.08 }),
    []
  );
  useEffect(() => () => solidMat.dispose(), [solidMat]);

  // Knockable cones InstancedMesh + runtime states
  const conesMeshRef = useRef<THREE.InstancedMesh>(null);
  const coneStatesRef = useRef<ConeRuntimeState[]>([]);
  const activeCarsRef = useRef<Array<{ x: number; z: number }>>([]);
  const inMpRef = useRef(inMultiplayer);
  inMpRef.current = inMultiplayer;

  const scratchDummy = useMemo(() => new THREE.Object3D(), []);
  const scratchAxis = useMemo(() => new THREE.Vector3(), []);
  const scratchQuat = useMemo(() => new THREE.Quaternion(), []);

  useEffect(() => {
    const mesh = conesMeshRef.current;
    if (!mesh) return;
    coneStatesRef.current = layout.cones.map((c) => ({
      x: c.x,
      z: c.z,
      knocked: false,
      knockedAtMs: 0,
      knockedAtLap: 0,
      fallDirX: 1,
      fallDirZ: 0,
      fallProgress: 0,
      slideDist: 0,
    }));
    for (let i = 0; i < layout.cones.length; i++) {
      const c = layout.cones[i];
      scratchDummy.position.set(c.x, y0, c.z);
      scratchDummy.rotation.set(0, 0, 0);
      scratchDummy.scale.set(1, 1, 1);
      scratchDummy.updateMatrix();
      mesh.setMatrixAt(i, scratchDummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    // Bounds of the placed cones, padded for the ~1 m a knocked cone slides, so the mesh can be culled
    mesh.computeBoundingSphere();
    if (mesh.boundingSphere) mesh.boundingSphere.radius += 1.5;
    requestShadowMapUpdate(2);
  }, [layout.cones, y0, scratchDummy]);

  useFrame((_, delta) => {
    const mesh = conesMeshRef.current;
    if (!mesh || !carGroupRefs) return;
    const states = coneStatesRef.current;
    if (states.length === 0) return;

    const dt = Math.min(delta, 0.05);
    const nowMs = performance.now();
    const timerSnap = getTrackTimerSnapshot();
    const isMp = inMpRef.current;
    const cars = carGroupRefs.current;

    // Collect cars currently on Tor Krzywa
    const activeCars = activeCarsRef.current;
    activeCars.length = 0;
    for (const id in cars) {
      const grp = cars[id];
      if (!grp) continue;
      const { x, z } = grp.position;
      if (isInKrzywa(x, z)) activeCars.push({ x: x - KX, z: z - KZ });
    }

    let dirty = false;

    for (let i = 0; i < states.length; i++) {
      const st = states[i];

      if (!st.knocked) {
        // Check car hit against standing cone
        for (let c = 0; c < activeCars.length; c++) {
          const dx = st.x - activeCars[c].x;
          const dz = st.z - activeCars[c].z;
          const dSq = dx * dx + dz * dz;
          if (dSq < 1.35 * 1.35) {
            const d = Math.sqrt(dSq) || 1;
            st.knocked = true;
            st.knockedAtMs = nowMs;
            st.knockedAtLap = timerSnap.lap;
            st.fallDirX = dx / d;
            st.fallDirZ = dz / d;
            st.fallProgress = 0.01;
            st.slideDist = 0;
            dirty = true;
            break;
          }
        }
      } else {
        // Check reset condition: 3 min in multiplayer, or 2 completed laps in single-player
        const shouldReset = isMp
          ? nowMs - st.knockedAtMs >= MULTIPLAYER_CONE_RESET_MS
          : (timerSnap.phase === 'running' &&
              st.knockedAtLap > 0 &&
              timerSnap.lap - st.knockedAtLap >= 2) ||
            nowMs - st.knockedAtMs >= SINGLEPLAYER_FALLBACK_RESET_MS;

        if (shouldReset) {
          st.knocked = false;
          st.fallProgress = 0;
          st.slideDist = 0;
          scratchDummy.position.set(st.x, y0, st.z);
          scratchDummy.quaternion.identity();
          scratchDummy.scale.set(1, 1, 1);
          scratchDummy.updateMatrix();
          mesh.setMatrixAt(i, scratchDummy.matrix);
          dirty = true;
          continue;
        }

        // Smoothly animate knocked cone tipping 86° onto its side & sliding ~0.9 m
        if (st.fallProgress < 1) {
          st.fallProgress = Math.min(1, st.fallProgress + dt * 5.2);
          st.slideDist = Math.sin(st.fallProgress * Math.PI * 0.5) * 0.95;
          const tiltAngle = st.fallProgress * (Math.PI * 0.48);
          // Rotation axis perpendicular to fall direction (in XZ plane)
          scratchAxis.set(st.fallDirZ, 0, -st.fallDirX).normalize();
          scratchQuat.setFromAxisAngle(scratchAxis, tiltAngle);
          scratchDummy.position.set(
            st.x + st.fallDirX * st.slideDist,
            y0 + 0.14 * st.fallProgress,
            st.z + st.fallDirZ * st.slideDist
          );
          scratchDummy.quaternion.copy(scratchQuat);
          scratchDummy.scale.set(1, 1, 1);
          scratchDummy.updateMatrix();
          mesh.setMatrixAt(i, scratchDummy.matrix);
          dirty = true;
        }
      }
    }

    if (dirty) {
      mesh.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group>
      {solidGeoms.map((geom) => (
        <mesh key={geom.uuid} geometry={geom} material={solidMat} castShadow receiveShadow />
      ))}
      <mesh geometry={flatGeom} receiveShadow>
        <meshStandardMaterial vertexColors roughness={0.45} metalness={0.04} />
      </mesh>
      <instancedMesh
        ref={conesMeshRef}
        args={[coneUnitGeom, undefined, layout.cones.length]}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial vertexColors roughness={0.62} metalness={0.04} />
      </instancedMesh>
      <TorKrzywaBalconyCrowd carGroupRefs={carGroupRefs} />
    </group>
  );
});

/** The land the tiles leave out: grass, the slab of the old runway with the asphalt on it and the roads beside */
const Ground: React.FC = () => {
  const a = useMemo(() => {
    const [x0, z0, x1, z1] = KRZYWA_PLATE;
    const plain = { vertexColors: true };
    return {
      mats: {
        grass: pbr(createGrassTextures(1, 1), 5, { ...plain, roughness: 0.98 }),
        concrete: pbr(createYardConcreteTextures(1, 1), 2, plain),
        asphalt: pbr(createAsphaltRoadTextures(1), -1, plain),
      },
      // Layers sit >= 2 cm apart: grass -0.16 < slab -0.13 < skid-pad and airfield roads -0.11 < shortcuts -0.09 < main loop -0.07
      grass: flatPolygon(local([[x0, z0], [x1, z0], [x1, z1], [x0, z1]]), -0.16, 6, '#ffd9b0'),
      concrete: mergeFlat([
        flatPolygon(local(RACE_TRACK_RUNWAY), -0.13, 5, '#dfe2dd'),
        ...RACE_TRACK_ROADS.map((l) => flatRibbon(local(l), RACE_TRACK_ROAD_WIDTH, -0.11, 5, '#d3d5cf')),
      ]),
      asphalt: mergeFlat([
        flatRibbon(local(RACE_TRACK_ACCESS), RACE_TRACK_ACCESS_WIDTH, -0.145, 12, '#d6d6d6', 'plain'),
        ...RACE_TRACK_LINES.map((l) =>
          flatRibbon(local(l.pts), l.width, l.width > 12 ? -0.11 : l.width < 9 ? -0.09 : -0.07, 12, '#e4e4e4', 'plain')
        ),
      ]),
    };
  }, []);
  useEffect(() => {
    const { mats } = a;
    const unregister = registerWeatherMaterials({ ground: [mats.concrete, mats.asphalt], grass: [mats.grass], roof: [] });
    return () => {
      unregister();
      // Their textures are shared with the yard
      Object.values(mats).forEach((m) => m.dispose());
      for (const g of [a.grass, a.concrete, a.asphalt]) g.dispose();
    };
  }, [a]);
  return (
    <group position={[0, -HALL_ELEVATION, 0]}>
      <mesh geometry={a.grass} material={a.mats.grass} receiveShadow />
      <mesh geometry={a.concrete} material={a.mats.concrete} receiveShadow />
      <mesh geometry={a.asphalt} material={a.mats.asphalt} receiveShadow />
    </group>
  );
};

/** Tor Krzywa where it really stands. Built when the player comes near and thrown away behind them */
export const TorKrzywa: React.FC<TorKrzywaPropsInput & { cameraMode: CameraMode }> = React.memo(({ cameraMode, ...props }) => (
  <Nearby rect={KRZYWA_PLATE} on={cameraMode === 'walkthrough'}>
    <group position={[KX, 0, KZ]}>
      <Ground />
      <TorKrzywaProps {...props} />
    </group>
  </Nearby>
));
