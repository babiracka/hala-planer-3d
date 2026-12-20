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
      <mesh position={[0, 0.14, 0]} receiveShadow>
        <boxGeometry args={[w + 0.08, 0.28, d + 0.08]} />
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
            position={[-halfSpan / 2, roofCenterY, 0]}
            rotation={[0, 0, slopeAngle]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[slopeLen, 0.14, d + 0.4]} />
            <meshStandardMaterial {...roofMatProps} />
          </mesh>
          <mesh
            position={[halfSpan / 2, roofCenterY, 0]}
            rotation={[0, 0, -slopeAngle]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[slopeLen, 0.14, d + 0.4]} />
            <meshStandardMaterial {...roofMatProps} />
          </mesh>
          <mesh position={[0, wallHeight + ridgeHeight + 0.04, 0]}>
            <boxGeometry args={[0.24, 0.12, d + 0.44]} />
            <meshStandardMaterial color="#3c424a" roughness={0.65} metalness={0.3} />
          </mesh>
        </>
      )}
    </group>
  );
});

/**
 * 1:1 exterior yard & logistics park surroundings for Smardzów (51.029821, 17.069814):
 * - Concrete entry driveway directly outside the 3 m gate (X < 0)
 * - Wide southern maneuvering plaza (plac manewrowy) & east-west drive lane
 * - Central courtyard between the twin N-S warehouses, gatehouse, trees & asphalt street
 */
