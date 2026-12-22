import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { CameraMode, HALL } from '../types';
import { MergedGeometryBuilder } from '../utils/meshMerge';
import {
  createConcreteFloorTextures,
  createRibbedWallTextures,
  getBrushedMetalTextures,
  getCeramicTileTextures,
} from '../utils/textures';
import {
  BannerId,
  createPitboxBannerDepthMaps,
  createPitboxBannerTexture,
} from '../utils/bannerTextures';
import { ExteriorYard } from './ExteriorYard';
import { PopeClock } from './PopeClock';
import { SmartReflectorFloor } from './SmartReflectorFloor';
import { SpriteLabel } from './ui/SpriteLabel';

interface HallProps {
  showGrid: boolean;
  showLabels: boolean;
  gateOpen: boolean;
  rayTracing: boolean;
  cameraMode: CameraMode;
  onBackgroundClick: () => void;
}

const SHARED_UNIT_PLANE = new THREE.PlaneGeometry(1, 1);

/** Instanced ceiling LED luminaires: collapses 21 fixtures (84 draw calls) into just 3 GPU draw calls */
const InstancedLedFixtures: React.FC<{
  fixtures: Array<{ pos: [number, number, number]; rotY?: number }>;
  rayTracing: boolean;
}> = React.memo(({ fixtures, rayTracing }) => {
  const housingRef = useRef<THREE.InstancedMesh>(null);
  const endCapsRef = useRef<THREE.InstancedMesh>(null);
  const diffuserRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const housing = housingRef.current;
    const endCaps = endCapsRef.current;
    const diffuser = diffuserRef.current;
    if (!housing || !endCaps || !diffuser) return;

    const dummy = new THREE.Object3D();
    fixtures.forEach((f, i) => {
      const [x, y, z] = f.pos;
      const ry = f.rotY ?? 0;
      const cosR = Math.cos(ry);
      const sinR = Math.sin(ry);

      // Aluminum housing
      dummy.position.set(x, y + 0.028, z);
      dummy.rotation.set(0, ry, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      housing.setMatrixAt(i, dummy.matrix);

      // Opal diffuser lens
      dummy.position.set(x, y - 0.002, z);
      dummy.updateMatrix();
      diffuser.setMatrixAt(i, dummy.matrix);

      // Two polycarbonate end-caps at local ±0.775 along X
      for (let side = 0; side < 2; side++) {
        const lx = side === 0 ? -0.775 : 0.775;
        dummy.position.set(x + lx * cosR, y + 0.015, z - lx * sinR);
        dummy.updateMatrix();
        endCaps.setMatrixAt(i * 2 + side, dummy.matrix);
      }
    });

    housing.instanceMatrix.needsUpdate = true;
    endCaps.instanceMatrix.needsUpdate = true;
    diffuser.instanceMatrix.needsUpdate = true;
  }, [fixtures]);

  return (
    <group>
      <instancedMesh ref={housingRef} args={[undefined, undefined, fixtures.length]}>
        <boxGeometry args={[1.56, 0.042, 0.145]} />
        <meshStandardMaterial color="#cfd6df" metalness={0.52} roughness={0.38} />
      </instancedMesh>
      <instancedMesh ref={endCapsRef} args={[undefined, undefined, fixtures.length * 2]}>
        <boxGeometry args={[0.026, 0.048, 0.15]} />
        <meshStandardMaterial color="#475569" roughness={0.5} metalness={0.3} />
      </instancedMesh>
      <instancedMesh ref={diffuserRef} args={[undefined, undefined, fixtures.length]}>
        <boxGeometry args={[1.48, 0.024, 0.112]} />
        <meshStandardMaterial
          color="#ffffff"
          emissive="#f5f9ff"
          emissiveIntensity={rayTracing ? 2.85 : 2.25}
          toneMapped={false}
        />
      </instancedMesh>
    </group>
  );
});

