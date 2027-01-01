import { isRoofOpen, type RoofState } from '../../roof/roof';
import React, { Suspense, useEffect, useLayoutEffect, useMemo } from 'react';
import * as THREE from 'three';
import { CATALOG, ObjectKind } from '../../types';
import { getCarContactShadowTexture } from '../../utils/textures';
import { GLB_CAR_CONFIGS, GlbCarMesh, GlbErrorBoundary } from './GlbCarModel';
import { TOW_HOOKS } from '../../utils/trailer';
import { doorRoom } from '../../utils/doorRoom';
import type { CarTuning } from '../../utils/carTuning';
import type { PaintLook } from '../../utils/paintFinish';
import { applyCarPaint } from './carPaint';

const SHARED_UNIT_PLANE = new THREE.PlaneGeometry(1, 1);

let cachedOmoshiroiTex: THREE.CanvasTexture | null = null;
/** Crisp chrome hiragana "おもしろい" side decal texture for the black Bomex Mazda MX-5 NA */
function getOmoshiroiDecalTexture(): THREE.CanvasTexture {
  if (cachedOmoshiroiTex) return cachedOmoshiroiTex;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Metallic chrome vertical gradient
  const grad = ctx.createLinearGradient(0, 20, 0, 108);
  grad.addColorStop(0.0, '#ffffff');
  grad.addColorStop(0.28, '#e2e8f0');
  grad.addColorStop(0.48, '#64748b');
  grad.addColorStop(0.54, '#f8fafc');
  grad.addColorStop(0.82, '#cbd5e1');
  grad.addColorStop(1.0, '#ffffff');

  ctx.font = 'bold 76px "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.strokeText('おもしろい', 256, 66);
  ctx.fillStyle = grad;
  ctx.fillText('おもしろい', 256, 66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  cachedOmoshiroiTex = tex;
  return tex;
}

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
  paintFinish?: PaintLook;
  /** Cars with a folding roof: how it was left (absent = as the car comes) */
  roof?: RoofState;
}

