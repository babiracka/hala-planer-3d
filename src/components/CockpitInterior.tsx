import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';

export interface CockpitRefs {
  group: React.RefObject<THREE.Group>;
  wheelRim: React.RefObject<THREE.Group>;
  speedNeedle: React.RefObject<THREE.Group>;
  rpmNeedle: React.RefObject<THREE.Group>;
}

export interface MirrorRenderRig {
  centerRT: THREE.WebGLRenderTarget;
  leftRT: THREE.WebGLRenderTarget;
  rightRT: THREE.WebGLRenderTarget;
  centerCam: THREE.PerspectiveCamera;
  leftCam: THREE.PerspectiveCamera;
  rightCam: THREE.PerspectiveCamera;
  frameCounter: number;
  dispose: () => void;
}

/** Driver seat horizontal offset in cockpit-local space (+X = left/LHD) */
export const COCKPIT_DRIVER_X = 0.34;

/** Creates lightweight offscreen render targets & cameras for the 3 live mirrors */
export function createMirrorRenderRig(): MirrorRenderRig {
  const makeRT = (w: number, h: number) =>
    new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: true,
      stencilBuffer: false,
    });

  const centerRT = makeRT(256, 84);
  const leftRT = makeRT(192, 120);
  const rightRT = makeRT(192, 120);

  const centerCam = new THREE.PerspectiveCamera(48, 256 / 84, 0.15, 110);
  const leftCam = new THREE.PerspectiveCamera(56, 192 / 120, 0.15, 110);
  const rightCam = new THREE.PerspectiveCamera(60, 192 / 120, 0.15, 110);

  return {
    centerRT,
    leftRT,
    rightRT,
    centerCam,
    leftCam,
    rightCam,
    frameCounter: 0,
    dispose: () => {
      centerRT.dispose();
      leftRT.dispose();
      rightRT.dispose();
    },
  };
}

/**
 * Updates 1 mirror per frame (round-robin 20 Hz per mirror at 60 FPS) so all 3 mirrors
 * show live traffic, friends drifting, and walls behind/beside the car at minimal GPU cost.
 */
export function updateCockpitMirrors(
  rig: MirrorRenderRig,
  gl: THREE.WebGLRenderer,
  scene: THREE.Scene,
  carX: number,
  carGroundY: number,
  carZ: number,
  rotY: number,
  carWidth: number,
  carLength: number,
  carHeight: number,
  cockpitGroup: THREE.Group | null,
  carGroup: THREE.Group | null
): void {
  const slot = rig.frameCounter % 3;
  rig.frameCounter += 1;

  const sinR = Math.sin(rotY);
  const cosR = Math.cos(rotY);
  // Car forward = (+sinR, 0, +cosR), left = (+cosR, 0, -sinR), back = (-sinR, 0, -cosR)
  const backX = -sinR;
  const backZ = -cosR;
  const leftX = cosR;
  const leftZ = -sinR;

  let cam: THREE.PerspectiveCamera;
  let rt: THREE.WebGLRenderTarget;

  if (slot === 0) {
    // Interior rearview mirror: straight behind the car
    cam = rig.centerCam;
    rt = rig.centerRT;
    const ox = carX + backX * (carLength * 0.36);
    const oy = carGroundY + Math.max(1.02, carHeight * 0.84);
    const oz = carZ + backZ * (carLength * 0.36);
    cam.position.set(ox, oy, oz);
    cam.lookAt(ox + backX * 14, oy - 0.35, oz + backZ * 14);
  } else if (slot === 1) {
    // Left (driver-side) wing mirror: backward + ~12 deg outward left
    cam = rig.leftCam;
    rt = rig.leftRT;
    const side = carWidth * 0.56;
    const fwdOff = carLength * 0.14;
    const ox = carX + leftX * side + sinR * fwdOff;
    const oy = carGroundY + Math.max(0.86, carHeight * 0.7);
    const oz = carZ + leftZ * side + cosR * fwdOff;
    cam.position.set(ox, oy, oz);
    cam.lookAt(ox + backX * 12 + leftX * 2.5, oy - 0.35, oz + backZ * 12 + leftZ * 2.5);
  } else {
    // Right (passenger-side) wing mirror: backward + ~14 deg outward right
    cam = rig.rightCam;
    rt = rig.rightRT;
    const side = carWidth * 0.56;
    const fwdOff = carLength * 0.14;
    const ox = carX - leftX * side + sinR * fwdOff;
    const oy = carGroundY + Math.max(0.86, carHeight * 0.7);
    const oz = carZ - leftZ * side + cosR * fwdOff;
    cam.position.set(ox, oy, oz);
    cam.lookAt(ox + backX * 12 - leftX * 2.8, oy - 0.35, oz + backZ * 12 - leftZ * 2.8);
  }

  const prevTarget = gl.getRenderTarget();
  const prevCockpitVis = cockpitGroup ? cockpitGroup.visible : false;
  const prevCarVis = carGroup ? carGroup.visible : false;

  if (cockpitGroup) cockpitGroup.visible = false;
  if (carGroup) carGroup.visible = false;

  gl.setRenderTarget(rt);
  gl.clear();
  // The driven car (and its shadow proxy) is hidden for this pass: keep a pending shadow-map refresh
  // for the main render instead of letting three.js redraw the map without the car and clear the flag
  const pendingShadowRefresh = gl.shadowMap.needsUpdate;
  gl.shadowMap.needsUpdate = false;
  gl.render(scene, cam);
  gl.shadowMap.needsUpdate = pendingShadowRefresh;
  gl.setRenderTarget(prevTarget);

  if (cockpitGroup) cockpitGroup.visible = prevCockpitVis;
  if (carGroup) carGroup.visible = prevCarVis;
}

