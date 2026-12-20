import React, { useMemo } from 'react';
import * as THREE from 'three';
import { Html, Line } from '@react-three/drei';
import { CATALOG, SceneObject } from '../../types';
import {
  computeCarTurningPath,
  sampleTurningPose,
  TurnDirection,
} from '../../utils/turningPath';

interface TurningPathOverlayProps {
  car: SceneObject;
  allObjects: SceneObject[];
  direction: TurnDirection;
  /** Position along the exit trajectory [0..1] */
  progress: number;
  /** Straight pull-out distance before turning (meters) */
  straightDist: number;
}

/**
 * Renders the swept turning trajectory for the selected car on the floor:
 * - Translucent swept-area ribbon (cyan when clear, red on collision segments)
 * - Outer front bumper sweep & inner rear corner sweep dashed lines
 * - Centerline curve
 * - Semi-transparent 3D ghost car positioned at `progress` (0–100%)
 */
export const TurningPathOverlay: React.FC<TurningPathOverlayProps> = ({
  car,
  allObjects,
  direction,
  progress,
  straightDist,
}) => {
  const path = useMemo(
    () => computeCarTurningPath(car, allObjects, direction, straightDist),
    [car, allObjects, direction, straightDist]
  );

  const activePose = useMemo(
    () => sampleTurningPose(path, progress),
    [path, progress]
  );

  // Build swept-path ribbon BufferGeometry with per-vertex colors (cyan clear / red collision)
  const ribbonGeom = useMemo(() => {
    const poses = path.poses;
    const positions: number[] = [];
    const colors: number[] = [];
    const y = 0.025;

    const clearCol = new THREE.Color('#0ea5e9');
    const warnCol = new THREE.Color('#ef4444');

    for (let i = 0; i < poses.length - 1; i++) {
      const [ox0, oz0] = path.outerEdge[i];
      const [ix0, iz0] = path.innerEdge[i];
      const [ox1, oz1] = path.outerEdge[i + 1];
      const [ix1, iz1] = path.innerEdge[i + 1];

      const isHit =
        poses[i].wallCollision ||
        poses[i].carCollision ||
        poses[i + 1].wallCollision ||
        poses[i + 1].carCollision;
      const col = isHit ? warnCol : clearCol;

      // Two triangles per quad
      positions.push(
        ox0, y, oz0,
        ix0, y, iz0,
        ox1, y, oz1,
        ix0, y, iz0,
        ix1, y, iz1,
        ox1, y, oz1
      );
      for (let v = 0; v < 6; v++) {
        colors.push(col.r, col.g, col.b);
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geom.computeVertexNormals();
    return geom;
  }, [path]);

  const outerPoints = useMemo<[number, number, number][]>(
    () => path.outerEdge.map(([x, z]) => [x, 0.032, z]),
    [path]
  );
  const innerPoints = useMemo<[number, number, number][]>(
    () => path.innerEdge.map(([x, z]) => [x, 0.032, z]),
    [path]
  );
  const centerPoints = useMemo<[number, number, number][]>(
    () => path.centerLine.map(([x, z]) => [x, 0.036, z]),
    [path]
  );

  const spec = CATALOG[car.kind];
  const anyCollision = path.hasWallCollision || path.hasCarCollision;
  const poseCollision = activePose.wallCollision || activePose.carCollision;
  const ghostColor = poseCollision ? '#ef4444' : '#38bdf8';

  const endCenter = path.centerLine[path.centerLine.length - 1];

  return (
    <group>
      {/* Translucent swept-area ribbon */}
      <mesh geometry={ribbonGeom}>
        <meshBasicMaterial
          vertexColors
          transparent
          opacity={0.26}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>

      {/* Outer bumper & inner rear-wheel sweep borders */}
      <Line
        points={outerPoints}
        color={anyCollision ? '#f97316' : '#0284c7'}
        lineWidth={2.2}
      />
      <Line
        points={innerPoints}
        color={anyCollision ? '#f97316' : '#0284c7'}
        lineWidth={2}
      />

      {/* Dashed centerline */}
      <Line
        points={centerPoints}
        color="#f8fafc"
        lineWidth={1.6}
        dashed
        dashSize={0.25}
        gapSize={0.18}
      />

      {/* Direction & clearance pill at end of turning path */}
      <Html
        position={[endCenter[0], 0.14, endCenter[1]]}
        center
        zIndexRange={[14, 0]}
        style={{ pointerEvents: 'none' }}
      >
        <div className={`path-end-badge ${anyCollision ? 'danger' : 'safe'}`}>
          {direction === 'left' ? '↰ Wyjazd w lewo' : '↱ Wyjazd w prawo'} • R={path.turnRadius.toFixed(1)} m
          {anyCollision ? ' • KOLIZJA!' : ' • OK'}
        </div>
      </Html>

      {/* Semi-transparent 3D ghost car moving along the trajectory according to `progress` */}
      {progress > 0.005 && (
        <group position={[activePose.x, 0, activePose.z]} rotation={[0, activePose.rotationY, 0]}>
          {/* Lower body silhouette */}
          <mesh position={[0, spec.height * 0.34, 0]}>
            <boxGeometry args={[spec.width, spec.height * 0.56, spec.length]} />
            <meshStandardMaterial
              color={ghostColor}
              transparent
              opacity={0.34}
              roughness={0.25}
              depthWrite={false}
            />
          </mesh>
          {/* Upper cabin silhouette */}
          <mesh position={[0, spec.height * 0.78, -spec.length * 0.06]}>
            <boxGeometry args={[spec.width * 0.84, spec.height * 0.42, spec.length * 0.52]} />
            <meshStandardMaterial
              color={ghostColor}
              transparent
              opacity={0.28}
              roughness={0.25}
              depthWrite={false}
            />
          </mesh>
          {/* Crisp wireframe outline around ghost car */}
          <mesh position={[0, spec.height / 2, 0]}>
            <boxGeometry args={[spec.width, spec.height, spec.length]} />
            <meshBasicMaterial color={ghostColor} wireframe transparent opacity={0.85} />
          </mesh>
          {/* Front bumper nose indicator bar (+Z) */}
          <mesh position={[0, 0.25, spec.length / 2 + 0.02]}>
            <boxGeometry args={[spec.width * 0.7, 0.14, 0.06]} />
            <meshBasicMaterial color={poseCollision ? '#fecaca' : '#fef08a'} />
          </mesh>
          {/* Floor footprint highlight */}
          <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[spec.width, spec.length]} />
            <meshBasicMaterial
              color={ghostColor}
              transparent
              opacity={0.42}
              side={THREE.DoubleSide}
            />
          </mesh>
        </group>
      )}
    </group>
  );
};