/** Procedural part in the car's paint */
const CarPaintMaterial: React.FC<{ color: string; finish: PaintLook }> = ({ color, finish }) => {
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

  const isRoadster = kind === 'mazda_mx5_nb' || kind === 'mazda_mx5_na';
  const isMx5Na = kind === 'mazda_mx5_na';
  const isCoupe = kind === 'bmw_e46_coupe';
  const isCompact = kind === 'bmw_e46_compact';
  const isSuv = kind === 'subaru_forester_mk2' || kind === 'range_rover_p38';
  const isCube = kind === 'nissan_cube';
  const isMini = kind === 'mini_cooper_2000';

  if (isMx5Na) {
    // Black Mazda MX-5 NA with Bomex front bumper & side skirts, chrome "おもしろい" hiragana side script,
    // pop-up headlights, and silver Advan SA3R split 3-spoke wheels!
    const wheelR = 0.275;
    const wheelW = 0.21;
    const trackX = W / 2 - wheelW / 2 + 0.015;
    const wbZ = L * 0.305;
    const paintEmissive = ceilingWarning ? '#dc2626' : selected ? '#2563eb' : '#000000';
    const paintEmissiveIntensity = ceilingWarning ? 0.45 : selected ? 0.18 : 0;
    const omoshiroiTex = getOmoshiroiDecalTexture();

    return (
      <group>
        {/* Main sculpted low roadster body */}
        <mesh position={[0, 0.47, -0.04]} castShadow receiveShadow>
          <boxGeometry args={[W - 0.04, 0.48, L - 0.36]} />
          <meshPhysicalMaterial
            color={bodyColor}
            metalness={0.45}
            roughness={0.14}
            clearcoat={1}
            clearcoatRoughness={0.08}
            emissive={paintEmissive}
            emissiveIntensity={paintEmissiveIntensity}
          />
        </mesh>
        {/* Sloped NA nose / bonnet */}
        <mesh position={[0, 0.56, L * 0.25]} rotation={[0.12, 0, 0]} castShadow>
          <boxGeometry args={[W - 0.08, 0.24, L * 0.36]} />
          <meshPhysicalMaterial
            color={bodyColor}
            metalness={0.45}
            roughness={0.14}
            clearcoat={1}
            emissive={paintEmissive}
            emissiveIntensity={paintEmissiveIntensity}
          />
        </mesh>
        {/* Iconic NA Pop-Up Headlights (raised!) */}
        {[-0.48, 0.48].map((hx, idx) => (
          <group key={idx} position={[hx, 0.72, L * 0.36]}>
            <mesh castShadow>
              <boxGeometry args={[0.26, 0.16, 0.22]} />
              <meshPhysicalMaterial color={bodyColor} metalness={0.45} roughness={0.16} clearcoat={1} />
            </mesh>
            <mesh position={[0, 0, 0.112]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.072, 0.072, 0.018, 16]} />
              <meshStandardMaterial color="#ffffff" emissive="#fef9c3" emissiveIntensity={0.95} />
            </mesh>
          </group>
        ))}

        {/* === BOMEX FRONT BUMPER (aggressive deep aero chin, wide center mouth, side vents) === */}
        <mesh position={[0, 0.27, L / 2 - 0.11]} castShadow receiveShadow>
          <boxGeometry args={[W + 0.04, 0.34, 0.34]} />
          <meshPhysicalMaterial
            color={bodyColor}
            metalness={0.45}
            roughness={0.16}
            clearcoat={1}
            emissive={paintEmissive}
            emissiveIntensity={paintEmissiveIntensity}
          />
        </mesh>
        {/* Bomex front lower lip splitter */}
        <mesh position={[0, 0.11, L / 2 + 0.04]} castShadow>
          <boxGeometry args={[W + 0.06, 0.045, 0.16]} />
          <meshStandardMaterial color="#111317" metalness={0.3} roughness={0.32} />
        </mesh>
        {/* Bomex wide center intercooler opening + intercooler core */}
        <mesh position={[0, 0.24, L / 2 + 0.055]}>
          <boxGeometry args={[0.82, 0.18, 0.04]} />
          <meshStandardMaterial color="#090a0d" roughness={0.9} />
        </mesh>
        <mesh position={[0, 0.23, L / 2 + 0.045]}>
          <boxGeometry args={[0.72, 0.14, 0.025]} />
          <meshStandardMaterial color="#94a3b8" metalness={0.78} roughness={0.28} />
        </mesh>
        {/* Bomex flared side bumper vents */}
        {[-0.62, 0.62].map((vx, i) => (
          <mesh key={i} position={[vx, 0.25, L / 2 + 0.048]}>
            <boxGeometry args={[0.24, 0.14, 0.04]} />
            <meshStandardMaterial color="#0b0d11" roughness={0.85} />
          </mesh>
        ))}

        {/* === BOMEX SIDE SKIRTS (deep flared aero rockers along both sills) === */}
        {[-1, 1].map((side) => (
          <group key={side}>
            <mesh position={[side * (W / 2 + 0.025), 0.17, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.11, 0.15, L * 0.48]} />
              <meshPhysicalMaterial
                color={bodyColor}
                metalness={0.45}
                roughness={0.16}
                clearcoat={1}
                emissive={paintEmissive}
                emissiveIntensity={paintEmissiveIntensity}
              />
            </mesh>
            {/* Chrome hiragana "おもしろい" decal on both sides */}
            <mesh
              position={[side * (W / 2 - 0.012), 0.44, -0.05]}
              rotation={[0, side === 1 ? Math.PI / 2 : -Math.PI / 2, 0]}
            >
              <planeGeometry args={[1.45, 0.34]} />
              <meshStandardMaterial
                map={omoshiroiTex}
                transparent
                metalness={0.92}
                roughness={0.12}
                depthWrite={false}
              />
            </mesh>
          </group>
        ))}

        {/* Rear bumper + twin exhaust tip + classic NA oval taillights */}
        <mesh position={[0, 0.28, -L / 2 + 0.14]} castShadow>
          <boxGeometry args={[W - 0.02, 0.32, 0.26]} />
          <meshPhysicalMaterial color={bodyColor} metalness={0.45} roughness={0.16} clearcoat={1} />
        </mesh>
        {[-0.52, 0.52].map((tx, i) => (
          <mesh key={i} position={[tx, 0.56, -L / 2 + 0.05]}>
            <boxGeometry args={[0.32, 0.11, 0.04]} />
            <meshStandardMaterial color="#dc2626" emissive="#991b1b" emissiveIntensity={0.65} />
          </mesh>
        ))}
        <mesh position={[-0.45, 0.17, -L / 2 - 0.02]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.042, 0.042, 0.12, 12]} />
          <meshStandardMaterial color="#e2e8f0" metalness={0.9} roughness={0.15} />
        </mesh>

        {/* Open roadster interior: sloped windshield, rollbar, twin bucket seats */}
        <mesh position={[0, 0.94, L * 0.09]} rotation={[-0.58, 0, 0]}>
          <boxGeometry args={[W * 0.78, 0.46, 0.032]} />
          <meshPhysicalMaterial color="#1b2a38" roughness={0.08} metalness={0.25} clearcoat={1} />
        </mesh>
        {/* Windshield frame */}
        <mesh position={[0, 1.13, L * 0.02]}>
          <boxGeometry args={[W * 0.8, 0.04, 0.05]} />
          <meshStandardMaterial color={bodyColor} metalness={0.4} roughness={0.2} />
        </mesh>
        {/* Dark bucket seats & black style rollbar */}
        {[-0.36, 0.36].map((sx, i) => (
          <mesh key={i} position={[sx, 0.82, -L * 0.12]}>
            <boxGeometry args={[0.42, 0.48, 0.22]} />
            <meshStandardMaterial color="#1f242c" roughness={0.85} />
          </mesh>
        ))}
        <mesh position={[0, 0.96, -L * 0.21]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.022, 0.022, W * 0.68, 10]} />
          <meshStandardMaterial color="#272c35" metalness={0.65} roughness={0.3} />
        </mesh>

        {/* === 4 SILVER ADVAN SA3R WHEELS (iconic split 3-spoke star in metallic silver!) === */}
        {[
          [-trackX, wbZ],
          [trackX, wbZ],
          [-trackX, -wbZ],
          [trackX, -wbZ],
        ].map(([wx, wz], idx) => {
          const outDir = wx > 0 ? 1 : -1;
          return (
            <group key={idx} position={[wx, wheelR, wz]}>
              {/* Tire */}
              <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
                <cylinderGeometry args={[wheelR, wheelR, wheelW, 20]} />
                <meshStandardMaterial color="#16181d" roughness={0.86} />
              </mesh>
              {/* Silver rim barrel & lip */}
              <mesh rotation={[0, 0, Math.PI / 2]}>
                <cylinderGeometry args={[wheelR * 0.74, wheelR * 0.74, wheelW + 0.008, 18]} />
                <meshStandardMaterial color="#d8dfe8" metalness={0.86} roughness={0.18} />
              </mesh>
              {/* Dark inner wheel face */}
              <mesh rotation={[0, 0, Math.PI / 2]}>
                <cylinderGeometry args={[wheelR * 0.64, wheelR * 0.64, wheelW + 0.012, 16]} />
                <meshStandardMaterial color="#1e232a" metalness={0.5} roughness={0.45} />
              </mesh>
              {/* Advan SA3R iconic split 3-spoke star (3 pairs of silver spokes at 120°!) */}
              {[0, 1, 2].map((sp) => {
                const a = (sp * Math.PI * 2) / 3 + 0.2;
                return (
                  <group key={sp} position={[outDir * (wheelW / 2 + 0.008), 0, 0]} rotation={[a, 0, 0]}>
                    <mesh position={[0, wheelR * 0.34, 0.024]}>
                      <boxGeometry args={[0.016, wheelR * 0.62, 0.026]} />
                      <meshStandardMaterial color="#e6ecf5" metalness={0.92} roughness={0.14} />
                    </mesh>
                    <mesh position={[0, wheelR * 0.34, -0.024]}>
                      <boxGeometry args={[0.016, wheelR * 0.62, 0.026]} />
                      <meshStandardMaterial color="#e6ecf5" metalness={0.92} roughness={0.14} />
                    </mesh>
                  </group>
                );
              })}
              {/* Center cap */}
              <mesh position={[outDir * (wheelW / 2 + 0.01), 0, 0]} rotation={[0, 0, Math.PI / 2]}>
                <cylinderGeometry args={[0.045, 0.045, 0.016, 12]} />
                <meshStandardMaterial color="#cbd5e1" metalness={0.9} roughness={0.16} />
              </mesh>
            </group>
          );
        })}
      </group>
    );
  }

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
  roof,
}) => {
  const spec = CATALOG[kind];
  const W = spec.width;
  const L = spec.length;
  const H = spec.height;
  const bodyColor = color ?? spec.defaultColor;
  const glbConfig = GLB_CAR_CONFIGS[kind];
  const contactShadowTex = useMemo(() => getCarContactShadowTexture(), []);
  const shadowOpacity = Math.max(0.18, 0.88 - liftElevation * 0.36);
  const shadowSpread = 1 + liftElevation * 0.14;

  const isRoadster = kind === 'mazda_mx5_nb';
  const isSuv = kind === 'subaru_forester_mk2' || kind === 'range_rover_p38';
  const isCube = kind === 'nissan_cube';

  const groundClearance = isSuv ? 0.2 : isRoadster ? 0.12 : 0.14;
  const beltlineY = isSuv ? H * 0.56 : isCube ? H * 0.52 : H * 0.58;
  const doors = doorRoom(kind);
  const { swing: doorSwing, length: doorLen, z: doorZ } = doors ?? { swing: 0.8, length: 1.05, z: 0.08 };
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
              liftElevation={liftElevation}
              paintFinish={paintFinish}
              roofOpen={isRoofOpen({ kind, roof })}
            />
          </Suspense>
        </GlbErrorBoundary>
      ) : (
        fallbackMesh
      )}

      {/* Tow ball for Bogdan's trailer */}
      {TOW_HOOKS[kind] !== undefined && (
        <group position={[0, 0.44, TOW_HOOKS[kind]!]}>
          <mesh position={[0, 0.07, 0]}>
            <sphereGeometry args={[0.032, 12, 8]} />
            <meshStandardMaterial color="#c9ced4" metalness={0.9} roughness={0.25} />
          </mesh>
          <mesh position={[0, -0.01, 0.15]}>
            <boxGeometry args={[0.05, 0.05, 0.34]} />
            <meshStandardMaterial color="#1b1d20" metalness={0.5} roughness={0.6} />
          </mesh>
        </group>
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
      {showOpenDoors && doors && (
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
