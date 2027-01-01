import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { CameraMode } from '../types';
import { HALL_ELEVATION } from '../utils/geometry';
import { HALINA, HALINA_PLACE } from '../utils/halina';
import { MergedGeometryBuilder } from '../utils/meshMerge';
import {
  createNormalMapFromDepthCanvas,
  getCorrugatedMetalTextures,
  getSharedOsbTextures,
} from '../utils/textures';
import { createPitboxBannerDepthMaps, createPitboxBannerTexture } from '../utils/bannerTextures';
import { requestShadowMapUpdate } from '../utils/renderControl';
import { SpriteLabel } from './ui/SpriteLabel';

interface HalinaHallProps {
  showLabels: boolean;
  gateOpen: boolean;
  rayTracing: boolean;
  cameraMode: CameraMode;
  onBackgroundClick: () => void;
  onToggleGate: () => void;
}

/** Procedural black-and-white checkerboard workshop tiles texture */
function createCheckerboardFloorTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const cells = 8;
  const cell = size / cells;
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      const dark = (x + y) % 2 === 0;
      ctx.fillStyle = dark ? '#20242a' : '#e6e8ec';
      ctx.fillRect(x * cell, y * cell, cell, cell);
      // Subtle tile bevel/grout
      ctx.strokeStyle = dark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.14)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x * cell + 1, y * cell + 1, cell - 2, cell - 2);
    }
  }
  // Mild workshop wear/speckle
  for (let i = 0; i < 450; i++) {
    const px = (i * 97) % size;
    const py = (i * 173) % size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.04)';
    ctx.fillRect(px, py, 3, 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 4.3);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Normal map of a square surface, tiled like its colour texture; `draw` paints heights, white = high */
function reliefFor(map: THREE.Texture, size: number, strength: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  draw(ctx);
  const tex = new THREE.CanvasTexture(createNormalMapFromDepthCanvas(canvas, strength));
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.copy(map.repeat);
  tex.anisotropy = 8;
  return tex;
}

/** Heights of `cells` x `cells` panels with seams between them */
const panels = (cells: number, seam: number) => (ctx: CanvasRenderingContext2D): void => {
  const size = ctx.canvas.width;
  const cell = size / cells;
  ctx.fillStyle = '#606060';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < cells * cells; i++) {
    const v = 200 + ((i * 37) % 24);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect((i % cells) * cell + seam, Math.floor(i / cells) * cell + seam, cell - seam * 2, cell - seam * 2);
  }
};

/** Heights of a rough surface: overlapping soft lumps of up to `grain` px */
const lumps = (count: number, grain: number) => (ctx: CanvasRenderingContext2D): void => {
  const size = ctx.canvas.width;
  let seed = 4217;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < count; i++) {
    const r = 1 + random() * grain;
    const [x, y] = [random() * size, random() * size];
    ctx.fillStyle = random() < 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.16)';
    // Drawn again beyond the edges, so that it tiles
    for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) {
      if (x + dx < -r || x + dx > size + r || y + dy < -r || y + dy > size + r) continue;
      ctx.beginPath();
      ctx.arc(x + dx, y + dy, r, 0, 7);
      ctx.fill();
    }
  }
};

/** Procedural modular ceiling grid texture (white/grey panels with visible seams) */
function createModularCeilingTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#dde1e6';
  ctx.fillRect(0, 0, size, size);

  const cols = 4;
  const rows = 4;
  const cw = size / cols;
  const rh = size / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const shade = 216 + ((r * 7 + c * 13) % 12);
      ctx.fillStyle = `rgb(${shade},${shade + 2},${shade + 4})`;
      ctx.fillRect(c * cw + 2, r * rh + 2, cw - 4, rh - 4);
      ctx.strokeStyle = '#9aa3ad';
      ctx.lineWidth = 3;
      ctx.strokeRect(c * cw, r * rh, cw, rh);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3.5, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Procedural aged beige-yellowish PRL plaster facade texture */
function createAgedPlasterTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#c8b68c';
  ctx.fillRect(0, 0, size, size);

  // Weathering streaks & blotches
  for (let i = 0; i < 60; i++) {
    const x = (i * 53) % size;
    const y = (i * 89) % size;
    const w = 18 + (i % 28);
    const h = 14 + ((i * 7) % 34);
    ctx.fillStyle = i % 3 === 0 ? 'rgba(92,74,48,0.10)' : 'rgba(235,222,190,0.08)';
    ctx.fillRect(x, y, w, h);
  }
  // Vertical drip grime near bottom
  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, 'rgba(65,52,35,0.16)');
  grad.addColorStop(0.25, 'rgba(0,0,0,0)');
  grad.addColorStop(0.8, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(65,52,35,0.22)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Procedural grey carpet texture for the chill zone platform */
function createGreyCarpetTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#5c626b';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 900; i++) {
    const x = (i * 37) % size;
    const y = (i * 61) % size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.08)';
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 5);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Instanced hanging fluorescent/LED fixtures on suspension rods (3 draw calls total) */
const HalinaCeilingLamps: React.FC<{
  positions: Array<[number, number, number]>;
  rayTracing: boolean;
}> = React.memo(({ positions, rayTracing }) => {
  const housingRef = useRef<THREE.InstancedMesh>(null);
  const tubeRef = useRef<THREE.InstancedMesh>(null);
  const rodsRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const housing = housingRef.current;
    const tube = tubeRef.current;
    const rods = rodsRef.current;
    if (!housing || !tube || !rods) return;

    const dummy = new THREE.Object3D();
    positions.forEach(([x, y, z], i) => {
      // Housing bar along X
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      housing.setMatrixAt(i, dummy.matrix);

      // Glowing tube underneath
      dummy.position.set(x, y - 0.032, z);
      dummy.updateMatrix();
      tube.setMatrixAt(i, dummy.matrix);

      // Two suspension rods up to ceiling (y -> HALINA.HEIGHT)
      const rodH = Math.max(0.05, HALINA.HEIGHT - y);
      for (let side = 0; side < 2; side++) {
        const ox = side === 0 ? -0.58 : 0.58;
        dummy.position.set(x + ox, y + rodH / 2, z);
        dummy.scale.set(1, rodH, 1);
        dummy.updateMatrix();
        rods.setMatrixAt(i * 2 + side, dummy.matrix);
      }
    });

    housing.instanceMatrix.needsUpdate = true;
    tube.instanceMatrix.needsUpdate = true;
    rods.instanceMatrix.needsUpdate = true;
    for (const m of [housing, tube, rods]) m.computeBoundingSphere();
  }, [positions]);

  return (
    <group>
      <instancedMesh ref={housingRef} args={[undefined, undefined, positions.length]}>
        <boxGeometry args={[1.48, 0.045, 0.16]} />
        <meshStandardMaterial color="#c8ced6" roughness={0.55} metalness={0.35} />
      </instancedMesh>
      <instancedMesh ref={tubeRef} args={[undefined, undefined, positions.length]}>
        <boxGeometry args={[1.42, 0.025, 0.11]} />
        <meshStandardMaterial
          color="#fffef5"
          emissive="#fff6de"
          emissiveIntensity={rayTracing ? 2.6 : 2.0}
          toneMapped={false}
        />
      </instancedMesh>
      <instancedMesh ref={rodsRef} args={[undefined, undefined, positions.length * 2]}>
        <cylinderGeometry args={[0.008, 0.008, 1, 6]} />
        <meshStandardMaterial color="#8b949e" roughness={0.6} metalness={0.5} />
      </instancedMesh>
    </group>
  );
});

/**
 * Animated 5-panel sectional overhead garage gate on curved ceiling tracks.
 * Closed (t = 0): stacked vertically in the gate opening at X = HALINA.X_MIN.
 * Open (t = 1): rolled horizontally along the ceiling tracks inside Halina (Y ≈ 3.05 m).
 */
const HalinaSectionalGate: React.FC<{
  gateOpen: boolean;
  onToggleGate: () => void;
}> = React.memo(({ gateOpen, onToggleGate }) => {
  const panelRefs = useRef<Array<THREE.Mesh | null>>([]);
  const progressRef = useRef(gateOpen ? 1 : 0);

  const gateW = HALINA.GATE_Z_MAX - HALINA.GATE_Z_MIN;
  const gateH = HALINA.GATE_HEIGHT;
  const gateCenterZ = (HALINA.GATE_Z_MIN + HALINA.GATE_Z_MAX) / 2;
  const panelCount = 5;
  const panelH = gateH / panelCount;
  const curveR = 0.34;
  const trackY = gateH + 0.16; // 3.01 m ceiling track height

  // Animate each panel along the vertical -> curved -> horizontal track path
  useFrame((_, delta) => {
    const target = gateOpen ? 1 : 0;
    const prev = progressRef.current;
    if (Math.abs(target - prev) > 0.0005) {
      const speed = 1.65;
      const step = Math.min(delta, 0.05) * speed;
      progressRef.current = target > prev ? Math.min(1, prev + step) : Math.max(0, prev - step);
      requestShadowMapUpdate(1);
    }

    const travel = progressRef.current * (gateH + 0.35);
    const vertMax = gateH - curveR;
    const arcLen = (Math.PI / 2) * curveR;

    for (let i = 0; i < panelCount; i++) {
      const mesh = panelRefs.current[i];
      if (!mesh) continue;
      // Distance along path from floor for panel center
      const s = (i + 0.5) * panelH + travel;
      if (s <= vertMax) {
        mesh.position.set(HALINA.X_MIN - 0.04, s, gateCenterZ);
        mesh.rotation.set(0, 0, 0);
      } else if (s <= vertMax + arcLen) {
        const theta = ((s - vertMax) / arcLen) * (Math.PI / 2);
        mesh.position.set(
          HALINA.X_MIN - 0.04 + curveR * (1 - Math.cos(theta)),
          vertMax + curveR * Math.sin(theta),
          gateCenterZ
        );
        mesh.rotation.set(0, 0, -theta);
      } else {
        const horiz = s - vertMax - arcLen;
        mesh.position.set(HALINA.X_MIN - 0.04 + curveR + horiz, trackY, gateCenterZ);
        mesh.rotation.set(0, 0, -Math.PI / 2);
      }
    }
  });

  // Static overhead tracks, hanger brackets, and torsion spring shaft
  const trackGeom = useMemo(() => {
    const b = new MergedGeometryBuilder();
    const trackLen = 3.5;
    for (const tz of [HALINA.GATE_Z_MIN + 0.06, HALINA.GATE_Z_MAX - 0.06]) {
      // Vertical side rail
      b.addBox(0.05, gateH, 0.05, HALINA.X_MIN + 0.04, gateH / 2, tz, '#475569');
      // Horizontal ceiling rail
      b.addBox(trackLen, 0.05, 0.05, HALINA.X_MIN + 0.15 + trackLen / 2, trackY, tz, '#475569');
      // Ceiling hanger brackets
      for (const hx of [HALINA.X_MIN + 1.3, HALINA.X_MIN + 2.8, HALINA.X_MIN + 3.55]) {
        const dropH = HALINA.HEIGHT - trackY;
        b.addBox(0.035, dropH, 0.035, hx, trackY + dropH / 2, tz, '#64748b');
      }
    }
    // Torsion spring shaft above gate header
    b.addCylinder(0.03, 0.03, gateW + 0.2, 8, HALINA.X_MIN + 0.08, gateH + 0.12, gateCenterZ, '#334155', Math.PI / 2, 0, 0);
    return b.build();
  }, [gateH, gateW, gateCenterZ, trackY]);

  const panelMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#c8cfd6',
        roughness: 0.62,
        metalness: 0.32,
      }),
    []
  );

  return (
    <group>
      {/* Overhead steel tracks */}
      <mesh geometry={trackGeom}>
        <meshStandardMaterial color="#ffffff" vertexColors roughness={0.5} metalness={0.55} />
      </mesh>
      {/* 5 animated horizontal sectional panels */}
      {Array.from({ length: panelCount }).map((_, i) => (
        <mesh
          key={i}
          ref={(el) => {
            panelRefs.current[i] = el;
          }}
          material={panelMat}
          castShadow
          receiveShadow
          onClick={(e) => {
            e.stopPropagation();
            onToggleGate();
          }}
        >
          <boxGeometry args={[0.055, panelH - 0.018, gateW - 0.08]} />
        </mesh>
      ))}
    </group>
  );
});