/** Builds a PlaneGeometry with horizontally flipped UVs so reflections match real mirrors */
function createMirroredPlaneGeometry(width: number, height: number): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(width, height);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setX(i, 1 - uv.getX(i));
  }
  uv.needsUpdate = true;
  return geo;
}

/** Builds the curved side-profile extrusion for the upper sculpted dashboard */
function createCurvedDashGeometry(width: number): THREE.ExtrudeGeometry {
  // Profile in (Z, Y) plane, then rotated around Y so extrusion runs along X
  const shape = new THREE.Shape();
  shape.moveTo(0.0, -0.14);
  shape.lineTo(0.02, -0.02);
  shape.quadraticCurveTo(0.04, 0.055, 0.14, 0.068);
  shape.quadraticCurveTo(0.28, 0.082, 0.44, 0.042);
  shape.lineTo(0.46, -0.06);
  shape.lineTo(0.38, -0.16);
  shape.lineTo(0.0, -0.14);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.012,
    bevelSegments: 4,
    curveSegments: 14,
  });
  // Center along Z (which becomes X after rotating -PI/2 around Y)
  geo.translate(0, 0, -width / 2);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a classic MOMO Prototipo brushed-aluminum spoke with drilled lightening holes */
function createPrototipoSpokeGeometry(length: number, innerW: number, outerW: number, holes: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  // Spoke extends along +X from 0 to length
  shape.moveTo(0, -innerW / 2);
  shape.lineTo(length, -outerW / 2);
  shape.quadraticCurveTo(length + 0.008, 0, length, outerW / 2);
  shape.lineTo(0, innerW / 2);
  shape.closePath();

  // Signature MOMO Prototipo circular drilled lightening holes
  for (let i = 0; i < holes; i++) {
    const t = (i + 1) / (holes + 1);
    const hx = length * (0.2 + t * 0.65);
    const r = 0.0052 + (1 - t) * 0.0014;
    const hole = new THREE.Path();
    hole.absarc(hx, 0, r, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.0055,
    bevelEnabled: true,
    bevelThickness: 0.0012,
    bevelSize: 0.001,
    bevelSegments: 2,
    curveSegments: 12,
  });
  geo.translate(0, 0, -0.00275);
  geo.computeVertexNormals();
  return geo;
}