const PARTITION_BANNER_ROWS: Array<{
  front: Array<{ id: BannerId; z: number; w: number }>;
  back: Array<{ id: BannerId; z: number; w: number }>;
}> = [
  {
    front: [
      { id: '326power', z: 1.44, w: 2.74 },
      { id: 'bride', z: 4.31, w: 2.74 },
      { id: 'nightride', z: 7.25, w: 2.86 },
      { id: 'driftworks', z: 10.62, w: 3.35 },
    ],
    back: [
      { id: 'work', z: 1.44, w: 2.74 },
      { id: 'bmw_m', z: 4.31, w: 2.74 },
      { id: 'option', z: 7.25, w: 2.86 },
      { id: 'mazdaspeed', z: 10.19, w: 2.74 },
      { id: 'nardi', z: 13.06, w: 2.74 },
    ],
  },
  {
    front: [
      { id: 'tomei', z: 1.44, w: 2.74 },
      { id: 'bmw_m', z: 4.31, w: 2.74 },
      { id: 'ebisu', z: 7.25, w: 2.86 },
      { id: 'mazdaspeed', z: 10.19, w: 2.74 },
      { id: 'recaro', z: 13.06, w: 2.74 },
    ],
    back: [
      { id: 'nismo', z: 1.44, w: 2.74 },
      { id: 'greddy', z: 4.31, w: 2.74 },
      { id: 'hks', z: 7.25, w: 2.86 },
      { id: '326power', z: 10.19, w: 2.74 },
      { id: 'work', z: 13.06, w: 2.74 },
    ],
  },
  {
    front: [
      { id: 'recaro', z: 1.44, w: 2.74 },
      { id: 'driftworks', z: 4.31, w: 2.74 },
      { id: 'japfest', z: 7.25, w: 2.86 },
      { id: 'option', z: 10.19, w: 2.74 },
      { id: 'nardi', z: 13.06, w: 2.74 },
    ],
    back: [
      { id: 'sti', z: 1.44, w: 2.74 },
      { id: 'mazdaspeed', z: 4.31, w: 2.74 },
      { id: 'advan', z: 7.25, w: 2.86 },
      { id: 'bmw_m', z: 10.19, w: 2.74 },
      { id: 'sti', z: 13.06, w: 2.74 },
    ],
  },
];

const ALL_BANNER_IDS: BannerId[] = [
  'nightride', 'ebisu', 'japfest', '326power', 'option', 'hks',
  'advan', 'greddy', 'bride', 'nismo', 'sti', 'mazdaspeed',
  'work', 'tomei', 'recaro', 'nardi', 'driftworks', 'bmw_m',
];

