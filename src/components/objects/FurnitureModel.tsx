import React, { useMemo } from 'react';
import * as THREE from 'three';
import { CATALOG, ObjectKind } from '../../types';
import {
  getBrushedMetalTextures,
  getFabricTextures,
  getPegboardTextures,
  getSharedOsbTextures,
  getSharedRubberMatTextures,
  getTvScreenTexture,
  getWoodGrainTextures,
} from '../../utils/textures';

interface FurnitureModelProps {
  kind: ObjectKind;
  selected: boolean;
}

export const FurnitureModel: React.FC<FurnitureModelProps> = React.memo(({ kind, selected }) => {
  const spec = CATALOG[kind];
  const selEmissive = selected ? '#1d4ed8' : '#000000';
  const selIntensity = selected ? 0.2 : 0;

  const rubberTex = useMemo(
    () => (kind === 'rubber_mat' ? getSharedRubberMatTextures() : null),
    [kind]
  );
  const osbTex = useMemo(
    () => (kind === 'milling_machine' ? getSharedOsbTextures() : null),
    [kind]
  );
  const woodTex = useMemo(
    () =>
      kind === 'workbench' || kind === 'office_desk' || kind === 'sofa' || kind === 'tire_rack_tv'
        ? getWoodGrainTextures(2, 1)
        : null,
    [kind]
  );
  const fabricTex = useMemo(
    () => (kind === 'sofa' ? getFabricTextures(5, 5) : null),
    [kind]
  );
  const pegboardTex = useMemo(
    () => (kind === 'workbench' ? getPegboardTextures(4, 2) : null),
    [kind]
  );
  const metalTex = useMemo(
    () =>
      kind === 'bhp_lockers' ||
      kind === 'tool_cabinet' ||
      kind === 'workbench' ||
      kind === 'compressor'
        ? getBrushedMetalTextures(2, 2)
        : null,
    [kind]
  );
  const tvTex = useMemo(
    () => (kind === 'tire_rack_tv' ? getTvScreenTexture() : null),
    [kind]
  );

  const normalScales = useMemo(
    () => ({
      rubber: new THREE.Vector2(1.25, 1.25),
      osb: new THREE.Vector2(1.15, 1.15),
      wood: new THREE.Vector2(0.75, 0.75),
      fabric: new THREE.Vector2(0.95, 0.95),
      pegboard: new THREE.Vector2(1.2, 1.2),
      metal: new THREE.Vector2(0.55, 0.55),
    }),
    []
  );

  if (kind === 'rubber_mat' && rubberTex) {
    const W = spec.width; // 5.34 m
    const D = spec.length; // 5.68 m
    const H = spec.height; // 0.015 m
    return (
      <group>
        {/* Heavy-duty interlocking coin-grip rubber mat */}
        <mesh position={[0, H / 2, 0]} receiveShadow>
          <boxGeometry args={[W, H, D]} />
          <meshStandardMaterial
            map={rubberTex.map}
            normalMap={rubberTex.normalMap}
            normalScale={normalScales.rubber}
            roughnessMap={rubberTex.roughnessMap}
            roughness={0.92}
            metalness={0.06}
            emissive={selEmissive}
            emissiveIntensity={selected ? 0.28 : 0}
          />
        </mesh>
        {/* Subtle beveled dark-grey edge trim */}
        <mesh position={[0, H + 0.001, D / 2 - 0.03]}>
          <boxGeometry args={[W, 0.003, 0.06]} />
          <meshStandardMaterial color={selected ? '#60a5fa' : '#475569'} roughness={0.6} />
        </mesh>
        <mesh position={[0, H + 0.001, -D / 2 + 0.03]}>
          <boxGeometry args={[W, 0.003, 0.06]} />
          <meshStandardMaterial color={selected ? '#60a5fa' : '#475569'} roughness={0.6} />
        </mesh>
      </group>
    );
  }

  if (kind === 'milling_machine') {
    const W = spec.width; // 2.00 m
    const D = spec.length; // 1.00 m
    const standH = 0.88; // steel leg frame height
    const boxH = 0.96; // OSB enclosure height (Y: 0.88..1.84 m)
    const boxBottomY = standH;
    const boxCenterY = boxBottomY + boxH / 2;
    const roofY = boxBottomY + boxH; // 1.84 m (controller box on top brings total to ~2.00 m)
    const steelDark = '#2d333b';
    const frontWinW = (W - 0.56) / 2; // 0.72 m wide window per front door leaf
    const frontWinX = frontWinW / 2 + 0.09; // ±0.45 m

    const osbMat = {
      map: osbTex?.map,
      normalMap: osbTex?.normalMap,
      normalScale: normalScales.osb,
      roughnessMap: osbTex?.roughnessMap,
      color: '#d9b57d',
      roughness: 0.9,
      metalness: 0.04,
      emissive: selEmissive,
      emissiveIntensity: selIntensity * 0.7,
    };

    return (
      <group>
        {/* === LOWER WELDED STEEL STAND (Y: 0..0.88 m) === */}
        {[
          [-W / 2 + 0.03, -D / 2 + 0.03],
          [W / 2 - 0.03, -D / 2 + 0.03],
          [-W / 2 + 0.03, D / 2 - 0.03],
          [W / 2 - 0.03, D / 2 - 0.03],
        ].map(([lx, lz], i) => (
          <mesh key={`leg-${i}`} position={[lx, standH / 2, lz]} castShadow>
            <boxGeometry args={[0.06, standH, 0.06]} />
            <meshStandardMaterial color={steelDark} metalness={0.55} roughness={0.45} />
          </mesh>
        ))}

        {/* Horizontal welded steel perimeter frame supporting enclosure */}
        <mesh position={[0, standH - 0.03, 0]} castShadow receiveShadow>
          <boxGeometry args={[W, 0.06, D]} />
          <meshStandardMaterial color={steelDark} metalness={0.55} roughness={0.45} />
        </mesh>

        {/* Curved dark metal chip/coolant catch trough hanging DOWNWARD under the stand */}
        <mesh position={[0, standH - 0.04, 0]} rotation={[0, 0, -Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.36, 0.36, W - 0.16, 16, 1, false, 0, Math.PI]} />
          <meshStandardMaterial color="#3b2c28" metalness={0.45} roughness={0.62} />
        </mesh>

        {/* === UPPER ENCLOSURE STEEL CORNER POSTS (Y: 0.88..1.84 m) === */}
        {[
          [-W / 2 + 0.03, -D / 2 + 0.03],
          [W / 2 - 0.03, -D / 2 + 0.03],
          [-W / 2 + 0.03, D / 2 - 0.03],
          [W / 2 - 0.03, D / 2 - 0.03],
        ].map(([px, pz], i) => (
          <mesh key={`post-${i}`} position={[px, boxCenterY, pz]} castShadow>
            <boxGeometry args={[0.06, boxH, 0.06]} />
            <meshStandardMaterial color={steelDark} metalness={0.55} roughness={0.42} />
          </mesh>
        ))}

        {/* === OSB ENCLOSURE PANELS === */}
        {/* Top OSB roof */}
        <mesh position={[0, roofY + 0.012, 0]} castShadow receiveShadow>
          <boxGeometry args={[W, 0.024, D]} />
          <meshStandardMaterial {...osbMat} />
        </mesh>
        {/* Solid rear OSB wall (-Z) */}
        <mesh position={[0, boxCenterY, -D / 2 + 0.015]} castShadow receiveShadow>
          <boxGeometry args={[W - 0.04, boxH, 0.024]} />
          <meshStandardMaterial {...osbMat} />
        </mesh>

        {/* Left & Right OSB side walls with large clear plexiglass viewing windows */}
        {([-1, 1] as const).map((side) => (
          <group key={`side-${side}`} position={[side * (W / 2 - 0.015), boxCenterY, 0]}>
            <mesh position={[0, boxH / 2 - 0.085, 0]} castShadow>
              <boxGeometry args={[0.024, 0.17, D - 0.08]} />
              <meshStandardMaterial {...osbMat} />
            </mesh>
            <mesh position={[0, -boxH / 2 + 0.085, 0]} castShadow>
              <boxGeometry args={[0.024, 0.17, D - 0.08]} />
              <meshStandardMaterial {...osbMat} />
            </mesh>
            <mesh position={[0, 0, D / 2 - 0.12]} castShadow>
              <boxGeometry args={[0.024, boxH - 0.34, 0.16]} />
              <meshStandardMaterial {...osbMat} />
            </mesh>
            <mesh position={[0, 0, -D / 2 + 0.12]} castShadow>
              <boxGeometry args={[0.024, boxH - 0.34, 0.16]} />
              <meshStandardMaterial {...osbMat} />
            </mesh>
            <mesh>
              <boxGeometry args={[0.01, boxH - 0.34, D - 0.4]} />
              <meshPhysicalMaterial
                color="#dceeff"
                transparent
                opacity={0.28}
                roughness={0.08}
                metalness={0.05}
              />
            </mesh>
          </group>
        ))}

        {/* Front Double OSB Doors (+Z) with 2 wide plexiglass windows, brass hinges & center latch */}
        <group position={[0, boxCenterY, D / 2 - 0.015]}>
          <mesh position={[0, boxH / 2 - 0.085, 0]} castShadow>
            <boxGeometry args={[W - 0.08, 0.17, 0.024]} />
            <meshStandardMaterial {...osbMat} />
          </mesh>
          <mesh position={[0, -boxH / 2 + 0.085, 0]} castShadow>
            <boxGeometry args={[W - 0.08, 0.17, 0.024]} />
            <meshStandardMaterial {...osbMat} />
          </mesh>
          {[-W / 2 + 0.11, 0, W / 2 - 0.11].map((sx, i) => (
            <mesh key={`stile-${i}`} position={[sx, 0, 0]} castShadow>
              <boxGeometry args={[i === 1 ? 0.16 : 0.12, boxH - 0.34, 0.024]} />
              <meshStandardMaterial {...osbMat} />
            </mesh>
          ))}
          {[-frontWinX, frontWinX].map((wx, i) => (
            <mesh key={`fwin-${i}`} position={[wx, 0, 0]}>
              <boxGeometry args={[frontWinW, boxH - 0.34, 0.01]} />
              <meshPhysicalMaterial
                color="#dceeff"
                transparent
                opacity={0.28}
                roughness={0.08}
                metalness={0.05}
              />
            </mesh>
          ))}
          {/* Center metal door latch */}
          <mesh position={[0, -0.02, 0.02]}>
            <boxGeometry args={[0.11, 0.036, 0.02]} />
            <meshStandardMaterial color="#cbd5e1" metalness={0.8} roughness={0.25} />
          </mesh>
          {/* Brass hinges on outer edges */}
          {[-W / 2 + 0.045, W / 2 - 0.045].map((hx, i) =>
            [-0.36, 0.36].map((hy, j) => (
              <mesh key={`hinge-${i}-${j}`} position={[hx, hy, 0.018]}>
                <boxGeometry args={[0.075, 0.045, 0.01]} />
                <meshStandardMaterial color="#b59449" metalness={0.65} roughness={0.35} />
              </mesh>
            ))
          )}
        </group>

        {/* === INTERNAL CNC MILLING MACHINE (visible through plexiglass windows!) === */}
        <group position={[0, boxBottomY + 0.02, -0.04]}>
          {/* Wide aluminum T-slot CNC bed */}
          <mesh position={[0, 0.06, 0.04]} castShadow>
            <boxGeometry args={[W - 0.38, 0.06, 0.62]} />
            <meshStandardMaterial color="#cbd5e1" metalness={0.75} roughness={0.25} />
          </mesh>
          {/* Gantry bridge & vertical CNC column */}
          <mesh position={[0, 0.42, -0.18]} castShadow>
            <boxGeometry args={[0.32, 0.72, 0.26]} />
            <meshStandardMaterial color="#d8dde4" metalness={0.3} roughness={0.4} />
          </mesh>
          <mesh position={[0, 0.56, 0.02]} castShadow>
            <boxGeometry args={[W - 0.42, 0.14, 0.18]} />
            <meshStandardMaterial color="#c9d0d8" metalness={0.35} roughness={0.38} />
          </mesh>
          <mesh position={[0, 0.52, 0.08]} castShadow>
            <boxGeometry args={[0.24, 0.32, 0.22]} />
            <meshStandardMaterial color="#bfc8d2" metalness={0.35} roughness={0.38} />
          </mesh>
          {/* Vertical CNC spindle */}
          <mesh position={[0, 0.26, 0.1]}>
            <cylinderGeometry args={[0.046, 0.034, 0.26, 14]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.85} roughness={0.2} />
          </mesh>
        </group>

        {/* Blue coiled air hose resting on visible side rail */}
        <mesh position={[W / 2 + 0.03, standH + 0.05, 0.05]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.035, 0.035, 0.42, 12]} />
          <meshStandardMaterial color="#2563eb" roughness={0.4} />
        </mesh>

        {/* Beige CNC controller unit on top of OSB roof (exact top at Y = 2.00 m) */}
        <group position={[0.45, roofY + 0.09, -0.1]}>
          <mesh castShadow>
            <boxGeometry args={[0.48, 0.16, 0.34]} />
            <meshStandardMaterial color="#b7b1a1" roughness={0.5} />
          </mesh>
          <mesh position={[0, 0.01, 0.175]}>
            <boxGeometry args={[0.36, 0.08, 0.01]} />
            <meshStandardMaterial color="#1f2937" roughness={0.35} />
          </mesh>
        </group>
      </group>
    );
  }

  if (kind === 'bhp_lockers') {
    const W = spec.width; // 1.60 m (4 lockers x 0.40 m)
    const D = spec.length; // 0.50 m
    const H = spec.height; // 1.85 m
    const cols = 4;
    const colW = (W - 0.04) / cols;
    return (
      <group>
        {/* Dark steel plinth */}
        <mesh position={[0, 0.05, 0]} receiveShadow>
          <boxGeometry args={[W - 0.02, 0.1, D - 0.04]} />
          <meshStandardMaterial color="#334155" metalness={0.45} roughness={0.5} />
        </mesh>
        {/* Light-grey industrial steel cabinet carcass */}
        <mesh position={[0, 0.1 + (H - 0.1) / 2, -0.01]} castShadow receiveShadow>
          <boxGeometry args={[W, H - 0.1, D - 0.02]} />
          <meshStandardMaterial
            color="#cbd5e1"
            metalness={0.35}
            roughness={0.42}
            emissive={selEmissive}
            emissiveIntensity={selIntensity}
          />
        </mesh>
        {/* 4 blue BHP steel doors on +Z front face */}
        {Array.from({ length: cols }).map((_, idx) => {
          const dx = -W / 2 + 0.02 + colW * (idx + 0.5);
          return (
            <group key={idx} position={[dx, 0.1 + (H - 0.1) / 2, D / 2 - 0.005]}>
              {/* Door panel */}
              <mesh castShadow>
                <boxGeometry args={[colW - 0.022, H - 0.15, 0.022]} />
                <meshStandardMaterial
                  map={metalTex?.map}
                  normalMap={metalTex?.normalMap}
                  normalScale={normalScales.metal}
                  roughnessMap={metalTex?.roughnessMap}
                  color="#2563eb"
                  metalness={0.34}
                  roughness={0.72}
                  emissive={selEmissive}
                  emissiveIntensity={selIntensity * 0.8}
                />
              </mesh>
              {/* Upper ventilation louver slots */}
              {[0.68, 0.63, 0.58].map((vy, vi) => (
                <mesh key={`vu-${vi}`} position={[0, vy, 0.013]}>
                  <boxGeometry args={[colW * 0.52, 0.014, 0.006]} />
                  <meshStandardMaterial color="#1e3a8a" roughness={0.6} />
                </mesh>
              ))}
              {/* Lower ventilation louver slots */}
              {[-0.64, -0.69].map((vy, vi) => (
                <mesh key={`vl-${vi}`} position={[0, vy, 0.013]}>
                  <boxGeometry args={[colW * 0.52, 0.014, 0.006]} />
                  <meshStandardMaterial color="#1e3a8a" roughness={0.6} />
                </mesh>
              ))}
              {/* Name tag card holder */}
              <mesh position={[0, 0.44, 0.013]}>
                <boxGeometry args={[0.1, 0.045, 0.006]} />
                <meshStandardMaterial color="#f8fafc" roughness={0.4} />
              </mesh>
              {/* Recessed lock & chrome handle */}
              <mesh position={[colW * 0.3, 0.06, 0.016]}>
                <boxGeometry args={[0.028, 0.11, 0.018]} />
                <meshStandardMaterial color="#e2e8f0" metalness={0.78} roughness={0.25} />
              </mesh>
            </group>
          );
        })}
      </group>
    );
  }

  if (kind === 'sofa') {
    const W = spec.width; // 2.0 m along X (short side on TOP / -Z)
    const L = spec.length; // 3.0 m along Z (long side along LEFT window wall / -X)
    return (
      <group>
        {/* Long main sofa section along LEFT wall (-X, 3.0 m long, facing +X toward TV) */}
        <mesh position={[-W / 2 + 0.45, 0.22, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.9, 0.44, L]} />
          <meshStandardMaterial
            map={fabricTex?.map}
            normalMap={fabricTex?.normalMap}
            normalScale={normalScales.fabric}
            roughnessMap={fabricTex?.roughnessMap}
            color="#94a3b8"
            roughness={0.96}
            emissive={selEmissive}
            emissiveIntensity={selIntensity}
          />
        </mesh>
        {/* Long backrest along -X (against window wall) */}
        <mesh position={[-W / 2 + 0.12, 0.62, 0]} castShadow>
          <boxGeometry args={[0.24, 0.44, L]} />
          <meshStandardMaterial
            map={fabricTex?.map}
            normalMap={fabricTex?.normalMap}
            normalScale={normalScales.fabric}
            roughnessMap={fabricTex?.roughnessMap}
            color="#73839a"
            roughness={0.98}
          />
        </mesh>
        {/* Short L-return chaise on TOP (-Z, extending +X to total width 2.0 m) */}
        <mesh position={[0.45, 0.22, -L / 2 + 0.45]} castShadow receiveShadow>
          <boxGeometry args={[W - 0.9, 0.44, 0.9]} />
          <meshStandardMaterial
            map={fabricTex?.map}
            normalMap={fabricTex?.normalMap}
            normalScale={normalScales.fabric}
            roughnessMap={fabricTex?.roughnessMap}
            color="#94a3b8"
            roughness={0.96}
            emissive={selEmissive}
            emissiveIntensity={selIntensity}
          />
        </mesh>
        {/* Top backrest along -Z */}
        <mesh position={[0.45, 0.62, -L / 2 + 0.12]} castShadow>
          <boxGeometry args={[W - 0.9, 0.44, 0.24]} />
          <meshStandardMaterial
            map={fabricTex?.map}
            normalMap={fabricTex?.normalMap}
            normalScale={normalScales.fabric}
            roughnessMap={fabricTex?.roughnessMap}
            color="#73839a"
            roughness={0.98}
          />
        </mesh>
        {/* Bottom armrest on +Z end */}
        <mesh position={[-W / 2 + 0.45, 0.48, L / 2 - 0.1]} castShadow>
          <boxGeometry args={[0.88, 0.24, 0.2]} />
          <meshStandardMaterial
            map={fabricTex?.map}
            normalMap={fabricTex?.normalMap}
            normalScale={normalScales.fabric}
            color="#73839a"
            roughness={0.95}
          />
        </mesh>
        {/* Cozy accent throw pillows in the lounge corner */}
        <mesh position={[-W / 2 + 0.34, 0.54, -L / 2 + 0.42]} rotation={[0.12, 0.45, -0.18]} castShadow>
          <boxGeometry args={[0.16, 0.34, 0.36]} />
          <meshStandardMaterial color="#b91c1c" roughness={0.92} />
        </mesh>
        <mesh position={[-W / 2 + 0.34, 0.54, 0.48]} rotation={[0.08, 0.12, -0.22]} castShadow>
          <boxGeometry args={[0.15, 0.32, 0.36]} />
          <meshStandardMaterial color="#d97706" roughness={0.92} />
        </mesh>
        <mesh position={[0.42, 0.54, -L / 2 + 0.34]} rotation={[-0.22, 0.1, 0.08]} castShadow>
          <boxGeometry args={[0.36, 0.32, 0.15]} />
          <meshStandardMaterial color="#1d4ed8" roughness={0.92} />
        </mesh>
        {/* Coffee table neatly tucked inside the L-nook */}
        <mesh position={[0.42, 0.4, 0.42]} castShadow receiveShadow>
          <boxGeometry args={[0.68, 0.05, 1.1]} />
          <meshStandardMaterial
            map={woodTex?.map}
            normalMap={woodTex?.normalMap}
            normalScale={normalScales.wood}
            roughnessMap={woodTex?.roughnessMap}
            color="#d8b48a"
            roughness={0.82}
          />
        </mesh>
        {[
          [0.13, -0.06],
          [0.71, -0.06],
          [0.13, 0.9],
          [0.71, 0.9],
        ].map(([lx, lz], i) => (
          <mesh key={i} position={[lx, 0.2, lz]}>
            <boxGeometry args={[0.04, 0.38, 0.04]} />
            <meshStandardMaterial color="#1e293b" roughness={0.5} />
          </mesh>
        ))}
      </group>
    );
  }

  if (kind === 'office_desk') {
    const W = spec.width; // 1.40 m
    const D = spec.length; // 0.70 m
    const H = spec.height; // 0.75 m
    return (
      <group>
        {/* Oak tabletop */}
        <mesh position={[0, H - 0.02, 0]} castShadow receiveShadow>
          <boxGeometry args={[W, 0.04, D]} />
          <meshStandardMaterial
            map={woodTex?.map}
            normalMap={woodTex?.normalMap}
            normalScale={normalScales.wood}
            roughnessMap={woodTex?.roughnessMap}
            color="#e2be94"
            roughness={0.78}
            emissive={selEmissive}
            emissiveIntensity={selIntensity}
          />
        </mesh>
        {/* Metal side frame legs */}
        {[-W / 2 + 0.05, W / 2 - 0.05].map((lx, i) => (
          <mesh key={i} position={[lx, (H - 0.04) / 2, 0]} castShadow>
            <boxGeometry args={[0.045, H - 0.04, D - 0.08]} />
            <meshStandardMaterial color="#374151" metalness={0.45} roughness={0.45} />
          </mesh>
        ))}
        {/* Modesty back panel */}
        <mesh position={[0, H * 0.56, -D / 2 + 0.05]}>
          <boxGeometry args={[W - 0.14, 0.34, 0.025]} />
          <meshStandardMaterial color="#b48a5b" roughness={0.55} />
        </mesh>
        {/* Under-desk drawer unit */}
        <mesh position={[W / 2 - 0.26, 0.3, 0.02]} castShadow>
          <boxGeometry args={[0.38, 0.56, D - 0.14]} />
          <meshStandardMaterial color="#475569" roughness={0.45} />
        </mesh>
        {/* Widescreen monitor + stand + keyboard */}
        <mesh position={[-0.08, H + 0.01, -0.14]}>
          <boxGeometry args={[0.18, 0.02, 0.14]} />
          <meshStandardMaterial color="#1f2937" roughness={0.4} />
        </mesh>
        <mesh position={[-0.08, H + 0.1, -0.17]}>
          <boxGeometry args={[0.04, 0.16, 0.03]} />
          <meshStandardMaterial color="#1f2937" roughness={0.4} />
        </mesh>
        <mesh position={[-0.08, H + 0.25, -0.16]} castShadow>
          <boxGeometry args={[0.58, 0.34, 0.028]} />
          <meshStandardMaterial color="#111827" roughness={0.25} />
        </mesh>
        <mesh position={[-0.08, H + 0.01, 0.08]}>
          <boxGeometry args={[0.38, 0.016, 0.13]} />
          <meshStandardMaterial color="#334155" roughness={0.5} />
        </mesh>
        {/* Office swivel chair tucked on +Z side */}
        <group position={[-0.08, 0, D / 2 + 0.24]}>
          {/* Base star & stem */}
          <mesh position={[0, 0.05, 0]}>
            <cylinderGeometry args={[0.26, 0.26, 0.04, 5]} />
            <meshStandardMaterial color="#1f2937" roughness={0.5} />
          </mesh>
          <mesh position={[0, 0.24, 0]}>
            <cylinderGeometry args={[0.03, 0.03, 0.38, 10]} />
            <meshStandardMaterial color="#475569" metalness={0.6} roughness={0.35} />
          </mesh>
          {/* Seat cushion */}
          <mesh position={[0, 0.46, 0]} castShadow>
            <boxGeometry args={[0.46, 0.07, 0.44]} />
            <meshStandardMaterial color="#1e293b" roughness={0.75} />
          </mesh>
          {/* Backrest */}
          <mesh position={[0, 0.74, 0.2]} castShadow>
            <boxGeometry args={[0.44, 0.5, 0.06]} />
            <meshStandardMaterial color="#1e293b" roughness={0.75} />
          </mesh>
        </group>
      </group>
    );
  }

  if (kind === 'workbench') {
    const W = spec.width; // 2.0
    const D = spec.length; // 0.8
    const tableH = 0.9; // tabletop height (total height with pegboard = 1.95 m)
    const pegZ = -D / 2 + 0.035;
    return (
      <group>
        {/* Solid butcher-block wooden tabletop */}
        <mesh position={[0, tableH - 0.03, 0]} castShadow receiveShadow>
          <boxGeometry args={[W, 0.06, D]} />
          <meshStandardMaterial
            map={woodTex?.map}
            normalMap={woodTex?.normalMap}
            normalScale={normalScales.wood}
            roughnessMap={woodTex?.roughnessMap}
            color="#e4ba88"
            roughness={0.8}
            emissive={selEmissive}
            emissiveIntensity={selIntensity}
          />
        </mesh>
        {/* Steel legs */}
        {[
          [-W / 2 + 0.05, -D / 2 + 0.05],
          [W / 2 - 0.05, -D / 2 + 0.05],
          [-W / 2 + 0.05, D / 2 - 0.05],
          [W / 2 - 0.05, D / 2 - 0.05],
        ].map(([lx, lz], i) => (
          <mesh key={i} position={[lx, (tableH - 0.06) / 2, lz]} castShadow>
            <boxGeometry args={[0.06, tableH - 0.06, 0.06]} />
            <meshStandardMaterial color="#374151" metalness={0.5} roughness={0.45} />
          </mesh>
        ))}
        {/* Lower steel shelf */}
        <mesh position={[-W * 0.16, 0.22, 0]} receiveShadow>
          <boxGeometry args={[W * 0.64, 0.03, D - 0.12]} />
          <meshStandardMaterial color="#4b5563" metalness={0.4} roughness={0.5} />
        </mesh>
        {/* Right-side red drawer pedestal */}
        <mesh position={[W * 0.31, 0.46, 0]} castShadow>
          <boxGeometry args={[W * 0.34, 0.72, D - 0.1]} />
          <meshStandardMaterial
            map={metalTex?.map}
            normalMap={metalTex?.normalMap}
            normalScale={normalScales.metal}
            roughnessMap={metalTex?.roughnessMap}
            color="#b91c1c"
            metalness={0.32}
            roughness={0.74}
          />
        </mesh>
        {/* Drawer handles */}
        {[0.25, 0.46, 0.67].map((dy, i) => (
          <mesh key={i} position={[W * 0.31, dy, D / 2 - 0.04]}>
            <boxGeometry args={[0.42, 0.025, 0.03]} />
            <meshStandardMaterial color="#e2e8f0" metalness={0.8} roughness={0.25} />
          </mesh>
        ))}
        {/* Bench vise */}
        <mesh position={[-W / 2 + 0.22, tableH + 0.07, D / 2 - 0.12]} castShadow>
          <boxGeometry args={[0.18, 0.14, 0.22]} />
          <meshStandardMaterial color="#1d4ed8" metalness={0.5} roughness={0.4} />
        </mesh>

        {/* === ŚCIANKA NARZĘDZIOWA (perforated tool pegboard wall above rear edge of workbench) === */}
        {/* Vertical support posts */}
        {[-W / 2 + 0.04, W / 2 - 0.04].map((px, i) => (
          <mesh key={`post-${i}`} position={[px, 1.42, pegZ]} castShadow>
            <boxGeometry args={[0.045, 1.06, 0.045]} />
            <meshStandardMaterial color="#334155" metalness={0.55} roughness={0.4} />
          </mesh>
        ))}
        {/* Perforated anthracite-blue pegboard panel */}
        <mesh position={[0, 1.46, pegZ]} castShadow receiveShadow>
          <boxGeometry args={[W - 0.06, 0.88, 0.028]} />
          <meshStandardMaterial
            map={pegboardTex?.map}
            normalMap={pegboardTex?.normalMap}
            normalScale={normalScales.pegboard}
            roughnessMap={pegboardTex?.roughnessMap}
            color="#cfd8e3"
            metalness={0.48}
            roughness={0.76}
            emissive={selEmissive}
            emissiveIntensity={selIntensity * 0.6}
          />
        </mesh>
        {/* Top metal shelf strip with parts bins (kuwety) */}
        <mesh position={[0, 1.88, pegZ + 0.08]}>
          <boxGeometry args={[W - 0.08, 0.025, 0.16]} />
          <meshStandardMaterial color="#475569" metalness={0.5} roughness={0.4} />
        </mesh>
        {[-0.72, -0.44, -0.16, 0.16, 0.44, 0.72].map((bx, i) => (
          <mesh key={`kuweta-${i}`} position={[bx, 1.78, pegZ + 0.08]}>
            <boxGeometry args={[0.2, 0.13, 0.14]} />
            <meshStandardMaterial color={i % 2 === 0 ? '#dc2626' : '#2563eb'} roughness={0.45} />
          </mesh>
        ))}
        {/* Chrome wrench rack on left side of pegboard */}
        {[0, 1, 2, 3, 4, 5].map((wi) => (
          <mesh
            key={`wrench-${wi}`}
            position={[-0.78 + wi * 0.075, 1.32 + wi * 0.014, pegZ + 0.024]}
          >
            <boxGeometry args={[0.022, 0.28 - wi * 0.026, 0.012]} />
            <meshStandardMaterial color="#cbd5e1" metalness={0.85} roughness={0.22} />
          </mesh>
        ))}
        {/* Screwdrivers in middle */}
        {[0, 1, 2, 3].map((si) => (
          <group key={`sd-${si}`} position={[-0.12 + si * 0.08, 1.32, pegZ + 0.024]}>
            <mesh position={[0, 0.08, 0]}>
              <cylinderGeometry args={[0.016, 0.016, 0.09, 8]} />
              <meshStandardMaterial color={si % 2 === 0 ? '#ef4444' : '#eab308'} roughness={0.4} />
            </mesh>
            <mesh position={[0, -0.05, 0]}>
              <cylinderGeometry args={[0.005, 0.005, 0.16, 8]} />
              <meshStandardMaterial color="#cbd5e1" metalness={0.85} roughness={0.2} />
            </mesh>
          </group>
        ))}
        {/* Hammer & pliers on right side */}
        <group position={[0.48, 1.32, pegZ + 0.024]}>
          <mesh position={[0, -0.02, 0]}>
            <boxGeometry args={[0.024, 0.28, 0.018]} />
            <meshStandardMaterial color="#b07d4f" roughness={0.6} />
          </mesh>
          <mesh position={[0, 0.12, 0]}>
            <boxGeometry args={[0.11, 0.04, 0.032]} />
            <meshStandardMaterial color="#334155" metalness={0.7} roughness={0.3} />
          </mesh>
        </group>
        <mesh position={[0.72, 1.32, pegZ + 0.024]}>
          <boxGeometry args={[0.045, 0.2, 0.016]} />
          <meshStandardMaterial color="#f97316" roughness={0.45} />
        </mesh>
      </group>
    );
  }

  if (kind === 'tool_cabinet') {
    const W = spec.width; // 0.78
    const D = spec.length; // 0.50
    const H = spec.height; // 0.95
    return (
      <group>
        {/* Main red cabinet body */}
        <mesh position={[0, 0.09 + (H - 0.09) / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[W, H - 0.09, D]} />
          <meshStandardMaterial
            map={metalTex?.map}
            normalMap={metalTex?.normalMap}
            normalScale={normalScales.metal}
            roughnessMap={metalTex?.roughnessMap}
            color="#c92a2a"
            metalness={0.36}
            roughness={0.68}
            emissive={selEmissive}
            emissiveIntensity={selIntensity}
          />
        </mesh>
        {/* Black rubber top mat */}
        <mesh position={[0, H + 0.008, 0]}>
          <boxGeometry args={[W - 0.02, 0.016, D - 0.02]} />
          <meshStandardMaterial color="#1f2937" roughness={0.88} />
        </mesh>
        {/* Silver drawer pulls */}
        {[0.22, 0.36, 0.5, 0.64, 0.78, 0.87].map((y, i) => (
          <mesh key={i} position={[0, y, D / 2 + 0.01]}>
            <boxGeometry args={[W * 0.82, 0.024, 0.025]} />
            <meshStandardMaterial color="#e2e8f0" metalness={0.8} roughness={0.25} />
          </mesh>
        ))}
        {/* 4 Caster wheels */}
        {[
          [-W / 2 + 0.08, -D / 2 + 0.08],
          [W / 2 - 0.08, -D / 2 + 0.08],
          [-W / 2 + 0.08, D / 2 - 0.08],
          [W / 2 - 0.08, D / 2 - 0.08],
        ].map(([wx, wz], i) => (
          <mesh key={i} position={[wx, 0.045, wz]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.045, 0.045, 0.035, 12]} />
            <meshStandardMaterial color="#111827" roughness={0.85} />
          </mesh>
        ))}
      </group>
    );
  }

  if (kind === 'tire_rack' || kind === 'tire_rack_tv' || kind === 'parts_rack_bay') {
    const W = spec.width; // 2.0 or 1.6
    const D = spec.length; // 0.6
    const H = spec.height; // 2.2
    const isPartsBay = kind === 'parts_rack_bay';
    const hasTvWall = kind === 'tire_rack_tv';
    const shelfYs = [0.16, 0.78, 1.42, 2.04];
    const tireOffsets = isPartsBay
      ? [-0.52, -0.26, 0, 0.26, 0.52]
      : [-0.72, -0.44, -0.16, 0.16, 0.44, 0.72];
    const binOffsets = isPartsBay ? [-0.46, 0, 0.46] : [-0.62, 0, 0.62];
    const binW = isPartsBay ? 0.38 : 0.5;

    return (
      <group>
        {/* 4 steel uprights */}
        {[
          [-W / 2 + 0.03, -D / 2 + 0.03],
          [W / 2 - 0.03, -D / 2 + 0.03],
          [-W / 2 + 0.03, D / 2 - 0.03],
          [W / 2 - 0.03, D / 2 - 0.03],
        ].map(([ux, uz], i) => (
          <mesh key={i} position={[ux, H / 2, uz]} castShadow>
            <boxGeometry args={[0.055, H, 0.055]} />
            <meshStandardMaterial
              color="#2b4c7e"
              metalness={0.45}
              roughness={0.42}
              emissive={selEmissive}
              emissiveIntensity={selIntensity}
            />
          </mesh>
        ))}
        {/* 4 shelf beams */}
        {shelfYs.map((sy, idx) => (
          <mesh key={idx} position={[0, sy, 0]} castShadow receiveShadow>
            <boxGeometry args={[W - 0.02, 0.045, D - 0.02]} />
            <meshStandardMaterial color={idx === 1 || idx === 2 ? '#ea580c' : '#64748b'} roughness={0.45} />
          </mesh>
        ))}
        {/* Stored tires on level 2 (and level 1 for full tire rack) */}
        {(isPartsBay ? [1.42] : [0.78, 1.42]).map((sy, lvl) =>
          tireOffsets.map((tx, ti) => (
            <mesh
              key={`tire-${lvl}-${ti}`}
              position={[tx, sy + 0.28, 0]}
              rotation={[0, 0, Math.PI / 2]}
            >
              <cylinderGeometry args={[0.26, 0.26, 0.2, 12]} />
              <meshStandardMaterial color="#181a1f" roughness={0.88} />
            </mesh>
          ))
        )}
        {/* Parts storage bins on level 1 (for bay parts rack) */}
        {isPartsBay &&
          binOffsets.map((bx, i) => (
            <mesh key={`midbin-${i}`} position={[bx, 0.99, 0]}>
              <boxGeometry args={[binW, 0.34, 0.46]} />
              <meshStandardMaterial color={i === 1 ? '#1d4ed8' : '#334155'} roughness={0.5} />
            </mesh>
          ))}
        {/* Grey parts storage bins on bottom shelf */}
        {binOffsets.map((bx, i) => (
          <mesh key={`bin-${i}`} position={[bx, 0.37, 0]}>
            <boxGeometry args={[binW, 0.34, 0.46]} />
            <meshStandardMaterial color="#475569" roughness={0.55} />
          </mesh>
        ))}

        {/* === ZABUDOWANA ŚCIANKA Z TELEWIZOREM 65" (on sofa-facing +Z side) === */}
        {hasTvWall && (
          <group position={[0, 0, D / 2 + 0.02]}>
            {/* Full-height anthracite backing board enclosing the rack side */}
            <mesh position={[0, H / 2, 0]} castShadow receiveShadow>
              <boxGeometry args={[W + 0.02, H, 0.036]} />
              <meshStandardMaterial
                color="#1f2937"
                roughness={0.72}
                emissive={selEmissive}
                emissiveIntensity={selIntensity * 0.5}
              />
            </mesh>
            {/* Decorative warm oak vertical acoustic slats */}
            {[-0.86, -0.74, -0.62, -0.5, -0.38, -0.26, -0.14, -0.02, 0.1, 0.22, 0.34, 0.46, 0.58, 0.7, 0.82].map(
              (sx, i) => (
                <mesh key={`slat-${i}`} position={[sx, H / 2, 0.024]}>
                  <boxGeometry args={[0.045, H - 0.04, 0.018]} />
                  <meshStandardMaterial
                    map={woodTex?.map}
                    normalMap={woodTex?.normalMap}
                    normalScale={normalScales.wood}
                    roughnessMap={woodTex?.roughnessMap}
                    color="#b68a62"
                    roughness={0.82}
                  />
                </mesh>
              )
            )}
            {/* Wall-mount bracket */}
            <mesh position={[0, 1.32, 0.045]}>
              <boxGeometry args={[0.6, 0.3, 0.04]} />
              <meshStandardMaterial color="#111827" metalness={0.6} roughness={0.4} />
            </mesh>
            {/* 65-inch Flatscreen TV housing */}
            <mesh position={[0, 1.32, 0.085]} castShadow>
              <boxGeometry args={[1.46, 0.84, 0.042]} />
              <meshStandardMaterial color="#0f172a" roughness={0.28} metalness={0.4} />
            </mesh>
            {/* Glossy active 65" TV screen playing Ebisu Drift Live */}
            <mesh position={[0, 1.32, 0.109]}>
              <planeGeometry args={[1.4, 0.78]} />
              <meshStandardMaterial
                map={tvTex ?? undefined}
                emissiveMap={tvTex ?? undefined}
                emissive="#ffffff"
                emissiveIntensity={0.68}
                roughness={0.14}
                metalness={0.15}
              />
            </mesh>
            {/* Subtle power LED dot */}
            <mesh position={[0.66, 0.915, 0.108]}>
              <sphereGeometry args={[0.009, 8, 8]} />
              <meshBasicMaterial color="#22c55e" />
            </mesh>
            {/* Compact media / soundbar shelf beneath TV */}
            <mesh position={[0, 0.76, 0.14]}>
              <boxGeometry args={[1.2, 0.035, 0.22]} />
              <meshStandardMaterial color="#334155" roughness={0.5} />
            </mesh>
            {/* Soundbar */}
            <mesh position={[0, 0.81, 0.12]}>
              <boxGeometry args={[0.88, 0.06, 0.09]} />
              <meshStandardMaterial color="#111827" roughness={0.45} />
            </mesh>
          </group>
        )}
      </group>
    );
  }

  // Compressor (1.1 x 0.5 x 0.95 m)
  return (
    <group>
      {/* Horizontal blue air tank */}
      <mesh position={[0, 0.36, 0]} rotation={[0, 0, Math.PI / 2]} castShadow receiveShadow>
        <cylinderGeometry args={[0.21, 0.21, 0.94, 20]} />
        <meshStandardMaterial
          map={metalTex?.map}
          normalMap={metalTex?.normalMap}
          normalScale={normalScales.metal}
          roughnessMap={metalTex?.roughnessMap}
          color="#1d5fa7"
          metalness={0.44}
          roughness={0.62}
          emissive={selEmissive}
          emissiveIntensity={selIntensity}
        />
      </mesh>
      {/* Tank end domes */}
      {[-0.47, 0.47].map((ex, i) => (
        <mesh key={i} position={[ex, 0.36, 0]}>
          <sphereGeometry args={[0.21, 16, 12]} />
          <meshStandardMaterial color="#1d5fa7" metalness={0.38} roughness={0.34} />
        </mesh>
      ))}
      {/* Electric motor + V-twin pump on top */}
      <mesh position={[-0.18, 0.7, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.13, 0.13, 0.32, 16]} />
        <meshStandardMaterial color="#1e293b" metalness={0.5} roughness={0.4} />
      </mesh>
      <mesh position={[0.2, 0.74, 0]} castShadow>
        <boxGeometry args={[0.24, 0.32, 0.24]} />
        <meshStandardMaterial color="#475569" metalness={0.6} roughness={0.35} />
      </mesh>
      {/* Belt guard */}
      <mesh position={[0.02, 0.72, 0.15]}>
        <boxGeometry args={[0.52, 0.26, 0.05]} />
        <meshStandardMaterial color="#eab308" roughness={0.45} />
      </mesh>
      {/* Wheels */}
      {[-0.36, 0.36].map((wx, i) =>
        [-0.22, 0.22].map((wz, j) => (
          <mesh key={`${i}-${j}`} position={[wx, 0.11, wz]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.11, 0.11, 0.05, 14]} />
            <meshStandardMaterial color="#181a1f" roughness={0.85} />
          </mesh>
        ))
      )}
    </group>
  );
});