/** Creates a crisp canvas texture for the analog classic JDM/sport gauge cluster */
function createGaugeClusterTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#090b10';
    ctx.fillRect(0, 0, 512, 192);

    const drawDial = (cx: number, cy: number, r: number, maxTicks: number, redFrom: number, label: string, sub: string) => {
      // Dial face
      const grad = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
      grad.addColorStop(0, '#141923');
      grad.addColorStop(1, '#080a0f');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();

      // Subtle chrome bezel ring
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 3;
      ctx.stroke();

      // Ticks from 135 deg to 405 deg (270 deg sweep)
      const startA = (135 * Math.PI) / 180;
      const sweep = (270 * Math.PI) / 180;
      for (let i = 0; i <= maxTicks * 2; i++) {
        const frac = i / (maxTicks * 2);
        const a = startA + frac * sweep;
        const isMajor = i % 2 === 0;
        const isRed = i / 2 >= redFrom;
        ctx.strokeStyle = isRed ? '#ef4444' : isMajor ? '#f8fafc' : '#94a3b8';
        ctx.lineWidth = isMajor ? 2.6 : 1.3;
        const rIn = isMajor ? r - 14 : r - 9;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * rIn, cy + Math.sin(a) * rIn);
        ctx.lineTo(cx + Math.cos(a) * (r - 4), cy + Math.sin(a) * (r - 4));
        ctx.stroke();
      }

      // Labels
      ctx.fillStyle = '#cbd5e1';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(label, cx, cy + r * 0.45);
      ctx.fillStyle = '#f59e0b';
      ctx.font = '10px monospace';
      ctx.fillText(sub, cx, cy + r * 0.65);
    };

    // Left big dial: Tachometer (0-8 x1000 RPM)
    drawDial(165, 98, 72, 8, 6.5, 'RPM', 'x1000');
    // Right big dial: Speedometer (0-240 km/h)
    drawDial(347, 98, 72, 12, 13, 'KM/H', 'ODO 148K');

    // Small auxiliary gauges on far left & far right (Temp & Fuel)
    drawDial(54, 112, 34, 4, 3.5, 'TEMP', 'C   H');
    drawDial(458, 112, 34, 4, 5, 'FUEL', 'E   F');
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Creates a classic horn button emblem texture inspired by MOMO Prototipo */
function createHornEmblemTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0c0e12';
    ctx.fillRect(0, 0, 128, 128);

    // Outer silver ring
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(64, 64, 56, 0, Math.PI * 2);
    ctx.stroke();

    // Inner yellow racing ring
    ctx.strokeStyle = '#eab308';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(64, 64, 42, 0, Math.PI * 2);
    ctx.stroke();

    // Bold classic wordmark
    ctx.fillStyle = '#facc15';
    ctx.font = 'italic 900 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('PROTO', 64, 65);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Circular dashboard air vent sub-component */
const AirVent: React.FC<{ position: [number, number, number]; rotation?: [number, number, number] }> = ({
  position,
  rotation = [0, 0, 0],
}) => (
  <group position={position} rotation={rotation}>
    {/* Outer brushed silver bezel */}
    <mesh rotation={[Math.PI / 2, 0, 0]}>
      <torusGeometry args={[0.032, 0.0045, 10, 24]} />
      <meshStandardMaterial color="#94a3b8" metalness={0.75} roughness={0.28} />
    </mesh>
    {/* Deep dark vent barrel */}
    <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 0.004]}>
      <cylinderGeometry args={[0.029, 0.029, 0.012, 20]} />
      <meshStandardMaterial color="#0b0d12" roughness={0.9} metalness={0.1} />
    </mesh>
    {/* Louver fins */}
    {[-0.012, 0, 0.012].map((y, idx) => (
      <mesh key={idx} position={[0, y, -0.001]}>
        <boxGeometry args={[0.052, 0.003, 0.006]} />
        <meshStandardMaterial color="#1e2430" roughness={0.65} />
      </mesh>
    ))}
  </group>
);

/**
 * Realistic LHD car cockpit interior visible in 1st-person driving mode:
 * - Anchored on the car's centerline so the driver sits authentically on the LEFT (+X)
 * - Sculpted curved dashboard, analog gauge binnacle with live needles, center console & vents
 * - Classic 3-spoke MOMO Prototipo-inspired steering wheel (drilled brushed-aluminum spokes, leather rim, 6-bolt hub)
 * - 3 live working mirrors (interior rearview + left & right wing mirrors)
 */