export const Hall: React.FC<HallProps> = React.memo(({
  showGrid,
  showLabels,
  gateOpen,
  rayTracing,
  cameraMode,
  onBackgroundClick,
}) => {
  const floorMeshRef = useRef<THREE.Mesh>(null);
  const extT = 0.25;
  const H = HALL.HEIGHT;

  const wallTexLong = useMemo(() => createRibbedWallTextures(20, 1), []);
  const wallTexShort = useMemo(() => createRibbedWallTextures(6, 1), []);
  const wallTexCeiling = useMemo(() => createRibbedWallTextures(18, 8), []);
  const floorTex = useMemo(() => createConcreteFloorTextures(), []);
  const bannerDepth = useMemo(() => createPitboxBannerDepthMaps(), []);
  const officeTileTex = useMemo(() => getCeramicTileTextures(6, 5), []);
  const wcTileTex = useMemo(() => getCeramicTileTextures(3, 3), []);
  const gateMetalTex = useMemo(() => getBrushedMetalTextures(2, 3), []);

  const normalScales = useMemo(
    () => ({
      wall: new THREE.Vector2(0.95, 0.95),
      ceiling: new THREE.Vector2(0.75, 0.75),
      floorRtx: new THREE.Vector2(0.55, 0.55),
      floorStd: new THREE.Vector2(0.78, 0.78),
      banner: new THREE.Vector2(1.05, 1.05),
      tile: new THREE.Vector2(0.85, 0.85),
      gate: new THREE.Vector2(0.65, 0.65),
    }),
    []
  );

  // Shared memoized wall & gate materials (reused across all ~25 wall segments instead of 25 separate instances!)
  const sharedMaterials = useMemo(() => {
    const wallLong = new THREE.MeshStandardMaterial({
      map: wallTexLong.map,
      normalMap: wallTexLong.normalMap,
      normalScale: normalScales.wall,
      roughnessMap: wallTexLong.roughnessMap,
      color: '#f7f9fc',
      roughness: 0.86,
      metalness: 0.05,
    });
    const wallShort = new THREE.MeshStandardMaterial({
      map: wallTexShort.map,
      normalMap: wallTexShort.normalMap,
      normalScale: normalScales.wall,
      roughnessMap: wallTexShort.roughnessMap,
      color: '#f7f9fc',
      roughness: 0.86,
      metalness: 0.05,
    });
    const gateLeaf = new THREE.MeshStandardMaterial({
      map: gateMetalTex.map,
      normalMap: gateMetalTex.normalMap,
      normalScale: normalScales.gate,
      roughnessMap: gateMetalTex.roughnessMap,
      color: '#e5e9ef',
      roughness: 0.78,
      metalness: 0.28,
    });
    const trimVC = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.48,
      metalness: 0.35,
    });
    const glass = new THREE.MeshPhysicalMaterial({
      color: '#c8e3f8',
      transparent: true,
      opacity: 0.38,
      roughness: 0.08,
      metalness: 0.1,
    });

    // 18 shared banner materials (reused across all 31 pitbox banners!)
    const banners = {} as Record<BannerId, THREE.MeshStandardMaterial>;
    for (const id of ALL_BANNER_IDS) {
      banners[id] = new THREE.MeshStandardMaterial({
        map: createPitboxBannerTexture(id),
        normalMap: bannerDepth.normalMap,
        normalScale: normalScales.banner,
        roughnessMap: bannerDepth.roughnessMap,
        roughness: 0.92,
        metalness: 0.04,
      });
    }

    return { wallLong, wallShort, gateLeaf, trimVC, glass, banners };
  }, [wallTexLong, wallTexShort, gateMetalTex, bannerDepth, normalScales]);

  // Merge all ~75 static architectural trims, frames, plinths, bollards, fire extinguishers, WC fixtures & 400V panel into 2 draw calls!
  const staticDetailGeoms = useMemo(() => {
    const details = new MergedGeometryBuilder();
    const windowsGlass = new MergedGeometryBuilder({ vertexColors: false, keepUv: false });

    // Helper: PVC industrial window frames & glass
    const addWindow = (wx: number, wy: number, wz: number, width: number, height: number) => {
      const frameT = 0.07;
      const depth = 0.16;
      // Rotated Y = PI/2 so window spans along Z
      details.addBox(depth, frameT, width, wx, wy + height / 2 - frameT / 2, wz, '#edf1f5');
      details.addBox(depth, frameT, width, wx, wy - height / 2 + frameT / 2, wz, '#edf1f5');
      details.addBox(depth, height, frameT, wx, wy, wz - width / 2 + frameT / 2, '#edf1f5');
      details.addBox(depth, height, frameT, wx, wy, wz + width / 2 - frameT / 2, '#edf1f5');
      details.addBox(depth * 0.8, height - frameT * 2, 0.05, wx, wy, wz, '#edf1f5');
      windowsGlass.addBox(0.02, height - frameT * 2, width - frameT * 2, wx, wy, wz);
    };
    addWindow(-extT / 2, 1.8, 2.5, 2.0, 1.4);
    addWindow(-extT / 2, 1.8, 12.3, 1.8, 1.4);

    // Entry gate frame & yellow safety bollards
    details.addBox(0.12, 3.0, 0.08, 0.02, 1.5, 5.79, '#3c434c');
    details.addBox(0.12, 3.0, 0.08, 0.02, 1.5, 8.71, '#3c434c');
    details.addBox(0.12, 0.08, 3.0, 0.02, 2.98, 7.25, '#3c434c');
    details.addCylinder(0.055, 0.055, 0.9, 10, 0.1, 0.45, 5.65, '#eab308');
    details.addCylinder(0.055, 0.055, 0.9, 10, 0.1, 0.45, 8.85, '#eab308');

    // Partition lintel trims, steel floor-track plinths, and corridor corner guards
    for (const p of HALL.PARTITIONS) {
      const cx = (p.xMin + p.xMax) / 2;
      const t = p.xMax - p.xMin;
      details.addBox(t + 0.01, 0.03, 3.0, cx, HALL.LINTEL_Y_MIN + 0.015, 7.25, '#dce2ea');
      details.addBox(t + 0.018, 0.09, HALL.CORRIDOR_Z_MIN + 0.01, cx, 0.045, HALL.CORRIDOR_Z_MIN / 2, '#334155');
      details.addBox(
        t + 0.018,
        0.09,
        HALL.WIDTH - HALL.CORRIDOR_Z_MAX + 0.01,
        cx,
        0.045,
        HALL.CORRIDOR_Z_MAX + (HALL.WIDTH - HALL.CORRIDOR_Z_MAX) / 2,
        '#334155'
      );
      details.addBox(t + 0.022, HALL.LINTEL_Y_MIN, 0.032, cx, HALL.LINTEL_Y_MIN / 2, HALL.CORRIDOR_Z_MIN, '#475569');
      details.addBox(t + 0.022, HALL.LINTEL_Y_MIN, 0.032, cx, HALL.LINTEL_Y_MIN / 2, HALL.CORRIDOR_Z_MAX, '#475569');
    }

    // Perimeter floor-track plinths
    details.addBox(HALL.LENGTH, 0.09, 0.02, HALL.LENGTH / 2, 0.045, 0.008, '#334155');
    details.addBox(HALL.LENGTH, 0.09, 0.02, HALL.LENGTH / 2, 0.045, HALL.WIDTH - 0.008, '#334155');
    details.addBox(0.02, 0.09, HALL.WIDTH, HALL.LENGTH - 0.008, 0.045, HALL.WIDTH / 2, '#334155');

    // Biuro door frame + ajar door
    details.addBox(0.06, 2.1, 0.18, 3.13, 1.05, 10.575, '#d4dbe3');
    details.addBox(0.06, 2.1, 0.18, 3.97, 1.05, 10.575, '#d4dbe3');
    const bAng = 0.72;
    const bCos = Math.cos(bAng);
    const bSin = Math.sin(bAng);
    details.addBox(0.82, 2.06, 0.045, 3.94 - 0.41 * bCos, 1.03, 10.62 + 0.41 * bSin, '#ffffff', 0, bAng, 0);

    // WC door frame + ajar door + fixtures
    details.addBox(0.06, 2.1, 0.18, 5.28, 1.05, 12.575, '#d4dbe3');
    details.addBox(0.06, 2.1, 0.18, 6.12, 1.05, 12.575, '#d4dbe3');
    details.addBox(0.78, 2.06, 0.045, 6.09 - 0.39 * bCos, 1.03, 12.62 + 0.39 * bSin, '#ffffff', 0, bAng, 0);
    details.addCylinder(0.18, 0.15, 0.42, 12, 5.6, 0.22, 14.05, '#f8fafc');
    details.addBox(0.38, 0.42, 0.18, 5.6, 0.56, 14.26, '#f8fafc');
    details.addBox(0.38, 0.14, 0.48, 4.88, 0.82, 13.8, '#f8fafc');

    // 2 Fire extinguishers
    const addExtinguisher = (x: number, y: number, z: number, dirX: 1 | -1) => {
      details.addBox(0.008, 0.16, 0.16, x - dirX * 0.065, y + 0.56, z, '#dc2626');
      details.addBox(0.004, 0.09, 0.09, x - dirX * 0.059, y + 0.56, z, '#f8fafc');
      details.addCylinder(0.072, 0.072, 0.44, 10, x, y, z, '#dc2626');
      details.addSphere(0.072, 10, 6, x, y + 0.22, z, '#dc2626', 0, Math.PI * 2, 0, Math.PI / 2);
      details.addCylinder(0.02, 0.022, 0.06, 8, x, y + 0.31, z, '#d4af37');
      details.addBox(0.02, 0.016, 0.09, x, y + 0.34, z - dirX * 0.03, '#111827');
      details.addCylinder(0.012, 0.012, 0.36, 6, x + dirX * 0.02, y + 0.08, z + dirX * 0.07, '#111827');
    };
    addExtinguisher(0.095, 1.05, 5.42, 1);
    addExtinguisher(12.31, 1.05, 5.45, -1);

    // 400V electrical distribution cabinet + sockets right of gate
    details.addBox(0.18, 0.68, 0.48, 0.09, 1.48, 9.35, '#cbd5e1');
    details.addBox(0.025, 0.07, 0.07, 0.188, 1.42, 9.23, '#dc2626');
    details.addBox(0.015, 0.08, 0.08, 0.184, 1.62, 9.35, '#facc15');
    details.addCylinder(0.036, 0.036, 0.08, 10, 0.13, 1.04, 9.45, '#dc2626', 0, 0, Math.PI / 2);
    details.addCylinder(0.032, 0.032, 0.08, 10, 0.13, 1.04, 9.27, '#2563eb', 0, 0, Math.PI / 2);

    // Overhead cable tray + compressed-air line + 12 ceiling suspension brackets (only shown when ceiling lights visible)
    const overhead = new MergedGeometryBuilder();
    overhead.addBox(HALL.LENGTH - 0.3, 0.036, 0.14, HALL.LENGTH / 2, H - 0.045, 6.08, '#94a3b8');
    overhead.addCylinder(0.022, 0.022, HALL.LENGTH - 0.3, 8, HALL.LENGTH / 2, H - 0.048, 8.42, '#2563eb', 0, 0, Math.PI / 2);
    for (const bx of [3.5, 7.5, 11.5, 15.5, 19.5, 22.8]) {
      overhead.addBox(0.024, 0.048, 0.16, bx, H - 0.024, 6.08, '#64748b');
      overhead.addBox(0.024, 0.052, 0.05, bx, H - 0.026, 8.42, '#64748b');
    }

    // Gate leaf trim (reused symmetrically for both leaves!)
    const buildGateTrim = (dirZ: 1 | -1) => {
      const b = new MergedGeometryBuilder();
      b.addBox(0.095, 2.94, 0.05, 0, 1.48, dirZ * 0.02, '#475569');
      b.addBox(0.095, 2.94, 0.05, 0, 1.48, dirZ * 1.43, '#475569');
      b.addBox(0.05, 0.22, 0.035, 0.07, 1.15, dirZ * 1.32, '#1f2937');
      b.addBox(0.05, 0.22, 0.035, -0.07, 1.15, dirZ * 1.32, '#1f2937');
      for (const hy of [0.45, 1.5, 2.55]) {
        b.addCylinder(0.025, 0.025, 0.14, 8, -0.04, hy, dirZ * 0.02, '#334155');
      }
      return b.build();
    };

    return {
      detailsGeom: details.build(),
      windowsGlassGeom: windowsGlass.build(),
      overheadGeom: overhead.build(),
      gateTrimLeftGeom: buildGateTrim(1),
      gateTrimRightGeom: buildGateTrim(-1),
    };
  }, [extT, H]);

  // Build crisp 1 m measurement grid geometry (1 m minor + 5 m major)
  const { minorGridGeom, majorGridGeom } = useMemo(() => {
    const minorVerts: number[] = [];
    const majorVerts: number[] = [];
    const y = 0.019;

    for (let x = 0; x <= HALL.LENGTH + 0.001; x += 1) {
      const target = x % 5 === 0 ? majorVerts : minorVerts;
      target.push(x, y, 0, x, y, HALL.WIDTH);
    }
    for (let z = 0; z <= HALL.WIDTH + 0.001; z += 1) {
      const target = z % 5 === 0 ? majorVerts : minorVerts;
      target.push(0, y, z, HALL.LENGTH, y, z);
    }
    majorVerts.push(0, y, HALL.WIDTH, HALL.LENGTH, y, HALL.WIDTH);

    const minorG = new THREE.BufferGeometry();
    minorG.setAttribute('position', new THREE.Float32BufferAttribute(minorVerts, 3));
    const majorG = new THREE.BufferGeometry();
    majorG.setAttribute('position', new THREE.Float32BufferAttribute(majorVerts, 3));
    return { minorGridGeom: minorG, majorGridGeom: majorG };
  }, []);

  // LED positions across bays, corridor, workshop, Biuro & WC
  const ledFixtures: Array<{ pos: [number, number, number]; rotY?: number }> = useMemo(() => {
    const list: Array<{ pos: [number, number, number]; rotY?: number }> = [];
    const y = HALL.HEIGHT - 0.04;

    for (const bay of HALL.BAYS) {
      const cx = (bay.xMin + bay.xMax) / 2;
      const cz = (bay.zMin + bay.zMax) / 2;
      list.push({ pos: [cx - 1.35, y, cz], rotY: Math.PI / 2 });
      list.push({ pos: [cx + 1.35, y, cz], rotY: Math.PI / 2 });
    }
    for (const x of [3.3, 9.7, 15.5, 21.3]) {
      list.push({ pos: [x, y, 7.25], rotY: 0 });
    }
    list.push({ pos: [2.1, y, 2.85], rotY: Math.PI / 2 });
    list.push({ pos: [4.8, y, 2.85], rotY: Math.PI / 2 });
    list.push({ pos: [2.25, y, 12.5], rotY: 0 });
    list.push({ pos: [5.6, y, 13.5], rotY: 0 });
    list.push({ pos: [5.6, y, 10.6], rotY: Math.PI / 2 });

    return list;
  }, []);

  const showCeilingLights = cameraMode !== '2d';

  return (
    <group>
      {/* === INDUSTRIAL CONCRETE FLOOR (exact 24.0 x 14.5 m) — Smart planar reflections when Ray Tracing is ON === */}
      <mesh
        ref={floorMeshRef}
        position={[HALL.LENGTH / 2, 0, HALL.WIDTH / 2]}
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow
        onClick={(e) => {
          e.stopPropagation();
          onBackgroundClick();
        }}
      >
        <planeGeometry args={[HALL.LENGTH, HALL.WIDTH]} />
        {rayTracing && cameraMode !== '2d' ? (
          <SmartReflectorFloor
            key="rtx-floor"
            floorTex={floorTex}
            normalScale={normalScales.floorRtx}
            meshRef={floorMeshRef}
          />
        ) : (
          <meshStandardMaterial
            key="std-floor"
            map={floorTex.map}
            normalMap={floorTex.normalMap}
            normalScale={normalScales.floorStd}
            roughnessMap={floorTex.roughnessMap}
            roughness={0.82}
            metalness={0.08}
            color="#b2b7bd"
          />
        )}
      </mesh>

      {/* Biuro (18 m²) floor finish */}
      <mesh position={[2.25, 0.003, 12.575]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[4.5, 3.85]} />
        <meshStandardMaterial
          map={officeTileTex.map}
          normalMap={officeTileTex.normalMap}
          normalScale={normalScales.tile}
          roughnessMap={officeTileTex.roughnessMap}
          color="#d5dce3"
          roughness={0.72}
          metalness={0.06}
        />
      </mesh>

      {/* WC floor finish */}
      <mesh position={[5.625, 0.003, 13.575]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[1.95, 1.85]} />
        <meshStandardMaterial
          map={wcTileTex.map}
          normalMap={wcTileTex.normalMap}
          normalScale={normalScales.tile}
          roughnessMap={wcTileTex.roughnessMap}
          color="#e2ebf3"
          roughness={0.62}
          metalness={0.06}
        />
      </mesh>

      {/* Exterior Smardzów yard */}
      <ExteriorYard
        showLabels={showLabels}
        cameraMode={cameraMode}
        onBackgroundClick={onBackgroundClick}
      />

      {/* Corridor safety boundary lines */}
      <mesh position={[HALL.LENGTH / 2, 0.004, HALL.CORRIDOR_Z_MIN]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[HALL.LENGTH, 0.06]} />
        <meshBasicMaterial color="#e0b83a" transparent opacity={0.55} />
      </mesh>
      <mesh position={[HALL.LENGTH / 2, 0.004, HALL.CORRIDOR_Z_MAX]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[HALL.LENGTH, 0.06]} />
        <meshBasicMaterial color="#e0b83a" transparent opacity={0.55} />
      </mesh>

      {/* Toggleable 1 m measurement grid */}
      {showGrid && (
        <group>
          <lineSegments geometry={minorGridGeom}>
            <lineBasicMaterial color="#3b4c63" transparent opacity={0.3} />
          </lineSegments>
          <lineSegments geometry={majorGridGeom}>
            <lineBasicMaterial color="#1d4ed8" transparent opacity={0.52} />
          </lineSegments>
        </group>
      )}

      {/* === EXTERIOR WALLS (sharing 2 memoized PBR materials) === */}
      <mesh position={[HALL.LENGTH / 2, H / 2, -extT / 2]} material={sharedMaterials.wallLong} receiveShadow castShadow>
        <boxGeometry args={[HALL.LENGTH + extT * 2, H, extT]} />
      </mesh>
      <mesh position={[HALL.LENGTH / 2, H / 2, HALL.WIDTH + extT / 2]} material={sharedMaterials.wallLong} receiveShadow castShadow>
        <boxGeometry args={[HALL.LENGTH + extT * 2, H, extT]} />
      </mesh>
      <mesh position={[HALL.LENGTH + extT / 2, H / 2, HALL.WIDTH / 2]} material={sharedMaterials.wallLong} receiveShadow castShadow>
        <boxGeometry args={[extT, H, HALL.WIDTH]} />
      </mesh>

      {/* Left wall (X = 0) */}
      <mesh position={[-extT / 2, H / 2, 0.75]} material={sharedMaterials.wallShort} receiveShadow castShadow>
        <boxGeometry args={[extT, H, 1.5]} />
      </mesh>
      <mesh position={[-extT / 2, 0.55, 2.5]} material={sharedMaterials.wallShort} receiveShadow>
        <boxGeometry args={[extT, 1.1, 2.0]} />
      </mesh>
      <mesh position={[-extT / 2, 3.1, 2.5]} material={sharedMaterials.wallShort} receiveShadow>
        <boxGeometry args={[extT, 1.2, 2.0]} />
      </mesh>
      <mesh position={[-extT / 2, H / 2, (3.5 + 5.75) / 2]} material={sharedMaterials.wallShort} receiveShadow castShadow>
        <boxGeometry args={[extT, H, 5.75 - 3.5]} />
      </mesh>
      <mesh position={[-extT / 2, 3.35, 7.25]} material={sharedMaterials.wallShort} receiveShadow castShadow>
        <boxGeometry args={[extT, 0.7, 3.0]} />
      </mesh>
      <mesh position={[-extT / 2, H / 2, (8.75 + 11.4) / 2]} material={sharedMaterials.wallShort} receiveShadow castShadow>
        <boxGeometry args={[extT, H, 11.4 - 8.75]} />
      </mesh>
      <mesh position={[-extT / 2, 0.55, 12.3]} material={sharedMaterials.wallShort} receiveShadow>
        <boxGeometry args={[extT, 1.1, 1.8]} />
      </mesh>
      <mesh position={[-extT / 2, 3.1, 12.3]} material={sharedMaterials.wallShort} receiveShadow>
        <boxGeometry args={[extT, 1.2, 1.8]} />
      </mesh>
      <mesh position={[-extT / 2, H / 2, (13.2 + 14.5) / 2]} material={sharedMaterials.wallShort} receiveShadow castShadow>
        <boxGeometry args={[extT, H, 14.5 - 13.2]} />
      </mesh>

      {/* Double-leaf outward-swinging garage gate (6 draw calls total) */}
      <group position={[-0.06, 0, 5.79]} rotation={[0, gateOpen ? -1.78 : 0, 0]}>
        <mesh position={[0, 1.48, 0.725]} material={sharedMaterials.gateLeaf} castShadow receiveShadow>
          <boxGeometry args={[0.08, 2.94, 1.44]} />
        </mesh>
        <mesh geometry={staticDetailGeoms.gateTrimLeftGeom} material={sharedMaterials.trimVC} />
        <mesh position={[0, 2.1, 0.725]} material={sharedMaterials.glass}>
          <boxGeometry args={[0.095, 0.42, 0.92]} />
        </mesh>
      </group>
      <group position={[-0.06, 0, 8.71]} rotation={[0, gateOpen ? 1.78 : 0, 0]}>
        <mesh position={[0, 1.48, -0.725]} material={sharedMaterials.gateLeaf} castShadow receiveShadow>
          <boxGeometry args={[0.08, 2.94, 1.44]} />
        </mesh>
        <mesh geometry={staticDetailGeoms.gateTrimRightGeom} material={sharedMaterials.trimVC} />
        <mesh position={[0, 2.1, -0.725]} material={sharedMaterials.glass}>
          <boxGeometry args={[0.095, 0.42, 0.92]} />
        </mesh>
      </group>

      {/* === 3 PARTITION WALLS + CORRIDOR LINTELS + PITBOX BANNERS (zero vertex displacement!) === */}
      {HALL.PARTITIONS.map((p, idx) => {
        const cx = (p.xMin + p.xMax) / 2;
        const t = p.xMax - p.xMin;
        const lintelY = (HALL.LINTEL_Y_MIN + HALL.LINTEL_Y_MAX) / 2;
        const row = PARTITION_BANNER_ROWS[idx];
        return (
          <group key={idx}>
            <mesh position={[cx, H / 2, HALL.CORRIDOR_Z_MIN / 2]} material={sharedMaterials.wallShort} castShadow receiveShadow>
              <boxGeometry args={[t, H, HALL.CORRIDOR_Z_MIN]} />
            </mesh>
            <mesh
              position={[cx, H / 2, HALL.CORRIDOR_Z_MAX + (HALL.WIDTH - HALL.CORRIDOR_Z_MAX) / 2]}
              material={sharedMaterials.wallShort}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[t, H, HALL.WIDTH - HALL.CORRIDOR_Z_MAX]} />
            </mesh>
            <mesh position={[cx, lintelY, 7.25]} material={sharedMaterials.wallShort} castShadow receiveShadow>
              <boxGeometry args={[t, HALL.LINTEL_Y_MAX - HALL.LINTEL_Y_MIN, 3.0]} />
            </mesh>

            {row.front.map((b, bi) => (
              <mesh
                key={`f-${bi}`}
                geometry={SHARED_UNIT_PLANE}
                material={sharedMaterials.banners[b.id]}
                position={[p.xMin - 0.018, lintelY, b.z]}
                rotation={[0, -Math.PI / 2, 0]}
                scale={[b.w, 0.88, 1]}
              />
            ))}

            {row.back.map((b, bi) => (
              <mesh
                key={`b-${bi}`}
                geometry={SHARED_UNIT_PLANE}
                material={sharedMaterials.banners[b.id]}
                position={[p.xMax + 0.018, lintelY, b.z]}
                rotation={[0, Math.PI / 2, 0]}
                scale={[b.w, 0.88, 1]}
              />
            ))}
          </group>
        );
      })}

      {/* Far-end & entry gate header banners */}
      <mesh
        geometry={SHARED_UNIT_PLANE}
        material={sharedMaterials.banners['326power']}
        position={[HALL.LENGTH - 0.02, 3.2, 7.25]}
        rotation={[0, -Math.PI / 2, 0]}
        scale={[2.86, 0.88, 1]}
      />
      <mesh
        geometry={SHARED_UNIT_PLANE}
        material={sharedMaterials.banners['greddy']}
        position={[0.024, 3.35, 7.25]}
        rotation={[0, Math.PI / 2, 0]}
        scale={[2.86, 0.62, 1]}
      />

      {/* Clock above the sofa, on the X = 0 wall over the window */}
      <PopeClock position={[0, 3.04, 1.8]} rotationY={Math.PI / 2} />

      {/* === BIURO & WC WALLS === */}
      <mesh position={[1.55, H / 2, 10.575]} material={sharedMaterials.wallShort} castShadow receiveShadow>
        <boxGeometry args={[3.1, H, 0.15]} />
      </mesh>
      <mesh position={[3.55, 2.9, 10.575]} material={sharedMaterials.wallShort} receiveShadow>
        <boxGeometry args={[0.9, 1.6, 0.15]} />
      </mesh>
      <mesh position={[4.325, H / 2, 10.575]} material={sharedMaterials.wallShort} castShadow receiveShadow>
        <boxGeometry args={[0.65, H, 0.15]} />
      </mesh>
      <mesh position={[4.575, H / 2, 12.5]} material={sharedMaterials.wallShort} castShadow receiveShadow>
        <boxGeometry args={[0.15, H, 4.0]} />
      </mesh>
      <mesh position={[4.95, H / 2, 12.575]} material={sharedMaterials.wallShort} castShadow receiveShadow>
        <boxGeometry args={[0.6, H, 0.15]} />
      </mesh>
      <mesh position={[5.7, 2.9, 12.575]} material={sharedMaterials.wallShort} receiveShadow>
        <boxGeometry args={[0.9, 1.6, 0.15]} />
      </mesh>
      <mesh position={[6.375, H / 2, 12.575]} material={sharedMaterials.wallShort} castShadow receiveShadow>
        <boxGeometry args={[0.45, H, 0.15]} />
      </mesh>

      {/* === MERGED STATIC DETAILS (frames, trims, plinths, bollards, doors, WC fixtures, fire extinguishers, 400V panel) === */}
      <mesh geometry={staticDetailGeoms.detailsGeom} material={sharedMaterials.trimVC} receiveShadow />
      <mesh geometry={staticDetailGeoms.windowsGlassGeom} material={sharedMaterials.glass} />

      {/* === CEILING (Y = 3.7 m), crisp 2-triangle plane with PBR normalMap === */}
      <mesh position={[HALL.LENGTH / 2, HALL.HEIGHT, HALL.WIDTH / 2]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[HALL.LENGTH, HALL.WIDTH]} />
        <meshStandardMaterial
          map={wallTexCeiling.map}
          normalMap={wallTexCeiling.normalMap}
          normalScale={normalScales.ceiling}
          roughnessMap={wallTexCeiling.roughnessMap}
          color="#f8fafc"
          roughness={0.86}
          side={THREE.FrontSide}
        />
      </mesh>

      {/* === INSTANCED CEILING LED LUMINAIRES + MERGED OVERHEAD UTILITIES === */}
      {showCeilingLights && (
        <group>
          <InstancedLedFixtures fixtures={ledFixtures} rayTracing={rayTracing} />
          <mesh geometry={staticDetailGeoms.overheadGeom} material={sharedMaterials.trimVC} />
        </group>
      )}

      {/* === ZERO-DOM GPU ZONE & BAY LABELS === */}
      {showLabels && cameraMode !== 'walkthrough' && (
        <group>
          {HALL.BAYS.map((bay) => (
            <SpriteLabel
              key={bay.id}
              position={[(bay.xMin + bay.xMax) / 2, 0.28, bay.zMin === 0 ? 5.45 : 9.05]}
              text={bay.id}
              subtext="5,4 × 5,75 m"
              variant="zone"
              height={0.42}
            />
          ))}
          <SpriteLabel
            position={[3.4, 0.28, 5.55]}
            text="PODGRZEBACZ / KANAPA"
            subtext="6,6 × 5,75 m"
            variant="zone-workshop"
            height={0.42}
          />
          <SpriteLabel
            position={[2.25, 0.28, 12.2]}
            text="BIURO"
            subtext="18 m²"
            variant="zone-office"
            height={0.42}
          />
          <SpriteLabel
            position={[5.62, 0.28, 13.45]}
            text="WC"
            variant="zone-office"
            height={0.4}
          />
          <SpriteLabel
            position={[0.85, 0.28, 7.25]}
            text="BRAMA 3,0 × 3,0 m"
            variant="zone-gate"
            height={0.42}
          />
        </group>
      )}
    </group>
  );
});
