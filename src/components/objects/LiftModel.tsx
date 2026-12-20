import React, { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import { HALL, LIFT_SPECS } from '../../types';
import { getBrushedMetalTextures } from '../../utils/textures';

interface LiftModelProps {
  liftHeight: number;
  carOnLiftHeight: number | null;
  carOnLiftName: string | null;
  selected: boolean;
}

export const LiftModel: React.FC<LiftModelProps> = React.memo(({
  liftHeight,
  carOnLiftHeight,
  carOnLiftName,
  selected,
}) => {
  const warnMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const metalTex = useMemo(() => getBrushedMetalTextures(2, 4), []);
  const metalNormalScale = useMemo(() => new THREE.Vector2(0.55, 0.55), []);

  const totalW = LIFT_SPECS.TOTAL_WIDTH; // 3.15 m
  const colW = LIFT_SPECS.COLUMN_WIDTH; // 0.325 m
  const colH = LIFT_SPECS.COLUMN_HEIGHT; // 2.65 m
  const colCenterX = (LIFT_SPECS.COLUMN_CLEARANCE + colW) / 2; // 1.4125 m
  const colDepth = 0.36;

  // Carriage sits on inner face of columns so inner drive-through is 2.35 m
  // Column inner face is at ±1.25 m; carriage thickness = 0.075 m -> inner face at ±1.175 m (span 2.35 m)
  const carriageX = 1.25 - 0.0375;
  const carriageY = Math.max(0.11, liftHeight + 0.11);

  // Ceiling clearance calculation
  const effectiveCarHeight = carOnLiftHeight ?? 0;
  const roofY = carOnLiftHeight !== null ? liftHeight + effectiveCarHeight : carriageY;
  const distToCeiling = HALL.HEIGHT - roofY;
  const isWarning = carOnLiftHeight !== null && distToCeiling < LIFT_SPECS.SAFE_CEILING_MARGIN;
  const isCollision = carOnLiftHeight !== null && distToCeiling <= 0;

  useFrame(({ clock }) => {
    if (warnMatRef.current) {
      if (isWarning) {
        warnMatRef.current.opacity = 0.28 + Math.sin(clock.getElapsedTime() * 8) * 0.16;
      } else {
        warnMatRef.current.opacity = 0.14;
      }
    }
  });

  const ravBlue = '#1d5fa7';
  const darkSteel = '#374151';
  const armSteel = '#2c3540';
  const padRubber = '#181a1f';

  /** Single pivoting telescopic lifting arm */
  const renderArm = (
    key: string,
    side: -1 | 1,
    dirZ: -1 | 1
  ) => {
    // Pivot mounted on inner face of carriage
    const pivotX = side * 1.15;
    const pivotZ = dirZ * 0.16;
    // Angled inward toward vehicle jacking sills (~0.72 m from centerline, ±0.88 m along Z)
    const targetX = side * 0.7;
    const targetZ = dirZ * 0.88;
    const dx = targetX - pivotX;
    const dz = targetZ - pivotZ;
    const armLen = Math.hypot(dx, dz);
    const angleY = Math.atan2(dx, dz);

    return (
      <group key={key} position={[pivotX, carriageY, pivotZ]}>
        {/* Pivot pin */}
        <mesh position={[0, 0.02, 0]}>
          <cylinderGeometry args={[0.045, 0.045, 0.12, 12]} />
          <meshStandardMaterial color="#94a3b8" metalness={0.7} roughness={0.3} />
        </mesh>
        {/* Rotating arm assembly */}
        <group rotation={[0, angleY, 0]}>
          {/* Outer heavy steel sleeve */}
          <mesh position={[0, 0, armLen * 0.32]} castShadow>
            <boxGeometry args={[0.09, 0.075, armLen * 0.64]} />
            <meshStandardMaterial color={armSteel} metalness={0.5} roughness={0.42} />
          </mesh>
          {/* Inner telescopic slide */}
          <mesh position={[0, 0, armLen * 0.78]} castShadow>
            <boxGeometry args={[0.068, 0.056, armLen * 0.44]} />
            <meshStandardMaterial color="#64748b" metalness={0.65} roughness={0.32} />
          </mesh>
          {/* Yellow/black safety stripe near tip */}
          <mesh position={[0, 0.035, armLen * 0.9]}>
            <boxGeometry args={[0.072, 0.015, 0.09]} />
            <meshStandardMaterial color="#f59e0b" roughness={0.4} />
          </mesh>
          {/* Screw-up rubber lifting pad */}
          <mesh position={[0, 0.055, armLen]}>
            <cylinderGeometry args={[0.022, 0.022, 0.07, 10]} />
            <meshStandardMaterial color="#cbd5e1" metalness={0.8} roughness={0.25} />
          </mesh>
          <mesh position={[0, 0.095, armLen]}>
            <cylinderGeometry args={[0.068, 0.068, 0.026, 16]} />
            <meshStandardMaterial color={padRubber} roughness={0.85} />
          </mesh>
        </group>
      </group>
    );
  };

  return (
    <group>
      {/* === LOW-PROFILE BASE FRAME (dolna rama, NO overhead gantry beam!) === */}
      {/* Base H-frame channel connecting both columns across the floor */}
      <mesh position={[0, 0.022, 0]} receiveShadow castShadow>
        <boxGeometry args={[totalW, 0.044, 0.42]} />
        <meshStandardMaterial color={darkSteel} metalness={0.55} roughness={0.48} />
      </mesh>
      {/* Drive-over beveled ramps on front & back of base frame */}
      <mesh position={[0, 0.012, 0.25]} rotation={[0.24, 0, 0]} receiveShadow>
        <boxGeometry args={[LIFT_SPECS.COLUMN_CLEARANCE, 0.018, 0.12]} />
        <meshStandardMaterial color="#4b5563" metalness={0.5} roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.012, -0.25]} rotation={[-0.24, 0, 0]} receiveShadow>
        <boxGeometry args={[LIFT_SPECS.COLUMN_CLEARANCE, 0.018, 0.12]} />
        <meshStandardMaterial color="#4b5563" metalness={0.5} roughness={0.5} />
      </mesh>

      {/* Column floor mounting plates */}
      {([-1, 1] as const).map((side) => (
        <group key={side}>
          <mesh position={[side * colCenterX, 0.015, 0]} receiveShadow>
            <boxGeometry args={[colW + 0.14, 0.03, 0.62]} />
            <meshStandardMaterial color="#27303a" metalness={0.6} roughness={0.45} />
          </mesh>

          {/* Main vertical C-column (exact height 2.65 m, outer span 3.15 m, inner clear 2.50 m) */}
          <mesh position={[side * colCenterX, colH / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[colW, colH, colDepth]} />
            <meshStandardMaterial
              map={metalTex.map}
              normalMap={metalTex.normalMap}
              normalScale={metalNormalScale}
              roughnessMap={metalTex.roughnessMap}
              color={ravBlue}
              metalness={0.38}
              roughness={0.68}
              emissive={selected ? '#1e40af' : '#000000'}
              emissiveIntensity={selected ? 0.18 : 0}
            />
          </mesh>

          {/* Inner screw-spindle channel accent */}
          <mesh position={[side * (colCenterX - side * (colW / 2 - 0.015)), colH / 2, 0]}>
            <boxGeometry args={[0.04, colH - 0.12, 0.14]} />
            <meshStandardMaterial color="#1e293b" metalness={0.6} roughness={0.4} />
          </mesh>

          {/* Column top cap (at exact Y = 2.65 m) */}
          <mesh position={[side * colCenterX, colH - 0.02, 0]}>
            <boxGeometry args={[colW + 0.03, 0.04, colDepth + 0.03]} />
            <meshStandardMaterial color="#1e293b" roughness={0.45} />
          </mesh>

          {/* Moving lifting carriage (drive-through clear width 2.35 m) */}
          <mesh position={[side * carriageX, carriageY + 0.14, 0]} castShadow>
            <boxGeometry args={[0.075, 0.44, 0.34]} />
            <meshStandardMaterial color="#475569" metalness={0.55} roughness={0.4} />
          </mesh>
          {/* Rubber door-protector bumper on inner column */}
          <mesh position={[side * (carriageX - side * 0.045), carriageY + 0.22, 0]}>
            <boxGeometry args={[0.025, 0.28, 0.16]} />
            <meshStandardMaterial color="#111827" roughness={0.9} />
          </mesh>
        </group>
      ))}

      {/* Electromechanical drive motor mounted near top of left column */}
      <mesh position={[-colCenterX - 0.16, colH - 0.26, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.11, 0.11, 0.28, 16]} />
        <meshStandardMaterial color="#1e3a5f" metalness={0.45} roughness={0.35} />
      </mesh>

      {/* Control box on front of left column */}
      <group position={[-colCenterX, 1.38, colDepth / 2 + 0.06]}>
        <mesh castShadow>
          <boxGeometry args={[0.2, 0.3, 0.11]} />
          <meshStandardMaterial color="#e2e8f0" roughness={0.4} />
        </mesh>
        {/* UP / DOWN buttons + emergency stop */}
        <mesh position={[-0.04, 0.05, 0.06]}>
          <cylinderGeometry args={[0.016, 0.016, 0.02, 12]} />
          <meshStandardMaterial color="#16a34a" />
        </mesh>
        <mesh position={[0.04, 0.05, 0.06]}>
          <cylinderGeometry args={[0.016, 0.016, 0.02, 12]} />
          <meshStandardMaterial color="#2563eb" />
        </mesh>
        <mesh position={[0, -0.05, 0.065]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.026, 0.026, 0.03, 12]} />
          <meshStandardMaterial color="#dc2626" />
        </mesh>
      </group>

      {/* 4 pivoting telescopic lifting arms */}
      {renderArm('fl', -1, 1)}
      {renderArm('rl', -1, -1)}
      {renderArm('fr', 1, 1)}
      {renderArm('rr', 1, -1)}

      {/* === CEILING CLEARANCE VISUALIZER & RED WARNING (< 20 cm to 3.7 m ceiling) === */}
      {(liftHeight > 0.02 || carOnLiftHeight !== null) && (
        <group>
          {/* Translucent ceiling limit plane at exact Y = 3.70 m above lift */}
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

          {/* Red glowing warning cage around lifted car when < 20 cm from ceiling */}
          {isWarning && carOnLiftHeight !== null && (
            <mesh position={[0, liftHeight + carOnLiftHeight / 2, 0]}>
              <boxGeometry args={[2.0, carOnLiftHeight + 0.08, 4.55]} />
              <meshBasicMaterial color="#ef4444" wireframe transparent opacity={0.85} />
            </mesh>
          )}

          {/* Vertical clearance pillar between roof and ceiling */}
          {carOnLiftHeight !== null && distToCeiling > 0 && (
            <mesh position={[0, roofY + distToCeiling / 2, 0]}>
              <cylinderGeometry args={[0.02, 0.02, distToCeiling, 8]} />
              <meshBasicMaterial color={isWarning ? '#ef4444' : '#16a34a'} />
            </mesh>
          )}

          {/* Floating clearance readout above lift */}
          {carOnLiftHeight !== null && (
            <Html
              position={[0, Math.min(HALL.HEIGHT - 0.05, roofY + 0.3), 0]}
              center
              zIndexRange={[15, 0]}
              style={{ pointerEvents: 'none' }}
            >
              <div className={`lift-clearance-pill ${isWarning ? 'danger' : 'safe'}`}>
                {isCollision
                  ? `KOLIZJA Z SUFITEM (${Math.round(distToCeiling * 100)} cm)!`
                  : isWarning
                    ? `UWAGA! Do sufitu: ${Math.round(distToCeiling * 100)} cm (< 20 cm)`
                    : `${carOnLiftName ?? 'Auto'} • Do sufitu: ${Math.round(distToCeiling * 100)} cm`}
              </div>
            </Html>
          )}
        </group>
      )}
    </group>
  );
});
