import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { Html } from '@react-three/drei';
import { CameraMode, HALL } from '../types';
import { YARD } from '../utils/geometry';
import {
  createAsphaltRoadTextures,
  createGrassTextures,
  createPavingStoneTextures,
  createYardConcreteTextures,
  getCorrugatedMetalTextures,
  PbrTextureSet,
} from '../utils/textures';

interface ExteriorYardProps {
  showLabels: boolean;
  cameraMode: CameraMode;
  onBackgroundClick: () => void;
}

/** Instanced layered deciduous trees: renders all 22 yard trees (176 sub-meshes) in just 3 GPU draw calls */
const InstancedYardTrees: React.FC<{
  trees: Array<{ pos: [number, number, number]; scale: number; shade: string }>;
}> = ({ trees }) => {
  const shadowRef = useRef<THREE.InstancedMesh>(null);
  const trunkRef = useRef<THREE.InstancedMesh>(null);
  const canopyRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const shadow = shadowRef.current;
    const trunk = trunkRef.current;
    const canopy = canopyRef.current;
    if (!shadow || !trunk || !canopy) return;

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    trees.forEach((t, i) => {
      const [x, y, z] = t.pos;
      const s = t.scale;

      // Ground contact shadow ring
      dummy.position.set(x, y - 0.04, z);
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      shadow.setMatrixAt(i, dummy.matrix);

      // Tapered trunk
      dummy.position.set(x, y + 1.35 * s, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      trunk.setMatrixAt(i, dummy.matrix);

      // 4 layered foliage clusters per tree (88 instances in 1 draw call)
      const lobes: Array<[number, number, number, number, string]> = [
        [0, 3.65, 0, 1.55, t.shade],
        [0.85, 3.15, 0.5, 1.05, '#4b7b3f'],
        [-0.75, 3.25, -0.45, 1.02, '#31592a'],
        [-0.2, 4.25, 0.15, 0.95, '#568747'],
      ];
      lobes.forEach(([ox, oy, oz, r, hex], li) => {
        dummy.position.set(x + ox * s, y + oy * s, z + oz * s);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(r * s, r * s, r * s);
        dummy.updateMatrix();
        canopy.setMatrixAt(i * 4 + li, dummy.matrix);
        canopy.setColorAt(i * 4 + li, color.set(hex));
      });
    });

    shadow.instanceMatrix.needsUpdate = true;
    trunk.instanceMatrix.needsUpdate = true;
    canopy.instanceMatrix.needsUpdate = true;
    if (canopy.instanceColor) canopy.instanceColor.needsUpdate = true;
  }, [trees]);

  return (
    <group>
      <instancedMesh ref={shadowRef} args={[undefined, undefined, trees.length]}>
        <circleGeometry args={[1.9, 12]} />
        <meshBasicMaterial color="#1a2e16" transparent opacity={0.28} depthWrite={false} />
      </instancedMesh>
      <instancedMesh ref={trunkRef} args={[undefined, undefined, trees.length]} castShadow>
        <cylinderGeometry args={[0.15, 0.25, 2.75, 7]} />
        <meshStandardMaterial color="#59422e" roughness={0.95} />
      </instancedMesh>
      <instancedMesh ref={canopyRef} args={[undefined, undefined, trees.length * 4]} castShadow receiveShadow>
        <icosahedronGeometry args={[1.0, 1]} />
        <meshStandardMaterial color="#ffffff" roughness={0.88} />
      </instancedMesh>
    </group>
  );
};

