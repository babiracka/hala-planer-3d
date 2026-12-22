import React, { Suspense, useEffect, useLayoutEffect, useMemo } from 'react';
import * as THREE from 'three';
import { CATALOG, ObjectKind } from '../../types';
import { getCarContactShadowTexture } from '../../utils/textures';
import { GLB_CAR_CONFIGS, GlbCarMesh, GlbErrorBoundary } from './GlbCarModel';
import { ArticulatedTrailer } from './ArticulatedTrailer';
import type { CarTuning } from '../../utils/carTuning';
import type { PaintFinish } from '../../utils/paintFinish';
import { applyCarPaint } from './carPaint';

const SHARED_UNIT_PLANE = new THREE.PlaneGeometry(1, 1);

interface CarModelProps {
  kind: ObjectKind;
  color?: string;
  showOpenDoors: boolean;
  /** Interactive walkthrough driver door state (swung open on +X driver side) */
  driverDoorOpen?: boolean;
  selected: boolean;
  /** Vertical lift elevation in meters (0 when parked on floor) */
  liftElevation?: number;
  /** Red glow if roof is within 20 cm of ceiling */
  ceilingWarning?: boolean;
  /** Workshop modifications (GLB models only; the procedural fallback stays stock) */
  tuning?: CarTuning;
  /** Overrides the saved finish while the paint shop previews another one */
  paintFinish?: PaintFinish;
}

/** Procedural part in the car's paint */
const CarPaintMaterial: React.FC<{ color: string; finish: PaintFinish }> = ({ color, finish }) => {
  const material = useMemo(() => new THREE.MeshStandardMaterial(), []);
  useLayoutEffect(() => applyCarPaint(material, new THREE.Color(color), finish), [material, color, finish]);
  useEffect(() => () => material.dispose(), [material]);
  return <primitive object={material} attach="material" />;
};

