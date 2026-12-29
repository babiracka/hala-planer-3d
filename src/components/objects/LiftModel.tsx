import React, { useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import { HALL, LIFT_SPECS } from '../../types';
import { useLiftHeight } from '../../utils/liftMotion';
import { LiftControlBox } from './LiftControlBox';
import { useLiftSmoothing } from './useLiftSmoothing';
import { MergedGeometryBuilder } from '../../utils/meshMerge';
import { getBrushedMetalTextures } from '../../utils/textures';

interface LiftModelProps {
  liftId: string;
  carOnLiftHeight: number | null;
  carOnLiftName: string | null;
  selected: boolean;
  /** How the buttons are reached; null = not at all (2D plan, driving) */
  controlMode: 'planner' | 'walkthrough' | null;
  onHoldChange?: (held: boolean) => void;
}

interface LiftStaticGeoms {
  columnsGeom: THREE.BufferGeometry;
  staticSteelGeom: THREE.BufferGeometry;
  carriagesAndArmsGeom: THREE.BufferGeometry;
  metalMat: THREE.MeshStandardMaterial;
  matteVCMat: THREE.MeshStandardMaterial;
}

let cachedLiftGeoms: LiftStaticGeoms | null = null;

function getLiftGeoms(): LiftStaticGeoms {
  if (cachedLiftGeoms) return cachedLiftGeoms;

  const totalW = LIFT_SPECS.TOTAL_WIDTH; // 3.15 m
  const colW = LIFT_SPECS.COLUMN_WIDTH; // 0.325 m
  const colH = LIFT_SPECS.COLUMN_HEIGHT; // 2.69 m
  const colCenterX = (LIFT_SPECS.COLUMN_CLEARANCE + colW) / 2; // 1.4125 m
  const colDepth = 0.36;
  const carriageX = 1.25 - 0.0375;

  const metalTex = getBrushedMetalTextures(2, 4);

  // 1. Two main brushed-steel Ravaglioli blue vertical C-columns (1 draw call)
  const cols = new MergedGeometryBuilder({ vertexColors: false, keepUv: true });
  cols.addBox(colW, colH, colDepth, -colCenterX, colH / 2, 0);
  cols.addBox(colW, colH, colDepth, colCenterX, colH / 2, 0);

  // 2. Base H-frame, ramps, mounting plates, inner channels, caps & drive motor (1 draw call!)
  const base = new MergedGeometryBuilder();
  base.addBox(totalW, 0.044, 0.42, 0, 0.022, 0, '#374151');
  base.addBox(LIFT_SPECS.COLUMN_CLEARANCE, 0.018, 0.12, 0, 0.012, 0.25, '#4b5563', 0.24, 0, 0);
  base.addBox(LIFT_SPECS.COLUMN_CLEARANCE, 0.018, 0.12, 0, 0.012, -0.25, '#4b5563', -0.24, 0, 0);
  for (const side of [-1, 1] as const) {
    base.addBox(colW + 0.14, 0.03, 0.62, side * colCenterX, 0.015, 0, '#27303a');
    // Foot, longer on the side of the long arms
    base.addBox(0.1, 0.03, 1.49, side * (totalW / 2 - 0.05), 0.015, 0.3, '#27303a');
    base.addBox(0.04, colH - 0.12, 0.14, side * (colCenterX - side * (colW / 2 - 0.015)), colH / 2, 0, '#1e293b');
    base.addBox(colW + 0.03, 0.04, colDepth + 0.03, side * colCenterX, colH - 0.02, 0, '#1e293b');
  }
  // Drive motor
  base.addCylinder(0.11, 0.11, 0.28, 12, -colCenterX - 0.16, colH - 0.26, 0, '#1e3a5f', 0, 0, Math.PI / 2);

  // 3. Moving carriages + 4 telescopic pivoting arms merged into ONE movable geometry (local Y = 0 is carriageY!)
  const arms = new MergedGeometryBuilder();
  for (const side of [-1, 1] as const) {
    arms.addBox(0.075, 0.44, 0.34, side * carriageX, 0.14, 0, '#475569');
    arms.addBox(0.025, 0.28, 0.16, side * (carriageX - side * 0.045), 0.22, 0, '#111827');

    for (const dirZ of [-1, 1] as const) {
      const pivotX = side * 1.236;
      const pivotZ = dirZ * 0.181;
      const targetX = side * 0.7;
      const targetZ = dirZ * 0.88;
      const dx = targetX - pivotX;
      const dz = targetZ - pivotZ;
      const armLen = Math.hypot(dx, dz);
      // The front arms reach 0.81 to 1.2 m, the back ones 0.5 to 0.9 m: shorter tube, pulled out further
      const tube = dirZ > 0 ? 0.76 : 0.46;
      const angleY = Math.atan2(dx, dz);
      const sinA = Math.sin(angleY);
      const cosA = Math.cos(angleY);

      arms.addCylinder(0.045, 0.045, 0.12, 10, pivotX, 0.02, pivotZ, '#94a3b8');
      arms.addBox(0.09, 0.075, armLen * tube, pivotX + sinA * armLen * tube / 2, 0, pivotZ + cosA * armLen * tube / 2, '#2c3540', 0, angleY, 0);
      arms.addBox(0.068, 0.056, armLen * (1 - tube), pivotX + sinA * armLen * (1 + tube) / 2, 0, pivotZ + cosA * armLen * (1 + tube) / 2, '#64748b', 0, angleY, 0);
      arms.addBox(0.072, 0.015, 0.09, pivotX + sinA * armLen * 0.9, 0.035, pivotZ + cosA * armLen * 0.9, '#f59e0b', 0, angleY, 0);
      arms.addCylinder(0.022, 0.022, 0.07, 8, targetX, 0.055, targetZ, '#cbd5e1');
      arms.addCylinder(0.062, 0.062, 0.026, 12, targetX, 0.095, targetZ, '#181a1f');
    }
  }

  cachedLiftGeoms = {
    columnsGeom: cols.build(),
    staticSteelGeom: base.build(),
    carriagesAndArmsGeom: arms.build(),
    metalMat: new THREE.MeshStandardMaterial({
      map: metalTex.map,
      normalMap: metalTex.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: metalTex.roughnessMap,
      color: '#1d5fa7',
      metalness: 0.38,
      roughness: 0.68,
    }),
    matteVCMat: new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      metalness: 0.5,
      roughness: 0.45,
    }),
  };
  return cachedLiftGeoms;
}