export const CockpitInterior: React.FC<{
  cockpitRef: React.RefObject<THREE.Group>;
  wheelRimRef: React.RefObject<THREE.Group>;
  speedNeedleRef: React.RefObject<THREE.Group>;
  rpmNeedleRef: React.RefObject<THREE.Group>;
  mirrorRig: MirrorRenderRig;
}> = React.memo(({ cockpitRef, wheelRimRef, speedNeedleRef, rpmNeedleRef, mirrorRig }) => {
  const {
    dashGeo,
    sideSpokeGeo,
    bottomSpokeGeo,
    centerMirrorGeo,
    sideMirrorGeo,
    gaugeTex,
    hornTex,
  } = useMemo(() => {
    return {
      dashGeo: createCurvedDashGeometry(1.42),
      sideSpokeGeo: createPrototipoSpokeGeometry(0.118, 0.036, 0.024, 3),
      bottomSpokeGeo: createPrototipoSpokeGeometry(0.118, 0.04, 0.026, 3),
      centerMirrorGeo: createMirroredPlaneGeometry(0.215, 0.062),
      sideMirrorGeo: createMirroredPlaneGeometry(0.155, 0.095),
      gaugeTex: createGaugeClusterTexture(),
      hornTex: createHornEmblemTexture(),
    };
  }, []);

  useEffect(() => {
    return () => {
      dashGeo.dispose();
      sideSpokeGeo.dispose();
      bottomSpokeGeo.dispose();
      centerMirrorGeo.dispose();
      sideMirrorGeo.dispose();
      gaugeTex.dispose();
      hornTex.dispose();
    };
  }, [dashGeo, sideSpokeGeo, bottomSpokeGeo, centerMirrorGeo, sideMirrorGeo, gaugeTex, hornTex]);

  // 6 hex-bolt positions around the Prototipo hub
  const hubBolts = useMemo(() => {
    return Array.from({ length: 6 }, (_, i) => {
      const a = (i * Math.PI) / 3 + Math.PI / 6;
      return [Math.cos(a) * 0.035, Math.sin(a) * 0.035] as [number, number];
    });
  }, []);

  const dx = COCKPIT_DRIVER_X; // +0.34 m (left side LHD)

  return (
    <group ref={cockpitRef} visible={false}>
      {/* ==================== SCULPTED FULL-WIDTH LHD DASHBOARD ==================== */}
      <group position={[0, -0.25, 0.48]}>
        {/* Curved soft-touch upper dashboard pad spanning full cabin width */}
        <mesh geometry={dashGeo}>
          <meshStandardMaterial color="#171a20" roughness={0.82} metalness={0.08} />
        </mesh>

        {/* Subtle brushed dark-titanium accent trim strip across passenger & center dash */}
        <mesh position={[-0.22, -0.025, -0.008]}>
          <boxGeometry args={[0.92, 0.018, 0.012]} />
          <meshStandardMaterial color="#475569" roughness={0.38} metalness={0.68} />
        </mesh>

        {/* Lower dashboard knee bolster & passenger glovebox */}
        <mesh position={[-0.41, -0.145, 0.02]}>
          <boxGeometry args={[0.52, 0.14, 0.18]} />
          <meshStandardMaterial color="#12151b" roughness={0.85} metalness={0.06} />
        </mesh>
        {/* Glovebox latch handle */}
        <mesh position={[-0.24, -0.098, -0.072]}>
          <boxGeometry args={[0.075, 0.014, 0.01]} />
          <meshStandardMaterial color="#334155" roughness={0.45} metalness={0.55} />
        </mesh>

        {/* Sculpted rounded instrument binnacle (gauge hood) ONLY on driver's left side */}
        <group position={[dx, 0.045, 0.06]}>
          {/* Curved half-arch binnacle hood */}
          <mesh rotation={[Math.PI / 2, 0, Math.PI]} position={[0, 0.015, 0.03]}>
            <cylinderGeometry args={[0.165, 0.175, 0.22, 24, 1, true, 0, Math.PI]} />
            <meshStandardMaterial color="#15181e" roughness={0.8} metalness={0.08} side={THREE.DoubleSide} />
          </mesh>
          {/* Rounded binnacle outer lip */}
          <mesh rotation={[0, 0, 0]} position={[0, 0.015, -0.08]}>
            <torusGeometry args={[0.165, 0.012, 10, 24, Math.PI]} />
            <meshStandardMaterial color="#1b2028" roughness={0.72} metalness={0.12} />
          </mesh>
          {/* Recessed dark gauge cluster panel */}
          <mesh position={[0, 0.038, 0.04]} rotation={[-0.18, Math.PI, 0]}>
            <planeGeometry args={[0.28, 0.105]} />
            <meshBasicMaterial map={gaugeTex} />
          </mesh>
          {/* Live animated Tachometer needle (left dial in cluster) */}
          <group ref={rpmNeedleRef} position={[0.052, 0.036, 0.036]} rotation={[-0.18, 0, 0.78]}>
            <mesh position={[0, 0.016, 0]}>
              <boxGeometry args={[0.0032, 0.034, 0.002]} />
              <meshBasicMaterial color="#f97316" />
            </mesh>
          </group>
          {/* Live animated Speedometer needle (right dial in cluster) */}
          <group ref={speedNeedleRef} position={[-0.052, 0.036, 0.036]} rotation={[-0.18, 0, 0.78]}>
            <mesh position={[0, 0.016, 0]}>
              <boxGeometry args={[0.0032, 0.034, 0.002]} />
              <meshBasicMaterial color="#f97316" />
            </mesh>
          </group>
        </group>

        {/* Center console stack (angled slightly toward driver) */}
        <group position={[-0.02, -0.09, 0.01]} rotation={[0.14, 0.08, 0]}>
          <mesh>
            <boxGeometry args={[0.25, 0.24, 0.12]} />
            <meshStandardMaterial color="#111419" roughness={0.78} metalness={0.15} />
          </mesh>
          {/* Classic 1-DIN stereo display with warm amber glow */}
          <mesh position={[0, 0.035, -0.062]}>
            <boxGeometry args={[0.185, 0.048, 0.008]} />
            <meshStandardMaterial color="#0b0e14" roughness={0.4} metalness={0.3} />
          </mesh>
          <mesh position={[-0.01, 0.035, -0.067]} rotation={[0, Math.PI, 0]}>
            <planeGeometry args={[0.11, 0.024]} />
            <meshBasicMaterial color="#f59e0b" />
          </mesh>
          {/* 3 rotary HVAC dials */}
          {[-0.058, 0, 0.058].map((rx, i) => (
            <mesh key={i} position={[rx, -0.032, -0.065]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.016, 0.018, 0.014, 16]} />
              <meshStandardMaterial color="#272e3a" roughness={0.45} metalness={0.45} />
            </mesh>
          ))}
        </group>

        {/* Round classic sport air vents */}
        <AirVent position={[0.61, 0.01, -0.005]} rotation={[0, 0.18, 0]} />
        <AirVent position={[0.03, 0.02, -0.008]} rotation={[0, 0.06, 0]} />
        <AirVent position={[-0.07, 0.02, -0.008]} rotation={[0, 0.06, 0]} />
        <AirVent position={[-0.60, 0.01, -0.005]} rotation={[0, -0.15, 0]} />

        {/* Center transmission tunnel & leather-booted shifter (lower right of driver) */}
        <group position={[0.0, -0.28, -0.18]}>
          <mesh>
            <boxGeometry args={[0.24, 0.14, 0.56]} />
            <meshStandardMaterial color="#101318" roughness={0.86} metalness={0.05} />
          </mesh>
          {/* Leather shift boot */}
          <mesh position={[0.02, 0.09, 0.05]}>
            <coneGeometry args={[0.045, 0.07, 12]} />
            <meshStandardMaterial color="#181b22" roughness={0.78} />
          </mesh>
          {/* Shift knob */}
          <mesh position={[0.02, 0.145, 0.05]}>
            <sphereGeometry args={[0.022, 14, 12]} />
            <meshStandardMaterial color="#1e2430" roughness={0.35} metalness={0.4} />
          </mesh>
        </group>
      </group>

      {/* ==================== MOMO PROTOTIPO-INSPIRED 3-SPOKE STEERING WHEEL ==================== */}
      <group position={[dx, -0.195, 0.41]} rotation={[0.24, 0, 0]}>
        {/* Steering column shroud & indicator/wiper stalks (stationary) */}
        <mesh position={[0, -0.01, 0.095]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.044, 0.052, 0.14, 18]} />
          <meshStandardMaterial color="#13161c" roughness={0.82} metalness={0.1} />
        </mesh>
        {/* Left turn-signal stalk */}
        <mesh position={[0.088, 0.01, 0.068]} rotation={[0, 0, 0.14]}>
          <cylinderGeometry args={[0.005, 0.006, 0.11, 10]} />
          <meshStandardMaterial color="#181c24" roughness={0.7} />
        </mesh>
        {/* Right wiper stalk */}
        <mesh position={[-0.088, 0.01, 0.068]} rotation={[0, 0, -0.14]}>
          <cylinderGeometry args={[0.005, 0.006, 0.11, 10]} />
          <meshStandardMaterial color="#181c24" roughness={0.7} />
        </mesh>

        {/* Rotating wheel assembly (rim, 3 drilled brushed-aluminum spokes, 6-bolt hub & horn) */}
        <group ref={wheelRimRef}>
          {/* Thick contoured black leather rim (slightly dished toward driver at z = -0.018) */}
          <mesh position={[0, 0, -0.018]}>
            <torusGeometry args={[0.158, 0.0185, 18, 48]} />
            <meshStandardMaterial color="#121419" roughness={0.68} metalness={0.1} />
          </mesh>
          {/* Subtle inner white-stitching seam ring (Prototipo signature detail) */}
          <mesh position={[0, 0, -0.018]}>
            <torusGeometry args={[0.141, 0.0022, 8, 48]} />
            <meshStandardMaterial color="#cbd5e1" roughness={0.85} metalness={0.05} />
          </mesh>

          {/* 3 brushed-aluminum drilled spokes (9 o'clock, 3 o'clock, 6 o'clock) */}
          {/* Left spoke (slightly angled downward ~5 deg, dished toward rim) */}
          <mesh
            geometry={sideSpokeGeo}
            position={[0.032, -0.004, 0.006]}
            rotation={[0, 0.16, -0.08]}
          >
            <meshStandardMaterial color="#cbd5e1" metalness={0.82} roughness={0.28} />
          </mesh>
          {/* Right spoke */}
          <mesh
            geometry={sideSpokeGeo}
            position={[-0.032, -0.004, 0.006]}
            rotation={[0, Math.PI - 0.16, -0.08]}
          >
            <meshStandardMaterial color="#cbd5e1" metalness={0.82} roughness={0.28} />
          </mesh>
          {/* Bottom spoke (6 o'clock) */}
          <mesh
            geometry={bottomSpokeGeo}
            position={[0, -0.032, 0.006]}
            rotation={[0.16, 0, -Math.PI / 2]}
          >
            <meshStandardMaterial color="#cbd5e1" metalness={0.82} roughness={0.28} />
          </mesh>

          {/* Brushed aluminum center dish plate */}
          <mesh position={[0, 0, 0.008]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.048, 0.048, 0.007, 28]} />
            <meshStandardMaterial color="#b8c4d0" metalness={0.8} roughness={0.3} />
          </mesh>

          {/* 6 recessed hex socket bolts around the horn ring */}
          {hubBolts.map(([bx, by], i) => (
            <mesh key={i} position={[bx, by, 0.003]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.0028, 0.0028, 0.005, 8]} />
              <meshStandardMaterial color="#334155" metalness={0.85} roughness={0.25} />
            </mesh>
          ))}

          {/* Classic raised center horn button */}
          <mesh position={[0, 0, 0.001]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.027, 0.029, 0.014, 24]} />
            <meshStandardMaterial color="#0f1218" roughness={0.42} metalness={0.25} />
          </mesh>
          {/* Yellow/black PROTO horn emblem facing the driver (-Z) */}
          <mesh position={[0, 0, -0.0065]} rotation={[0, Math.PI, 0]}>
            <circleGeometry args={[0.025, 24]} />
            <meshBasicMaterial map={hornTex} />
          </mesh>

          {/* Boss hub adapter connecting wheel to steering column */}
          <mesh position={[0, 0, 0.036]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.04, 0.044, 0.052, 20]} />
            <meshStandardMaterial color="#14171f" roughness={0.75} metalness={0.2} />
          </mesh>
        </group>
      </group>

      {/* ==================== A-PILLARS, ROOF HEADER & LEFT DOOR SILL ==================== */}
      {/* Left A-pillar (driver side, +X) */}
      <mesh position={[0.71, 0.05, 0.66]} rotation={[0.58, 0, 0.14]}>
        <cylinderGeometry args={[0.032, 0.038, 0.72, 12]} />
        <meshStandardMaterial color="#1b1f27" roughness={0.85} metalness={0.05} />
      </mesh>
      {/* Right A-pillar (passenger side, -X) */}
      <mesh position={[-0.71, 0.05, 0.66]} rotation={[0.58, 0, -0.14]}>
        <cylinderGeometry args={[0.032, 0.038, 0.72, 12]} />
        <meshStandardMaterial color="#1b1f27" roughness={0.85} metalness={0.05} />
      </mesh>
      {/* Upper windshield header / headliner edge */}
      <mesh position={[0, 0.34, 0.48]}>
        <boxGeometry args={[1.38, 0.065, 0.18]} />
        <meshStandardMaterial color="#1d2129" roughness={0.9} metalness={0.04} />
      </mesh>
      {/* Left door upper sill / card so driver feels seated against the left door */}
      <mesh position={[0.72, -0.24, 0.18]}>
        <boxGeometry args={[0.07, 0.16, 0.78]} />
        <meshStandardMaterial color="#14171d" roughness={0.82} metalness={0.08} />
      </mesh>

      {/* ==================== 1. INTERIOR REARVIEW MIRROR (LIVE) ==================== */}
      <group position={[0.01, 0.215, 0.56]} rotation={[0.04, -0.26, 0]}>
        {/* Mounting stalk up to windshield header */}
        <mesh position={[0, 0.068, 0.025]} rotation={[-0.35, 0, 0]}>
          <cylinderGeometry args={[0.006, 0.008, 0.11, 10]} />
          <meshStandardMaterial color="#111318" roughness={0.7} metalness={0.2} />
        </mesh>
        {/* Rounded mirror housing */}
        <mesh position={[0, 0, 0.012]}>
          <boxGeometry args={[0.23, 0.074, 0.022]} />
          <meshStandardMaterial color="#11141a" roughness={0.62} metalness={0.18} />
        </mesh>
        {/* Live mirrored glass facing the driver (-Z) */}
        <mesh geometry={centerMirrorGeo} position={[0, 0, -0.0005]} rotation={[0, Math.PI, 0]}>
          <meshBasicMaterial map={mirrorRig.centerRT.texture} color="#e6eff7" />
        </mesh>
      </group>

      {/* ==================== 2. LEFT WING MIRROR (DRIVER SIDE, LIVE) ==================== */}
      <group position={[0.78, -0.045, 0.64]} rotation={[0, 0.42, 0]}>
        {/* Mounting arm attached to left door corner */}
        <mesh position={[-0.08, -0.025, 0.015]} rotation={[0, 0, 0.25]}>
          <boxGeometry args={[0.09, 0.024, 0.026]} />
          <meshStandardMaterial color="#141820" roughness={0.65} metalness={0.2} />
        </mesh>
        {/* Aerodynamic outer mirror shell */}
        <mesh position={[0, 0, 0.02]}>
          <boxGeometry args={[0.172, 0.112, 0.036]} />
          <meshStandardMaterial color="#171b23" roughness={0.52} metalness={0.25} />
        </mesh>
        {/* Live left-rear mirrored glass */}
        <mesh geometry={sideMirrorGeo} position={[0, 0, 0.001]} rotation={[0, Math.PI, 0]}>
          <meshBasicMaterial map={mirrorRig.leftRT.texture} color="#e4eef7" />
        </mesh>
      </group>

      {/* ==================== 3. RIGHT WING MIRROR (PASSENGER SIDE, LIVE) ==================== */}
      <group position={[-0.76, -0.045, 0.94]} rotation={[0, -0.44, 0]}>
        {/* Mounting arm attached to right door corner */}
        <mesh position={[0.08, -0.025, 0.015]} rotation={[0, 0, -0.25]}>
          <boxGeometry args={[0.09, 0.024, 0.026]} />
          <meshStandardMaterial color="#141820" roughness={0.65} metalness={0.2} />
        </mesh>
        {/* Aerodynamic outer mirror shell */}
        <mesh position={[0, 0, 0.02]}>
          <boxGeometry args={[0.172, 0.112, 0.036]} />
          <meshStandardMaterial color="#171b23" roughness={0.52} metalness={0.25} />
        </mesh>
        {/* Live right-rear mirrored glass */}
        <mesh geometry={sideMirrorGeo} position={[0, 0, 0.001]} rotation={[0, Math.PI, 0]}>
          <meshBasicMaterial map={mirrorRig.rightRT.texture} color="#e4eef7" />
        </mesh>
      </group>
    </group>
  );
});
