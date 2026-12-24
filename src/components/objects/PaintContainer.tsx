import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { CameraMode } from '../../types';
import { isBogdanCarryingPlayer } from '../../utils/bogdanShuttle';
import { isCarDamaged, repairCar } from '../../utils/carDamage';
import { payRepair } from '../../economy/repair';
import { ENV } from '../../utils/envState';
import { HALL_ELEVATION } from '../../utils/geometry';
import { MergedGeometryBuilder } from '../../utils/meshMerge';
import type { RemoteCarLiveState } from '../../utils/multiplayer';
import {
  announcePaintBayRepair,
  isCarInPaintBay,
  PAINT_CONTAINER,
  paintMistRequest,
  requestPaintMist,
  setPaintBayCarId,
} from '../../utils/paintContainer';
import { getLatestDrivingTelemetry, requestShadowMapUpdate } from '../../utils/renderControl';

/** Cars faster than this don't count as standing in the bay (km/h) */
const OPEN_MAX_KMH = 8;
/** How often (s) other players' cars are checked for driving into the shop */
const REMOTE_CHECK_SECONDS = 0.25;

const HALF_W = PAINT_CONTAINER.innerWidth / 2;
const HALF_L = PAINT_CONTAINER.length / 2;
const H = PAINT_CONTAINER.height;
const SHELL = 0.12;
const DRIVEWAY = PAINT_CONTAINER.drivewayX - PAINT_CONTAINER.mouthX;

const BODY = '#1f6f8b';
const RIB = '#278aab';
const FRAME = '#16323d';
const STEEL = '#aab4be';

function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d')!);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const PAINTS = ['#e11d48', '#2563eb', '#f59e0b', '#16a34a', '#7c3aed', '#0891b2'];

/** Deterministic pseudo-random so the splatters look the same after every reload */
function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function splat(ctx: CanvasRenderingContext2D, rnd: () => number, x: number, y: number, r: number, drip: number): void {
  ctx.fillStyle = PAINTS[Math.floor(rnd() * PAINTS.length)];
  ctx.globalAlpha = 0.55 + rnd() * 0.35;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 9; i++) {
    ctx.beginPath();
    ctx.arc(x + (rnd() - 0.5) * r * 4, y + (rnd() - 0.5) * r * 3, r * (0.08 + rnd() * 0.25), 0, Math.PI * 2);
    ctx.fill();
  }
  if (drip > 0) {
    ctx.fillRect(x - r * 0.18, y, r * 0.36, drip);
    ctx.beginPath();
    ctx.arc(x, y + drip, r * 0.26, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** Protective plastic foil: pale sheet with creases, tape and paint runs */
function createFoilTexture(): THREE.CanvasTexture {
  return canvasTexture(1024, 384, (ctx) => {
    const rnd = seeded(7);
    ctx.fillStyle = '#c9d2da';
    ctx.fillRect(0, 0, 1024, 384);
    for (let x = 0; x < 1024; x += 14 + rnd() * 30) {
      ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.35)' : 'rgba(90,110,130,0.14)';
      ctx.fillRect(x, 0, 2 + rnd() * 10, 384);
    }
    ctx.fillStyle = 'rgba(59,130,246,0.55)';
    ctx.fillRect(0, 8, 1024, 9);
    for (let x = 256; x < 1024; x += 256) ctx.fillRect(x - 4, 0, 8, 384);
    for (let i = 0; i < 16; i++) {
      splat(ctx, rnd, rnd() * 1024, 120 + rnd() * 220, 7 + rnd() * 18, rnd() > 0.45 ? 20 + rnd() * 90 : 0);
    }
  });
}

function createFloorTexture(): THREE.CanvasTexture {
  return canvasTexture(512, 1024, (ctx) => {
    const rnd = seeded(23);
    ctx.fillStyle = '#565b62';
    ctx.fillRect(0, 0, 512, 1024);
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.08)';
      ctx.fillRect(rnd() * 512, rnd() * 1024, 2 + rnd() * 5, 2 + rnd() * 5);
    }
    for (let i = 0; i < 34; i++) {
      // Most overspray lands along the walls, not where the wheels run
      const x = rnd() > 0.5 ? rnd() * 120 : 512 - rnd() * 120;
      splat(ctx, rnd, x, rnd() * 1024, 6 + rnd() * 24, 0);
    }
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 10;
    ctx.setLineDash([42, 24]);
    ctx.strokeRect(70, 40, 372, 944);
  });
}

