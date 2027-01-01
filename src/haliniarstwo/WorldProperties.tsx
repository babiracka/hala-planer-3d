import React, { useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { CameraMode } from '../types';
import { getGroundY } from '../utils/geometry';
import { extraPaintBayOf } from '../utils/paintContainer';
import { getCorrugatedMetalTextures } from '../utils/textures';
import { createPitboxBannerTexture } from '../utils/bannerTextures';
import { zl } from '../economy/wallet';
import { SpriteLabel } from '../components/ui/SpriteLabel';
import { propertyDefaultBanner } from './banners';
import { createCustomFlagTexture, type CustomFlagDesign } from './flagCreator';
import { ALL_PROPERTIES, isHallKind, propertyLocalToWorld, type GarageProperty } from './properties';
import { getGarageDisplayName, useHaliniarstwo } from './store';
import { isHaliniarstwoOn } from './enabled';
import { BAY_WALL_T, gateHeightOf, gateWidthOf, SHELL_WALL_T } from './walls';

const DRAW_RADIUS = 450;

/** Flag pole position inside a non-main rentable property (for visiting & stealing a flag) */
export function propertyFlagPos(p: GarageProperty): { x: number; z: number } {
  return propertyLocalToWorld(p, p.length * 0.28, -p.width * 0.32);
}

/** Realistic architectural 3D shells for existing-building blaszaki & halls (with gates, corrugated walls, lights & Lakiernia) */
interface WorldPropertiesProps {
  cameraMode: CameraMode;
  gateOpen: boolean;
  showGrid: boolean;
  onBackgroundClick: () => void;
}

export const WorldProperties: React.FC<WorldPropertiesProps> = (props) => (isHaliniarstwoOn() ? <Properties {...props} /> : null);

const Properties: React.FC<WorldPropertiesProps> = React.memo(({ cameraMode, gateOpen, showGrid, onBackgroundClick }) => {
    const hali = useHaliniarstwo();
    const [nearbyIds, setNearbyIds] = useState<string[]>([]);
    const checkTimer = useRef(0);

    useFrame(({ camera }, delta) => {
      checkTimer.current += delta;
      if (checkTimer.current < 0.6) return;
      checkTimer.current = 0;
      const cx = camera.position.x;
      const cz = camera.position.z;
      const next: string[] = [];
      for (const p of ALL_PROPERTIES) {
        if (p.isMainHall) continue;
        if (
          p.id === hali.homePropertyId ||
          p.id === hali.previewPropertyId ||
          Math.hypot(p.x - cx, p.z - cz) < DRAW_RADIUS
        ) {
          next.push(p.id);
        }
      }
      setNearbyIds((prev) =>
        prev.length === next.length && prev.every((id, i) => id === next[i]) ? prev : next,
      );
    });

    const visibleProps = useMemo(
      () => ALL_PROPERTIES.filter((p) => !p.isMainHall && nearbyIds.includes(p.id)),
      [nearbyIds],
    );

    return (
      <group name="haliniarstwo-properties">
        {visibleProps.map((p) => (
          <PropertyShell
            key={p.id}
            prop={p}
            isHome={p.id === hali.homePropertyId}
            isPreview={p.id === hali.previewPropertyId}
            displayName={getGarageDisplayName(p)}
            customFlag={hali.garageFlags[p.id]}
            defaultBannerStolen={hali.stolenWallBannerSlots.includes(`prop-banner-${p.id}`)}
            cameraMode={cameraMode}
            showGrid={showGrid}
            gateOpen={gateOpen || cameraMode !== 'walkthrough'}
            onBackgroundClick={onBackgroundClick}
          />
        ))}
      </group>
    );
  },
);

const PropertyShell: React.FC<{
  prop: GarageProperty;
  isHome: boolean;
  isPreview: boolean;
  displayName: string;
  customFlag?: CustomFlagDesign;
  defaultBannerStolen: boolean;
  cameraMode: CameraMode;
  showGrid: boolean;
  gateOpen: boolean;
  onBackgroundClick: () => void;
}> = React.memo(
  ({
    prop,
    isHome,
    isPreview,
    displayName,
    customFlag,
    defaultBannerStolen,
    cameraMode,
    showGrid,
    gateOpen,
    onBackgroundClick,
  }) => {
    const hideRoof = cameraMode !== 'walkthrough';
    const showCeilingLights = cameraMode !== '2d';
  const groupRef = useRef<THREE.Group>(null);
  const paintBayGroupRef = useRef<THREE.Group>(null);
  const gateLeafRef = useRef<THREE.Group>(null);
  const gateProgressRef = useRef(gateOpen ? 1 : 0);

  const groundY = getGroundY(prop.x, prop.z);
  const initialY = Number.isFinite(groundY) ? groundY : 0;
  const customFlagTex = useMemo(
    () => (customFlag ? createCustomFlagTexture(customFlag) : null),
    [customFlag],
  );
  const defaultBanner = useMemo(() => propertyDefaultBanner(prop), [prop]);
  const defaultBannerTex = useMemo(
    () => (!customFlag && !defaultBannerStolen && prop.kind !== 'parking' ? createPitboxBannerTexture(defaultBanner.bannerId) : null),
    [customFlag, defaultBannerStolen, prop.kind, defaultBanner.bannerId],
  );
  const wallTex = useMemo(() => getCorrugatedMetalTextures(4, 2), []);

  // Optional 1 m measurement grid for furnishing in Plan 3D / Plan z góry (only built when active)
  const floorGridGeom = useMemo(() => {
    if (!showGrid || cameraMode === 'walkthrough' || (!isHome && !isPreview) || prop.kind === 'parking') {
      return null;
    }
    const pts: number[] = [];
    const halfL = prop.length / 2 - 0.3;
    const halfW = prop.width / 2 - 0.3;
    const y = 0.028;
    for (let x = Math.ceil(-halfL); x <= Math.floor(halfL); x += 1) {
      pts.push(x, y, -halfW, x, y, halfW);
    }
    for (let z = Math.ceil(-halfW); z <= Math.floor(halfW); z += 1) {
      pts.push(-halfL, y, z, halfL, y, z);
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return geom;
  }, [showGrid, cameraMode, isHome, isPreview, prop.kind, prop.length, prop.width]);

  const isHall = isHallKind(prop.kind);
  const isBigHall = prop.kind === 'hala_duza';
  const paintBay = isBigHall ? extraPaintBayOf(prop) : null;
  const gateWidth = gateWidthOf(prop);
  const gateHeight = gateHeightOf(prop);

  // Snap smoothly to real Wrocław terrain elevation & animate sectional roller gate
  useFrame((_, delta) => {
    if (groupRef.current) {
      const gy = getGroundY(prop.x, prop.z);
      if (Number.isFinite(gy)) {
        const targetY = prop.kind === 'parking' ? gy + 0.04 : gy;
        if (Math.abs(groupRef.current.position.y - targetY) > 0.02) {
          groupRef.current.position.y = targetY;
        }
      }
    }
    if (paintBayGroupRef.current && paintBay) {
      const pgy = getGroundY((paintBay.backX + paintBay.mouthX) / 2, paintBay.centerZ);
      if (Number.isFinite(pgy) && Math.abs(paintBayGroupRef.current.position.y - pgy) > 0.02) {
        paintBayGroupRef.current.position.y = pgy;
      }
    }
    if (gateLeafRef.current) {
      const target = gateOpen ? 1 : 0;
      const diff = target - gateProgressRef.current;
      if (Math.abs(diff) > 0.002) {
        gateProgressRef.current += Math.sign(diff) * Math.min(Math.abs(diff), delta * 1.8);
      }
      const openFrac = gateProgressRef.current;
      // Sectional door rises straight up into the header space
      gateLeafRef.current.position.y = gateHeight / 2 + openFrac * (gateHeight - 0.25);
      gateLeafRef.current.scale.y = Math.max(0.08, 1 - openFrac * 0.92);
    }
  });

  if (prop.kind === 'parking') {
    return (
      <group ref={groupRef} position={[prop.x, initialY + 0.04, prop.z]} rotation={[0, prop.rotationY, 0]}>
        <SpriteLabel
          position={[0, 3.2, 0]}
          text={isHome ? `${displayName} (Twoje)` : displayName}
          subtext="Miejsce postojowe · 0 zł/tydz."
          height={0.55}
        />
      </group>
    );
  }

  const wallT = SHELL_WALL_T;
  const sidePillarW = Math.max(0.35, (prop.width - gateWidth) / 2);
  const lintelH = Math.max(0.45, prop.height - gateHeight);
  const wallTint = isHall ? '#d5dbe2' : '#94a3b8';
  const roofColor = isHall ? '#475569' : '#334155';
  const frameColor = isHome ? '#10b981' : '#f59e0b';

  return (
    <>
      <group ref={groupRef} position={[prop.x, initialY, prop.z]} rotation={[0, prop.rotationY, 0]}>
        {/* Workshop epoxy concrete floor slab (top flush at +0.02 so furniture/cars rest cleanly on it) */}
        <mesh
          position={[0, -0.02, 0]}
          receiveShadow
          onClick={(e) => {
            if (cameraMode !== 'walkthrough') {
              e.stopPropagation();
              onBackgroundClick();
            }
          }}
        >
          <boxGeometry args={[prop.length, 0.08, prop.width]} />
          <meshStandardMaterial color="#8b929c" roughness={0.82} metalness={0.05} />
        </mesh>

        {/* Toggleable 1 m measurement grid while furnishing in 3D / 2D */}
        {floorGridGeom && (
          <lineSegments geometry={floorGridGeom}>
            <lineBasicMaterial color="#3b4c63" transparent opacity={0.35} />
          </lineSegments>
        )}

        {/* Yellow floor guide lines (like Smardzów Hall!) */}
        {isHall && (
          <>
            <mesh position={[0, 0.025, -gateWidth / 2]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[prop.length - 1.2, 0.1]} />
              <meshStandardMaterial color="#eab308" roughness={0.6} />
            </mesh>
            <mesh position={[0, 0.025, gateWidth / 2]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[prop.length - 1.2, 0.1]} />
              <meshStandardMaterial color="#eab308" roughness={0.6} />
            </mesh>
          </>
        )}

        {/* Back wall (+X) */}
        <mesh position={[prop.length / 2 - wallT / 2, prop.height / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[wallT, prop.height, prop.width]} />
          <meshStandardMaterial
            color={wallTint}
            map={wallTex.map}
            normalMap={wallTex.normalMap}
            roughness={0.72}
            metalness={0.28}
          />
        </mesh>

        {/* Side wall (-Z) */}
        <mesh position={[0, prop.height / 2, -prop.width / 2 + wallT / 2]} castShadow receiveShadow>
          <boxGeometry args={[prop.length, prop.height, wallT]} />
          <meshStandardMaterial
            color={wallTint}
            map={wallTex.map}
            normalMap={wallTex.normalMap}
            roughness={0.72}
            metalness={0.28}
          />
        </mesh>

        {/* Side wall (+Z) */}
        <mesh position={[0, prop.height / 2, prop.width / 2 - wallT / 2]} castShadow receiveShadow>
          <boxGeometry args={[prop.length, prop.height, wallT]} />
          <meshStandardMaterial
            color={wallTint}
            map={wallTex.map}
            normalMap={wallTex.normalMap}
            roughness={0.72}
            metalness={0.28}
          />
        </mesh>

        {/* Front wall (-X) with REAL GATE OPENING (left pillar, right pillar, top lintel + steel gate frame) */}
        <mesh position={[-prop.length / 2 + wallT / 2, prop.height / 2, -gateWidth / 2 - sidePillarW / 2]} castShadow receiveShadow>
          <boxGeometry args={[wallT, prop.height, sidePillarW]} />
          <meshStandardMaterial
            color={wallTint}
            map={wallTex.map}
            normalMap={wallTex.normalMap}
            roughness={0.72}
            metalness={0.28}
          />
        </mesh>
        <mesh position={[-prop.length / 2 + wallT / 2, prop.height / 2, gateWidth / 2 + sidePillarW / 2]} castShadow receiveShadow>
          <boxGeometry args={[wallT, prop.height, sidePillarW]} />
          <meshStandardMaterial
            color={wallTint}
            map={wallTex.map}
            normalMap={wallTex.normalMap}
            roughness={0.72}
            metalness={0.28}
          />
        </mesh>
        {/* Top lintel above gate */}
        <mesh position={[-prop.length / 2 + wallT / 2, gateHeight + lintelH / 2, 0]} castShadow>
          <boxGeometry args={[wallT + 0.04, lintelH, gateWidth + 0.16]} />
          <meshStandardMaterial color="#334155" roughness={0.65} metalness={0.35} />
        </mesh>
        {/* Steel gate frame jambs + accent stripe */}
        <mesh position={[-prop.length / 2 + wallT / 2, gateHeight / 2, -gateWidth / 2 - 0.06]}>
          <boxGeometry args={[wallT + 0.06, gateHeight, 0.12]} />
          <meshStandardMaterial color={frameColor} roughness={0.5} metalness={0.4} />
        </mesh>
        <mesh position={[-prop.length / 2 + wallT / 2, gateHeight / 2, gateWidth / 2 + 0.06]}>
          <boxGeometry args={[wallT + 0.06, gateHeight, 0.12]} />
          <meshStandardMaterial color={frameColor} roughness={0.5} metalness={0.4} />
        </mesh>
        <mesh position={[-prop.length / 2 - 0.02, gateHeight + 0.06, 0]}>
          <boxGeometry args={[0.12, 0.12, gateWidth + 0.24]} />
          <meshStandardMaterial color={frameColor} roughness={0.5} metalness={0.4} />
        </mesh>

        {/* Animated sectional roller GATE ("BRAMA") */}
        <group ref={gateLeafRef} position={[-prop.length / 2 + wallT / 2, gateHeight / 2, 0]}>
          <mesh castShadow>
            <boxGeometry args={[0.09, gateHeight, gateWidth]} />
            <meshStandardMaterial color="#475569" roughness={0.55} metalness={0.45} />
          </mesh>
          {/* Horizontal sectional ribs on the gate */}
          {[-0.35, -0.12, 0.12, 0.35].map((frac) => (
            <mesh key={frac} position={[-0.055, frac * gateHeight, 0]}>
              <boxGeometry args={[0.02, 0.05, gateWidth - 0.1]} />
              <meshStandardMaterial color="#1e293b" roughness={0.7} />
            </mesh>
          ))}
        </group>

        {/* Workshop strip windows on front facade (for halls with wide front pillars) */}
        {isHall && sidePillarW > 2.2 && (
          <>
            <mesh position={[-prop.length / 2 - 0.02, prop.height * 0.62, -gateWidth / 2 - sidePillarW / 2]}>
              <boxGeometry args={[0.06, 0.9, Math.min(2.6, sidePillarW - 0.9)]} />
              <meshStandardMaterial color="#bae6fd" roughness={0.15} metalness={0.6} />
            </mesh>
            <mesh position={[-prop.length / 2 - 0.02, prop.height * 0.62, gateWidth / 2 + sidePillarW / 2]}>
              <boxGeometry args={[0.06, 0.9, Math.min(2.6, sidePillarW - 0.9)]} />
              <meshStandardMaterial color="#bae6fd" roughness={0.15} metalness={0.6} />
            </mesh>
          </>
        )}

        {/* One-sided interior ceiling plane (matches main Hall & Halina: visible from inside, transparent from above in 3D/2D!) */}
        <mesh position={[0, prop.height, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <planeGeometry args={[prop.length, prop.width]} />
          <meshStandardMaterial color="#e2e8f0" roughness={0.88} metalness={0.06} side={THREE.FrontSide} />
        </mesh>

        {/* Interior fluorescent ceiling LED tubes (visible in Walkthrough & Plan 3D, hidden in 2D like main Hall) */}
        {showCeilingLights &&
          [-prop.length * 0.24, prop.length * 0.2].map((lx) => (
            <mesh key={lx} position={[lx, prop.height - 0.06, 0]}>
              <boxGeometry args={[Math.min(4.2, prop.length * 0.3), 0.07, 0.22]} />
              <meshStandardMaterial color="#ffffff" emissive="#f8fafc" emissiveIntensity={2.2} toneMapped={false} />
            </mesh>
          ))}

        {/* Solid exterior roof (visible ONLY in Walkthrough / Gra; hidden in Plan 3D & Plan z góry so you can furnish inside!) */}
        {!hideRoof && (
          <mesh position={[0, prop.height + 0.16, 0]} castShadow>
            <boxGeometry args={[prop.length + 0.5, 0.24, prop.width + 0.5]} />
            <meshStandardMaterial color={roofColor} roughness={0.78} metalness={0.35} />
          </mesh>
        )}

        {/* Default chill zone inside every hall (sofa + coffee table + rug) */}
        {isHall && (
          <group position={[prop.length * 0.28, 0.02, prop.width * 0.28]}>
            <mesh position={[0, 0.02, -0.5]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[2.8, 2.4]} />
              <meshStandardMaterial color="#334155" roughness={0.95} />
            </mesh>
            <mesh position={[0, 0.36, 0.2]} castShadow>
              <boxGeometry args={[2.2, 0.72, 0.92]} />
              <meshStandardMaterial color="#475569" roughness={0.85} />
            </mesh>
            <mesh position={[0, 0.22, -1.05]} castShadow>
              <boxGeometry args={[1.15, 0.42, 0.65]} />
              <meshStandardMaterial color="#8b5a2b" roughness={0.72} />
            </mesh>
            <SpriteLabel position={[0, 1.5, 0]} text="Strefa Chill" subtext="W cenie hali" height={0.3} />
          </group>
        )}

        {/* Garage wall flag: custom garage banner when created, or real motorsport JDM banner (stealable!) */}
        {customFlagTex ? (
          <group position={[prop.length / 2 - wallT - 0.06, Math.min(2.1, prop.height * 0.56), 0]} rotation={[0, -Math.PI / 2, 0]}>
            <mesh position={[0, 0.82, 0]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.02, 0.02, 1.0, 8]} />
              <meshStandardMaterial color="#cbd5e1" metalness={0.7} roughness={0.3} />
            </mesh>
            <mesh position={[0, 0, 0]}>
              <planeGeometry args={[0.92, 1.62]} />
              <meshStandardMaterial map={customFlagTex} roughness={0.86} side={THREE.DoubleSide} />
            </mesh>
          </group>
        ) : defaultBannerTex ? (
          <mesh
            position={[prop.length / 2 - wallT - 0.04, Math.min(2.6, prop.height - 0.65), 0]}
            rotation={[0, -Math.PI / 2, 0]}
          >
            <planeGeometry args={[Math.min(2.8, prop.width - 0.8), 0.88]} />
            <meshStandardMaterial map={defaultBannerTex} roughness={0.9} metalness={0.04} side={THREE.DoubleSide} />
          </mesh>
        ) : null}

        {/* Signboard above entrance gate */}
        <SpriteLabel
          position={[-prop.length / 2 - 0.35, prop.height + 1.1, 0]}
          text={isHome ? `${displayName} (Twoja)` : displayName}
          subtext={`${prop.areaM2} m² · ${zl(prop.weeklyRent)}/tydz.`}
          height={0.58}
        />
      </group>

      {/* Working Paint Shop shipping container ("Lakiernia") on every large hall site, aligned with extraPaintBayOf() */}
      {paintBay && (
        <group
          ref={paintBayGroupRef}
          position={[(paintBay.backX + paintBay.mouthX) / 2, initialY, paintBay.centerZ]}
        >
          <mesh position={[0, 0.03, 0]} receiveShadow>
            <boxGeometry args={[paintBay.length, 0.06, paintBay.innerWidth + 0.5]} />
            <meshStandardMaterial color="#272c36" roughness={0.85} />
          </mesh>
          <mesh position={[-paintBay.length / 2, paintBay.height / 2, 0]} castShadow>
            <boxGeometry args={[BAY_WALL_T, paintBay.height, paintBay.innerWidth + 2 * BAY_WALL_T]} />
            <meshStandardMaterial color="#1d3557" map={wallTex.map} roughness={0.75} metalness={0.35} />
          </mesh>
          <mesh position={[0, paintBay.height / 2, -paintBay.innerWidth / 2 - BAY_WALL_T / 2]} castShadow>
            <boxGeometry args={[paintBay.length, paintBay.height, BAY_WALL_T]} />
            <meshStandardMaterial color="#1d3557" map={wallTex.map} roughness={0.75} metalness={0.35} />
          </mesh>
          <mesh position={[0, paintBay.height / 2, paintBay.innerWidth / 2 + BAY_WALL_T / 2]} castShadow>
            <boxGeometry args={[paintBay.length, paintBay.height, BAY_WALL_T]} />
            <meshStandardMaterial color="#1d3557" map={wallTex.map} roughness={0.75} metalness={0.35} />
          </mesh>
          {!hideRoof && (
            <>
              <mesh position={[0, paintBay.height + 0.08, 0]} castShadow>
                <boxGeometry args={[paintBay.length + 0.2, 0.18, paintBay.innerWidth + 0.55]} />
                <meshStandardMaterial color="#0f172a" roughness={0.8} metalness={0.3} />
              </mesh>
              <mesh position={[0, paintBay.height - 0.05, 0]}>
                <boxGeometry args={[paintBay.length - 1.2, 0.06, 0.45]} />
                <meshStandardMaterial color="#ffffff" emissive="#e0f2fe" emissiveIntensity={2.0} toneMapped={false} />
              </mesh>
            </>
          )}
          <SpriteLabel
            position={[paintBay.length / 2, paintBay.height + 0.9, 0]}
            text="LAKIERNIA"
            subtext="Wjedź autem, żeby polakierować"
            height={0.44}
          />
        </group>
      )}
    </>
  );
});