/** Neighboring industrial gable-roof hall with corrugated steel cladding & roof depth maps */
const NeighborHall: React.FC<{
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
  wallHeight: number;
  ridgeHeight: number;
  ridgeAlong: 'x' | 'z';
  wallColor?: string;
  roofColor?: string;
  flushZMax?: boolean;
  claddingTex: PbrTextureSet;
  roofTex: PbrTextureSet;
  normalScale: THREE.Vector2;
}> = React.memo(({
  xMin,
  xMax,
  zMin,
  zMax,
  wallHeight,
  ridgeHeight,
  ridgeAlong,
  wallColor = '#cfd5dc',
  roofColor = '#555b63',
  flushZMax = false,
  claddingTex,
  roofTex,
  normalScale,
}) => {
  const w = xMax - xMin;
  const d = zMax - zMin;
  const cx = (xMin + xMax) / 2;
  const cz = (zMin + zMax) / 2;
  const halfSpan = ridgeAlong === 'x' ? d / 2 : w / 2;
  const slopeLen = Math.hypot(halfSpan + 0.25, ridgeHeight);
  const slopeAngle = Math.atan2(ridgeHeight, halfSpan);
  const roofCenterY = wallHeight + ridgeHeight / 2;
  const roofLenZ = flushZMax ? d + 0.22 : d + 0.4;
  const roofOffsetZ = flushZMax ? -0.11 : 0;
  const plinthLenZ = flushZMax ? d + 0.04 : d + 0.08;
  const plinthOffsetZ = flushZMax ? -0.02 : 0;

  const roofMatProps = {
    map: roofTex.map,
    normalMap: roofTex.normalMap,
    normalScale,
    roughnessMap: roofTex.roughnessMap,
    color: roofColor,
    roughness: 0.85,
    metalness: 0.26,
  };

  return (
    <group position={[cx, 0, cz]}>
      {/* Main building body with corrugated cladding */}
      <mesh position={[0, wallHeight / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[w, wallHeight, d]} />
        <meshStandardMaterial
          map={claddingTex.map}
          normalMap={claddingTex.normalMap}
          normalScale={normalScale}
          roughnessMap={claddingTex.roughnessMap}
          color={wallColor}
          roughness={0.86}
          metalness={0.14}
        />
      </mesh>
      {/* Concrete foundation plinth */}
      <mesh position={[0, 0.14, plinthOffsetZ]} receiveShadow>
        <boxGeometry args={[w + 0.08, 0.28, plinthLenZ]} />
        <meshStandardMaterial color="#8f969e" roughness={0.9} />
      </mesh>

      {/* Pitched two-slope corrugated gable roof */}
      {ridgeAlong === 'x' ? (
        <>
          <mesh
            position={[0, roofCenterY, -halfSpan / 2]}
            rotation={[-slopeAngle, 0, 0]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[w + 0.4, 0.14, slopeLen]} />
            <meshStandardMaterial {...roofMatProps} />
          </mesh>
          <mesh
            position={[0, roofCenterY, halfSpan / 2]}
            rotation={[slopeAngle, 0, 0]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[w + 0.4, 0.14, slopeLen]} />
            <meshStandardMaterial {...roofMatProps} />
          </mesh>
          {/* Ridge cap */}
          <mesh position={[0, wallHeight + ridgeHeight + 0.04, 0]}>
            <boxGeometry args={[w + 0.44, 0.12, 0.24]} />
            <meshStandardMaterial color="#3c424a" roughness={0.65} metalness={0.3} />
          </mesh>
        </>
      ) : (
        <>
          <mesh
            position={[-halfSpan / 2, roofCenterY, roofOffsetZ]}
            rotation={[0, 0, slopeAngle]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[slopeLen, 0.14, roofLenZ]} />
            <meshStandardMaterial {...roofMatProps} />
          </mesh>
          <mesh
            position={[halfSpan / 2, roofCenterY, roofOffsetZ]}
            rotation={[0, 0, -slopeAngle]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[slopeLen, 0.14, roofLenZ]} />
            <meshStandardMaterial {...roofMatProps} />
          </mesh>
          <mesh position={[0, wallHeight + ridgeHeight + 0.04, roofOffsetZ]}>
            <boxGeometry args={[0.24, 0.12, roofLenZ + 0.04]} />
            <meshStandardMaterial color="#3c424a" roughness={0.65} metalness={0.3} />
          </mesh>
        </>
      )}
    </group>
  );
});

/**
 * 1:1 exterior yard & logistics park surroundings for Smardzów (51.029821, 17.069814):
 * Compass alignment (matching the satellite photo with North UP in 2D top-down view):
 * - -X = North (our 14.5 m front wall with 3 m gate opens directly North onto the 14 m concrete plaza)
 * - +X = South (our 24.0 m depth runs vertically North->South toward the treeline & public asphalt road)
 * - -Z = East (eastern ~70 m continuation of the same 24 m deep dark-grey building + 40 x 37 m NE hall)
 * - +Z = West (wide concrete maneuvering plaza, twin N-S warehouses, central courtyard & Portiernia)
 */
export const ExteriorYard: React.FC<ExteriorYardProps> = React.memo(({
  showLabels,
  cameraMode,
  onBackgroundClick,
}) => {
  const yardConcreteWide = useMemo(() => createYardConcreteTextures(4, 18), []);
  const yardConcretePlaza = useMemo(() => createYardConcreteTextures(6, 16), []);
  const yardConcreteStrip = useMemo(() => createYardConcreteTextures(16, 3), []);
  const yardConcreteCourtyard = useMemo(() => createYardConcreteTextures(14, 7), []);
  const yardConcreteConnector = useMemo(() => createYardConcreteTextures(2, 8), []);
  const pavingTex = useMemo(() => createPavingStoneTextures(2, 10), []);
  const grassTex = useMemo(() => createGrassTextures(32, 42), []);
  const asphaltTex = useMemo(() => createAsphaltRoadTextures(28), []);
  const neighborWallTex = useMemo(() => getCorrugatedMetalTextures(14, 1), []);
  const neighborRoofTex = useMemo(() => getCorrugatedMetalTextures(18, 4), []);

  const normalScales = useMemo(
    () => ({
      concrete: new THREE.Vector2(0.85, 0.85),
      paving: new THREE.Vector2(1.15, 1.15),
      grass: new THREE.Vector2(0.95, 0.95),
      asphalt: new THREE.Vector2(1.05, 1.05),
      corrugated: new THREE.Vector2(0.95, 0.95),
    }),
    []
  );

  const concreteMatProps = (tex: PbrTextureSet, color = '#e2e5e0', roughness = 0.94) => ({
    map: tex.map,
    normalMap: tex.normalMap,
    normalScale: normalScales.concrete,
    roughnessMap: tex.roughnessMap,
    roughness,
    color,
  });

  // Mature deciduous trees scaled 1:1 to the rescaled Smardzów complex
  // (-X = North, +X = South, -Z = East, +Z = West)
  const trees = useMemo<Array<{ pos: [number, number, number]; scale: number; shade: string }>>(
    () => [
      // Southern treeline directly behind our hall & eastern continuation (Z: -74..+18, X ~ 31..33)
      { pos: [31.5, 0, -73.0], scale: 1.55, shade: '#3c6833' },
      { pos: [32.2, 0, -63.0], scale: 1.65, shade: '#355c2d' },
      { pos: [31.8, 0, -53.0], scale: 1.5, shade: '#416f37' },
      { pos: [32.5, 0, -43.0], scale: 1.7, shade: '#345a2b' },
      { pos: [32.0, 0, -33.0], scale: 1.6, shade: '#3c6833' },
      { pos: [32.4, 0, -23.0], scale: 1.55, shade: '#36602e' },
      { pos: [31.8, 0, -13.0], scale: 1.7, shade: '#427038' },
      { pos: [32.2, 0, -3.0], scale: 1.6, shade: '#355c2d' },
      { pos: [32.0, 0, 7.0], scale: 1.65, shade: '#3e6b35' },
      { pos: [31.5, 0, 17.0], scale: 1.75, shade: '#305729' },

      // Dense southern trees in the green lawn west of our hall & behind Portiernia (Z: 25..66)
      { pos: [28.0, 0, 26.0], scale: 1.65, shade: '#38632f' },
      { pos: [26.5, 0, 35.5], scale: 1.75, shade: '#447239' },
      { pos: [25.0, 0, 45.0], scale: 1.6, shade: '#345a2b' },
      { pos: [23.5, 0, 54.5], scale: 1.7, shade: '#3c6833' },
      { pos: [22.0, 0, 64.0], scale: 1.55, shade: '#355e2d' },

      // Trees west of the main street entrance (Z > 91)
      { pos: [26.0, 0, 93.0], scale: 1.6, shade: '#406f35' },
      { pos: [27.5, 0, 103.0], scale: 1.7, shade: '#355e2d' },

      // Trees along the western road bend (left edge of satellite photo, Z ~ 91..93)
      { pos: [4.0, 0, 91.5], scale: 1.55, shade: '#3a6632' },
      { pos: [-7.0, 0, 92.5], scale: 1.68, shade: '#45733a' },
      { pos: [-18.0, 0, 92.0], scale: 1.55, shade: '#345d2c' },

      // Lush eastern & north-eastern treeline (east of the 40x37 m NE hall & eastern hall, Z ~ -76..-84)
      { pos: [-56.0, 0, -76.0], scale: 1.65, shade: '#396430' },
      { pos: [-44.0, 0, -77.5], scale: 1.75, shade: '#31572a' },
      { pos: [-31.0, 0, -77.0], scale: 1.6, shade: '#416f37' },
      { pos: [-19.0, 0, -78.0], scale: 1.65, shade: '#345c2c' },
      { pos: [-5.0, 0, -83.0], scale: 1.7, shade: '#3c6933' },
      { pos: [9.0, 0, -82.0], scale: 1.6, shade: '#355c2d' },
      { pos: [21.0, 0, -81.0], scale: 1.72, shade: '#3c6833' },

      // Greenery north of the big NE hall (X ~ -60..-66)
      { pos: [-60.0, 0, -37.0], scale: 1.55, shade: '#3c6933' },
      { pos: [-62.0, 0, -51.0], scale: 1.7, shade: '#345c2c' },
      { pos: [-59.5, 0, -64.0], scale: 1.6, shade: '#437138' },
    ],
    []
  );

  return (
    <group>
      {/* === BASE GREEN MEADOW / SURROUNDING TERRAIN (ends cleanly at south edge of asphalt road X = 45.5) === */}
      <mesh
        position={[-39.75, -0.1, 10]}
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow
        onClick={(e) => {
          e.stopPropagation();
          onBackgroundClick();
        }}
      >
        <planeGeometry args={[170.5, 260]} />
        <meshStandardMaterial
          map={grassTex.map}
          normalMap={grassTex.normalMap}
          normalScale={normalScales.grass}
          roughnessMap={grassTex.roughnessMap}
          roughness={0.98}
        />
      </mesh>

      {/* === POURED LIGHT-GREY CONCRETE MANEUVERING YARD & DRIVEWAYS (1:1 RESCALED, ZERO OVERLAP) === */}
      {/* 1. North Concrete Drive Lane directly outside our 3 m gate & eastern hall (X: -14..0, Z: -78..14.5) */}
      <mesh position={[-7.0, -0.02, -31.75]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[14.0, 92.5]} />
        <meshStandardMaterial {...concreteMatProps(yardConcreteWide)} />
      </mesh>

      {/* 2. Main Concrete Maneuvering Plaza west/NW of our hall (X: -19..4.3, Z: 14.5..88.5) */}
      <mesh position={[-7.35, -0.02, 51.5]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[23.3, 74.0]} />
        <meshStandardMaterial {...concreteMatProps(yardConcretePlaza)} />
      </mesh>

      {/* 3. Connector strip between North lane and East N-S warehouse / grass strip (X: -17..-14, Z: -17..14.5) */}
      <mesh position={[-15.5, -0.02, -1.25]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[3.0, 31.5]} />
        <meshStandardMaterial {...concreteMatProps(yardConcreteConnector)} />
      </mesh>

      {/* Smooth curved SW turning apron widening between N-S driveway and main lane (X: -22..-17, Z: -17..-11) */}
      <mesh position={[-19.5, -0.02, -14.0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[5.0, 6.0]} />
        <meshStandardMaterial {...concreteMatProps(yardConcreteConnector)} />
      </mesh>

      {/* 4. North-South Concrete Driveway west of the 40x37 m NE hall (X: -95..-14, Z: -28..-17) */}
      <mesh position={[-54.5, -0.02, -22.5]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[81.0, 11.0]} />
        <meshStandardMaterial {...concreteMatProps(yardConcreteStrip)} />
      </mesh>

      {/* 5. Central Concrete Courtyard between twin N-S warehouses (X: -95..-19, Z: 16.4..46.5) */}
      <mesh position={[-57.0, -0.02, 31.45]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[76.0, 30.1]} />
        <meshStandardMaterial {...concreteMatProps(yardConcreteCourtyard, '#d6d8d4', 0.96)} />
      </mesh>

      {/* Reddish paving-stone (kostka brukowa) threshold strips at East & West N-S warehouses */}
      <mesh position={[-15.2, -0.008, 6.35]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[3.6, 20.1]} />
        <meshStandardMaterial
          map={pavingTex.map}
          normalMap={pavingTex.normalMap}
          normalScale={normalScales.paving}
          roughnessMap={pavingTex.roughnessMap}
          roughness={0.96}
          polygonOffset
          polygonOffsetFactor={-2}
          polygonOffsetUnits={-2}
        />
      </mesh>
      <mesh position={[-17.6, -0.008, 49.5]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[2.8, 6.5]} />
        <meshStandardMaterial
          map={pavingTex.map}
          normalMap={pavingTex.normalMap}
          normalScale={normalScales.paving}
          roughnessMap={pavingTex.roughnessMap}
          roughness={0.96}
          polygonOffset
          polygonOffsetFactor={-2}
          polygonOffsetUnits={-2}
        />
      </mesh>

      {/* 6. West Loop Drive Lane around the West twin N-S warehouse (X: -92..-19, Z: 74..88.5) */}
      <mesh position={[-55.5, -0.02, 81.25]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[73.0, 14.5]} />
        <meshStandardMaterial {...concreteMatProps(yardConcreteStrip)} />
      </mesh>

      {/* 7. Southern Main Entrance Road connecting plaza to public asphalt street (X: 4.3..37, Z: 73.5..88.5) */}
      <mesh position={[20.65, -0.02, 81.0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[32.7, 15.0]} />
        <meshStandardMaterial {...concreteMatProps(yardConcreteStrip, '#dcdfda', 0.95)} />
      </mesh>

      {/* Subtle concrete threshold apron right under our 3 m gate (seamless transition to Y=0) */}
      <mesh position={[-0.35, -0.008, 7.25]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[0.7, 3.3]} />
        <meshStandardMaterial color="#9ea4ab" roughness={0.75} />
      </mesh>

      {/* === CONCRETE CURBS & PARKING BAY MARKINGS OUTSIDE === */}
      {/* Curbs framing the green grass strip between East N-S warehouse & N-S driveway */}
      <mesh position={[-58.5, 0.07, -16.92]} receiveShadow castShadow>
        <boxGeometry args={[73.0, 0.16, 0.18]} />
        <meshStandardMaterial color="#b4b9bf" roughness={0.85} />
      </mesh>
      <mesh position={[-17.08, 0.07, -7.35]} receiveShadow castShadow>
        <boxGeometry args={[0.18, 0.16, 7.3]} />
        <meshStandardMaterial color="#b4b9bf" roughness={0.85} />
      </mesh>
      {/* South curb of the main plaza framing the grassy lawn between Portiernia & our West wall */}
      <mesh position={[4.38, 0.07, 39.0]} receiveShadow castShadow>
        <boxGeometry args={[0.18, 0.16, 49.0]} />
        <meshStandardMaterial color="#b4b9bf" roughness={0.85} />
      </mesh>
      {/* North curb opposite the eastern concrete drive lane */}
      <mesh position={[-14.08, 0.07, -53.0]} receiveShadow castShadow>
        <boxGeometry args={[0.18, 0.16, 50.0]} />
        <meshStandardMaterial color="#b4b9bf" roughness={0.85} />
      </mesh>
      {/* Eastern end curb of the north drive lane */}
      <mesh position={[-7.0, 0.07, -78.08]} receiveShadow castShadow>
        <boxGeometry args={[14.0, 0.16, 0.18]} />
        <meshStandardMaterial color="#b4b9bf" roughness={0.85} />
      </mesh>

      {/* White painted outdoor parking stall lines along north facade east of our gate (4 visitor spots) */}
      {[-2.0, -5.0, -8.0, -11.0, -14.0].map((pz, i) => (
        <mesh key={`park-${i}`} position={[-2.6, -0.008, pz]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[4.4, 0.12]} />
          <meshBasicMaterial color="#ffffff" transparent opacity={0.72} />
        </mesh>
      ))}

      {/* === PUBLIC ASPHALT ROAD DIRECTLY SOUTH OF OUR HALL (runs E-W along Z) + AGRICULTURAL FIELD === */}
      <mesh position={[41.0, -0.05, 10]} rotation={[-Math.PI / 2, 0, Math.PI / 2]} receiveShadow>
        <planeGeometry args={[260, 9.0]} />
        <meshStandardMaterial
          map={asphaltTex.map}
          normalMap={asphaltTex.normalMap}
          normalScale={normalScales.asphalt}
          roughnessMap={asphaltTex.roughnessMap}
          roughness={0.96}
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-1}
        />
      </mesh>
      {/* Tilled agricultural field south of the street (starts flush at X = 45.5, zero overlap with grass) */}
      <mesh position={[80.5, -0.1, 10]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[70, 260]} />
        <meshStandardMaterial color="#585447" roughness={0.96} />
      </mesh>

      {/* === NEIGHBORING INDUSTRIAL HALLS & GATEHOUSE (1:1 RESCALED TO MATCH SATELLITE PHOTO) === */}
      {/* 1. Eastern continuation of our own 24 m deep dark-grey hall (attached seamlessly to our Z = 0 east wall) */}
      <NeighborHall
        xMin={-0.25}
        xMax={24.25}
        zMin={-70.0}
        zMax={-0.28}
        wallHeight={HALL.HEIGHT}
        ridgeHeight={2.0}
        ridgeAlong="z"
        flushZMax
        wallColor="#cfd5dc"
        roofColor="#4d535c"
        claddingTex={neighborWallTex}
        roofTex={neighborRoofTex}
        normalScale={normalScales.corrugated}
      />
      {/* Industrial roller doors on the north facade of the eastern hall continuation */}
      {[-12, -26, -40, -56].map((dz, i) => (
        <mesh key={`edoor-${i}`} position={[-0.28, 1.65, dz]}>
          <boxGeometry args={[0.08, 3.3, 3.4]} />
          <meshStandardMaterial color="#6b7280" roughness={0.55} metalness={0.3} />
        </mesh>
      ))}

      {/* 2. Large nearly-square dark-grey hall (~40 x 37 m) across the 14 m north concrete lane (NE) */}
      <NeighborHall
        xMin={-51.0}
        xMax={-14.0}
        zMin={-68.2}
        zMax={-28.0}
        wallHeight={5.2}
        ridgeHeight={2.4}
        ridgeAlong="z"
        wallColor="#cbd1d8"
        roofColor="#50565f"
        claddingTex={neighborWallTex}
        roofTex={neighborRoofTex}
        normalScale={normalScales.corrugated}
      />
      {/* Industrial dock doors on the west facade of the large NE hall facing the N-S driveway */}
      {[-43, -33, -23].map((dx, i) => (
        <mesh key={`nedoor-${i}`} position={[dx, 1.75, -27.96]}>
          <boxGeometry args={[3.4, 3.5, 0.08]} />
          <meshStandardMaterial color="#d8dde4" roughness={0.5} metalness={0.25} />
        </mesh>
      ))}

      {/* 3. East twin N-S warehouse (~20 x 78 m, directly north of our hall across the plaza) */}
      <NeighborHall
        xMin={-95.0}
        xMax={-17.0}
        zMin={-3.7}
        zMax={16.4}
        wallHeight={4.6}
        ridgeHeight={1.8}
        ridgeAlong="x"
        wallColor="#d5d9df"
        roofColor="#737880"
        claddingTex={neighborWallTex}
        roofTex={neighborRoofTex}
        normalScale={normalScales.corrugated}
      />

      {/* 4. West twin N-S warehouse (~20 x 76 m, flanking the 30 m central concrete courtyard) */}
      <NeighborHall
        xMin={-95.0}
        xMax={-19.0}
        zMin={46.5}
        zMax={66.6}
        wallHeight={4.6}
        ridgeHeight={1.8}
        ridgeAlong="x"
        wallColor="#d5d9df"
        roofColor="#737880"
        claddingTex={neighborWallTex}
        roofTex={neighborRoofTex}
        normalScale={normalScales.corrugated}
      />

      {/* 5. Small Gatehouse / Portiernia beside the southern street entrance */}
      <NeighborHall
        xMin={4.3}
        xMax={12.7}
        zMin={63.5}
        zMax={72.9}
        wallHeight={3.2}
        ridgeHeight={1.1}
        ridgeAlong="z"
        wallColor="#d8dde3"
        roofColor="#464c56"
        claddingTex={neighborWallTex}
        roofTex={neighborRoofTex}
        normalScale={normalScales.corrugated}
      />

      {/* 6. Detached dark-roof hall further west across the loop drive for horizon depth */}
      <NeighborHall
        xMin={-56.0}
        xMax={-34.0}
        zMin={90.5}
        zMax={108.5}
        wallHeight={4.5}
        ridgeHeight={1.8}
        ridgeAlong="z"
        wallColor="#cfd4da"
        roofColor="#4b515b"
        claddingTex={neighborWallTex}
        roofTex={neighborRoofTex}
        normalScale={normalScales.corrugated}
      />

      {/* === PERIMETER FENCE & OPEN ENTRANCE GATE POSTS === */}
      {/* Open main street gate steel posts */}
      <mesh position={[31.0, 1.25, 73.3]} castShadow>
        <boxGeometry args={[0.26, 2.5, 0.26]} />
        <meshStandardMaterial color="#334155" metalness={0.5} roughness={0.4} />
      </mesh>
      <mesh position={[31.0, 1.25, 88.7]} castShadow>
        <boxGeometry args={[0.26, 2.5, 0.26]} />
        <meshStandardMaterial color="#334155" metalness={0.5} roughness={0.4} />
      </mesh>
      {/* East perimeter panel fence */}
      <mesh position={[-32.0, 1.1, -78.5]}>
        <boxGeometry args={[126.0, 2.2, 0.1]} />
        <meshStandardMaterial color="#475569" roughness={0.7} metalness={0.35} transparent opacity={0.68} />
      </mesh>
      {/* South perimeter fence behind treeline */}
      <mesh position={[31.0, 1.1, -2.5]}>
        <boxGeometry args={[0.1, 2.2, 152.0]} />
        <meshStandardMaterial color="#475569" roughness={0.7} metalness={0.35} transparent opacity={0.68} />
      </mesh>

      {/* === INSTANCED TREES & PERIMETER GREENERY (3 draw calls total) === */}
      <InstancedYardTrees trees={trees} />

      {/* Exterior LED floodlight mounted above our 3 m gate */}
      <group position={[-0.3, 3.45, 7.25]}>
        <mesh>
          <boxGeometry args={[0.16, 0.14, 0.36]} />
          <meshStandardMaterial color="#1e293b" metalness={0.6} roughness={0.4} />
        </mesh>
        <mesh position={[-0.085, -0.02, 0]}>
          <boxGeometry args={[0.02, 0.1, 0.3]} />
          <meshStandardMaterial
            color="#ffffff"
            emissive="#fef9c3"
            emissiveIntensity={1.9}
            toneMapped={false}
          />
        </mesh>
      </group>

      {/* === OUR HALL'S EXTERIOR GABLE ROOF (visible only in walkthrough, ridge along E-W Z axis matching eastern hall) === */}
      {cameraMode === 'walkthrough' && (
        <group position={[HALL.LENGTH / 2, HALL.HEIGHT, HALL.WIDTH / 2]}>
          <mesh
            position={[-HALL.LENGTH / 4, 1.0, 0.08]}
            rotation={[0, 0, Math.atan2(2.0, HALL.LENGTH / 2)]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[Math.hypot(HALL.LENGTH / 2 + 0.35, 2.0), 0.14, HALL.WIDTH + 0.6]} />
            <meshStandardMaterial
              map={neighborRoofTex.map}
              normalMap={neighborRoofTex.normalMap}
              normalScale={normalScales.corrugated}
              roughnessMap={neighborRoofTex.roughnessMap}
              color="#4d535c"
              roughness={0.82}
              metalness={0.28}
            />
          </mesh>
          <mesh
            position={[HALL.LENGTH / 4, 1.0, 0.08]}
            rotation={[0, 0, -Math.atan2(2.0, HALL.LENGTH / 2)]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[Math.hypot(HALL.LENGTH / 2 + 0.35, 2.0), 0.14, HALL.WIDTH + 0.6]} />
            <meshStandardMaterial
              map={neighborRoofTex.map}
              normalMap={neighborRoofTex.normalMap}
              normalScale={normalScales.corrugated}
              roughnessMap={neighborRoofTex.roughnessMap}
              color="#4d535c"
              roughness={0.82}
              metalness={0.28}
            />
          </mesh>
          <mesh position={[0, 2.04, 0.08]}>
            <boxGeometry args={[0.28, 0.14, HALL.WIDTH + 0.64]} />
            <meshStandardMaterial color="#373c44" roughness={0.6} metalness={0.35} />
          </mesh>
        </group>
      )}

      {/* === EXTERIOR YARD LABELS (in 3D / 2D planning modes) === */}
      {showLabels && cameraMode !== 'walkthrough' && (
        <group>
          <Html
            position={[-5.5, 0.08, 7.25]}
            center
            zIndexRange={[10, 0]}
            style={{ pointerEvents: 'none' }}
          >
            <div className="zone-badge zone-yard">
              PODJAZD PRZED BRAMĄ <span>~14 m</span>
            </div>
          </Html>
          <Html
            position={[-7.5, 0.08, 42.0]}
            center
            zIndexRange={[10, 0]}
            style={{ pointerEvents: 'none' }}
          >
            <div className="zone-badge zone-yard">
              PLAC MANEWROWY <span>{YARD.COORDS_LABEL}</span>
            </div>
          </Html>
          <Html
            position={[-7.0, 0.08, -22.0]}
            center
            zIndexRange={[10, 0]}
            style={{ pointerEvents: 'none' }}
          >
            <div className="zone-badge zone-yard">
              DROGA DOJAZDOWA / PARKING <span>14 m</span>
            </div>
          </Html>
        </group>
      )}
    </group>
  );
});
