import React, { useMemo } from 'react';
import * as THREE from 'three';
import { Html, MeshReflectorMaterial } from '@react-three/drei';
import { CameraMode, HALL } from '../types';
import {
  createConcreteFloorTextures,
  createRibbedWallTextures,
  getBrushedMetalTextures,
  getCeramicTileTextures,
  PbrTextureSet,
} from '../utils/textures';
import {
  BannerId,
  createPitboxBannerDepthMaps,
  createPitboxBannerTexture,
} from '../utils/bannerTextures';
import { ExteriorYard } from './ExteriorYard';

interface HallProps {
  showGrid: boolean;
  showLabels: boolean;
  gateOpen: boolean;
  rayTracing: boolean;
  cameraMode: CameraMode;
  onBackgroundClick: () => void;
}

/** Single 1.5 m industrial ceiling LED luminaire with aluminum body & end-caps */
const LedFixture: React.FC<{
  position: [number, number, number];
  rotationY?: number;
  rayTracing?: boolean;
}> = ({ position, rotationY = 0, rayTracing = false }) => (
  <group position={position} rotation={[0, rotationY, 0]}>
    {/* Aluminum heat-sink housing */}
    <mesh position={[0, 0.028, 0]}>
      <boxGeometry args={[1.56, 0.042, 0.145]} />
      <meshStandardMaterial color="#cfd6df" metalness={0.52} roughness={0.38} />
    </mesh>
    {/* Dark polycarbonate end-caps */}
    {[-0.775, 0.775].map((ex, i) => (
      <mesh key={i} position={[ex, 0.015, 0]}>
        <boxGeometry args={[0.026, 0.048, 0.15]} />
        <meshStandardMaterial color="#475569" roughness={0.5} metalness={0.3} />
      </mesh>
    ))}
    {/* High-output opal LED diffuser lens */}
    <mesh position={[0, -0.002, 0]}>
      <boxGeometry args={[1.48, 0.024, 0.112]} />
      <meshStandardMaterial
        color="#ffffff"
        emissive="#f5f9ff"
        emissiveIntensity={rayTracing ? 2.85 : 2.25}
        toneMapped={false}
      />
    </mesh>
  </group>
);