function createSignTexture(): THREE.CanvasTexture {
  return canvasTexture(1024, 192, (ctx) => {
    const rnd = seeded(41);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 1024, 192);
    for (let i = 0; i < 10; i++) {
      const left = i % 2 === 0;
      splat(ctx, rnd, left ? 20 + rnd() * 110 : 1004 - rnd() * 110, 30 + rnd() * 90, 12 + rnd() * 20, 20 + rnd() * 40);
    }
    ctx.fillStyle = '#0f172a';
    ctx.font = '900 128px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('LAKIERNIA', 512, 100, 760);
  });
}

/** Corrugated wall running along local Z at x (side = outward direction, ±1) */
function addSideWall(b: MergedGeometryBuilder, side: 1 | -1): void {
  const x = side * (HALF_W + SHELL / 2);
  b.addBox(0.05, H, PAINT_CONTAINER.length, side * (HALF_W + 0.035), H / 2, 0, BODY);
  for (let z = -HALF_L + 0.2; z < HALF_L - 0.1; z += 0.3) {
    b.addBox(0.07, H - 0.2, 0.14, side * (HALF_W + 0.09), H / 2, z, RIB);
  }
  b.addBox(0.18, 0.14, PAINT_CONTAINER.length, x, 0.07, 0, FRAME);
  b.addBox(0.18, 0.14, PAINT_CONTAINER.length, x, H + 0.01, 0, FRAME);
  for (const z of [-HALF_L, HALF_L]) b.addBox(0.2, H + 0.16, 0.2, x, H / 2, z, FRAME);

  // Door leaf swung fully back against the outer wall
  const leaf = HALF_W + SHELL;
  const doorX = side * (HALF_W + SHELL + 0.08);
  const doorZ = HALF_L - leaf / 2;
  b.addBox(0.05, H - 0.1, leaf - 0.06, doorX, H / 2, doorZ, '#1b5f78');
  for (const dz of [-0.62, -0.2, 0.2, 0.62]) {
    b.addBox(0.03, H - 0.45, 0.16, doorX + side * 0.035, H / 2, doorZ + dz, RIB);
  }
  for (const dz of [-0.42, 0.42]) {
    b.addCylinder(0.022, 0.022, H - 0.16, 8, doorX + side * 0.06, H / 2, doorZ + dz, STEEL);
    b.addBox(0.03, 0.05, 0.3, doorX + side * 0.07, 1.1, doorZ + dz, STEEL);
  }
}