export const HalinaHall: React.FC<HalinaHallProps> = React.memo(({
  showLabels,
  gateOpen,
  rayTracing,
  cameraMode,
  onBackgroundClick,
  onToggleGate,
}) => {
  const [sideDoorOpen, setSideDoorOpen] = useState(false);

  const checkerTex = useMemo(() => createCheckerboardFloorTexture(), []);
  const ceilingTex = useMemo(() => createModularCeilingTexture(), []);
  const plasterTex = useMemo(() => createAgedPlasterTexture(), []);
  const carpetTex = useMemo(() => createGreyCarpetTexture(), []);
  const checkerRelief = useMemo(() => reliefFor(checkerTex, 512, 0.6, panels(8, 1)), [checkerTex]);
  const ceilingRelief = useMemo(() => reliefFor(ceilingTex, 512, 0.8, panels(4, 2)), [ceilingTex]);
  const plasterRelief = useMemo(() => reliefFor(plasterTex, 256, 0.45, lumps(5000, 3)), [plasterTex]);
  const carpetRelief = useMemo(() => reliefFor(carpetTex, 128, 1.2, lumps(3000, 1)), [carpetTex]);
  const osbTex = useMemo(() => getSharedOsbTextures(), []);
  const fenceTex = useMemo(() => getCorrugatedMetalTextures(6, 1), []);
  const roofTex = useMemo(() => getCorrugatedMetalTextures(8, 4), []);
  const hksBannerTex = useMemo(() => createPitboxBannerTexture('hks'), []);
  const bannerDepth = useMemo(() => createPitboxBannerDepthMaps(), []);

  const normalScales = useMemo(
    () => ({
      osb: new THREE.Vector2(1.0, 1.0),
      corrugated: new THREE.Vector2(0.95, 0.95),
      banner: new THREE.Vector2(0.9, 0.9),
    }),
    []
  );

  const H = HALINA.HEIGHT;
  const T = HALINA.WALL_T;
  const x0 = HALINA.X_MIN;
  const x1 = HALINA.X_MAX;
  const z0 = HALINA.Z_MIN;
  const z1 = HALINA.Z_MAX;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;

  // Build merged architectural shell, window frames, frosted glass, orange replacement panels,
  // pallets, radiator, side shelf, license plates, fence, deciduous gate tree & tall spruce!
  const geoms = useMemo(() => {
    const plasterWalls = new MergedGeometryBuilder({ vertexColors: false, keepUv: true });
    const metalFrames = new MergedGeometryBuilder();
    const frostedGlass = new MergedGeometryBuilder({ vertexColors: false, keepUv: false });
    const orangeBoards = new MergedGeometryBuilder();
    const foliage = new MergedGeometryBuilder();

    const sillY = 1.0;
    const winTopY = 2.55;
    const winH = winTopY - sillY;
    const winMidY = (sillY + winTopY) / 2;
    const topBandH = H - winTopY;
    const topBandY = winTopY + topBandH / 2;

    // Helper: add a wall section with lower dado wall, continuous industrial window band, upper wall, mullions & orange boards
    const addWindowedWallX = (
      wallZ: number,
      startX: number,
      endX: number,
      orangeIndices: number[]
    ) => {
      const len = endX - startX;
      const midX = (startX + endX) / 2;
      // Lower plaster wall & upper plaster wall
      plasterWalls.addBox(len, sillY, T, midX, sillY / 2, wallZ);
      plasterWalls.addBox(len, topBandH, T, midX, topBandY, wallZ);
      // Horizontal brown steel window frames (sill + header)
      metalFrames.addBox(len + 0.04, 0.06, T + 0.03, midX, sillY, wallZ, '#4a2e20');
      metalFrames.addBox(len + 0.04, 0.06, T + 0.03, midX, winTopY, wallZ, '#4a2e20');

      const paneCount = Math.max(2, Math.round(len / 0.85));
      const paneW = len / paneCount;
      for (let i = 0; i <= paneCount; i++) {
        const mx = startX + i * paneW;
        const isMainPost = i % 3 === 0 || i === paneCount;
        metalFrames.addBox(
          isMainPost ? 0.08 : 0.038,
          isMainPost ? H : winH,
          isMainPost ? T + 0.04 : T * 0.72,
          mx,
          isMainPost ? H / 2 : winMidY,
          wallZ,
          '#4a2e20'
        );
      }
      for (let i = 0; i < paneCount; i++) {
        const px = startX + (i + 0.5) * paneW;
        if (orangeIndices.includes(i)) {
          orangeBoards.addBox(paneW - 0.04, winH - 0.05, 0.04, px, winMidY, wallZ, '#b86424');
        } else {
          frostedGlass.addBox(paneW - 0.04, winH - 0.05, 0.025, px, winMidY, wallZ);
        }
      }
    };

    const addWindowedWallZ = (
      wallX: number,
      startZ: number,
      endZ: number,
      orangeIndices: number[],
      barred = false
    ) => {
      const len = endZ - startZ;
      const midZ = (startZ + endZ) / 2;
      plasterWalls.addBox(T, sillY, len, wallX, sillY / 2, midZ);
      plasterWalls.addBox(T, topBandH, len, wallX, topBandY, midZ);
      metalFrames.addBox(T + 0.03, 0.06, len + 0.04, wallX, sillY, midZ, '#4a2e20');
      metalFrames.addBox(T + 0.03, 0.06, len + 0.04, wallX, winTopY, midZ, '#4a2e20');

      const paneCount = Math.max(2, Math.round(len / 0.82));
      const paneW = len / paneCount;
      for (let i = 0; i <= paneCount; i++) {
        const mz = startZ + i * paneW;
        const isMainPost = i === 0 || i === paneCount || i % 3 === 0;
        metalFrames.addBox(
          isMainPost ? T + 0.04 : T * 0.72,
          isMainPost ? H : winH,
          isMainPost ? 0.08 : 0.038,
          wallX,
          isMainPost ? H / 2 : winMidY,
          mz,
          '#4a2e20'
        );
      }
      for (let i = 0; i < paneCount; i++) {
        const pz = startZ + (i + 0.5) * paneW;
        if (orangeIndices.includes(i)) {
          orangeBoards.addBox(0.04, winH - 0.05, paneW - 0.04, wallX, winMidY, pz, '#b86424');
        } else {
          frostedGlass.addBox(0.025, winH - 0.05, paneW - 0.04, wallX, winMidY, pz);
        }
      }
      // Security rebar grid over front window (matches Photo 2!)
      if (barred) {
        for (const hy of [sillY + 0.38, sillY + 0.78, sillY + 1.18]) {
          metalFrames.addBox(0.02, 0.018, len - 0.08, wallX - T / 2 - 0.03, hy, midZ, '#2c1e16');
        }
        const bars = Math.round(len / 0.28);
        for (let b = 1; b < bars; b++) {
          const bz = startZ + (b / bars) * len;
          metalFrames.addBox(0.018, winH - 0.06, 0.018, wallX - T / 2 - 0.03, winMidY, bz, '#2c1e16');
        }
      }
    };

    // 1. FRONT WALL (X = x0 - T/2)
    // Left of gate: barred industrial window (Z: 38.5 .. 44.3) + corner piers
    plasterWalls.addBox(T, H, 0.5 + T, x0 - T / 2, H / 2, z0 + 0.25 - T / 2);
    addWindowedWallZ(x0 - T / 2, z0 + 0.5, HALINA.GATE_Z_MIN - 0.25, [6], true);
    plasterWalls.addBox(T, H, 0.25, x0 - T / 2, H / 2, HALINA.GATE_Z_MIN - 0.125);
    // Header above gate (Y: 2.85 .. 3.5)
    const gateHeaderH = H - HALINA.GATE_HEIGHT;
    plasterWalls.addBox(
      T,
      gateHeaderH,
      HALINA.GATE_Z_MAX - HALINA.GATE_Z_MIN,
      x0 - T / 2,
      HALINA.GATE_HEIGHT + gateHeaderH / 2,
      (HALINA.GATE_Z_MIN + HALINA.GATE_Z_MAX) / 2
    );
    // Right pier beside gate (Z: 48.8 .. 50.0 + T)
    const rightPierW = z1 + T - HALINA.GATE_Z_MAX;
    plasterWalls.addBox(T, H, rightPierW, x0 - T / 2, H / 2, HALINA.GATE_Z_MAX + rightPierW / 2);
    // Dark brown steel gate frame surround
    metalFrames.addBox(T + 0.05, HALINA.GATE_HEIGHT, 0.09, x0 - T / 2, HALINA.GATE_HEIGHT / 2, HALINA.GATE_Z_MIN, '#4a2e20');
    metalFrames.addBox(T + 0.05, HALINA.GATE_HEIGHT, 0.09, x0 - T / 2, HALINA.GATE_HEIGHT / 2, HALINA.GATE_Z_MAX, '#4a2e20');
    metalFrames.addBox(
      T + 0.05,
      0.09,
      HALINA.GATE_Z_MAX - HALINA.GATE_Z_MIN + 0.1,
      x0 - T / 2,
      HALINA.GATE_HEIGHT,
      (HALINA.GATE_Z_MIN + HALINA.GATE_Z_MAX) / 2,
      '#4a2e20'
    );

    // 2. BACK WALL (X = x1 + T/2) — continuous industrial windows with orange replacement panels
    plasterWalls.addBox(T, H, 0.6 + T, x1 + T / 2, H / 2, z0 + 0.3 - T / 2);
    addWindowedWallZ(x1 + T / 2, z0 + 0.6, z1 - 0.6, [1, 7, 11], false);
    plasterWalls.addBox(T, H, 0.6 + T, x1 + T / 2, H / 2, z1 - 0.3 + T / 2);

    // 3. LEFT WALL (Z = z0 - T/2) — continuous industrial windows
    plasterWalls.addBox(0.5, H, T, x0 + 0.25, H / 2, z0 - T / 2);
    addWindowedWallX(z0 - T / 2, x0 + 0.5, x1 - 0.5, [4, 11]);
    plasterWalls.addBox(0.5, H, T, x1 - 0.25, H / 2, z0 - T / 2);

    // 4. RIGHT WALL (Z = z1 + T/2) — windows + small barred window + greenish side exit door opening (X: 7.2..8.2)
    plasterWalls.addBox(0.6, H, T, x0 + 0.3, H / 2, z1 + T / 2);
    addWindowedWallX(z1 + T / 2, x0 + 0.6, 5.6, [2]);
    // Pier + small barred window next to side door (X: 5.6 .. 7.2)
    plasterWalls.addBox(0.3, H, T, 5.75, H / 2, z1 + T / 2);
    plasterWalls.addBox(1.0, 1.25, T, 6.4, 0.625, z1 + T / 2);
    plasterWalls.addBox(1.0, H - 2.15, T, 6.4, 2.15 + (H - 2.15) / 2, z1 + T / 2);
    frostedGlass.addBox(0.92, 0.84, 0.025, 6.4, 1.7, z1 + T / 2);
    metalFrames.addBox(1.02, 0.05, T + 0.03, 6.4, 1.25, z1 + T / 2, '#4a2e20');
    metalFrames.addBox(1.02, 0.05, T + 0.03, 6.4, 2.15, z1 + T / 2, '#4a2e20');
    for (const bx of [6.1, 6.4, 6.7]) {
      metalFrames.addBox(0.018, 0.88, 0.018, bx, 1.7, z1 + T + 0.02, '#2c1e16');
    }
    plasterWalls.addBox(0.3, H, T, 7.05, H / 2, z1 + T / 2);
    // Header above side exit door (X: 7.2 .. 8.2, Y: 2.1 .. 3.5)
    plasterWalls.addBox(1.0, H - HALINA.SIDE_DOOR_HEIGHT, T, 7.7, HALINA.SIDE_DOOR_HEIGHT + (H - HALINA.SIDE_DOOR_HEIGHT) / 2, z1 + T / 2);
    metalFrames.addBox(0.06, HALINA.SIDE_DOOR_HEIGHT, T + 0.04, HALINA.SIDE_DOOR_X_MIN, HALINA.SIDE_DOOR_HEIGHT / 2, z1 + T / 2, '#3c4f41');
    metalFrames.addBox(0.06, HALINA.SIDE_DOOR_HEIGHT, T + 0.04, HALINA.SIDE_DOOR_X_MAX, HALINA.SIDE_DOOR_HEIGHT / 2, z1 + T / 2, '#3c4f41');
    metalFrames.addBox(1.06, 0.06, T + 0.04, 7.7, HALINA.SIDE_DOOR_HEIGHT, z1 + T / 2, '#3c4f41');
    // Rear right wall past side door (X: 8.2 .. 13.0)
    plasterWalls.addBox(0.4, H, T, 8.4, H / 2, z1 + T / 2);
    addWindowedWallX(z1 + T / 2, 8.6, x1 - 0.5, [3]);
    plasterWalls.addBox(0.5, H, T, x1 - 0.25, H / 2, z1 + T / 2);

    // 5. SHORT DARK ROOF EAVE / FASCIA around the top perimeter
    metalFrames.addBox(HALINA.LENGTH + 0.8, 0.22, 0.35, cx, H + 0.06, z0 - T - 0.08, '#3a261c');
    metalFrames.addBox(HALINA.LENGTH + 0.8, 0.22, 0.35, cx, H + 0.06, z1 + T + 0.08, '#3a261c');
    metalFrames.addBox(0.35, 0.22, HALINA.WIDTH + 0.8, x0 - T - 0.08, H + 0.06, cz, '#3a261c');
    metalFrames.addBox(0.35, 0.22, HALINA.WIDTH + 0.8, x1 + T + 0.08, H + 0.06, cz, '#3a261c');

    // 6. WOODEN PALLETS leaning under the front-left barred window (Photo 2)
    const addPallet = (px: number, pz: number, tiltZ: number, yaw = 0) => {
      // 3 vertical stringers + 5 horizontal deck slats
      for (const sz of [-0.38, 0, 0.38]) {
        metalFrames.addBox(0.08, 0.92, 0.09, px, 0.46, pz + sz, '#b58d58', 0, yaw, tiltZ);
      }
      for (let s = 0; s < 5; s++) {
        const sy = 0.1 + s * 0.2;
        metalFrames.addBox(0.025, 0.11, 0.96, px - 0.045, sy, pz, '#c79f68', 0, yaw, tiltZ);
      }
    };
    addPallet(x0 - T - 0.18, 39.4, -0.18, 0.04);
    addPallet(x0 - T - 0.24, 40.6, -0.22, -0.05);
    addPallet(x0 - T - 0.18, 41.9, -0.16, 0.03);
    addPallet(x0 - T - 0.22, 43.1, -0.2, -0.04);

    // 7. CAST-IRON RIBBED RADIATOR under back wall windows (Photos 1 & 3)
    const radX = x1 - 0.14;
    const radZ = 45.2;
    for (let r = 0; r < 14; r++) {
      const rz = radZ - 0.72 + r * 0.11;
      metalFrames.addBox(0.14, 0.62, 0.055, radX, 0.44, rz, '#d6dadf');
    }
    metalFrames.addCylinder(0.022, 0.022, 1.65, 8, radX, 0.72, radZ, '#bfc5cc', Math.PI / 2, 0, 0);
    metalFrames.addCylinder(0.022, 0.022, 1.65, 8, radX, 0.18, radZ, '#bfc5cc', Math.PI / 2, 0, 0);

    // 8. OVERHEAD SHELF ABOVE SIDE EXIT DOOR (wheels + steering wheel) & LICENSE PLATES on right wall
    metalFrames.addBox(1.5, 0.045, 0.38, 7.7, 2.38, z1 - 0.2, '#8b6540');
    metalFrames.addBox(0.04, 0.26, 0.34, 7.1, 2.25, z1 - 0.2, '#334155');
    metalFrames.addBox(0.04, 0.26, 0.34, 8.3, 2.25, z1 - 0.2, '#334155');
    // 2 alloy wheels on shelf
    for (const wx of [7.35, 7.82]) {
      metalFrames.addCylinder(0.2, 0.2, 0.18, 12, wx, 2.59, z1 - 0.2, '#cbd5e1', Math.PI / 2, 0, 0);
      metalFrames.addCylinder(0.11, 0.11, 0.19, 10, wx, 2.59, z1 - 0.2, '#475569', Math.PI / 2, 0, 0);
    }
    // Steering wheel resting on shelf
    metalFrames.addCylinder(0.16, 0.16, 0.035, 12, 8.22, 2.56, z1 - 0.2, '#1e293b', Math.PI / 2, 0, 0);

    // Row of license plates on right wall (X: 3.0 .. 5.2, Z = z1 - 0.02)
    const plateColors = ['#f8fafc', '#fef08a', '#f8fafc', '#e2e8f0', '#fde047'];
    plateColors.forEach((col, idx) => {
      const px = 2.8 + idx * 0.56;
      metalFrames.addBox(0.46, 0.12, 0.015, px, 2.74, z1 - 0.015, col);
      metalFrames.addBox(0.07, 0.12, 0.018, px - 0.19, 2.74, z1 - 0.016, '#1d4ed8');
    });

    // Foundation: the ground outside falls to 40 cm below the floor
    metalFrames.addBox(HALINA.LENGTH + 2 * T, 0.6, HALINA.WIDTH + 2 * T, cx, -0.31, cz, '#77736b');

    // 9. GREEN CORRUGATED FENCE POSTS (fence sheet rendered separately with corrugated texture)
    for (let fz = 30.0; fz <= z0; fz += 2.0) {
      metalFrames.addBox(0.08, 2.45, 0.08, x0 - 0.05, 1.225, fz, '#2b4738');
    }
    metalFrames.addBox(0.06, 0.06, z0 - 29.8, x0 - 0.05, 0.45, (29.8 + z0) / 2, '#2b4738');
    metalFrames.addBox(0.06, 0.06, z0 - 29.8, x0 - 0.05, 1.95, (29.8 + z0) / 2, '#2b4738');

    // 10. LARGE DECIDUOUS TREE right at the right edge of the entrance gate (Photo 2!)
    const gx = HALINA.GATE_TREE.x;
    const gz = HALINA.GATE_TREE.z;
    // Main trunk + overhanging branches reaching over Halina's gate & roof
    metalFrames.addCylinder(0.28, 0.42, 4.4, 9, gx, 2.2, gz, '#523d2c');
    metalFrames.addCylinder(0.14, 0.22, 3.6, 7, gx + 1.0, 4.2, gz - 1.3, '#523d2c', -0.55, 0, -0.55);
    metalFrames.addCylinder(0.12, 0.18, 3.2, 7, gx - 0.7, 4.3, gz - 1.5, '#523d2c', -0.45, 0, 0.45);
    metalFrames.addCylinder(0.13, 0.2, 3.0, 7, gx + 0.5, 4.5, gz + 0.9, '#523d2c', 0.42, 0, -0.35);

    // Rich overhanging leafy canopy (visible over roof & gate)
    const gateCanopy: Array<[number, number, number, number, string]> = [
      [0, 5.2, 0, 2.2, '#355e2c'],
      [1.3, 4.9, -1.6, 1.9, '#3e6c34'],
      [2.1, 4.7, -3.0, 1.55, '#46763b'],
      [-1.1, 5.1, -1.3, 1.75, '#2f5627'],
      [0.4, 6.2, -0.7, 1.7, '#4d7f41'],
      [1.0, 5.0, 1.2, 1.6, '#39642f'],
      [-1.3, 4.8, 0.9, 1.5, '#335a2a'],
    ];
    for (const [ox, oy, oz, r, col] of gateCanopy) {
      foliage.addSphere(r, 9, 7, gx + ox, oy, gz + oz, col);
    }

    // 11. TALL LANDMARK SPRUCE TREE (ŚWIERK) on the gravel plaza (Photo 4!)
    const sx = HALINA.SPRUCE_TREE.x;
    const sz = HALINA.SPRUCE_TREE.z;
    metalFrames.addCylinder(0.16, 0.34, 4.2, 8, sx, 2.1, sz, '#4c3828');
    // 6 stacked spruce tiers up to ~11.8 m
    const tiers: Array<[number, number, number, string]> = [
      [3.6, 2.9, 2.6, '#264728'],
      [5.3, 2.55, 2.5, '#2d522e'],
      [6.9, 2.15, 2.4, '#244426'],
      [8.4, 1.7, 2.2, '#315933'],
      [9.7, 1.2, 2.0, '#2a4d2b'],
      [10.9, 0.65, 1.8, '#366138'],
    ];
    for (const [ty, rad, th, col] of tiers) {
      foliage.addCylinder(0.08, rad, th, 9, sx, ty, sz, col);
    }

    return {
      plasterWalls: plasterWalls.build(),
      metalFrames: metalFrames.build(),
      frostedGlass: frostedGlass.build(),
      orangeBoards: orangeBoards.build(),
      foliage: foliage.build(),
    };
  }, [H, T, x0, x1, z0, z1, cx, cz]);

  // Hanging ceiling fluorescent/LED positions (3 rows x 3 fixtures)
  const lampPositions = useMemo<Array<[number, number, number]>>(() => {
    const out: Array<[number, number, number]> = [];
    for (const lx of [2.2, 6.2, 10.4]) {
      for (const lz of [40.8, 44.2, 47.6]) {
        out.push([lx, H - 0.28, lz]);
      }
    }
    return out;
  }, [H]);

  const showCeilingLights = cameraMode !== '2d';
  const chillW = HALINA.CHILL_X_MAX - HALINA.CHILL_X_MIN;
  const chillD = HALINA.CHILL_Z_MAX - HALINA.CHILL_Z_MIN;
  const chillCx = (HALINA.CHILL_X_MIN + HALINA.CHILL_X_MAX) / 2;
  const chillCz = (HALINA.CHILL_Z_MIN + HALINA.CHILL_Z_MAX) / 2;

  return (
    <group name="halina-hall" position={[HALINA_PLACE.x, HALINA_PLACE.y - HALL_ELEVATION, HALINA_PLACE.z]} rotation={[0, HALINA_PLACE.rotY, 0]}>
      {/* === BLACK-AND-WHITE CHECKERBOARD WORKSHOP FLOOR === */}
      <mesh
        position={[cx, 0.014, cz]}
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow
        onClick={(e) => {
          e.stopPropagation();
          onBackgroundClick();
        }}
      >
        <planeGeometry args={[HALINA.LENGTH, HALINA.WIDTH]} />
        <meshStandardMaterial map={checkerTex} normalMap={checkerRelief} roughness={0.58} metalness={0.08} />
      </mesh>

      {/* === RAISED CHILL ZONE PLATFORM WITH GREY CARPET === */}
      <mesh position={[chillCx, HALINA.CHILL_ELEVATION / 2 + 0.01, chillCz]} receiveShadow castShadow>
        <boxGeometry args={[chillW, HALINA.CHILL_ELEVATION, chillD]} />
        <meshStandardMaterial map={carpetTex} normalMap={carpetRelief} roughness={0.92} metalness={0.02} />
      </mesh>

      {/* === OSB CLADDING ON CHILL ZONE WALLS + CORNER TV PARTITION === */}
      {/* Front-left OSB wall */}
      <mesh position={[x0 + 0.025, H / 2, chillCz]} receiveShadow>
        <boxGeometry args={[0.03, H - 0.1, chillD]} />
        <meshStandardMaterial
          map={osbTex.map}
          normalMap={osbTex.normalMap}
          normalScale={normalScales.osb}
          roughnessMap={osbTex.roughnessMap}
          roughness={0.85}
        />
      </mesh>
      {/* Left OSB wall */}
      <mesh position={[chillCx, H / 2, z0 + 0.025]} receiveShadow>
        <boxGeometry args={[chillW, H - 0.1, 0.03]} />
        <meshStandardMaterial
          map={osbTex.map}
          normalMap={osbTex.normalMap}
          normalScale={normalScales.osb}
          roughnessMap={osbTex.roughnessMap}
          roughness={0.85}
        />
      </mesh>
      {/* Short OSB corner partition wall at back of chill zone (for TV & microwave) */}
      <mesh position={[HALINA.CHILL_X_MAX - 0.07, 1.35, z0 + 1.08]} castShadow receiveShadow>
        <boxGeometry args={[0.14, 2.7, 2.15]} />
        <meshStandardMaterial
          map={osbTex.map}
          normalMap={osbTex.normalMap}
          normalScale={normalScales.osb}
          roughnessMap={osbTex.roughnessMap}
          roughness={0.85}
        />
      </mesh>

      {/* === GREEN CORRUGATED METAL FENCE ADJOINING LEFT SIDE OF HALINA === */}
      <mesh position={[x0 - 0.08, 1.18, (29.8 + z0) / 2]} castShadow receiveShadow>
        <boxGeometry args={[0.04, 2.36, z0 - 29.8]} />
        <meshStandardMaterial
          map={fenceTex.map}
          normalMap={fenceTex.normalMap}
          normalScale={normalScales.corrugated}
          roughnessMap={fenceTex.roughnessMap}
          color="#3d6b52"
          roughness={0.78}
          metalness={0.28}
        />
      </mesh>

      {/* === AGED BEIGE-YELLOWISH PLASTER EXTERIOR WALLS === */}
      <mesh geometry={geoms.plasterWalls} castShadow receiveShadow>
        <meshStandardMaterial map={plasterTex} normalMap={plasterRelief} roughness={0.92} metalness={0.04} />
      </mesh>

      {/* === DARK BROWN METAL FRAMES, PALLETS, RADIATOR, SHELF, PLATES, TREE TRUNKS === */}
      <mesh geometry={geoms.metalFrames} castShadow receiveShadow>
        <meshStandardMaterial color="#ffffff" vertexColors roughness={0.76} metalness={0.26} />
      </mesh>

      {/* === ORANGE-BROWN PLYWOOD WINDOW REPLACEMENT PANELS === */}
      <mesh geometry={geoms.orangeBoards} receiveShadow>
        <meshStandardMaterial color="#ffffff" vertexColors roughness={0.86} metalness={0.04} />
      </mesh>

      {/* === MILKY / FROSTED INDUSTRIAL WINDOW GLASS === */}
      <mesh geometry={geoms.frostedGlass}>
        <meshPhysicalMaterial
          color="#e5e8e2"
          transparent
          opacity={0.62}
          roughness={0.58}
          metalness={0.05}
        />
      </mesh>

      {/* === TREE CANOPIES (GATE DECIDUOUS TREE + TALL SPRUCE) === */}
      <mesh geometry={geoms.foliage} castShadow receiveShadow>
        <meshStandardMaterial color="#ffffff" vertexColors roughness={0.88} />
      </mesh>

      {/* === INTERACTIVE ANIMATED SECTIONAL OVERHEAD GATE === */}
      <HalinaSectionalGate gateOpen={gateOpen} onToggleGate={onToggleGate} />

      {/* === INTERACTIVE GREENISH SIDE EXIT DOOR (RIGHT WALL) === */}
      <group
        position={[HALINA.SIDE_DOOR_X_MIN, 0, z1 + T * 0.5]}
        rotation={[0, sideDoorOpen || gateOpen ? 1.45 : 0, 0]}
        onClick={(e) => {
          e.stopPropagation();
          setSideDoorOpen((v) => !v);
        }}
      >
        <mesh position={[0.48, HALINA.SIDE_DOOR_HEIGHT / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.96, HALINA.SIDE_DOOR_HEIGHT - 0.04, 0.055]} />
          <meshStandardMaterial color="#5d7a64" roughness={0.72} metalness={0.22} />
        </mesh>
        {/* Door handle */}
        <mesh position={[0.84, 1.02, 0.05]}>
          <boxGeometry args={[0.14, 0.03, 0.05]} />
          <meshStandardMaterial color="#cbd5e1" metalness={0.8} roughness={0.25} />
        </mesh>
        <mesh position={[0.84, 1.02, -0.05]}>
          <boxGeometry args={[0.14, 0.03, 0.05]} />
          <meshStandardMaterial color="#cbd5e1" metalness={0.8} roughness={0.25} />
        </mesh>
      </group>

      {/* === HANGING HKS BANNER OVER THE 2-POST LIFT === */}
      {showCeilingLights && (
        <group position={[5.5, 3.02, 46.2]}>
          <mesh rotation={[0, -Math.PI / 2, 0]}>
            <planeGeometry args={[2.5, 0.65]} />
            <meshStandardMaterial
              map={hksBannerTex}
              normalMap={bannerDepth.normalMap}
              normalScale={normalScales.banner}
              roughnessMap={bannerDepth.roughnessMap}
              roughness={0.88}
              side={THREE.DoubleSide}
            />
          </mesh>
        </group>
      )}

      {/* === CEILING GRID PLANE (ONE-SIDED: INVISIBLE FROM ABOVE IN 3D/2D!) === */}
      <mesh position={[cx, H, cz]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[HALINA.LENGTH, HALINA.WIDTH]} />
        <meshStandardMaterial
          map={ceilingTex}
          normalMap={ceilingRelief}
          roughness={0.88}
          metalness={0.04}
          side={THREE.FrontSide}
        />
      </mesh>

      {/* === HANGING FLUORESCENT / LED FIXTURES === */}
      {showCeilingLights && <HalinaCeilingLamps positions={lampPositions} rayTracing={rayTracing} />}

      {/* === SLIGHTLY PITCHED EXTERIOR ROOF (VISIBLE ONLY IN WALKTHROUGH, HIDDEN IN 3D/2D!) === */}
      {cameraMode === 'walkthrough' && (
        <mesh
          position={[cx, H + 0.24, cz]}
          rotation={[0, 0, -0.035]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[HALINA.LENGTH + 0.9, 0.14, HALINA.WIDTH + 0.9]} />
          <meshStandardMaterial
            map={roofTex.map}
            normalMap={roofTex.normalMap}
            normalScale={normalScales.corrugated}
            roughnessMap={roofTex.roughnessMap}
            color="#4a4e54"
            roughness={0.86}
            metalness={0.25}
          />
        </mesh>
      )}

      {/* === ZONE LABELS (3D / 2D PLANNING MODES) === */}
      {showLabels && cameraMode !== 'walkthrough' && (
        <group>
          <SpriteLabel
            position={[cx, 0.35, z0 - 0.9]}
            text="HALINA (STARA HALA)"
            subtext="14,0 × 12,0 m"
            variant="zone-workshop"
            height={0.5}
          />
          <SpriteLabel
            position={[chillCx, 0.32, chillCz]}
            text="STREFA CHILL"
            subtext="podest + OSB"
            variant="zone-office"
            height={0.38}
          />
          <SpriteLabel
            position={[x0 - 0.8, 0.32, (HALINA.GATE_Z_MIN + HALINA.GATE_Z_MAX) / 2]}
            text="BRAMA 4,2 × 2,85 m"
            variant="zone-gate"
            height={0.4}
          />
        </group>
      )}
    </group>
  );
});