/** Wall-mounted 6 kg red powder fire extinguisher (gaśnica) + sign */
const FireExtinguisher: React.FC<{
  position: [number, number, number];
  rotationY?: number;
}> = ({ position, rotationY = 0 }) => (
  <group position={position} rotation={[0, rotationY, 0]}>
    {/* Red safety sign above */}
    <mesh position={[0, 0.56, -0.065]}>
      <boxGeometry args={[0.16, 0.16, 0.008]} />
      <meshStandardMaterial color="#dc2626" roughness={0.4} />
    </mesh>
    <mesh position={[0, 0.56, -0.059]}>
      <boxGeometry args={[0.09, 0.09, 0.004]} />
      <meshStandardMaterial color="#f8fafc" roughness={0.4} />
    </mesh>
    {/* Steel cylinder */}
    <mesh position={[0, 0, 0]} castShadow>
      <cylinderGeometry args={[0.072, 0.072, 0.44, 14]} />
      <meshStandardMaterial color="#dc2626" metalness={0.35} roughness={0.28} />
    </mesh>
    {/* Dome shoulder */}
    <mesh position={[0, 0.22, 0]}>
      <sphereGeometry args={[0.072, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
      <meshStandardMaterial color="#dc2626" metalness={0.35} roughness={0.28} />
    </mesh>
    {/* Brass valve & black trigger handle */}
    <mesh position={[0, 0.31, 0]}>
      <cylinderGeometry args={[0.02, 0.022, 0.06, 10]} />
      <meshStandardMaterial color="#d4af37" metalness={0.8} roughness={0.25} />
    </mesh>
    <mesh position={[0.03, 0.34, 0]} rotation={[0, 0, -0.25]}>
      <boxGeometry args={[0.09, 0.016, 0.02]} />
      <meshStandardMaterial color="#111827" roughness={0.5} />
    </mesh>
    {/* Black discharge hose */}
    <mesh position={[-0.07, 0.08, 0.02]}>
      <cylinderGeometry args={[0.012, 0.012, 0.36, 8]} />
      <meshStandardMaterial color="#111827" roughness={0.85} />
    </mesh>
  </group>
);

/** PVC Industrial Window */
const WallWindow: React.FC<{
  position: [number, number, number];
  width: number;
  height: number;
  rotationY?: number;
}> = ({ position, width, height, rotationY = 0 }) => {
  const frameT = 0.07;
  const depth = 0.16;
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh position={[0, height / 2 - frameT / 2, 0]}>
        <boxGeometry args={[width, frameT, depth]} />
        <meshStandardMaterial color="#edf1f5" roughness={0.45} />
      </mesh>
      <mesh position={[0, -height / 2 + frameT / 2, 0]}>
        <boxGeometry args={[width, frameT, depth]} />
        <meshStandardMaterial color="#edf1f5" roughness={0.45} />
      </mesh>
      <mesh position={[-width / 2 + frameT / 2, 0, 0]}>
        <boxGeometry args={[frameT, height, depth]} />
        <meshStandardMaterial color="#edf1f5" roughness={0.45} />
      </mesh>
      <mesh position={[width / 2 - frameT / 2, 0, 0]}>
        <boxGeometry args={[frameT, height, depth]} />
        <meshStandardMaterial color="#edf1f5" roughness={0.45} />
      </mesh>
      <mesh position={[0, 0, 0]}>
        <boxGeometry args={[0.05, height - frameT * 2, depth * 0.8]} />
        <meshStandardMaterial color="#edf1f5" roughness={0.45} />
      </mesh>
      <mesh>
        <boxGeometry args={[width - frameT * 2, height - frameT * 2, 0.02]} />
        <meshPhysicalMaterial
          color="#c8e3f8"
          transparent
          opacity={0.34}
          roughness={0.08}
          metalness={0.1}
        />
      </mesh>
    </group>
  );
};

export const Hall: React.FC<HallProps> = React.memo(({
  showGrid,
  showLabels,
  gateOpen,
  rayTracing,
  cameraMode,
  onBackgroundClick,
}) => {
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
      banner: new THREE.Vector2(0.85, 0.85),
      tile: new THREE.Vector2(0.85, 0.85),
      gate: new THREE.Vector2(0.65, 0.65),
    }),
    []
  );

  // Horizontal JDM / drift / motorsport pitbox banners across full width of all 3 partition walls
  const bannerTextures = useMemo<Record<BannerId, THREE.CanvasTexture>>(
    () => ({
      nightride: createPitboxBannerTexture('nightride'),
      ebisu: createPitboxBannerTexture('ebisu'),
      japfest: createPitboxBannerTexture('japfest'),
      '326power': createPitboxBannerTexture('326power'),
      option: createPitboxBannerTexture('option'),
      hks: createPitboxBannerTexture('hks'),
      advan: createPitboxBannerTexture('advan'),
      greddy: createPitboxBannerTexture('greddy'),
      bride: createPitboxBannerTexture('bride'),
      nismo: createPitboxBannerTexture('nismo'),
      sti: createPitboxBannerTexture('sti'),
      mazdaspeed: createPitboxBannerTexture('mazdaspeed'),
      work: createPitboxBannerTexture('work'),
      tomei: createPitboxBannerTexture('tomei'),
      recaro: createPitboxBannerTexture('recaro'),
      nardi: createPitboxBannerTexture('nardi'),
      driftworks: createPitboxBannerTexture('driftworks'),
      bmw_m: createPitboxBannerTexture('bmw_m'),
    }),
    []
  );

  // Full-width banner layouts (Z = 0..14.5 m) at lintel height Y = 3.20 m on both faces of each partition wall
  const partitionBannerRows: Array<{
    front: Array<{ id: BannerId; z: number; w: number }>;
    back: Array<{ id: BannerId; z: number; w: number }>;
  }> = [
    // Partition Wall 1 (X = 6.6–7.0): front faces Podgrzebacz/WC hallway (-X), back faces Boks 1 & Boks 4 (+X)
    {
      front: [
        { id: '326power', z: 1.44, w: 2.74 },
        { id: 'bride', z: 4.31, w: 2.74 },
        { id: 'nightride', z: 7.25, w: 2.86 },
        // Above BHP lockers in WC passage (stops cleanly before WC wall at Z = 12.50)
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
    // Partition Wall 2 (X = 12.4–12.8): front faces Boks 1 & Boks 4 (-X), back faces Boks 2 & Boks 5 (+X)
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
    // Partition Wall 3 (X = 18.2–18.6): front faces Boks 2 & Boks 5 (-X), back faces Boks 3 & Boks 6 (+X)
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

  const wallMatProps = (tex: PbrTextureSet) => ({
    map: tex.map,
    normalMap: tex.normalMap,
    normalScale: normalScales.wall,
    roughnessMap: tex.roughnessMap,
    color: '#f7f9fc',
    roughness: 0.86,
    metalness: 0.05,
  });

  // LED positions across bays, corridor, workshop (top-left), Biuro & WC (bottom-left)
  const ledFixtures: Array<{ pos: [number, number, number]; rotY?: number }> = useMemo(() => {
    const list: Array<{ pos: [number, number, number]; rotY?: number }> = [];
    const y = HALL.HEIGHT - 0.04;

    // 2 LEDs per bay (6 bays = 12 LEDs)
    for (const bay of HALL.BAYS) {
      const cx = (bay.xMin + bay.xMax) / 2;
      const cz = (bay.zMin + bay.zMax) / 2;
      list.push({ pos: [cx - 1.35, y, cz], rotY: Math.PI / 2 });
      list.push({ pos: [cx + 1.35, y, cz], rotY: Math.PI / 2 });
    }

    // 4 LEDs along central corridor (Z = 7.25)
    for (const x of [3.3, 9.7, 15.5, 21.3]) {
      list.push({ pos: [x, y, 7.25], rotY: 0 });
    }

    // 2 LEDs in top-left open workshop zone (X: 0–6.6, Z: 0–5.75)
    list.push({ pos: [2.1, y, 2.85], rotY: Math.PI / 2 });
    list.push({ pos: [4.8, y, 2.85], rotY: Math.PI / 2 });

    // LEDs inside Biuro (18 m²), WC, and vestibule alcove (bottom-left, right of gate)
    list.push({ pos: [2.25, y, 12.5], rotY: 0 });
    list.push({ pos: [5.6, y, 13.5], rotY: 0 });
    list.push({ pos: [5.6, y, 10.6], rotY: Math.PI / 2 });

    return list;
  }, []);

  const showCeilingLights = cameraMode !== '2d';
  const extT = 0.25;
  const H = HALL.HEIGHT;

  return (
    <group>
      {/* === INDUSTRIAL CONCRETE FLOOR (exact 24.0 x 14.5 m) — Real-time planar mirror reflections when Ray Tracing is ON === */}
      <mesh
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
          <MeshReflectorMaterial
            key="rtx-floor"
            map={floorTex.map}
            normalMap={floorTex.normalMap}
            normalScale={normalScales.floorRtx}
            roughnessMap={floorTex.roughnessMap}
            distortionMap={floorTex.depthMap}
            distortion={0.028}
            color="#a4abb3"
            mirror={0.46}
            blur={[180, 60]}
            resolution={256}
            mixBlur={1.6}
            mixStrength={1.25}
            roughness={0.58}
            metalness={0.14}
            depthScale={0.42}
            minDepthThreshold={0.45}
            maxDepthThreshold={1.35}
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

      {/* Biuro (18 m²) floor finish: X 0..4.5, Z 10.65..14.5 */}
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

      {/* WC floor finish: X 4.65..6.6, Z 12.65..14.5 */}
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

      {/* Exterior Smardzów yard, concrete maneuvering plaza, driveways & neighboring complex (51.029821, 17.069814) */}
      <ExteriorYard
        showLabels={showLabels}
        cameraMode={cameraMode}
        onBackgroundClick={onBackgroundClick}
      />

      {/* Subtle corridor safety boundary lines (Z=5.75 and Z=8.75) */}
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

      {/* === EXTERIOR WALLS (inner faces at exact X=0, X=24, Z=0, Z=14.5) === */}
      {/* Top wall (Z = 0) */}
      <mesh position={[HALL.LENGTH / 2, H / 2, -extT / 2]} receiveShadow castShadow>
        <boxGeometry args={[HALL.LENGTH + extT * 2, H, extT]} />
        <meshStandardMaterial {...wallMatProps(wallTexLong)} />
      </mesh>

      {/* Bottom wall (Z = 14.5) */}
      <mesh position={[HALL.LENGTH / 2, H / 2, HALL.WIDTH + extT / 2]} receiveShadow castShadow>
        <boxGeometry args={[HALL.LENGTH + extT * 2, H, extT]} />
        <meshStandardMaterial {...wallMatProps(wallTexLong)} />
      </mesh>

      {/* Right wall (X = 24.0) */}
      <mesh position={[HALL.LENGTH + extT / 2, H / 2, HALL.WIDTH / 2]} receiveShadow castShadow>
        <boxGeometry args={[extT, H, HALL.WIDTH]} />
        <meshStandardMaterial {...wallMatProps(wallTexLong)} />
      </mesh>

      {/* Left wall (X = 0): Workshop window (top-left) + Entry Gate (center) + Biuro window (bottom-left) */}
      {/* Segment A: Z = 0..1.5 */}
      <mesh position={[-extT / 2, H / 2, 0.75]} receiveShadow castShadow>
        <boxGeometry args={[extT, H, 1.5]} />
        <meshStandardMaterial {...wallMatProps(wallTexShort)} />
      </mesh>
      {/* Workshop Window Zone (left of gate entry): Z = 1.5..3.5 (Y = 1.1..2.5) */}
      <mesh position={[-extT / 2, 0.55, 2.5]} receiveShadow>
        <boxGeometry args={[extT, 1.1, 2.0]} />
        <meshStandardMaterial {...wallMatProps(wallTexShort)} />
      </mesh>
      <mesh position={[-extT / 2, 3.1, 2.5]} receiveShadow>
        <boxGeometry args={[extT, 1.2, 2.0]} />
        <meshStandardMaterial {...wallMatProps(wallTexShort)} />
      </mesh>
      <WallWindow position={[-extT / 2, 1.8, 2.5]} width={2.0} height={1.4} rotationY={Math.PI / 2} />

      {/* Segment B: Z = 3.5..5.75 */}
      <mesh position={[-extT / 2, H / 2, (3.5 + 5.75) / 2]} receiveShadow castShadow>
        <boxGeometry args={[extT, H, 5.75 - 3.5]} />
        <meshStandardMaterial {...wallMatProps(wallTexShort)} />
      </mesh>

      {/* Entry Gate Zone (Brama wjazdowa): Z = 5.75..8.75 (width 3.0 m, height 3.0 m) */}
      <mesh position={[-extT / 2, 3.35, 7.25]} receiveShadow castShadow>
        <boxGeometry args={[extT, 0.7, 3.0]} />
        <meshStandardMaterial {...wallMatProps(wallTexShort)} />
      </mesh>
      <mesh position={[0.02, 1.5, 5.79]}>
        <boxGeometry args={[0.12, 3.0, 0.08]} />
        <meshStandardMaterial color="#3c434c" metalness={0.5} roughness={0.4} />
      </mesh>
      <mesh position={[0.02, 1.5, 8.71]}>
        <boxGeometry args={[0.12, 3.0, 0.08]} />
        <meshStandardMaterial color="#3c434c" metalness={0.5} roughness={0.4} />
      </mesh>
      <mesh position={[0.02, 2.98, 7.25]}>
        <boxGeometry args={[0.12, 0.08, 3.0]} />
        <meshStandardMaterial color="#3c434c" metalness={0.5} roughness={0.4} />
      </mesh>
      <mesh position={[0.1, 0.45, 5.65]}>
        <cylinderGeometry args={[0.055, 0.055, 0.9, 12]} />
        <meshStandardMaterial color="#eab308" roughness={0.4} metalness={0.2} />
      </mesh>
      <mesh position={[0.1, 0.45, 8.85]}>
        <cylinderGeometry args={[0.055, 0.055, 0.9, 12]} />
        <meshStandardMaterial color="#eab308" roughness={0.4} metalness={0.2} />
      </mesh>

      {/* Double-leaf outward-swinging garage gate (brama dwuskrzydłowa otwierana na boki na zewnątrz) */}
      {/* Top / Left leaf (hinged at X=-0.06, Z=5.79, swings outward to -X) */}
      <group position={[-0.06, 0, 5.79]} rotation={[0, gateOpen ? -1.78 : 0, 0]}>
        {/* Insulated steel door leaf */}
        <mesh position={[0, 1.48, 0.725]} castShadow receiveShadow>
          <boxGeometry args={[0.08, 2.94, 1.44]} />
          <meshStandardMaterial
            map={gateMetalTex.map}
            normalMap={gateMetalTex.normalMap}
            normalScale={normalScales.gate}
            roughnessMap={gateMetalTex.roughnessMap}
            color="#e5e9ef"
            roughness={0.78}
            metalness={0.28}
          />
        </mesh>
        {/* Outer perimeter steel frame trim */}
        <mesh position={[0, 1.48, 0.02]}>
          <boxGeometry args={[0.095, 2.94, 0.05]} />
          <meshStandardMaterial color="#475569" metalness={0.55} roughness={0.4} />
        </mesh>
        <mesh position={[0, 1.48, 1.43]}>
          <boxGeometry args={[0.095, 2.94, 0.05]} />
          <meshStandardMaterial color="#475569" metalness={0.55} roughness={0.4} />
        </mesh>
        {/* Glazed vision window */}
        <mesh position={[0, 2.1, 0.725]}>
          <boxGeometry args={[0.095, 0.42, 0.92]} />
          <meshPhysicalMaterial color="#b7daf5" transparent opacity={0.52} roughness={0.1} />
        </mesh>
        {/* Door handle near center meeting edge */}
        <mesh position={[0.07, 1.15, 1.32]}>
          <boxGeometry args={[0.05, 0.22, 0.035]} />
          <meshStandardMaterial color="#1f2937" metalness={0.6} roughness={0.35} />
        </mesh>
        <mesh position={[-0.07, 1.15, 1.32]}>
          <boxGeometry args={[0.05, 0.22, 0.035]} />
          <meshStandardMaterial color="#1f2937" metalness={0.6} roughness={0.35} />
        </mesh>
        {/* Hinges */}
        {[0.45, 1.5, 2.55].map((hy, idx) => (
          <mesh key={idx} position={[-0.04, hy, 0.02]}>
            <cylinderGeometry args={[0.025, 0.025, 0.14, 10]} />
            <meshStandardMaterial color="#334155" metalness={0.7} roughness={0.3} />
          </mesh>
        ))}
      </group>

      {/* Bottom / Right leaf (hinged at X=-0.06, Z=8.71, swings outward to -X) */}
      <group position={[-0.06, 0, 8.71]} rotation={[0, gateOpen ? 1.78 : 0, 0]}>
        {/* Insulated steel door leaf */}
        <mesh position={[0, 1.48, -0.725]} castShadow receiveShadow>
          <boxGeometry args={[0.08, 2.94, 1.44]} />
          <meshStandardMaterial
            map={gateMetalTex.map}
            normalMap={gateMetalTex.normalMap}
            normalScale={normalScales.gate}
            roughnessMap={gateMetalTex.roughnessMap}
            color="#e5e9ef"
            roughness={0.78}
            metalness={0.28}
          />
        </mesh>
        {/* Outer perimeter steel frame trim */}
        <mesh position={[0, 1.48, -0.02]}>
          <boxGeometry args={[0.095, 2.94, 0.05]} />
          <meshStandardMaterial color="#475569" metalness={0.55} roughness={0.4} />
        </mesh>
        <mesh position={[0, 1.48, -1.43]}>
          <boxGeometry args={[0.095, 2.94, 0.05]} />
          <meshStandardMaterial color="#475569" metalness={0.55} roughness={0.4} />
        </mesh>
        {/* Glazed vision window */}
        <mesh position={[0, 2.1, -0.725]}>
          <boxGeometry args={[0.095, 0.42, 0.92]} />
          <meshPhysicalMaterial color="#b7daf5" transparent opacity={0.52} roughness={0.1} />
        </mesh>
        {/* Door handle near center meeting edge */}
        <mesh position={[0.07, 1.15, -1.32]}>
          <boxGeometry args={[0.05, 0.22, 0.035]} />
          <meshStandardMaterial color="#1f2937" metalness={0.6} roughness={0.35} />
        </mesh>
        <mesh position={[-0.07, 1.15, -1.32]}>
          <boxGeometry args={[0.05, 0.22, 0.035]} />
          <meshStandardMaterial color="#1f2937" metalness={0.6} roughness={0.35} />
        </mesh>
        {/* Hinges */}
        {[0.45, 1.5, 2.55].map((hy, idx) => (
          <mesh key={idx} position={[-0.04, hy, -0.02]}>
            <cylinderGeometry args={[0.025, 0.025, 0.14, 10]} />
            <meshStandardMaterial color="#334155" metalness={0.7} roughness={0.3} />
          </mesh>
        ))}
      </group>

      {/* Segment C: Z = 8.75..11.4 */}
      <mesh position={[-extT / 2, H / 2, (8.75 + 11.4) / 2]} receiveShadow castShadow>
        <boxGeometry args={[extT, H, 11.4 - 8.75]} />
        <meshStandardMaterial {...wallMatProps(wallTexShort)} />
      </mesh>

      {/* Biuro Window Zone (right of gate entry): Z = 11.4..13.2 (Y = 1.1..2.5) */}
      <mesh position={[-extT / 2, 0.55, 12.3]} receiveShadow>
        <boxGeometry args={[extT, 1.1, 1.8]} />
        <meshStandardMaterial {...wallMatProps(wallTexShort)} />
      </mesh>
      <mesh position={[-extT / 2, 3.1, 12.3]} receiveShadow>
        <boxGeometry args={[extT, 1.2, 1.8]} />
        <meshStandardMaterial {...wallMatProps(wallTexShort)} />
      </mesh>
      <WallWindow position={[-extT / 2, 1.8, 12.3]} width={1.8} height={1.4} rotationY={Math.PI / 2} />

      {/* Segment D: Z = 13.2..14.5 */}
      <mesh position={[-extT / 2, H / 2, (13.2 + 14.5) / 2]} receiveShadow castShadow>
        <boxGeometry args={[extT, H, 14.5 - 13.2]} />
        <meshStandardMaterial {...wallMatProps(wallTexShort)} />
      </mesh>

      {/* === 3 PARTITION WALLS (0.4 m thick) + CORRIDOR LINTELS (Y = 2.7..3.7 m) + FULL-WIDTH PITBOX BANNERS === */}
      {HALL.PARTITIONS.map((p, idx) => {
        const cx = (p.xMin + p.xMax) / 2;
        const t = p.xMax - p.xMin;
        const lintelY = (HALL.LINTEL_Y_MIN + HALL.LINTEL_Y_MAX) / 2;
        const row = partitionBannerRows[idx];
        return (
          <group key={idx}>
            <mesh position={[cx, H / 2, HALL.CORRIDOR_Z_MIN / 2]} castShadow receiveShadow>
              <boxGeometry args={[t, H, HALL.CORRIDOR_Z_MIN]} />
              <meshStandardMaterial {...wallMatProps(wallTexShort)} />
            </mesh>
            <mesh
              position={[cx, H / 2, HALL.CORRIDOR_Z_MAX + (HALL.WIDTH - HALL.CORRIDOR_Z_MAX) / 2]}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[t, H, HALL.WIDTH - HALL.CORRIDOR_Z_MAX]} />
              <meshStandardMaterial {...wallMatProps(wallTexShort)} />
            </mesh>
            <mesh position={[cx, lintelY, 7.25]} castShadow receiveShadow>
              <boxGeometry args={[t, HALL.LINTEL_Y_MAX - HALL.LINTEL_Y_MIN, 3.0]} />
              <meshStandardMaterial {...wallMatProps(wallTexShort)} />
            </mesh>
            <mesh position={[cx, HALL.LINTEL_Y_MIN + 0.015, 7.25]}>
              <boxGeometry args={[t + 0.01, 0.03, 3.0]} />
              <meshStandardMaterial color="#dce2ea" roughness={0.5} />
            </mesh>
            {/* Anthracite galvanized steel floor-track plinths & corridor corner guards */}
            <mesh position={[cx, 0.045, HALL.CORRIDOR_Z_MIN / 2]} receiveShadow>
              <boxGeometry args={[t + 0.018, 0.09, HALL.CORRIDOR_Z_MIN + 0.01]} />
              <meshStandardMaterial color="#334155" metalness={0.55} roughness={0.46} />
            </mesh>
            <mesh
              position={[cx, 0.045, HALL.CORRIDOR_Z_MAX + (HALL.WIDTH - HALL.CORRIDOR_Z_MAX) / 2]}
              receiveShadow
            >
              <boxGeometry args={[t + 0.018, 0.09, HALL.WIDTH - HALL.CORRIDOR_Z_MAX + 0.01]} />
              <meshStandardMaterial color="#334155" metalness={0.55} roughness={0.46} />
            </mesh>
            {/* Vertical anodized corner flashing trims framing the 3 m corridor passage */}
            {[HALL.CORRIDOR_Z_MIN, HALL.CORRIDOR_Z_MAX].map((czEdge, ei) => (
              <mesh key={`trim-${ei}`} position={[cx, HALL.LINTEL_Y_MIN / 2, czEdge]}>
                <boxGeometry args={[t + 0.022, HALL.LINTEL_Y_MIN, 0.032]} />
                <meshStandardMaterial color="#475569" metalness={0.5} roughness={0.42} />
              </mesh>
            ))}

            {/* Full-width horizontal pitbox banner row on gate-facing side (-X) at lintel height Y = 3.20 m */}
            {row.front.map((b, bi) => (
              <mesh
                key={`f-${bi}`}
                position={[p.xMin - 0.018, lintelY, b.z]}
                rotation={[0, -Math.PI / 2, 0]}
              >
                <planeGeometry args={[b.w, 0.88, 28, 6]} />
                <meshStandardMaterial
                  map={bannerTextures[b.id]}
                  normalMap={bannerDepth.normalMap}
                  normalScale={normalScales.banner}
                  roughnessMap={bannerDepth.roughnessMap}
                  displacementMap={bannerDepth.depthMap}
                  displacementScale={0.024}
                  displacementBias={-0.008}
                  roughness={0.92}
                  metalness={0.04}
                />
              </mesh>
            ))}

            {/* Full-width horizontal pitbox banner row on back side (+X) at lintel height Y = 3.20 m */}
            {row.back.map((b, bi) => (
              <mesh
                key={`b-${bi}`}
                position={[p.xMax + 0.018, lintelY, b.z]}
                rotation={[0, Math.PI / 2, 0]}
              >
                <planeGeometry args={[b.w, 0.88, 28, 6]} />
                <meshStandardMaterial
                  map={bannerTextures[b.id]}
                  normalMap={bannerDepth.normalMap}
                  normalScale={normalScales.banner}
                  roughnessMap={bannerDepth.roughnessMap}
                  displacementMap={bannerDepth.depthMap}
                  displacementScale={0.024}
                  displacementBias={-0.008}
                  roughness={0.92}
                  metalness={0.04}
                />
              </mesh>
            ))}
          </group>
        );
      })}

      {/* Far-end corridor banner (326POWER facing the gate at X = 24.0, Y = 2.7..3.7) */}
      <mesh position={[HALL.LENGTH - 0.02, 3.2, 7.25]} rotation={[0, -Math.PI / 2, 0]}>
        <planeGeometry args={[2.86, 0.88, 28, 6]} />
        <meshStandardMaterial
          map={bannerTextures['326power']}
          normalMap={bannerDepth.normalMap}
          normalScale={normalScales.banner}
          roughnessMap={bannerDepth.roughnessMap}
          displacementMap={bannerDepth.depthMap}
          displacementScale={0.024}
          displacementBias={-0.008}
          roughness={0.92}
          metalness={0.04}
        />
      </mesh>

      {/* Entry gate interior header banner (GReddy facing down corridor at X = 0.0, Y = 3.0..3.7) */}
      <mesh position={[0.024, 3.35, 7.25]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[2.86, 0.62, 28, 6]} />
        <meshStandardMaterial
          map={bannerTextures['greddy']}
          normalMap={bannerDepth.normalMap}
          normalScale={normalScales.banner}
          roughnessMap={bannerDepth.roughnessMap}
          displacementMap={bannerDepth.depthMap}
          displacementScale={0.02}
          displacementBias={-0.006}
          roughness={0.92}
          metalness={0.04}
        />
      </mesh>

      {/* === BIURO (18 m²) + WC — RIGHT SIDE WHEN ENTERING THROUGH GATE (bottom-left: Z 10.5–14.5) === */}
      <group>
        {/* BIURO front wall along Z = 10.5..10.65 (X: 0..4.65), door at X: 3.1..4.0 */}
        {/* Left section: X = 0..3.1 */}
        <mesh position={[1.55, H / 2, 10.575]} castShadow receiveShadow>
          <boxGeometry args={[3.1, H, 0.15]} />
          <meshStandardMaterial {...wallMatProps(wallTexShort)} />
        </mesh>
        {/* Header above Biuro door: X = 3.1..4.0, Y = 2.1..3.7 */}
        <mesh position={[3.55, 2.9, 10.575]} receiveShadow>
          <boxGeometry args={[0.9, 1.6, 0.15]} />
          <meshStandardMaterial {...wallMatProps(wallTexShort)} />
        </mesh>
        {/* Corner pier right of Biuro door: X = 4.0..4.65 */}
        <mesh position={[4.325, H / 2, 10.575]} castShadow receiveShadow>
          <boxGeometry args={[0.65, H, 0.15]} />
          <meshStandardMaterial {...wallMatProps(wallTexShort)} />
        </mesh>

        {/* Biuro door frame + white door hinged on right (X=3.97), opening INWARD (+Z) */}
        <mesh position={[3.13, 1.05, 10.575]}>
          <boxGeometry args={[0.06, 2.1, 0.18]} />
          <meshStandardMaterial color="#d4dbe3" roughness={0.4} />
        </mesh>
        <mesh position={[3.97, 1.05, 10.575]}>
          <boxGeometry args={[0.06, 2.1, 0.18]} />
          <meshStandardMaterial color="#d4dbe3" roughness={0.4} />
        </mesh>
        <group position={[3.94, 0, 10.62]} rotation={[0, 0.72, 0]}>
          <mesh position={[-0.41, 1.03, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.82, 2.06, 0.045]} />
            <meshStandardMaterial color="#ffffff" roughness={0.38} />
          </mesh>
          <mesh position={[-0.72, 1.0, 0.04]}>
            <boxGeometry args={[0.13, 0.025, 0.05]} />
            <meshStandardMaterial color="#9aa4b0" metalness={0.8} roughness={0.25} />
          </mesh>
          <mesh position={[-0.72, 1.0, -0.04]}>
            <boxGeometry args={[0.13, 0.025, 0.05]} />
            <meshStandardMaterial color="#9aa4b0" metalness={0.8} roughness={0.25} />
          </mesh>
        </group>

        {/* Dividing wall on right side of Biuro (X = 4.5..4.65, Z = 10.5..14.5) */}
        <mesh position={[4.575, H / 2, 12.5]} castShadow receiveShadow>
          <boxGeometry args={[0.15, H, 4.0]} />
          <meshStandardMaterial {...wallMatProps(wallTexShort)} />
        </mesh>

        {/* WC front wall along Z = 12.5..12.65 (X: 4.65..6.6), door at X: 5.25..6.15 */}
        <mesh position={[4.95, H / 2, 12.575]} castShadow receiveShadow>
          <boxGeometry args={[0.6, H, 0.15]} />
          <meshStandardMaterial {...wallMatProps(wallTexShort)} />
        </mesh>
        <mesh position={[5.7, 2.9, 12.575]} receiveShadow>
          <boxGeometry args={[0.9, 1.6, 0.15]} />
          <meshStandardMaterial {...wallMatProps(wallTexShort)} />
        </mesh>
        <mesh position={[6.375, H / 2, 12.575]} castShadow receiveShadow>
          <boxGeometry args={[0.45, H, 0.15]} />
          <meshStandardMaterial {...wallMatProps(wallTexShort)} />
        </mesh>

        {/* WC door frame + white door hinged on right (X=6.12), opening INWARD (+Z) */}
        <mesh position={[5.28, 1.05, 12.575]}>
          <boxGeometry args={[0.06, 2.1, 0.18]} />
          <meshStandardMaterial color="#d4dbe3" roughness={0.4} />
        </mesh>
        <mesh position={[6.12, 1.05, 12.575]}>
          <boxGeometry args={[0.06, 2.1, 0.18]} />
          <meshStandardMaterial color="#d4dbe3" roughness={0.4} />
        </mesh>
        <group position={[6.09, 0, 12.62]} rotation={[0, 0.72, 0]}>
          <mesh position={[-0.39, 1.03, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.78, 2.06, 0.045]} />
            <meshStandardMaterial color="#ffffff" roughness={0.38} />
          </mesh>
          <mesh position={[-0.68, 1.0, 0.04]}>
            <boxGeometry args={[0.12, 0.025, 0.05]} />
            <meshStandardMaterial color="#9aa4b0" metalness={0.8} roughness={0.25} />
          </mesh>
        </group>

        {/* WC fixtures (toilet & washbasin) */}
        <group position={[5.6, 0, 14.1]}>
          {/* Toilet bowl & cistern */}
          <mesh position={[0, 0.22, -0.05]} castShadow>
            <cylinderGeometry args={[0.18, 0.15, 0.42, 16]} />
            <meshStandardMaterial color="#f8fafc" roughness={0.2} />
          </mesh>
          <mesh position={[0, 0.56, 0.16]} castShadow>
            <boxGeometry args={[0.38, 0.42, 0.18]} />
            <meshStandardMaterial color="#f8fafc" roughness={0.2} />
          </mesh>
        </group>
        {/* Small handwash sink against left WC wall */}
        <group position={[4.88, 0.82, 13.8]}>
          <mesh castShadow>
            <boxGeometry args={[0.38, 0.14, 0.48]} />
            <meshStandardMaterial color="#f8fafc" roughness={0.2} />
          </mesh>
        </group>
      </group>

      {/* === CEILING (Y = 3.7 m), downward-facing single-sided === */}
      <mesh position={[HALL.LENGTH / 2, HALL.HEIGHT, HALL.WIDTH / 2]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[HALL.LENGTH, HALL.WIDTH, 64, 24]} />
        <meshStandardMaterial
          map={wallTexCeiling.map}
          normalMap={wallTexCeiling.normalMap}
          normalScale={normalScales.ceiling}
          roughnessMap={wallTexCeiling.roughnessMap}
          displacementMap={wallTexCeiling.depthMap}
          displacementScale={0.006}
          displacementBias={-0.003}
          color="#f8fafc"
          roughness={0.86}
          side={THREE.FrontSide}
        />
      </mesh>

      {/* === CEILING LED LUMINAIRES + OVERHEAD CABLE TRAY & COMPRESSED-AIR LINE === */}
      {showCeilingLights && (
        <group>
          {ledFixtures.map((f, i) => (
            <LedFixture key={i} position={f.pos} rotationY={f.rotY} rayTracing={rayTracing} />
          ))}

          {/* Galvanized steel electrical cable tray tucked cleanly above banners along north corridor ceiling */}
          <mesh position={[HALL.LENGTH / 2, HALL.HEIGHT - 0.045, 6.08]}>
            <boxGeometry args={[HALL.LENGTH - 0.3, 0.036, 0.14]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.68} roughness={0.36} />
          </mesh>
          {/* Blue aluminum compressed-air distribution main tucked cleanly above banners */}
          <mesh
            position={[HALL.LENGTH / 2, HALL.HEIGHT - 0.048, 8.42]}
            rotation={[0, 0, Math.PI / 2]}
          >
            <cylinderGeometry args={[0.022, 0.022, HALL.LENGTH - 0.3, 10]} />
            <meshStandardMaterial color="#2563eb" metalness={0.45} roughness={0.35} />
          </mesh>
          {/* Ceiling suspension brackets every 4 m */}
          {[3.5, 7.5, 11.5, 15.5, 19.5, 22.8].map((bx, bi) => (
            <group key={`br-${bi}`}>
              <mesh position={[bx, HALL.HEIGHT - 0.024, 6.08]}>
                <boxGeometry args={[0.024, 0.048, 0.16]} />
                <meshStandardMaterial color="#64748b" metalness={0.65} roughness={0.4} />
              </mesh>
              <mesh position={[bx, HALL.HEIGHT - 0.026, 8.42]}>
                <boxGeometry args={[0.024, 0.052, 0.05]} />
                <meshStandardMaterial color="#64748b" metalness={0.65} roughness={0.4} />
              </mesh>
            </group>
          ))}
        </group>
      )}

      {/* === WORKSHOP SAFETY & UTILITY DETAILS (Perimeter plinths, 400V panel, fire extinguishers) === */}
      {/* Perimeter wall-floor galvanized steel plinth tracks */}
      <mesh position={[HALL.LENGTH / 2, 0.045, 0.008]} receiveShadow>
        <boxGeometry args={[HALL.LENGTH, 0.09, 0.02]} />
        <meshStandardMaterial color="#334155" metalness={0.55} roughness={0.46} />
      </mesh>
      <mesh position={[HALL.LENGTH / 2, 0.045, HALL.WIDTH - 0.008]} receiveShadow>
        <boxGeometry args={[HALL.LENGTH, 0.09, 0.02]} />
        <meshStandardMaterial color="#334155" metalness={0.55} roughness={0.46} />
      </mesh>
      <mesh position={[HALL.LENGTH - 0.008, 0.045, HALL.WIDTH / 2]} receiveShadow>
        <boxGeometry args={[0.02, 0.09, HALL.WIDTH]} />
        <meshStandardMaterial color="#334155" metalness={0.55} roughness={0.46} />
      </mesh>

      {/* Wall-mounted 6 kg powder fire extinguishers (by gate & central partition) */}
      <FireExtinguisher position={[0.095, 1.05, 5.42]} rotationY={Math.PI / 2} />
      <FireExtinguisher position={[12.31, 1.05, 5.45]} rotationY={-Math.PI / 2} />

      {/* Industrial 400V electrical distribution cabinet (rozdzielnica) right of entry gate */}
      <group position={[0.09, 1.48, 9.35]} rotation={[0, Math.PI / 2, 0]}>
        <mesh castShadow receiveShadow>
          <boxGeometry args={[0.48, 0.68, 0.18]} />
          <meshStandardMaterial
            map={gateMetalTex.map}
            normalMap={gateMetalTex.normalMap}
            normalScale={normalScales.gate}
            color="#cbd5e1"
            metalness={0.35}
            roughness={0.45}
          />
        </mesh>
        {/* High-voltage yellow triangle warning decal */}
        <mesh position={[0, 0.14, 0.094]}>
          <circleGeometry args={[0.055, 3]} />
          <meshStandardMaterial color="#facc15" roughness={0.4} />
        </mesh>
        {/* Main red emergency isolator switch + green power indicator LED */}
        <mesh position={[0.12, -0.06, 0.098]}>
          <boxGeometry args={[0.07, 0.07, 0.025]} />
          <meshStandardMaterial color="#dc2626" roughness={0.35} />
        </mesh>
        <mesh position={[-0.12, 0.24, 0.096]}>
          <sphereGeometry args={[0.012, 8, 8]} />
          <meshStandardMaterial color="#22c55e" emissive="#22c55e" emissiveIntensity={1.6} />
        </mesh>
        {/* Red 3-phase 400V CEE industrial socket below cabinet */}
        <mesh position={[-0.1, -0.44, 0.04]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.036, 0.036, 0.08, 12]} />
          <meshStandardMaterial color="#dc2626" roughness={0.4} />
        </mesh>
        {/* Blue 230V industrial socket */}
        <mesh position={[0.08, -0.44, 0.04]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.032, 0.032, 0.08, 12]} />
          <meshStandardMaterial color="#2563eb" roughness={0.4} />
        </mesh>
      </group>

      {/* === ZONE & BAY LABELS === */}
      {showLabels && cameraMode !== 'walkthrough' && (
        <group>
          {HALL.BAYS.map((bay) => (
            <Html
              key={bay.id}
              position={[(bay.xMin + bay.xMax) / 2, 0.05, bay.zMin === 0 ? 5.45 : 9.05]}
              center
              zIndexRange={[10, 0]}
              style={{ pointerEvents: 'none' }}
            >
              <div className="zone-badge">
                {bay.id} <span>5,4 × 5,75 m</span>
              </div>
            </Html>
          ))}
          <Html
            position={[3.4, 0.05, 5.55]}
            center
            zIndexRange={[10, 0]}
            style={{ pointerEvents: 'none' }}
          >
            <div className="zone-badge zone-workshop">
              PODGRZEBACZ / KANAPA <span>6,6 × 5,75 m</span>
            </div>
          </Html>
          <Html
            position={[2.25, 0.05, 12.2]}
            center
            zIndexRange={[10, 0]}
            style={{ pointerEvents: 'none' }}
          >
            <div className="zone-badge zone-office">
              BIURO <span>18 m²</span>
            </div>
          </Html>
          <Html
            position={[5.62, 0.05, 13.45]}
            center
            zIndexRange={[10, 0]}
            style={{ pointerEvents: 'none' }}
          >
            <div className="zone-badge zone-office">WC</div>
          </Html>
          <Html
            position={[0.85, 0.05, 7.25]}
            center
            zIndexRange={[10, 0]}
            style={{ pointerEvents: 'none' }}
          >
            <div className="zone-badge zone-gate">BRAMA 3,0 × 3,0 m</div>
          </Html>
        </group>
      )}
    </group>
  );
});