function buildShell() {
  const walls = new MergedGeometryBuilder();
  addSideWall(walls, 1);
  addSideWall(walls, -1);

  // Back wall
  const backZ = -HALF_L - 0.035;
  walls.addBox(PAINT_CONTAINER.innerWidth + 0.14, H, 0.05, 0, H / 2, backZ, BODY);
  for (let x = -HALF_W + 0.15; x < HALF_W; x += 0.3) {
    walls.addBox(0.14, H - 0.2, 0.07, x, H / 2, backZ - 0.055, RIB);
  }
  walls.addBox(PAINT_CONTAINER.innerWidth + 0.3, 0.14, 0.18, 0, H + 0.01, -HALF_L - 0.05, FRAME);
  // Front header carrying the sign
  walls.addBox(PAINT_CONTAINER.innerWidth + 0.44, 0.52, 0.14, 0, H + 0.26, HALF_L, FRAME);

  // Shelf with paint tins on the back wall, above the tallest car
  const shelfZ = -HALF_L + 0.14;
  walls.addBox(2.6, 0.04, 0.26, -0.4, 1.9, shelfZ, '#7c5a3a');
  PAINTS.forEach((color, i) => {
    const x = -1.5 + i * 0.42;
    walls.addCylinder(0.11, 0.11, 0.24, 12, x, 2.04, shelfZ, STEEL);
    walls.addCylinder(0.115, 0.115, 0.1, 12, x, 2.04, shelfZ, color);
    walls.addCylinder(0.095, 0.095, 0.02, 12, x, 2.17, shelfZ, color);
  });

  // Spray gun hung on a side wall, with its air hose
  const gunX = HALF_W - 0.09;
  walls.addBox(0.04, 0.3, 0.3, HALF_W - 0.02, 1.95, -2.4, '#475569');
  walls.addBox(0.07, 0.09, 0.26, gunX, 2.0, -2.4, '#cbd5e1');
  walls.addBox(0.06, 0.2, 0.07, gunX, 1.87, -2.46, '#1f2937', -0.25);
  walls.addCylinder(0.02, 0.035, 0.09, 8, gunX, 2.0, -2.22, '#111827', Math.PI / 2);
  walls.addCylinder(0.065, 0.05, 0.13, 10, gunX, 2.12, -2.38, '#e11d48');
  walls.addCylinder(0.012, 0.012, 1.5, 6, HALF_W - 0.04, 1.05, -2.5, '#111827');

  const roof = new MergedGeometryBuilder();
  roof.addBox(PAINT_CONTAINER.innerWidth + 0.24, 0.06, PAINT_CONTAINER.length + 0.1, 0, H + 0.1, 0, BODY);
  for (let z = -HALF_L + 0.3; z < HALF_L - 0.2; z += 0.45) {
    roof.addBox(PAINT_CONTAINER.innerWidth + 0.1, 0.04, 0.2, 0, H + 0.15, z, RIB);
  }

  // Unlit strips read as lamps without adding any light to the scene
  const wallStrips = new MergedGeometryBuilder({ vertexColors: false });
  for (const side of [-1, 1]) {
    wallStrips.addBox(0.035, 0.09, PAINT_CONTAINER.length - 1.2, side * (HALF_W - 0.025), 2.55, -0.1);
    for (const z of [-2.9, 0.1, 3.1]) wallStrips.addBox(0.035, 1.5, 0.08, side * (HALF_W - 0.025), 1.2, z);
  }
  const ceilingStrips = new MergedGeometryBuilder({ vertexColors: false });
  for (const x of [-1.1, 1.1]) ceilingStrips.addBox(0.14, 0.04, PAINT_CONTAINER.length - 1.4, x, H - 0.01, 0);

  return {
    walls: walls.build(),
    roof: roof.build(),
    wallStrips: wallStrips.build(),
    ceilingStrips: ceilingStrips.build(),
  };
}