/** Procedural fallback / Nissan Cube stylized 1:1 car mesh */
const ProceduralCarBody: React.FC<{
  kind: ObjectKind;
  bodyColor: string;
  selected: boolean;
  ceilingWarning: boolean;
}> = ({ kind, bodyColor, selected, ceilingWarning }) => {
  const spec = CATALOG[kind];
  const W = spec.width;
  const L = spec.length;
  const H = spec.height;

  const isRoadster = kind === 'mazda_mx5_nb';
  const isCoupe = kind === 'bmw_e46_coupe';
  const isCompact = kind === 'bmw_e46_compact';
  const isSuv = kind === 'subaru_forester_mk2';
  const isCube = kind === 'nissan_cube';
  const isMini = kind === 'mini_cooper_2000';

  if (isMini) {
    // Classic 2000 Rover Mini Cooper (3.05 x 1.41 x 1.35 m) — iconic round headlights, chrome grille, compact wheel arches
    const miniWheelR = 0.245;
    const miniWheelW = 0.165;
    const trackX = W / 2 - miniWheelW / 2 - 0.01;
    const wbZ = L * 0.34;
    const paintEmissive = ceilingWarning ? '#dc2626' : selected ? '#2563eb' : '#000000';
    const paintEmissiveIntensity = ceilingWarning ? 0.45 : selected ? 0.16 : 0;

    return (
      <group>
        {/* Main lower body */}
        <mesh position={[0, 0.44, 0]} castShadow receiveShadow>
          <boxGeometry args={[W - 0.04, 0.62, L - 0.14]} />
          <meshStandardMaterial
            color={bodyColor}
            metalness={0.38}
            roughness={0.22}
            emissive={paintEmissive}
            emissiveIntensity={paintEmissiveIntensity}
          />
        </mesh>
        {/* Front sloped bonnet */}
        <mesh position={[0, 0.56, L * 0.32]} rotation={[0.14, 0, 0]} castShadow>
          <boxGeometry args={[W - 0.1, 0.38, L * 0.3]} />
          <meshStandardMaterial
            color={bodyColor}
            metalness={0.38}
            roughness={0.22}
            emissive={paintEmissive}
            emissiveIntensity={paintEmissiveIntensity}
          />
        </mesh>
        {/* Classic white bonnet stripes */}
        {[-0.24, 0.24].map((sx, i) => (
          <mesh key={i} position={[sx, 0.76, L * 0.31]} rotation={[0.14, 0, 0]}>
            <boxGeometry args={[0.11, 0.012, L * 0.27]} />
            <meshStandardMaterial color="#f1f5f9" roughness={0.35} />
          </mesh>
        ))}
        {/* Rounded greenhouse cabin */}
        <mesh position={[0, 1.04, -L * 0.08]} castShadow receiveShadow>
          <boxGeometry args={[W * 0.84, 0.58, L * 0.56]} />
          <meshStandardMaterial
            color={bodyColor}
            metalness={0.36}
            roughness={0.22}
            emissive={paintEmissive}
            emissiveIntensity={paintEmissiveIntensity}
          />
        </mesh>
        {/* Roof cap (exact top at Y = 1.35 m) */}
        <mesh position={[0, H - 0.025, -L * 0.08]} castShadow>
          <boxGeometry args={[W * 0.82, 0.05, L * 0.54]} />
          <meshStandardMaterial
            color={bodyColor}
            metalness={0.36}
            roughness={0.22}
            emissive={paintEmissive}
            emissiveIntensity={paintEmissiveIntensity}
          />
        </mesh>
        {/* Front windshield */}
        <mesh position={[0, 1.02, L * 0.2]} rotation={[-0.4, 0, 0]}>
          <boxGeometry args={[W * 0.78, 0.48, 0.035]} />
          <meshPhysicalMaterial color="#1e2d3d" roughness={0.1} metalness={0.25} clearcoat={1} />
        </mesh>
        {/* Side & rear windows */}
        <mesh position={[0, 1.02, -L * 0.08]}>
          <boxGeometry args={[W * 0.855, 0.38, L * 0.46]} />
          <meshPhysicalMaterial color="#1e2d3d" roughness={0.1} metalness={0.2} />
        </mesh>
        <mesh position={[0, 1.01, -L * 0.36]} rotation={[0.28, 0, 0]}>
          <boxGeometry args={[W * 0.76, 0.4, 0.035]} />
          <meshPhysicalMaterial color="#1e2d3d" roughness={0.1} metalness={0.2} />
        </mesh>
        {/* Chrome front & rear bumpers */}
        <mesh position={[0, 0.25, L / 2 - 0.02]}>
          <boxGeometry args={[W * 0.96, 0.075, 0.07]} />
          <meshStandardMaterial color="#e2e8f0" metalness={0.85} roughness={0.18} />
        </mesh>
        <mesh position={[0, 0.25, -L / 2 + 0.02]}>
          <boxGeometry args={[W * 0.96, 0.075, 0.07]} />
          <meshStandardMaterial color="#e2e8f0" metalness={0.85} roughness={0.18} />
        </mesh>
        {/* Classic chrome front grille */}
        <mesh position={[0, 0.45, L / 2 - 0.04]}>
          <boxGeometry args={[0.62, 0.22, 0.04]} />
          <meshStandardMaterial color="#cbd5e1" metalness={0.8} roughness={0.24} />
        </mesh>
        {/* Signature Classic Mini round headlights */}
        {[-0.48, 0.48].map((hx, idx) => (
          <group key={idx} position={[hx, 0.56, L / 2 - 0.04]} rotation={[Math.PI / 2, 0, 0]}>
            <mesh>
              <cylinderGeometry args={[0.105, 0.105, 0.06, 18]} />
              <meshStandardMaterial color="#e2e8f0" metalness={0.8} roughness={0.2} />
            </mesh>
            <mesh position={[0, 0.028, 0]}>
              <cylinderGeometry args={[0.085, 0.085, 0.02, 16]} />
              <meshStandardMaterial color="#ffffff" emissive="#fef9c3" emissiveIntensity={0.8} />
            </mesh>
          </group>
        ))}
        {/* Vertical Classic Mini taillights */}
        {[-0.5, 0.5].map((tx, idx) => (
          <mesh key={idx} position={[tx, 0.48, -L / 2 + 0.04]}>
            <boxGeometry args={[0.11, 0.22, 0.04]} />
            <meshStandardMaterial color="#dc2626" emissive="#991b1b" emissiveIntensity={0.5} />
          </mesh>
        ))}
        {/* Chrome side mirrors */}
        {[-1, 1].map((side) => (
          <mesh key={side} position={[side * (W / 2 + 0.05), 0.84, L * 0.14]}>
            <boxGeometry args={[0.1, 0.065, 0.06]} />
            <meshStandardMaterial color="#e2e8f0" metalness={0.8} roughness={0.2} />
          </mesh>
        ))}
        {/* 4 Classic 12-inch Minilite wheels */}
        {[
          [-trackX, wbZ],
          [trackX, wbZ],
          [-trackX, -wbZ],
          [trackX, -wbZ],
        ].map(([wx, wz], idx) => (
          <group key={idx} position={[wx, miniWheelR, wz]} rotation={[0, 0, Math.PI / 2]}>
            <mesh castShadow>
              <cylinderGeometry args={[miniWheelR, miniWheelR, miniWheelW, 20]} />
              <meshStandardMaterial color="#181a1f" roughness={0.86} />
            </mesh>
            <mesh>
              <cylinderGeometry args={[miniWheelR * 0.62, miniWheelR * 0.62, miniWheelW + 0.012, 16]} />
              <meshStandardMaterial color="#d8dee6" metalness={0.8} roughness={0.22} />
            </mesh>
          </group>
        ))}
      </group>
    );
  }

  const wheelRadius = isSuv ? 0.34 : isCube ? 0.3 : 0.295;
  const wheelWidth = 0.21;
  const groundClearance = isSuv ? 0.2 : isRoadster ? 0.12 : 0.14;
  const beltlineY = isSuv ? H * 0.56 : isCube ? H * 0.52 : H * 0.58;
  const lowerBodyH = beltlineY - groundClearance;
  const cabinH = H - beltlineY;

  const cabinLen = isRoadster
    ? L * 0.36
    : isCoupe
      ? L * 0.48
      : isCompact
        ? L * 0.55
        : isSuv
          ? L * 0.6
          : L * 0.68;

  const cabinZ = isRoadster
    ? -L * 0.08
    : isCoupe
      ? -L * 0.05
      : isCompact
        ? -L * 0.08
        : isSuv
          ? -L * 0.1
          : -L * 0.07;

  const cabinW = isCube ? W * 0.9 : isSuv ? W * 0.86 : W * 0.82;
  const wheelBaseZ = L * 0.31;
  const wheelTrackX = W / 2 - wheelWidth / 2 - 0.015;

  const paintEmissive = ceilingWarning ? '#dc2626' : selected ? '#2563eb' : '#000000';
  const paintEmissiveIntensity = ceilingWarning ? 0.45 : selected ? 0.14 : 0;

  return (
    <group>
      <mesh position={[0, groundClearance + lowerBodyH / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[W, lowerBodyH, L - 0.08]} />
        <meshStandardMaterial
          color={bodyColor}
          metalness={isCube ? 0.12 : 0.48}
          roughness={isCube ? 0.32 : 0.28}
          emissive={paintEmissive}
          emissiveIntensity={paintEmissiveIntensity}
        />
      </mesh>
      <mesh position={[0, groundClearance + lowerBodyH * 0.44, L / 2 - 0.05]} castShadow>
        <boxGeometry args={[W * 0.96, lowerBodyH * 0.82, 0.1]} />
        <meshStandardMaterial
          color={bodyColor}
          metalness={isCube ? 0.12 : 0.48}
          roughness={0.3}
          emissive={paintEmissive}
          emissiveIntensity={paintEmissiveIntensity}
        />
      </mesh>
      <mesh position={[0, groundClearance + lowerBodyH * 0.46, -L / 2 + 0.05]} castShadow>
        <boxGeometry args={[W * 0.96, lowerBodyH * 0.85, 0.1]} />
        <meshStandardMaterial
          color={bodyColor}
          metalness={isCube ? 0.12 : 0.48}
          roughness={0.32}
          emissive={paintEmissive}
          emissiveIntensity={paintEmissiveIntensity}
        />
      </mesh>
      <mesh position={[0, beltlineY + cabinH / 2, cabinZ]} castShadow receiveShadow>
        <boxGeometry args={[cabinW, cabinH, cabinLen]} />
        <meshStandardMaterial
          color={isRoadster ? '#1d222b' : bodyColor}
          metalness={isRoadster ? 0.05 : 0.42}
          roughness={isRoadster ? 0.82 : 0.3}
          emissive={paintEmissive}
          emissiveIntensity={paintEmissiveIntensity}
        />
      </mesh>
      <mesh
        position={[0, beltlineY + cabinH * 0.47, cabinZ + cabinLen / 2 + 0.08]}
        rotation={[isCube ? -0.25 : -0.58, 0, 0]}
      >
        <boxGeometry args={[cabinW * 0.92, cabinH * 1.06, 0.04]} />
        <meshPhysicalMaterial color="#1e2d3d" roughness={0.1} metalness={0.25} clearcoat={1} />
      </mesh>
      <mesh position={[0, beltlineY + cabinH * 0.46, cabinZ]}>
        <boxGeometry args={[cabinW + 0.02, cabinH * 0.68, cabinLen * 0.86]} />
        <meshPhysicalMaterial color="#1e2d3d" roughness={0.12} metalness={0.2} />
      </mesh>
      <mesh
        position={[0, beltlineY + cabinH * 0.46, cabinZ - cabinLen / 2 - (isCube ? 0.01 : 0.06)]}
        rotation={[isCube ? 0.08 : isSuv ? 0.25 : 0.55, 0, 0]}
      >
        <boxGeometry args={[cabinW * 0.88, cabinH * 0.9, 0.04]} />
        <meshPhysicalMaterial color="#1e2d3d" roughness={0.12} metalness={0.2} />
      </mesh>
      {[-W * 0.34, W * 0.34].map((hx, idx) => (
        <mesh key={`hl-${idx}`} position={[hx, groundClearance + lowerBodyH * 0.62, L / 2 + 0.005]}>
          <boxGeometry args={[0.28, 0.12, 0.025]} />
          <meshStandardMaterial color="#f8fafc" emissive="#fef9c3" emissiveIntensity={0.7} />
        </mesh>
      ))}
      {[-W * 0.34, W * 0.34].map((tx, idx) => (
        <mesh key={`tl-${idx}`} position={[tx, groundClearance + lowerBodyH * 0.64, -L / 2 - 0.005]}>
          <boxGeometry args={[0.3, 0.13, 0.025]} />
          <meshStandardMaterial color="#dc2626" emissive="#991b1b" emissiveIntensity={0.5} />
        </mesh>
      ))}
      {[-1, 1].map((side) => (
        <mesh
          key={`mir-${side}`}
          position={[side * (W / 2 + 0.06), beltlineY + 0.07, cabinZ + cabinLen / 2 - 0.04]}
        >
          <boxGeometry args={[0.13, 0.08, 0.08]} />
          <meshStandardMaterial color={bodyColor} metalness={0.4} roughness={0.35} />
        </mesh>
      ))}
      {[
        [-wheelTrackX, wheelBaseZ],
        [wheelTrackX, wheelBaseZ],
        [-wheelTrackX, -wheelBaseZ],
        [wheelTrackX, -wheelBaseZ],
      ].map(([wx, wz], idx) => (
        <group key={idx} position={[wx, wheelRadius, wz]} rotation={[0, 0, Math.PI / 2]}>
          <mesh castShadow>
            <cylinderGeometry args={[wheelRadius, wheelRadius, wheelWidth, 20]} />
            <meshStandardMaterial color="#181a1f" roughness={0.86} />
          </mesh>
          <mesh>
            <cylinderGeometry args={[wheelRadius * 0.62, wheelRadius * 0.62, wheelWidth + 0.012, 16]} />
            <meshStandardMaterial color="#cbd5e1" metalness={0.78} roughness={0.25} />
          </mesh>
        </group>
      ))}
    </group>
  );
};

/** 1:1 Car model: renders high-detail GLB model when available (with instant fallback), plus open-door clearance overlay */
export const CarModel: React.FC<CarModelProps> = React.memo(({
  kind,
  color,
  showOpenDoors,
  driverDoorOpen = false,
  selected,
  liftElevation = 0,
  ceilingWarning = false,
  tuning,
  paintFinish = tuning?.paintFinish ?? 0,
}) => {
  const spec = CATALOG[kind];
  const W = spec.width;
  const L = spec.length;
  const H = spec.height;
  const bodyColor = color ?? spec.defaultColor;
  const doorSwing = spec.doorSwing ?? 0.8;
  const glbConfig = GLB_CAR_CONFIGS[kind];
  const contactShadowTex = useMemo(() => getCarContactShadowTexture(), []);
  const shadowOpacity = Math.max(0.18, 0.88 - liftElevation * 0.36);
  const shadowSpread = 1 + liftElevation * 0.14;

  const isRoadster = kind === 'mazda_mx5_nb';
  const isCoupe = kind === 'bmw_e46_coupe';
  const isSuv = kind === 'subaru_forester_mk2';
  const isCube = kind === 'nissan_cube';

  const groundClearance = isSuv ? 0.2 : isRoadster ? 0.12 : 0.14;
  const beltlineY = isSuv ? H * 0.56 : isCube ? H * 0.52 : H * 0.58;
  const doorLen = isCoupe || isRoadster ? 1.15 : 1.05;
  const doorZ = isRoadster ? -0.05 : 0.08;
  const doorH = Math.max(0.65, beltlineY - groundClearance + 0.25);

  const fallbackMesh = (
    <ProceduralCarBody
      kind={kind}
      bodyColor={bodyColor}
      selected={selected}
      ceilingWarning={ceilingWarning}
    />
  );

  return (
    <group>
      {/* Grounded soft ambient underbody & tire contact shadow (stays on floor & softens when lifted) */}
      <mesh
        geometry={SHARED_UNIT_PLANE}
        position={[0, 0.0175, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={[W * 1.24 * shadowSpread, L * 1.14 * shadowSpread, 1]}
      >
        <meshBasicMaterial
          map={contactShadowTex}
          transparent
          opacity={shadowOpacity}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-1}
        />
      </mesh>

      <group position={[0, liftElevation, 0]}>
        {glbConfig ? (
        <GlbErrorBoundary fallback={fallbackMesh}>
          <Suspense fallback={fallbackMesh}>
            <GlbCarMesh
              kind={kind}
              config={glbConfig}
              bodyColor={bodyColor}
              selected={selected}
              ceilingWarning={ceilingWarning}
              tuning={tuning}
              paintFinish={paintFinish}
            />
          </Suspense>
        </GlbErrorBoundary>
      ) : (
        fallbackMesh
      )}

      {/* Articulated car trailer ("laweta") pivoting on Bogdan's BMW F11 rear tow hitch */}
      {kind === 'bmw_f11_laweta' && (
        <GlbErrorBoundary fallback={null}>
          <Suspense fallback={null}>
            <ArticulatedTrailer />
          </Suspense>
        </GlbErrorBoundary>
      )}

      {/* === INTERACTIVE SWUNG-OPEN DRIVER DOOR (during walkthrough) === */}
      {driverDoorOpen && (
        <group
          position={[W / 2 - 0.02, 0, doorZ + doorLen / 2]}
          rotation={[0, -1.12, 0]}
        >
          {/* Painted steel lower door skin */}
          <mesh position={[0, groundClearance + (beltlineY - groundClearance) / 2, -doorLen / 2]} castShadow>
            <boxGeometry args={[0.075, Math.max(0.42, beltlineY - groundClearance), doorLen]} />
            <CarPaintMaterial color={bodyColor} finish={paintFinish} />
          </mesh>
          {/* Interior dark door card */}
          <mesh position={[-0.036, groundClearance + (beltlineY - groundClearance) / 2, -doorLen / 2]}>
            <boxGeometry args={[0.015, Math.max(0.36, beltlineY - groundClearance - 0.06), doorLen - 0.08]} />
            <meshStandardMaterial color="#1e293b" roughness={0.8} />
          </mesh>
          {/* Door window frame + tinted glass */}
          <mesh position={[0, beltlineY + (H - beltlineY) * 0.42, -doorLen * 0.54]}>
            <boxGeometry args={[0.025, Math.max(0.24, (H - beltlineY) * 0.78), doorLen * 0.84]} />
            <meshPhysicalMaterial
              color="#93c5fd"
              transparent
              opacity={0.35}
              roughness={0.1}
              metalness={0.15}
            />
          </mesh>
          {/* Door handle */}
          <mesh position={[0.045, beltlineY - 0.08, -doorLen * 0.8]}>
            <boxGeometry args={[0.02, 0.03, 0.14]} />
            <meshStandardMaterial color="#e2e8f0" metalness={0.8} roughness={0.25} />
          </mesh>
          {/* Subtle glowing entry mat marker on floor beside open door */}
          <mesh position={[-0.36, 0.026, -doorLen * 0.5]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[0.55, doorLen * 0.82]} />
            <meshBasicMaterial color="#22c55e" transparent opacity={0.38} side={THREE.DoubleSide} />
          </mesh>
        </group>
      )}

      {/* === SEMI-TRANSPARENT OPEN DOOR CLEARANCE VOLUMES (0.9 m E46, 0.8 m others) === */}
      {showOpenDoors && (
        <group>
          {([-1, 1] as const).map((side) => (
            <group key={`door-${side}`}>
              <mesh
                position={[
                  side * (W / 2 + doorSwing / 2),
                  groundClearance + doorH / 2,
                  doorZ,
                ]}
              >
                <boxGeometry args={[doorSwing, doorH, doorLen]} />
                <meshStandardMaterial
                  color={doorSwing >= 0.9 ? '#f59e0b' : '#0ea5e9'}
                  transparent
                  opacity={0.28}
                  roughness={0.3}
                  depthWrite={false}
                />
              </mesh>
              <mesh
                position={[
                  side * (W / 2 + doorSwing * 0.48),
                  groundClearance + doorH * 0.45,
                  doorZ + doorLen * 0.05,
                ]}
                rotation={[0, side * -0.78, 0]}
              >
                <boxGeometry args={[0.05, doorH * 0.85, doorLen * 0.92]} />
                <meshStandardMaterial
                  color={doorSwing >= 0.9 ? '#fbbf24' : '#38bdf8'}
                  transparent
                  opacity={0.55}
                  depthWrite={false}
                />
              </mesh>
              <mesh
                position={[side * (W / 2 + doorSwing / 2), 0.022, doorZ]}
                rotation={[-Math.PI / 2, 0, 0]}
              >
                <planeGeometry args={[doorSwing, doorLen]} />
                <meshBasicMaterial
                  color={doorSwing >= 0.9 ? '#f59e0b' : '#0ea5e9'}
                  transparent
                  opacity={0.42}
                  side={THREE.DoubleSide}
                />
              </mesh>
            </group>
          ))}
        </group>
      )}
      </group>
    </group>
  );
});