/** Along the ground (m): the plan is looked at from high above */
const LABEL_REACH = 45;
const LABEL_AT = new THREE.Vector3();
const CAMERA_AT = new THREE.Vector3();

export const LiftModel: React.FC<LiftModelProps> = React.memo(({
  liftId,
  carOnLiftHeight,
  carOnLiftName,
  selected,
  controlMode,
  onHoldChange,
}) => {
  const liftHeight = useLiftHeight(liftId);
  const warnMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const liftGeoms = useMemo(() => getLiftGeoms(), []);

  const totalW = LIFT_SPECS.TOTAL_WIDTH;
  const carriageY = Math.max(0.11, liftHeight + 0.11);

  const effectiveCarHeight = carOnLiftHeight ?? 0;
  const roofY = carOnLiftHeight !== null ? liftHeight + effectiveCarHeight : carriageY;
  const distToCeiling = HALL.HEIGHT - roofY;
  const isWarning = carOnLiftHeight !== null && distToCeiling < LIFT_SPECS.SAFE_CEILING_MARGIN;
  const isCollision = carOnLiftHeight !== null && distToCeiling <= 0;

  const smoothRef = useLiftSmoothing<THREE.Group>(liftHeight, liftId);

  // The label is a page element, no wall or distance hides it: it hung in the middle of the city
  const labelAt = useRef<THREE.Group>(null);
  const [near, setNear] = useState(true);
  useFrame(({ camera }) => {
    if (!labelAt.current) return;
    labelAt.current.getWorldPosition(LABEL_AT);
    camera.getWorldPosition(CAMERA_AT);
    const is = Math.hypot(LABEL_AT.x - CAMERA_AT.x, LABEL_AT.z - CAMERA_AT.z) < LABEL_REACH;
    if (is !== near) setNear(is);
  });

  // Pulse warning plane ONLY when warning is active (zero work in normal state)
  useFrame(({ clock }) => {
    if (!isWarning || !warnMatRef.current) return;
    warnMatRef.current.opacity = 0.28 + Math.sin(clock.getElapsedTime() * 8) * 0.16;
  });

  // Update column selection emissive in-place
  React.useEffect(() => {
    liftGeoms.metalMat.emissive.set(selected ? '#1e40af' : '#000000');
    liftGeoms.metalMat.emissiveIntensity = selected ? 0.18 : 0;
  }, [liftGeoms, selected]);

  return (
    <group>
      {/* Static brushed-blue columns (1 draw call) */}
      <mesh
        geometry={liftGeoms.columnsGeom}
        material={liftGeoms.metalMat}
        castShadow
        receiveShadow
      />

      {/* Static H-frame, ramps, mounting plates, caps & motor (1 draw call) */}
      <mesh
        geometry={liftGeoms.staticSteelGeom}
        material={liftGeoms.matteVCMat}
        castShadow
        receiveShadow
      />

      {/* Moving carriages + 4 telescopic arms (1 draw call, translates smoothly on Y!) */}
      <group ref={smoothRef}>
        <mesh
          geometry={liftGeoms.carriagesAndArmsGeom}
          material={liftGeoms.matteVCMat}
          position={[0, carriageY, 0]}
          castShadow
        />
      </group>

      {controlMode && (
        <LiftControlBox
          liftId={liftId}
          walkthrough={controlMode === 'walkthrough'}
          onHoldChange={onHoldChange}
        />
      )}

      {/* === CEILING CLEARANCE VISUALIZER & RED WARNING (< 20 cm to 3.7 m ceiling) === */}
      {(liftHeight > 0.02 || carOnLiftHeight !== null) && (
        <group ref={labelAt}>
          <mesh position={[0, HALL.HEIGHT - 0.015, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[totalW + 0.2, 4.6]} />
            <meshBasicMaterial
              ref={warnMatRef}
              color={isWarning ? '#ef4444' : '#22c55e'}
              transparent
              opacity={isWarning ? 0.34 : 0.12}
              side={THREE.DoubleSide}
            />
          </mesh>

          {isWarning && carOnLiftHeight !== null && (
            <mesh position={[0, liftHeight + carOnLiftHeight / 2, 0]}>
              <boxGeometry args={[2.0, carOnLiftHeight + 0.08, 4.55]} />
              <meshBasicMaterial color="#ef4444" wireframe transparent opacity={0.85} />
            </mesh>
          )}

          {carOnLiftHeight !== null && distToCeiling > 0 && (
            <mesh position={[0, roofY + distToCeiling / 2, 0]}>
              <cylinderGeometry args={[0.02, 0.02, distToCeiling, 8]} />
              <meshBasicMaterial color={isWarning ? '#ef4444' : '#16a34a'} />
            </mesh>
          )}

          {near && carOnLiftHeight !== null && (
            <Html
              position={[0, Math.min(HALL.HEIGHT - 0.05, roofY + 0.3), 0]}
              center
              zIndexRange={[15, 0]}
              style={{ pointerEvents: 'none' }}
            >
              <div className={`lift-clearance-pill ${isWarning ? 'danger' : 'safe'}`}>
                {isCollision
                  ? `Auto wchodzi w sufit (${Math.round(distToCeiling * 100)} cm)`
                  : isWarning
                    ? `Uwaga, do sufitu: ${Math.round(distToCeiling * 100)} cm`
                    : `${carOnLiftName ?? 'Auto'}, do sufitu: ${Math.round(distToCeiling * 100)} cm`}
              </div>
            </Html>
          )}
        </group>
      )}
    </group>
  );
});