/** Static container shell. Mounted inside the `exterior-yard` group (skipped by the floor mirror pass). */
export const PaintContainerModel: React.FC<{ cameraMode: CameraMode }> = React.memo(({ cameraMode }) => {
  const geom = useMemo(buildShell, []);
  const tex = useMemo(() => ({ foil: createFoilTexture(), floor: createFloorTexture(), sign: createSignTexture() }), []);

  useEffect(() => {
    requestShadowMapUpdate(2);
    return () => {
      Object.values(geom).forEach((g) => g.dispose());
      Object.values(tex).forEach((t) => t.dispose());
    };
  }, [geom, tex]);

  // The planner looks from above, so the roof comes off there (like the hall's)
  const showRoof = cameraMode === 'walkthrough';

  return (
    <group
      name="paint-container"
      position={[PAINT_CONTAINER.mouthX - HALF_L, -HALL_ELEVATION, PAINT_CONTAINER.centerZ]}
      rotation={[0, Math.PI / 2, 0]}
    >
      <mesh geometry={geom.walls} castShadow receiveShadow>
        <meshStandardMaterial vertexColors roughness={0.6} metalness={0.3} />
      </mesh>
      <mesh geometry={geom.roof} castShadow visible={showRoof}>
        <meshStandardMaterial vertexColors roughness={0.6} metalness={0.3} />
      </mesh>
      <mesh geometry={geom.wallStrips}>
        <meshBasicMaterial color="#ffffff" toneMapped={false} />
      </mesh>
      <mesh geometry={geom.ceilingStrips} visible={showRoof}>
        <meshBasicMaterial color="#ffffff" toneMapped={false} />
      </mesh>

      {/* Thin decals: the physics ground stays at yard level. Offset so they never flicker with the lawn */}
      <mesh position={[0, 0.012, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[PAINT_CONTAINER.innerWidth, PAINT_CONTAINER.length]} />
        <meshStandardMaterial map={tex.floor} roughness={0.7} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
      </mesh>
      {/* Paved driveway from the concrete lane to the mouth (local +Z = towards the hall) */}
      <mesh position={[0, 0.008, HALF_L + DRIVEWAY / 2]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[PAINT_CONTAINER.innerWidth + SHELL * 2 + 0.26, DRIVEWAY]} />
        <meshStandardMaterial color="#8b9097" roughness={0.9} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
      </mesh>

      {/* Foil lining: single-sided, facing into the bay */}
      {([-1, 1] as const).map((side) => (
        <mesh key={side} position={[side * (HALF_W - 0.005), H / 2, 0]} rotation={[0, (-side * Math.PI) / 2, 0]}>
          <planeGeometry args={[PAINT_CONTAINER.length, H]} />
          <meshBasicMaterial map={tex.foil} color="#d6dbe0" />
        </mesh>
      ))}
      <mesh position={[0, H / 2, -HALF_L - 0.005]}>
        <planeGeometry args={[PAINT_CONTAINER.innerWidth, H]} />
        <meshBasicMaterial map={tex.foil} color="#d6dbe0" />
      </mesh>
      <mesh position={[0, H + 0.065, 0]} rotation={[Math.PI / 2, 0, 0]} visible={showRoof}>
        <planeGeometry args={[PAINT_CONTAINER.innerWidth, PAINT_CONTAINER.length]} />
        <meshBasicMaterial color="#aeb8c2" />
      </mesh>

      {/* "LAKIERNIA": above the mouth and on both sides behind the open doors */}
      <mesh position={[0, H + 0.26, HALF_L + 0.075]}>
        <planeGeometry args={[2.4, 0.45]} />
        <meshBasicMaterial map={tex.sign} color="#e2e8f0" />
      </mesh>
      {([-1, 1] as const).map((side) => (
        <mesh key={side} position={[side * (HALF_W + 0.135), 2.0, -1.9]} rotation={[0, (side * Math.PI) / 2, 0]}>
          <planeGeometry args={[4.0, 0.75]} />
          <meshBasicMaterial map={tex.sign} color="#e2e8f0" />
        </mesh>
      ))}
    </group>
  );
});

const MIST_COUNT = 260;
const MIST_SECONDS = 1.4;
/** Night-time intensity of the single bay light, without it paint looks black after dusk */
const BAY_LIGHT_INTENSITY = 16;

/**
 * Tracks whether the locally driven car stands in the bay, repairs cars that drive in and draws the
 * paint mist. Damage is local to each client, so every client also repairs other players' cars
 * when it sees them drive in (no network message needed).
 */
export const PaintBayTracker: React.FC<{
  drivingCarId: string | null;
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
  remoteCarStatesRef?: React.MutableRefObject<Map<string, RemoteCarLiveState>>;
}> = ({ drivingCarId, carGroupRefs, remoteCarStatesRef }) => {
  const inside = useRef(false);
  /** Cars already served on their current visit: repair happens once per drive-in */
  const visitors = useRef(new Set<string>());
  const remoteCheckIn = useRef(0);
  const drivenId = useRef<string | null>(null);
  /** Was our car already damaged when it came in? null = not in the bay yet */
  const arrivedDamaged = useRef<boolean | null>(null);
  const pointsRef = useRef<THREE.Points>(null);
  const lightRef = useRef<THREE.PointLight>(null);
  const mistAge = useRef(MIST_SECONDS);
  const mistSeq = useRef(paintMistRequest.seq);

  const geometry = useMemo(() => {
    const rnd = seeded(97);
    const pos = new Float32Array(MIST_COUNT * 3);
    for (let i = 0; i < MIST_COUNT; i++) {
      // A shell around a car, long axis along local Z
      const a = rnd() * Math.PI * 2;
      pos[i * 3] = Math.cos(a) * (0.9 + rnd() * 0.45);
      pos[i * 3 + 1] = 0.25 + Math.abs(Math.sin(a)) * (0.8 + rnd() * 0.7);
      pos[i * 3 + 2] = (rnd() - 0.5) * 4.4;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return g;
  }, []);

  const sprite = useMemo(
    () =>
      canvasTexture(64, 64, (ctx) => {
        const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
        grad.addColorStop(0, 'rgba(255,255,255,1)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 64, 64);
      }),
    []
  );

  useEffect(
    () => () => {
      geometry.dispose();
      sprite.dispose();
      setPaintBayCarId(null);
    },
    [geometry, sprite]
  );

  useFrame((_, delta) => {
    const car = drivingCarId ? carGroupRefs.current[drivingCarId] : null;
    // The driven car's live pose is only in its three.js group (React state holds the pose at entry)
    const inBay = Boolean(
      car && !isBogdanCarryingPlayer() && isCarInPaintBay(car.position.x, car.position.z, inside.current)
    );
    if (!inBay) {
      inside.current = false;
    } else if (getLatestDrivingTelemetry().speedKmh <= OPEN_MAX_KMH) {
      inside.current = true;
    }
    setPaintBayCarId(inside.current ? drivingCarId : null);

    // A visit ends only when the car is seen outside, not when its driver gets out
    if (drivingCarId && car) {
      const inShop = isCarInPaintBay(car.position.x, car.position.z, true);
      if (drivenId.current !== drivingCarId) {
        drivenId.current = drivingCarId;
        arrivedDamaged.current = null;
        // Getting into a car that already stands in the shop is not a drive-in
        if (inShop) visitors.current.add(drivingCarId);
      }
      if (!inShop) {
        visitors.current.delete(drivingCarId);
        arrivedDamaged.current = null;
      } else if (inBay && !visitors.current.has(drivingCarId)) {
        // Judged on the way in, so hitting the back wall now waits for the next drive-in
        arrivedDamaged.current ??= isCarDamaged(drivingCarId);
        if (inside.current) {
          visitors.current.add(drivingCarId);
          if (arrivedDamaged.current && payRepair(drivingCarId)) {
            repairCar(drivingCarId);
            requestPaintMist('#e2e8f0');
            announcePaintBayRepair(drivingCarId);
          }
          arrivedDamaged.current = null;
        }
      }
    } else {
      drivenId.current = null;
    }

    remoteCheckIn.current -= delta;
    if (remoteCheckIn.current <= 0 && remoteCarStatesRef) {
      remoteCheckIn.current = REMOTE_CHECK_SECONDS;
      for (const remote of remoteCarStatesRef.current.values()) {
        if (remote.carId === drivingCarId) continue;
        const pos = carGroupRefs.current[remote.carId]?.position;
        const x = pos ? pos.x : remote.interpX;
        const z = pos ? pos.z : remote.interpZ;
        if (!isCarInPaintBay(x, z, true)) {
          visitors.current.delete(remote.carId);
        } else if (
          !visitors.current.has(remote.carId) &&
          isCarInPaintBay(x, z, false) &&
          Math.abs(remote.speed) * 3.6 <= OPEN_MAX_KMH
        ) {
          visitors.current.add(remote.carId);
          repairCar(remote.carId);
        }
      }
    }
    // Only the intensity changes: hiding the light would recompile every material
    if (lightRef.current) lightRef.current.intensity = BAY_LIGHT_INTENSITY * ENV.palette.lamps;

    const points = pointsRef.current;
    if (!points) return;
    const material = points.material as THREE.PointsMaterial;
    if (mistSeq.current !== paintMistRequest.seq) {
      mistSeq.current = paintMistRequest.seq;
      // Dragging the custom colour picker fires continuously: don't restart a fresh puff
      if (mistAge.current > 0.35 && car) {
        mistAge.current = 0;
        points.position.copy(car.position);
        points.rotation.y = car.rotation.y;
      }
      material.color.set(paintMistRequest.color);
    }
    if (mistAge.current >= MIST_SECONDS) {
      points.visible = false;
      return;
    }
    mistAge.current += delta;
    const t = Math.min(1, mistAge.current / MIST_SECONDS);
    points.visible = true;
    points.scale.set(1 + t * 0.35, 1 + t * 0.2, 1 + t * 0.12);
    material.opacity = 0.7 * (1 - t);
  });

  return (
    <>
      {/* Lives outside `exterior-yard`, which the floor mirror pass hides. No shadows. */}
      <pointLight
        ref={lightRef}
        position={[PAINT_CONTAINER.mouthX - HALF_L, H - 0.35 - HALL_ELEVATION, PAINT_CONTAINER.centerZ]}
        intensity={0}
        distance={7}
        decay={2}
      />
      <points ref={pointsRef} geometry={geometry} visible={false} frustumCulled={false}>
        <pointsMaterial map={sprite} size={0.34} transparent opacity={0} depthWrite={false} />
      </points>
    </>
  );
};
