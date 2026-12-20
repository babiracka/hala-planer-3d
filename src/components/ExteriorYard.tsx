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
  flushWest?: boolean;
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
  flushWest = false,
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
  const roofLenX = flushWest ? w + 0.22 : w + 0.4;
  const roofOffsetX = flushWest ? 0.11 : 0;
  const plinthLenX = flushWest ? w + 0.04 : w + 0.08;
  const plinthOffsetX = flushWest ? 0.02 : 0;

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
      <mesh position={[plinthOffsetX, 0.14, 0]} receiveShadow>
        <boxGeometry args={[plinthLenX, 0.28, d + 0.08]} />
        <meshStandardMaterial color="#8f969e" roughness={0.9} />
      </mesh>

      {/* Pitched two-slope corrugated gable roof */}
      {ridgeAlong === 'x' ? (
        <>
          <mesh
            position={[roofOffsetX, roofCenterY, -halfSpan / 2]}
            rotation={[-slopeAngle, 0, 0]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[roofLenX, 0.14, slopeLen]} />
            <meshStandardMaterial {...roofMatProps} />
          </mesh>
          <mesh
            position={[roofOffsetX, roofCenterY, halfSpan / 2]}
            rotation={[slopeAngle, 0, 0]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[roofLenX, 0.14, slopeLen]} />
            <meshStandardMaterial {...roofMatProps} />
          </mesh>
          {/* Ridge cap */}
          <mesh position={[roofOffsetX, wallHeight + ridgeHeight + 0.04, 0]}>
            <boxGeometry args={[roofLenX + 0.04, 0.12, 0.24]} />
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
 * Our hall (X: 0..24.0, Z: 0..14.5) occupies the western section of the southern long dark-grey hall:
 * - Seamlessly adjoined on the east (X: 24.28..54.0) by the eastern continuation of the same building
 * - West entry gate (X = 0) opens onto a concrete apron connecting directly to the wide maneuvering plaza
 * - North drive lane (Z: -9..0) separates us from the large NE dark-grey hall & twin N-S warehouses
 * - Southern treeline, perimeter fence & public asphalt road directly behind our south wall (Z > 14.5)
 */
export const ExteriorYard: React.FC<ExteriorYardProps> = React.memo(({
  showLabels,
  cameraMode,
  onBackgroundClick,
}) => {
  const yardConcreteWide = useMemo(() => createYardConcreteTextures(12, 4), []);
  const yardConcreteStrip = useMemo(() => createYardConcreteTextures(3, 10), []);
  const yardConcreteApron = useMemo(() => createYardConcreteTextures(4, 4), []);
  const yardConcreteCourtyard = useMemo(() => createYardConcreteTextures(5, 10), []);
  const pavingTex = useMemo(() => createPavingStoneTextures(8, 2), []);
  const grassTex = useMemo(() => createGrassTextures(28, 26), []);
  const asphaltTex = useMemo(() => createAsphaltRoadTextures(22), []);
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

  // Trees along the southern street treeline behind our hall, western loop edge, and eastern greenery
  const trees = useMemo<Array<{ pos: [number, number, number]; scale: number; shade: string }>>(
    () => [
      // Southern treeline along the asphalt street (with gap at X = -45.5..-37 for main entrance)
      { pos: [-56.0, 0, 19.2], scale: 1.25, shade: '#355e2d' },
      { pos: [-50.0, 0, 19.6], scale: 1.15, shade: '#406f35' },
      { pos: [-32.0, 0, 16.5], scale: 1.18, shade: '#3c6833' },
      { pos: [-26.0, 0, 17.8], scale: 1.28, shade: '#345a2b' },
      { pos: [-20.0, 0, 18.4], scale: 1.22, shade: '#447239' },
      { pos: [-14.0, 0, 19.0], scale: 1.25, shade: '#38632f' },
      { pos: [-7.5, 0, 19.8], scale: 1.3, shade: '#305729' },
      { pos: [-1.0, 0, 20.0], scale: 1.2, shade: '#3e6b35' },
      { pos: [6.0, 0, 20.2], scale: 1.25, shade: '#36602e' },
      { pos: [13.0, 0, 20.3], scale: 1.3, shade: '#427038' },
      { pos: [20.0, 0, 20.1], scale: 1.18, shade: '#355c2d' },
      { pos: [27.0, 0, 20.4], scale: 1.25, shade: '#3c6833' },
      { pos: [34.5, 0, 20.2], scale: 1.3, shade: '#345a2b' },
      { pos: [42.0, 0, 20.0], scale: 1.2, shade: '#416f37' },
      { pos: [49.5, 0, 20.3], scale: 1.26, shade: '#36602e' },
      { pos: [56.5, 0, 19.8], scale: 1.2, shade: '#3c6833' },

      // Trees along the western road bend (matching the satellite photo)
      { pos: [-48.2, 0, -2.0], scale: 1.18, shade: '#3a6632' },
      { pos: [-49.0, 0, -8.5], scale: 1.24, shade: '#45733a' },
      { pos: [-48.5, 0, -15.0], scale: 1.15, shade: '#345d2c' },

      // Dense greenery east & north-east of the big NE hall and eastern hall
      { pos: [56.5, 0, -34.0], scale: 1.22, shade: '#396430' },
      { pos: [57.2, 0, -25.0], scale: 1.3, shade: '#31572a' },
      { pos: [56.8, 0, -16.5], scale: 1.18, shade: '#416f37' },
      { pos: [61.5, 0, -8.0], scale: 1.25, shade: '#345c2c' },
      { pos: [60.5, 0, 3.5], scale: 1.22, shade: '#3c6933' },
      { pos: [59.8, 0, 12.0], scale: 1.28, shade: '#355c2d' },
      { pos: [33.0, 0, -38.5], scale: 1.18, shade: '#3c6933' },
      { pos: [43.0, 0, -39.5], scale: 1.26, shade: '#345c2c' },
      { pos: [51.0, 0, -38.0], scale: 1.2, shade: '#437138' },
    ],
    []
  );

  return (
    <group>
      {/* === BASE GREEN MEADOW / SURROUNDING TERRAIN === */}
      <mesh
        position={[4, -0.06, -10]}
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow
        onClick={(e) => {
          e.stopPropagation();
          onBackgroundClick();
        }}
      >
        <planeGeometry args={[210, 175]} />
        <meshStandardMaterial
          map={grassTex.map}
          normalMap={grassTex.normalMap}
          normalScale={normalScales.grass}
          roughnessMap={grassTex.roughnessMap}
          roughness={0.98}
        />
      </mesh>

      {/* === POURED LIGHT-GREY CONCRETE MANEUVERING YARD & DRIVEWAYS === */}
      {/* 1. North Concrete Drive Lane running along north wall of our hall & eastern hall (X: 0..58, Z: -9..0) */}
      <mesh position={[29.0, -0.02, -4.5]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[58.0, 9.0]} />
        <meshStandardMaterial {...concreteMatProps(yardConcreteWide)} />
      </mesh>

      {/* 2. Main Concrete Maneuvering Plaza west/NW of our hall (X: -45.5..0, Z: -11.8..2.5) */}
      <mesh position={[-22.75, -0.02, -4.65]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[45.5, 14.3]} />
        <meshStandardMaterial {...concreteMatProps(yardConcreteWide)} />
      </mesh>

      {/* 3. West Entry Apron directly outside our 3 m gate (X: -11.5..0, Z: 2.5..14.5) */}
      <mesh position={[-5.75, -0.02, 8.5]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[11.5, 12.0]} />
        <meshStandardMaterial {...concreteMatProps(yardConcreteApron)} />
      </mesh>

      {/* 4. Connector strip north of drive lane (south of East N-S warehouse & grass strip, X: 0..19, Z: -10.8..-9.0) */}
      <mesh position={[9.5, -0.02, -9.9]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[19.0, 1.8]} />
        <meshStandardMaterial {...concreteMatProps(yardConcreteApron)} />
      </mesh>

      {/* Smooth curved SW turning apron widening between N-S driveway and main lane (X: 15..19, Z: -13.5..-10.8) */}
      <mesh position={[17.0, -0.02, -12.15]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[4.0, 2.7]} />
        <meshStandardMaterial {...concreteMatProps(yardConcreteApron)} />
      </mesh>

      {/* 5. North-South Concrete Driveway west of the large NE hall (X: 19..26.5, Z: -54..-9) */}
      <mesh position={[22.75, -0.02, -31.5]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[7.5, 45.0]} />
        <meshStandardMaterial {...concreteMatProps(yardConcreteStrip)} />
      </mesh>

      {/* 6. Central Courtyard between twin N-S warehouses (X: -20..-1.5, Z: -54..-11.8) */}
      <mesh position={[-10.75, -0.02, -32.9]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[18.5, 42.2]} />
        <meshStandardMaterial {...concreteMatProps(yardConcreteCourtyard, '#d6d8d4', 0.96)} />
      </mesh>

      {/* Reddish paving-stone (kostka brukowa) threshold strips at East N-S warehouse & courtyard entrance */}
      <mesh position={[4.25, -0.014, -9.6]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[11.5, 2.4]} />
        <meshStandardMaterial
          map={pavingTex.map}
          normalMap={pavingTex.normalMap}
          normalScale={normalScales.paving}
          roughnessMap={pavingTex.roughnessMap}
          roughness={0.96}
        />
      </mesh>
      <mesh position={[-21.5, -0.014, -10.8]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[4.0, 2.0]} />
        <meshStandardMaterial
          map={pavingTex.map}
          normalMap={pavingTex.normalMap}
          normalScale={normalScales.paving}
          roughnessMap={pavingTex.roughnessMap}
          roughness={0.96}
        />
      </mesh>

      {/* 7. West Loop Drive Lane around the West N-S warehouse (X: -45.5..-36.5, Z: -52..-11.8) */}
      <mesh position={[-41.0, -0.02, -31.9]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[9.0, 40.2]} />
        <meshStandardMaterial {...concreteMatProps(yardConcreteStrip)} />
      </mesh>

      {/* 8. Southern Main Entrance Road connecting plaza to public asphalt street (X: -45.5..-37, Z: 2.5..23) */}
      <mesh position={[-41.25, -0.02, 12.75]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[8.5, 20.5]} />
        <meshStandardMaterial {...concreteMatProps(yardConcreteStrip, '#dcdfda', 0.95)} />
      </mesh>

      {/* Subtle concrete threshold apron right under our 3 m gate (seamless transition to Y=0) */}
      <mesh position={[-0.3, -0.01, 7.25]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[0.7, 3.3]} />
        <meshStandardMaterial color="#9ea4ab" roughness={0.75} />
      </mesh>

      {/* === CONCRETE CURBS & PARKING BAY MARKINGS OUTSIDE === */}
      {/* Curbs framing the green grass strip north of our hall (between East N-S warehouse & N-S driveway) */}
      <mesh position={[18.95, 0.06, -33.75]} receiveShadow castShadow>
        <boxGeometry args={[0.16, 0.14, 40.5]} />
        <meshStandardMaterial color="#b4b9bf" roughness={0.85} />
      </mesh>
      <mesh position={[12.5, 0.06, -10.85]} receiveShadow castShadow>
        <boxGeometry args={[5.0, 0.14, 0.16]} />
        <meshStandardMaterial color="#b4b9bf" roughness={0.85} />
      </mesh>
      {/* Curbs framing the grassy strip between gatehouse & our west gate apron */}
      <mesh position={[-21.25, 0.06, 2.55]} receiveShadow castShadow>
        <boxGeometry args={[19.5, 0.14, 0.16]} />
        <meshStandardMaterial color="#b4b9bf" roughness={0.85} />
      </mesh>
      <mesh position={[-11.55, 0.06, 8.55]} receiveShadow castShadow>
        <boxGeometry args={[0.16, 0.14, 12.0]} />
        <meshStandardMaterial color="#b4b9bf" roughness={0.85} />
      </mesh>
      {/* North curb opposite the eastern concrete lane */}
      <mesh position={[42.25, 0.06, -9.05]} receiveShadow castShadow>
        <boxGeometry args={[31.5, 0.14, 0.16]} />
        <meshStandardMaterial color="#b4b9bf" roughness={0.85} />
      </mesh>
      {/* Eastern end curb of the north drive lane */}
      <mesh position={[58.05, 0.06, -4.5]} receiveShadow castShadow>
        <boxGeometry args={[0.16, 0.14, 9.0]} />
        <meshStandardMaterial color="#b4b9bf" roughness={0.85} />
      </mesh>

      {/* White painted outdoor parking stall lines along north wall (4 visitor spots, X: 2..13.2, Z: -4.6..-0.3) */}
      {[2.0, 4.8, 7.6, 10.4, 13.2].map((px, i) => (
        <mesh key={`park-${i}`} position={[px, -0.012, -2.5]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.1, 4.3]} />
          <meshBasicMaterial color="#ffffff" transparent opacity={0.72} />
        </mesh>
      ))}

      {/* === PUBLIC ASPHALT ROAD DIRECTLY SOUTH OF OUR HALL + AGRICULTURAL FIELD === */}
      <mesh position={[4, -0.03, 26.5]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[210, 7.6]} />
        <meshStandardMaterial
          map={asphaltTex.map}
          normalMap={asphaltTex.normalMap}
          normalScale={normalScales.asphalt}
          roughnessMap={asphaltTex.roughnessMap}
          roughness={0.96}
        />
      </mesh>
      {/* Tilled agricultural field south of the street */}
      <mesh position={[4, -0.05, 48.0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[210, 36]} />
        <meshStandardMaterial color="#585447" roughness={0.96} />
      </mesh>

      {/* === NEIGHBORING INDUSTRIAL HALLS & GATEHOUSE (MATCHING SATELLITE PHOTO) === */}
      {/* 1. Eastern continuation of our own long dark-grey hall (attached seamlessly to our X=24 east wall) */}
      <NeighborHall
        xMin={24.28}
        xMax={54.0}
        zMin={-0.25}
        zMax={14.75}
        wallHeight={HALL.HEIGHT}
        ridgeHeight={1.44}
        ridgeAlong="x"
        flushWest
        wallColor="#cfd5dc"
        roofColor="#4d535c"
        claddingTex={neighborWallTex}
        roofTex={neighborRoofTex}
        normalScale={normalScales.corrugated}
      />
      {/* Subtle industrial roller doors on the north facade of the eastern hall continuation */}
      {[30, 38, 46].map((dx, i) => (
        <mesh key={`edoor-${i}`} position={[dx, 1.6, -0.28]}>
          <boxGeometry args={[3.2, 3.2, 0.08]} />
          <meshStandardMaterial color="#6b7280" roughness={0.55} metalness={0.3} />
        </mesh>
      ))}

      {/* 2. Large nearly-square dark-grey hall across the 9 m north concrete lane (to our NE) */}
      <NeighborHall
        xMin={26.5}
        xMax={51.5}
        zMin={-32.0}
        zMax={-9.0}
        wallHeight={4.4}
        ridgeHeight={1.8}
        ridgeAlong="x"
        wallColor="#cbd1d8"
        roofColor="#50565f"
        claddingTex={neighborWallTex}
        roofTex={neighborRoofTex}
        normalScale={normalScales.corrugated}
      />
      {/* Industrial dock doors on the west facade of the large NE hall facing the N-S driveway */}
      {[-26, -20, -14].map((dz, i) => (
        <mesh key={`nedoor-${i}`} position={[26.46, 1.6, dz]}>
          <boxGeometry args={[0.08, 3.2, 3.0]} />
          <meshStandardMaterial color="#d8dde4" roughness={0.5} metalness={0.25} />
        </mesh>
      ))}

      {/* 3. East twin N-S warehouse (directly north of the western half of our hall) */}
      <NeighborHall
        xMin={-1.5}
        xMax={10.0}
        zMin={-54.0}
        zMax={-10.8}
        wallHeight={3.9}
        ridgeHeight={1.3}
        ridgeAlong="z"
        wallColor="#d5d9df"
        roofColor="#737880"
        claddingTex={neighborWallTex}
        roofTex={neighborRoofTex}
        normalScale={normalScales.corrugated}
      />

      {/* 4. West twin N-S warehouse (flanking the central concrete courtyard) */}
      <NeighborHall
        xMin={-31.5}
        xMax={-20.0}
        zMin={-54.0}
        zMax={-11.8}
        wallHeight={3.9}
        ridgeHeight={1.3}
        ridgeAlong="z"
        wallColor="#d5d9df"
        roofColor="#737880"
        claddingTex={neighborWallTex}
        roofTex={neighborRoofTex}
        normalScale={normalScales.corrugated}
      />

      {/* 5. Small Gatehouse / Portiernia beside the southern street entrance */}
      <NeighborHall
        xMin={-36.5}
        xMax={-31.0}
        zMin={2.5}
        zMax={7.5}
        wallHeight={2.8}
        ridgeHeight={0.85}
        ridgeAlong="x"
        wallColor="#d8dde3"
        roofColor="#464c56"
        claddingTex={neighborWallTex}
        roofTex={neighborRoofTex}
        normalScale={normalScales.corrugated}
      />

      {/* 6. Detached dark-roof hall further west across the loop drive for horizon depth */}
      <NeighborHall
        xMin={-58.0}
        xMax={-46.5}
        zMin={-34.0}
        zMax={-20.0}
        wallHeight={4.2}
        ridgeHeight={1.6}
        ridgeAlong="x"
        wallColor="#cfd4da"
        roofColor="#4b515b"
        claddingTex={neighborWallTex}
        roofTex={neighborRoofTex}
        normalScale={normalScales.corrugated}
      />

      {/* === PERIMETER FENCE & OPEN ENTRANCE GATE POSTS === */}
      {/* Open main street gate steel posts */}
      <mesh position={[-45.6, 1.15, 19.2]} castShadow>
        <boxGeometry args={[0.22, 2.3, 0.22]} />
        <meshStandardMaterial color="#334155" metalness={0.5} roughness={0.4} />
      </mesh>
      <mesh position={[-36.9, 1.15, 19.2]} castShadow>
        <boxGeometry args={[0.22, 2.3, 0.22]} />
        <meshStandardMaterial color="#334155" metalness={0.5} roughness={0.4} />
      </mesh>
      {/* East perimeter panel fence */}
      <mesh position={[58.5, 1.0, -15.0]}>
        <boxGeometry args={[0.08, 2.0, 69.0]} />
        <meshStandardMaterial color="#475569" roughness={0.7} metalness={0.35} transparent opacity={0.68} />
      </mesh>
      {/* South perimeter fence behind treeline */}
      <mesh position={[11.0, 1.0, 19.2]}>
        <boxGeometry args={[95.5, 2.0, 0.08]} />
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
            position={[-0.05, 0.72, -HALL.WIDTH / 4]}
            rotation={[-0.19, 0, 0]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[HALL.LENGTH + 0.6, 0.14, HALL.WIDTH / 2 + 0.5]} />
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
            position={[-0.05, 0.72, HALL.WIDTH / 4]}
            rotation={[0.19, 0, 0]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[HALL.LENGTH + 0.6, 0.14, HALL.WIDTH / 2 + 0.5]} />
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
          <mesh position={[-0.05, 1.44, 0]}>
            <boxGeometry args={[HALL.LENGTH + 0.64, 0.14, 0.28]} />
            <meshStandardMaterial color="#373c44" roughness={0.6} metalness={0.35} />
          </mesh>
        </group>
      )}

      {/* === EXTERIOR YARD LABELS (in 3D / 2D planning modes) === */}
      {showLabels && cameraMode !== 'walkthrough' && (
        <group>
          <Html
            position={[-5.8, 0.08, 7.25]}
            center
            zIndexRange={[10, 0]}
            style={{ pointerEvents: 'none' }}
          >
            <div className="zone-badge zone-yard">
              PODJAZD PRZED BRAMĄ <span>~11,5 m</span>
            </div>
          </Html>
          <Html
            position={[-20.0, 0.08, -4.6]}
            center
            zIndexRange={[10, 0]}
            style={{ pointerEvents: 'none' }}
          >
            <div className="zone-badge zone-yard">
              PLAC MANEWROWY <span>{YARD.COORDS_LABEL}</span>
            </div>
          </Html>
          <Html
            position={[12.0, 0.08, -4.5]}
            center
            zIndexRange={[10, 0]}
            style={{ pointerEvents: 'none' }}
          >
            <div className="zone-badge zone-yard">
              PARKING / DROGA DOJAZDOWA <span>9,0 m</span>
            </div>
          </Html>
        </group>
      )}
    </group>
  );
});