export const ExteriorYard: React.FC<ExteriorYardProps> = React.memo(({
  showLabels,
  cameraMode,
  onBackgroundClick,
}) => {
  const yardConcreteWide = useMemo(() => createYardConcreteTextures(10, 4), []);
  const yardConcreteStrip = useMemo(() => createYardConcreteTextures(3, 9), []);
  const yardConcreteCourtyard = useMemo(() => createYardConcreteTextures(5, 8), []);
  const pavingTex = useMemo(() => createPavingStoneTextures(7, 2), []);
  const grassTex = useMemo(() => createGrassTextures(24, 24), []);
  const asphaltTex = useMemo(() => createAsphaltRoadTextures(18), []);
  const neighborWallTex = useMemo(() => getCorrugatedMetalTextures(10, 1), []);
  const neighborRoofTex = useMemo(() => getCorrugatedMetalTextures(14, 3), []);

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

  // Trees along the southern street treeline, western edge, and north/east greenery
  const trees = useMemo<Array<{ pos: [number, number, number]; scale: number; shade: string }>>(
    () => [
      // Southern treeline along the asphalt street (with gap at X = -52..-46 for main entrance)
      { pos: [-66, 0, 36.2], scale: 1.25, shade: '#355e2d' },
      { pos: [-60, 0, 36.6], scale: 1.15, shade: '#406f35' },
      { pos: [-55.5, 0, 36.0], scale: 1.05, shade: '#345c2c' },
      { pos: [-38, 0, 36.5], scale: 1.2, shade: '#3c6833' },
      { pos: [-31.5, 0, 36.8], scale: 1.3, shade: '#345a2b' },
      { pos: [-25, 0, 36.4], scale: 1.15, shade: '#447239' },
      { pos: [-18.5, 0, 36.7], scale: 1.25, shade: '#38632f' },
      { pos: [-11, 0, 36.9], scale: 1.35, shade: '#305729' },
      { pos: [-4, 0, 37.0], scale: 1.2, shade: '#3e6b35' },
      { pos: [4, 0, 37.1], scale: 1.25, shade: '#36602e' },
      { pos: [12, 0, 37.0], scale: 1.3, shade: '#427038' },
      { pos: [20, 0, 36.8], scale: 1.18, shade: '#355c2d' },
      { pos: [28, 0, 36.5], scale: 1.22, shade: '#3c6833' },

      // Trees along the western road bend (just like the satellite photo)
      { pos: [-55.5, 0, 12.0], scale: 1.15, shade: '#3a6632' },
      { pos: [-56.0, 0, 6.0], scale: 1.22, shade: '#45733a' },
      { pos: [-55.5, 0, 0.0], scale: 1.1, shade: '#345d2c' },

      // Greenery north & east of our hall
      { pos: [33.5, 0, 4.0], scale: 1.2, shade: '#396430' },
      { pos: [34.2, 0, 12.0], scale: 1.3, shade: '#31572a' },
      { pos: [33.8, 0, 22.0], scale: 1.15, shade: '#416f37' },
      { pos: [6.0, 0, -6.5], scale: 1.15, shade: '#3c6933' },
      { pos: [15.5, 0, -7.2], scale: 1.25, shade: '#345c2c' },
      { pos: [24.5, 0, -6.0], scale: 1.18, shade: '#437138' },
    ],
    []
  );

  return (
    <group>
      {/* === BASE GREEN MEADOW / SURROUNDING TERRAIN === */}
      <mesh
        position={[-12, -0.06, 16]}
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow
        onClick={(e) => {
          e.stopPropagation();
          onBackgroundClick();
        }}
      >
        <planeGeometry args={[175, 130]} />
        <meshStandardMaterial
          map={grassTex.map}
          normalMap={grassTex.normalMap}
          normalScale={normalScales.grass}
          roughnessMap={grassTex.roughnessMap}
          roughness={0.98}
        />
      </mesh>

      {/* === POURED LIGHT-GREY CONCRETE MANEUVERING YARD & DRIVEWAYS === */}
      {/* 1. West Entry Driveway directly outside our 3 m gate (X: -9.5..0.0, Z: -18..15) */}
      <mesh position={[-4.75, -0.02, -1.5]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[9.7, 33.2]} />
        <meshStandardMaterial {...concreteMatProps(yardConcreteStrip)} />
      </mesh>

      {/* Smooth curved SW turning apron widening between driveway and main plaza */}
      <mesh position={[-11.8, -0.019, 14.0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[5.4, 3.8]} />
        <meshStandardMaterial {...concreteMatProps(yardConcreteStrip)} />
      </mesh>

      {/* 2. South Concrete Drive Lane running along south side of our hall (X: -10..30, Z: 14.5..22.2) */}
      <mesh position={[10.0, -0.02, 18.35]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[40.2, 7.7]} />
        <meshStandardMaterial {...concreteMatProps(yardConcreteWide)} />
      </mesh>

      {/* 3. Main Concrete Maneuvering Plaza (Plac manewrowy, X: -53..-9.5, Z: 14.5..27.8) */}
      <mesh position={[-31.25, -0.02, 21.15]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[43.8, 13.3]} />
        <meshStandardMaterial {...concreteMatProps(yardConcreteWide)} />
      </mesh>

      {/* 4. Central Courtyard between twin N-S halls (X: -39..-21.5, Z: -18..14.5) */}
      <mesh position={[-30.25, -0.022, -1.75]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[17.6, 32.6]} />
        <meshStandardMaterial {...concreteMatProps(yardConcreteCourtyard, '#d6d8d4', 0.96)} />
      </mesh>

      {/* Reddish paving-stone (kostka brukowa) threshold strips at courtyard entrance (from satellite photo) */}
      <mesh position={[-25.2, -0.014, 14.2]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[6.8, 1.8]} />
        <meshStandardMaterial
          map={pavingTex.map}
          normalMap={pavingTex.normalMap}
          normalScale={normalScales.paving}
          roughnessMap={pavingTex.roughnessMap}
          roughness={0.96}
        />
      </mesh>
      <mesh position={[-37.5, -0.014, 14.2]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[3.2, 1.8]} />
        <meshStandardMaterial
          map={pavingTex.map}
          normalMap={pavingTex.normalMap}
          normalScale={normalScales.paving}
          roughnessMap={pavingTex.roughnessMap}
          roughness={0.96}
        />
      </mesh>

      {/* 5. West Loop Drive Lane around the left N-S hall (X: -53.5..-46.5, Z: -16..15) */}
      <mesh position={[-50.0, -0.02, -0.5]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[7.2, 31.2]} />
        <meshStandardMaterial {...concreteMatProps(yardConcreteStrip)} />
      </mesh>

      {/* 6. Southern Main Entrance Road connecting plaza to public asphalt street (X: -52..-46, Z: 27.6..40.5) */}
      <mesh position={[-49.0, -0.02, 34.0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[6.4, 13.2]} />
        <meshStandardMaterial {...concreteMatProps(yardConcreteStrip, '#dcdfda', 0.95)} />
      </mesh>

      {/* Subtle concrete threshold apron right under our 3 m gate (seamless transition to Y=0) */}
      <mesh position={[-0.3, -0.01, 7.25]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[0.7, 3.3]} />
        <meshStandardMaterial color="#9ea4ab" roughness={0.75} />
      </mesh>

      {/* === CONCRETE CURBS & PARKING BAY MARKINGS OUTSIDE === */}
      {/* Concrete curbs framing the green grass strip west of our entry driveway (X = -14..-9.5, Z = -18..13.5) */}
      <mesh position={[-9.55, 0.06, -2.25]} receiveShadow castShadow>
        <boxGeometry args={[0.16, 0.14, 31.5]} />
        <meshStandardMaterial color="#b4b9bf" roughness={0.85} />
      </mesh>
      <mesh position={[-11.75, 0.06, 13.45]} receiveShadow castShadow>
        <boxGeometry args={[4.5, 0.14, 0.16]} />
        <meshStandardMaterial color="#b4b9bf" roughness={0.85} />
      </mesh>
      {/* Curbs along the southern concrete lane opposite our hall */}
      <mesh position={[4.0, 0.06, 22.25]} receiveShadow castShadow>
        <boxGeometry args={[43.2, 0.14, 0.16]} />
        <meshStandardMaterial color="#b4b9bf" roughness={0.85} />
      </mesh>
      {/* Eastern end curb of the south lane */}
      <mesh position={[30.05, 0.06, 18.35]} receiveShadow castShadow>
        <boxGeometry args={[0.16, 0.14, 7.8]} />
        <meshStandardMaterial color="#b4b9bf" roughness={0.85} />
      </mesh>

      {/* White painted outdoor parking stall lines along south wall (4 visitor spots, X: 2..14, Z: 15..19.5) */}
      {[2.0, 4.8, 7.6, 10.4, 13.2].map((px, i) => (
        <mesh key={`park-${i}`} position={[px, -0.012, 16.8]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.1, 4.4]} />
          <meshBasicMaterial color="#ffffff" transparent opacity={0.72} />
        </mesh>
      ))}

      {/* === PUBLIC ASPHALT ROAD AT THE SOUTH + AGRICULTURAL FIELD === */}
      <mesh position={[-12, -0.03, 43.2]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[175, 7.6]} />
        <meshStandardMaterial
          map={asphaltTex.map}
          normalMap={asphaltTex.normalMap}
          normalScale={normalScales.asphalt}
          roughnessMap={asphaltTex.roughnessMap}
          roughness={0.96}
        />
      </mesh>
      {/* Tilled agricultural field south of the street */}
      <mesh position={[-12, -0.05, 62.5]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[175, 32]} />
        <meshStandardMaterial color="#585447" roughness={0.96} />
      </mesh>

      {/* === NEIGHBORING INDUSTRIAL HALLS & GATEHOUSE (MATCHING SATELLITE PHOTO) === */}
      {/* 1. South long dark-grey hall across the 7.5 m concrete lane */}
      <NeighborHall
        xMin={-17.5}
        xMax={25.5}
        zMin={22.5}
        zMax={34.5}
        wallHeight={4.1}
        ridgeHeight={1.55}
        ridgeAlong="x"
        wallColor="#cbd1d8"
        roofColor="#4c515a"
        claddingTex={neighborWallTex}
        roofTex={neighborRoofTex}
        normalScale={normalScales.corrugated}
      />
      {/* Subtle industrial roller doors on the north facade of the south neighbor hall */}
      {[-11, -3, 6, 15].map((dx, i) => (
        <mesh key={`ndoor-${i}`} position={[dx, 1.6, 22.46]}>
          <boxGeometry args={[3.2, 3.2, 0.08]} />
          <meshStandardMaterial color="#6b7280" roughness={0.55} metalness={0.3} />
        </mesh>
      ))}

      {/* 2. East twin N-S warehouse (across grass strip west of our driveway) */}
      <NeighborHall
        xMin={-21.5}
        xMax={-14.0}
        zMin={-20.0}
        zMax={13.5}
        wallHeight={3.8}
        ridgeHeight={1.25}
        ridgeAlong="z"
        wallColor="#d5d9df"
        roofColor="#737880"
        claddingTex={neighborWallTex}
        roofTex={neighborRoofTex}
        normalScale={normalScales.corrugated}
      />

      {/* 3. West twin N-S warehouse (flanking the central courtyard) */}
      <NeighborHall
        xMin={-46.5}
        xMax={-39.0}
        zMin={-20.0}
        zMax={13.5}
        wallHeight={3.8}
        ridgeHeight={1.25}
        ridgeAlong="z"
        wallColor="#d5d9df"
        roofColor="#737880"
        claddingTex={neighborWallTex}
        roofTex={neighborRoofTex}
        normalScale={normalScales.corrugated}
      />

      {/* 4. Small Gatehouse / Portiernia beside the southern street entrance */}
      <NeighborHall
        xMin={-46.0}
        xMax={-41.5}
        zMin={28.0}
        zMax={31.5}
        wallHeight={2.8}
        ridgeHeight={0.85}
        ridgeAlong="x"
        wallColor="#d8dde3"
        roofColor="#464c56"
        claddingTex={neighborWallTex}
        roofTex={neighborRoofTex}
        normalScale={normalScales.corrugated}
      />

      {/* 5. Detached house/hall further west for realistic horizon depth */}
      <NeighborHall
        xMin={-66.0}
        xMax={-56.5}
        zMin={15.0}
        zMax={30.5}
        wallHeight={4.2}
        ridgeHeight={1.6}
        ridgeAlong="z"
        wallColor="#cfd4da"
        roofColor="#525862"
        claddingTex={neighborWallTex}
        roofTex={neighborRoofTex}
        normalScale={normalScales.corrugated}
      />

      {/* === PERIMETER FENCE & OPEN ENTRANCE GATE POSTS === */}
      {/* Open main street gate steel posts */}
      <mesh position={[-52.2, 1.15, 35.8]} castShadow>
        <boxGeometry args={[0.22, 2.3, 0.22]} />
        <meshStandardMaterial color="#334155" metalness={0.5} roughness={0.4} />
      </mesh>
      <mesh position={[-45.8, 1.15, 35.8]} castShadow>
        <boxGeometry args={[0.22, 2.3, 0.22]} />
        <meshStandardMaterial color="#334155" metalness={0.5} roughness={0.4} />
      </mesh>
      {/* East perimeter panel fence */}
      <mesh position={[30.5, 1.0, 12.0]}>
        <boxGeometry args={[0.08, 2.0, 48.0]} />
        <meshStandardMaterial color="#475569" roughness={0.7} metalness={0.35} transparent opacity={0.68} />
      </mesh>
      {/* South perimeter fence behind treeline */}
      <mesh position={[-7.5, 1.0, 35.8]}>
        <boxGeometry args={[76.5, 2.0, 0.08]} />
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

      {/* === OUR HALL'S EXTERIOR GABLE ROOF (visible only in walkthrough so 3D/2D stays open from above) === */}
      {cameraMode === 'walkthrough' && (
        <group position={[HALL.LENGTH / 2, HALL.HEIGHT, HALL.WIDTH / 2]}>
          <mesh
            position={[0, 0.72, -HALL.WIDTH / 4]}
            rotation={[-0.19, 0, 0]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[HALL.LENGTH + 0.7, 0.14, HALL.WIDTH / 2 + 0.5]} />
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
            position={[0, 0.72, HALL.WIDTH / 4]}
            rotation={[0.19, 0, 0]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[HALL.LENGTH + 0.7, 0.14, HALL.WIDTH / 2 + 0.5]} />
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
          <mesh position={[0, 1.44, 0]}>
            <boxGeometry args={[HALL.LENGTH + 0.75, 0.14, 0.28]} />
            <meshStandardMaterial color="#373c44" roughness={0.6} metalness={0.35} />
          </mesh>
        </group>
      )}

      {/* === EXTERIOR YARD LABELS (in 3D / 2D planning modes) === */}
      {showLabels && cameraMode !== 'walkthrough' && (
        <group>
          <Html
            position={[-4.8, 0.08, 7.25]}
            center
            zIndexRange={[10, 0]}
            style={{ pointerEvents: 'none' }}
          >
            <div className="zone-badge zone-yard">
              PODJAZD PRZED BRAMĄ <span>~9,5 m</span>
            </div>
          </Html>
          <Html
            position={[-24.0, 0.08, 21.0]}
            center
            zIndexRange={[10, 0]}
            style={{ pointerEvents: 'none' }}
          >
            <div className="zone-badge zone-yard">
              PLAC MANEWROWY <span>{YARD.COORDS_LABEL}</span>
            </div>
          </Html>
          <Html
            position={[7.5, 0.08, 18.4]}
            center
            zIndexRange={[10, 0]}
            style={{ pointerEvents: 'none' }}
          >
            <div className="zone-badge zone-yard">
              PARKING / DROGA DOJAZDOWA <span>7,5 m</span>
            </div>
          </Html>
        </group>
      )}
    </group>
  );
});
