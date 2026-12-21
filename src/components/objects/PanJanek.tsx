import React, { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { HALL } from '../../types';
import { getGroundY, HALL_ELEVATION } from '../../utils/geometry';
import { SpriteLabel } from '../ui/SpriteLabel';

interface PatrolWaypoint {
  x: number;
  z: number;
  pauseSec: number;
  requiresGateOpen?: boolean;
  isCoffee?: boolean;
  /** Optional world yaw to face while paused (e.g. facing coffee machine) */
  faceYaw?: number;
}

const PAN_JANEK_QUOTES: string[] = [
  'Nie no, tyle to nie.',
  'Nie, nie można.',
  'A na co to komu?',
  'Kto panu tak to zrobił?',
  'Panie, to jeszcze pojeździ.',
  'Gdzie znowu ta dziesiątka…',
  'Nie ruszaj, bo zepsujesz.',
  'Na trytytkę i będzie trzymać.',
  'Kiedyś to były auta…',
  'Bez młotka nie podchodź.',
  'Tylko mi tu nie nabrudź.',
  'Jak działa, to nie ruszaj.',
];

/** Draws a crisp comic-style speech bubble onto a reusable 2D canvas */
function drawSpeechBubble(canvas: HTMLCanvasElement, text: string): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Measure text to size bubble cleanly
  ctx.font = '700 34px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  const metrics = ctx.measureText(text);
  const padX = 40;
  const boxW = Math.min(w - 24, Math.max(240, Math.ceil(metrics.width + padX * 2)));
  const boxH = 88;
  const x = (w - boxW) / 2;
  const y = 14;
  const r = 24;

  // Soft drop shadow
  ctx.save();
  ctx.shadowColor = 'rgba(15, 23, 42, 0.42)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 5;

  // Rounded speech bubble + downward pointer tail
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + boxW - r, y);
  ctx.quadraticCurveTo(x + boxW, y, x + boxW, y + r);
  ctx.lineTo(x + boxW, y + boxH - r);
  ctx.quadraticCurveTo(x + boxW, y + boxH, x + boxW - r, y + boxH);
  ctx.lineTo(w / 2 + 18, y + boxH);
  ctx.lineTo(w / 2, y + boxH + 24);
  ctx.lineTo(w / 2 - 18, y + boxH);
  ctx.lineTo(x + r, y + boxH);
  ctx.quadraticCurveTo(x, y + boxH, x, y + boxH - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();

  ctx.fillStyle = '#fffdf7';
  ctx.fill();
  ctx.restore();

  // Crisp dark comic outline
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#1e293b';
  ctx.stroke();

  // Text
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, y + boxH / 2 + 1, boxW - 32);
}

// Coffee station tucked cleanly beside the hall entrance against the Biuro wall (out of driving lane)
const COFFEE_STATION_X = 1.15;
const COFFEE_STATION_Z = 9.95;
const COFFEE_STAND_X = 1.15;
const COFFEE_STAND_Z = 9.15;

const OUTDOOR_SPOTS: PatrolWaypoint[] = [
  { x: -8.5, z: 22.0, pauseSec: 2.0 },
  { x: -11.0, z: 45.0, pauseSec: 3.0 },
  { x: -27.0, z: 46.0, pauseSec: 3.2 },
  { x: -11.0, z: 62.0, pauseSec: 1.8 },
  { x: -6.5, z: 73.5, pauseSec: 2.8 },
  { x: -8.0, z: 34.0, pauseSec: 1.6 },
  { x: -8.2, z: -8.5, pauseSec: 2.6 },
  { x: -6.5, z: -22.0, pauseSec: 2.4 },
  { x: -16.0, z: 18.0, pauseSec: 2.2 },
  { x: -22.0, z: 38.0, pauseSec: 2.5 },
];

const INDOOR_CORRIDOR_SPOTS: PatrolWaypoint[] = [
  { x: 5.5, z: 7.25, pauseSec: 2.4, requiresGateOpen: true },
  { x: 11.5, z: 7.25, pauseSec: 2.8, requiresGateOpen: true },
  { x: 17.0, z: 7.25, pauseSec: 2.6, requiresGateOpen: true },
];

function shuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Builds a fresh randomized patrol route that ALWAYS starts by heading for coffee near the entrance */
function buildRandomizedRoute(): PatrolWaypoint[] {
  const outdoor = shuffle(OUTDOOR_SPOTS);
  const indoor = shuffle(INDOOR_CORRIDOR_SPOTS);

  const route: PatrolWaypoint[] = [
    // 1. Approach gate and walk inside for morning coffee!
    { x: -4.2, z: 7.25, pauseSec: 0.3 },
    { x: 1.15, z: 7.55, pauseSec: 0.2, requiresGateOpen: true },
    {
      x: COFFEE_STAND_X,
      z: COFFEE_STAND_Z,
      pauseSec: 2.8,
      requiresGateOpen: true,
      isCoffee: true,
      faceYaw: 0, // Faces +Z directly at the coffee machine
    },
    // 2. Stroll through a random indoor corridor spot in red slippers with coffee
    indoor[0],
    // 3. Exit smoothly through the gate back onto the plaza
    { x: 1.15, z: 7.25, pauseSec: 0.2, requiresGateOpen: true },
    { x: -5.5, z: 7.25, pauseSec: 0.3 },
    // 4. Randomized outdoor tour across the Smardzów complex
    ...outdoor.slice(0, 5),
    // 5. Return to hall for another stroll / coffee refill
    { x: -5.5, z: 7.25, pauseSec: 0.3 },
    { x: 1.15, z: 7.55, pauseSec: 0.2, requiresGateOpen: true },
    {
      x: COFFEE_STAND_X,
      z: COFFEE_STAND_Z,
      pauseSec: 2.8,
      requiresGateOpen: true,
      isCoffee: true,
      faceYaw: 0,
    },
    indoor[1],
    { x: 1.15, z: 7.25, pauseSec: 0.2, requiresGateOpen: true },
    { x: -5.5, z: 7.25, pauseSec: 0.3 },
    ...outdoor.slice(5),
  ];

  return route;
}

/** 3D Workshop Coffee Station & Espresso Machine placed near the hall entrance */
const CoffeeStation: React.FC = React.memo(() => (
  <group position={[COFFEE_STATION_X, HALL_ELEVATION, COFFEE_STATION_Z]}>
    {/* Compact dark-steel & oak workshop cabinet */}
    <mesh position={[0, 0.43, 0]} castShadow receiveShadow>
      <boxGeometry args={[0.74, 0.86, 0.46]} />
      <meshStandardMaterial color="#1f242d" roughness={0.78} metalness={0.22} />
    </mesh>
    {/* Warm wood countertop */}
    <mesh position={[0, 0.88, 0]} castShadow receiveShadow>
      <boxGeometry args={[0.8, 0.045, 0.52]} />
      <meshStandardMaterial color="#8c6239" roughness={0.62} metalness={0.05} />
    </mesh>
    {/* Cabinet front drawer lines & metal handles */}
    <mesh position={[0, 0.66, -0.236]}>
      <boxGeometry args={[0.16, 0.018, 0.018]} />
      <meshStandardMaterial color="#94a3b8" metalness={0.75} roughness={0.3} />
    </mesh>
    <mesh position={[0, 0.34, -0.236]}>
      <boxGeometry args={[0.16, 0.018, 0.018]} />
      <meshStandardMaterial color="#94a3b8" metalness={0.75} roughness={0.3} />
    </mesh>

    {/* Espresso Machine body (facing -Z toward the corridor) */}
    <group position={[-0.08, 0.902, 0.02]}>
      {/* Main matte-black housing */}
      <mesh position={[0, 0.19, 0.04]} castShadow>
        <boxGeometry args={[0.32, 0.38, 0.28]} />
        <meshStandardMaterial color="#161920" roughness={0.42} metalness={0.45} />
      </mesh>
      {/* Brushed stainless-steel front fascia */}
      <mesh position={[0, 0.26, -0.105]}>
        <boxGeometry args={[0.29, 0.14, 0.04]} />
        <meshStandardMaterial color="#cbd5e1" roughness={0.25} metalness={0.85} />
      </mesh>
      {/* Drip tray base */}
      <mesh position={[0, 0.025, -0.09]}>
        <boxGeometry args={[0.3, 0.05, 0.14]} />
        <meshStandardMaterial color="#272d38" roughness={0.5} metalness={0.5} />
      </mesh>
      {/* Stainless drip grate */}
      <mesh position={[0, 0.052, -0.1]}>
        <boxGeometry args={[0.26, 0.008, 0.1]} />
        <meshStandardMaterial color="#94a3b8" roughness={0.3} metalness={0.82} />
      </mesh>
      {/* Brew head + portafilter handle */}
      <mesh position={[0, 0.18, -0.115]}>
        <cylinderGeometry args={[0.036, 0.032, 0.036, 14]} />
        <meshStandardMaterial color="#cbd5e1" roughness={0.25} metalness={0.85} />
      </mesh>
      <mesh position={[0.04, 0.175, -0.17]} rotation={[Math.PI / 2, 0, -0.35]}>
        <cylinderGeometry args={[0.01, 0.012, 0.11, 10]} />
        <meshStandardMaterial color="#111318" roughness={0.55} />
      </mesh>
      {/* Coffee bean hopper on top */}
      <mesh position={[0, 0.44, 0.04]}>
        <cylinderGeometry args={[0.075, 0.045, 0.12, 16]} />
        <meshStandardMaterial color="#3b2618" roughness={0.45} metalness={0.1} />
      </mesh>
      {/* Glowing green "READY" power LED */}
      <mesh position={[-0.1, 0.28, -0.128]}>
        <sphereGeometry args={[0.009, 8, 8]} />
        <meshBasicMaterial color="#22c55e" />
      </mesh>
      {/* Amber brew indicator LED */}
      <mesh position={[-0.07, 0.28, -0.128]}>
        <sphereGeometry args={[0.009, 8, 8]} />
        <meshBasicMaterial color="#f59e0b" />
      </mesh>
    </group>

    {/* Stack of spare ceramic mugs beside the espresso machine */}
    <group position={[0.22, 0.902, -0.02]}>
      <mesh position={[0, 0.045, 0]} castShadow>
        <cylinderGeometry args={[0.038, 0.034, 0.09, 14]} />
        <meshStandardMaterial color="#f1f5f9" roughness={0.35} />
      </mesh>
      <mesh position={[0.09, 0.045, 0.04]} castShadow>
        <cylinderGeometry args={[0.038, 0.034, 0.09, 14]} />
        <meshStandardMaterial color="#dc2626" roughness={0.35} />
      </mesh>
    </group>
  </group>
));

interface PanJanekProps {
  gateOpen: boolean;
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
}

/**
 * Autonomous NPC "Pan Janek":
 * - Smooth, rounded 3D character matching the reference sheet (black cap, thick mustache,
 *   silver side hair, dark long-sleeve shirt, denim overalls with brass buckles, wrench & rag).
 * - Swaps from black work boots to RED SLIPPERS ("czerwone kapcie") whenever inside the hall!
 * - Randomized patrol routes every session, always heading for coffee near the entrance early,
 *   then walking with a steaming coffee mug in hand for 30 seconds.
 * - Only dodges ACTUALLY MOVING cars (never gets stuck on parked cars in the hall).
 */
export const PanJanek: React.FC<PanJanekProps> = React.memo(({ gateOpen, carGroupRefs }) => {
  const rootRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const rightForearmRef = useRef<THREE.Group>(null);
  const coffeeMugRef = useRef<THREE.Group>(null);
  const steamRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Group>(null);
  const rightLegRef = useRef<THREE.Group>(null);
  const leftBootRef = useRef<THREE.Group>(null);
  const rightBootRef = useRef<THREE.Group>(null);
  const leftSlipperRef = useRef<THREE.Group>(null);
  const rightSlipperRef = useRef<THREE.Group>(null);
  const bubbleSpriteRef = useRef<THREE.Sprite>(null);

  const gateOpenRef = useRef(gateOpen);
  gateOpenRef.current = gateOpen;

  // Reusable canvas & texture for Pan Janek's 10-second speech bubble
  const speechBubble = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 144;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    return { canvas, texture };
  }, []);

  React.useEffect(() => {
    return () => {
      speechBubble.texture.dispose();
    };
  }, [speechBubble]);

  // Randomized start position outside the entrance & randomized patrol route per page load
  const initialSetup = useMemo(() => {
    const startX = -5.2 - Math.random() * 4.5;
    const startZ = 4.0 + Math.random() * 6.5;
    return {
      startX,
      startZ,
      route: buildRandomizedRoute(),
    };
  }, []);

  // Track previous car positions to distinguish MOVING cars from PARKED cars
  const prevCarPosRef = useRef<Record<string, { x: number; z: number }>>({});

  // Mutable 60 FPS AI state (zero React re-renders)
  const ai = useRef({
    x: initialSetup.startX,
    z: initialSetup.startZ,
    rotY: Math.PI / 2,
    route: initialSetup.route,
    waypointIdx: 0,
    pauseTimer: 0.6,
    coffeeTimer: 0,
    speechTimer: 0,
    lastQuoteIdx: -1,
    walkPhase: 0,
    idlePhase: 0,
    dodging: false,
    inSlippers: false,
    pauseFaceYaw: null as number | null,
  });

  // Shared materials
  const mats = useMemo(() => {
    return {
      skin: new THREE.MeshStandardMaterial({ color: '#e5ae87', roughness: 0.68, metalness: 0.02 }),
      skinBlush: new THREE.MeshStandardMaterial({ color: '#d99873', roughness: 0.72, metalness: 0.02 }),
      cap: new THREE.MeshStandardMaterial({ color: '#1d2026', roughness: 0.76, metalness: 0.06 }),
      hair: new THREE.MeshStandardMaterial({ color: '#c4cad2', roughness: 0.82, metalness: 0.02 }),
      mustache: new THREE.MeshStandardMaterial({ color: '#3b3d42', roughness: 0.82, metalness: 0.02 }),
      eyeWhite: new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.3 }),
      eyeIris: new THREE.MeshStandardMaterial({ color: '#14171c', roughness: 0.25 }),
      shirt: new THREE.MeshStandardMaterial({ color: '#24282f', roughness: 0.82, metalness: 0.04 }),
      denim: new THREE.MeshStandardMaterial({ color: '#3a5a85', roughness: 0.82, metalness: 0.04 }),
      denimPocket: new THREE.MeshStandardMaterial({ color: '#314c72', roughness: 0.85, metalness: 0.04 }),
      denimCuff: new THREE.MeshStandardMaterial({ color: '#6e89ad', roughness: 0.84, metalness: 0.03 }),
      brass: new THREE.MeshStandardMaterial({ color: '#cfa34e', roughness: 0.3, metalness: 0.8 }),
      boot: new THREE.MeshStandardMaterial({ color: '#22252a', roughness: 0.72, metalness: 0.08 }),
      sole: new THREE.MeshStandardMaterial({ color: '#121417', roughness: 0.92 }),
      slipperRed: new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.85, metalness: 0.02 }),
      slipperTrim: new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.92 }),
      slipperSole: new THREE.MeshStandardMaterial({ color: '#450a0a', roughness: 0.9 }),
      wrench: new THREE.MeshStandardMaterial({ color: '#bcc6d0', roughness: 0.26, metalness: 0.84 }),
      rag: new THREE.MeshStandardMaterial({ color: '#d4cab8', roughness: 0.92 }),
      mugCeramic: new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.3, metalness: 0.05 }),
      coffeeLiquid: new THREE.MeshStandardMaterial({ color: '#3b1e0e', roughness: 0.22, metalness: 0.1 }),
      steam: new THREE.MeshBasicMaterial({ color: '#f8fafc', transparent: true, opacity: 0.42 }),
    };
  }, []);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    if (dt <= 0) return;
    const root = rootRef.current;
    if (!root) return;

    const st = ai.current;
    st.idlePhase += dt;
    if (st.coffeeTimer > 0) {
      st.coffeeTimer = Math.max(0, st.coffeeTimer - dt);
    }

    // 1. Detect ONLY ACTUALLY MOVING cars (speed > 0.6 m/s) so parked cars in the hall never block Pan Janek!
    let dodgeX = 0;
    let dodgeZ = 0;
    let nearestMovingDistSq = 11.0; // ~3.3 m awareness radius for moving vehicles
    const cars = carGroupRefs.current;
    const prevMap = prevCarPosRef.current;

    for (const id in cars) {
      const grp = cars[id];
      if (!grp) continue;
      const cx = grp.position.x;
      const cz = grp.position.z;
      const prev = prevMap[id];
      let isCarMoving = false;
      if (prev) {
        const moveDist = Math.hypot(cx - prev.x, cz - prev.z);
        isCarMoving = moveDist / dt > 0.6;
        prev.x = cx;
        prev.z = cz;
      } else {
        prevMap[id] = { x: cx, z: cz };
      }

      if (!isCarMoving) continue;

      const dx = st.x - cx;
      const dz = st.z - cz;
      const dSq = dx * dx + dz * dz;
      if (dSq < nearestMovingDistSq && dSq > 0.01) {
        nearestMovingDistSq = dSq;
        const d = Math.sqrt(dSq);
        dodgeX = dx / d;
        dodgeZ = dz / d;
      }
    }

    let isMoving = false;
    let moveSpeed = 1.45;

    if (nearestMovingDistSq < 11.0) {
      // Step briskly out of the moving car's way
      st.dodging = true;
      st.speechTimer = 0;
      moveSpeed = 2.45;
      const nx = st.x + dodgeX * moveSpeed * dt;
      const nz = st.z + dodgeZ * moveSpeed * dt;
      if (nx > -48 && nx < 22 && nz > -50 && nz < 82) {
        st.x = nx;
        st.z = nz;
      }
      const targetYaw = Math.atan2(dodgeX, dodgeZ);
      const diff = Math.atan2(Math.sin(targetYaw - st.rotY), Math.cos(targetYaw - st.rotY));
      st.rotY += diff * Math.min(1, dt * 8);
      isMoving = true;
    } else {
      st.dodging = false;

      // Skip indoor waypoints if the hall gate is closed (unless Pan Janek is already inside)
      const currentlyInside = st.x >= 0 && st.x <= HALL.LENGTH && st.z >= 0 && st.z <= HALL.WIDTH;
      let wp = st.route[st.waypointIdx];
      let guard = 0;
      while (wp.requiresGateOpen && !gateOpenRef.current && !currentlyInside && guard < st.route.length) {
        st.waypointIdx = (st.waypointIdx + 1) % st.route.length;
        wp = st.route[st.waypointIdx];
        guard += 1;
      }

      if (st.pauseTimer > 0) {
        st.pauseTimer -= dt;
        if (st.pauseFaceYaw !== null) {
          const diff = Math.atan2(Math.sin(st.pauseFaceYaw - st.rotY), Math.cos(st.pauseFaceYaw - st.rotY));
          st.rotY += diff * Math.min(1, dt * 6);
        }
      } else {
        st.pauseFaceYaw = null;
        const dx = wp.x - st.x;
        const dz = wp.z - st.z;
        const dist = Math.hypot(dx, dz);

        if (dist < 0.32) {
          // Arrived at waypoint!
          const isRealStop = wp.pauseSec >= 1.0;
          if (isRealStop) {
            // Stop for 10 seconds and show a random classic Pan Janek quote bubble!
            st.pauseTimer = 10.0;
            st.speechTimer = 10.0;
            let qIdx = Math.floor(Math.random() * PAN_JANEK_QUOTES.length);
            if (qIdx === st.lastQuoteIdx) {
              qIdx = (qIdx + 1) % PAN_JANEK_QUOTES.length;
            }
            st.lastQuoteIdx = qIdx;
            drawSpeechBubble(speechBubble.canvas, PAN_JANEK_QUOTES[qIdx]);
            speechBubble.texture.needsUpdate = true;
          } else {
            st.pauseTimer = wp.pauseSec;
          }
          st.pauseFaceYaw = wp.faceYaw ?? null;
          if (wp.isCoffee) {
            // 10s stop at the coffee station + 30s walking with the steaming coffee mug!
            st.coffeeTimer = 40.0;
          }
          st.waypointIdx += 1;
          if (st.waypointIdx >= st.route.length) {
            st.route = buildRandomizedRoute();
            st.waypointIdx = 0;
          }
        } else {
          const step = Math.min(dist, moveSpeed * dt);
          st.x += (dx / dist) * step;
          st.z += (dz / dist) * step;

          const targetYaw = Math.atan2(dx, dz);
          const diff = Math.atan2(Math.sin(targetYaw - st.rotY), Math.cos(targetYaw - st.rotY));
          st.rotY += diff * Math.min(1, dt * 5.8);
          isMoving = true;
        }
      }
    }

    // 2. Ground-following height (walks smoothly up/down the 80 cm hall ramp)
    const groundY = getGroundY(st.x, st.z);
    root.position.set(st.x, groundY, st.z);
    root.rotation.y = st.rotY;

    // 3. Footwear swap: RED SLIPPERS inside the hall, BLACK WORK BOOTS outside!
    const insideHall = st.x >= 0.0 && st.x <= HALL.LENGTH && st.z >= 0.0 && st.z <= HALL.WIDTH;
    if (insideHall !== st.inSlippers) {
      st.inSlippers = insideHall;
      if (leftBootRef.current) leftBootRef.current.visible = !insideHall;
      if (rightBootRef.current) rightBootRef.current.visible = !insideHall;
      if (leftSlipperRef.current) leftSlipperRef.current.visible = insideHall;
      if (rightSlipperRef.current) rightSlipperRef.current.visible = insideHall;
    }

    // 4. Coffee mug visibility & gentle rising steam animation
    const holdingCoffee = st.coffeeTimer > 0;
    if (coffeeMugRef.current) {
      coffeeMugRef.current.visible = holdingCoffee;
    }
    if (steamRef.current && holdingCoffee) {
      steamRef.current.position.y = 0.065 + ((st.idlePhase * 0.08) % 0.045);
      steamRef.current.rotation.y = st.idlePhase * 1.4;
    }

    // 4b. Speech bubble timer (10s while stopped, smooth pop-in & fade-out)
    if (st.speechTimer > 0) {
      st.speechTimer = Math.max(0, st.speechTimer - dt);
    }
    if (bubbleSpriteRef.current) {
      const showBubble = st.speechTimer > 0 && !isMoving;
      bubbleSpriteRef.current.visible = showBubble;
      if (showBubble) {
        const elapsed = 10.0 - st.speechTimer;
        const popIn = Math.min(1, elapsed / 0.22);
        const popOut = Math.min(1, st.speechTimer / 0.25);
        const s = popIn * popOut;
        bubbleSpriteRef.current.scale.set(2.35 * s, 0.53 * s, 1);
      }
    }

    // 5. Smooth articulated walk / idle / coffee-holding / dodge animation
    if (isMoving) {
      st.walkPhase += dt * (st.dodging ? 11.5 : 7.2);
      const swing = Math.sin(st.walkPhase);
      const bob = Math.abs(Math.cos(st.walkPhase)) * 0.028;

      if (bodyRef.current) {
        bodyRef.current.position.y = bob;
        bodyRef.current.rotation.z = swing * 0.028;
      }
      if (leftLegRef.current) leftLegRef.current.rotation.x = swing * 0.5;
      if (rightLegRef.current) rightLegRef.current.rotation.x = -swing * 0.5;

      if (st.dodging) {
        if (leftArmRef.current) {
          leftArmRef.current.rotation.x = -0.75 + swing * 0.22;
          leftArmRef.current.rotation.z = 0.38;
        }
        if (rightArmRef.current) {
          rightArmRef.current.rotation.x = holdingCoffee ? -0.45 : -0.75 - swing * 0.22;
          rightArmRef.current.rotation.z = holdingCoffee ? -0.14 : -0.38;
        }
      } else {
        if (leftArmRef.current) {
          leftArmRef.current.rotation.x = -swing * 0.4;
          leftArmRef.current.rotation.z = 0.08;
        }
        if (rightArmRef.current) {
          if (holdingCoffee) {
            // Keep right arm steady & slightly raised so he doesn't spill his coffee!
            rightArmRef.current.rotation.x = -0.32 + swing * 0.05;
            rightArmRef.current.rotation.z = -0.06;
          } else {
            rightArmRef.current.rotation.x = swing * 0.4;
            rightArmRef.current.rotation.z = -0.08;
          }
        }
      }
      if (rightForearmRef.current) {
        const targetElbow = holdingCoffee ? -1.15 : -0.14;
        rightForearmRef.current.rotation.x +=
          (targetElbow - rightForearmRef.current.rotation.x) * Math.min(1, dt * 10);
      }
      if (headRef.current) {
        headRef.current.rotation.y *= 0.88;
      }
    } else {
      const relax = Math.min(1, dt * 8);
      if (bodyRef.current) {
        bodyRef.current.position.y = Math.sin(st.idlePhase * 2.1) * 0.007;
        bodyRef.current.rotation.z *= 1 - relax;
      }
      if (leftLegRef.current) leftLegRef.current.rotation.x *= 1 - relax;
      if (rightLegRef.current) rightLegRef.current.rotation.x *= 1 - relax;
      if (leftArmRef.current) {
        leftArmRef.current.rotation.x *= 1 - relax;
        leftArmRef.current.rotation.z += (0.09 - leftArmRef.current.rotation.z) * relax;
      }
      if (rightArmRef.current) {
        const targetX = holdingCoffee ? -0.38 : 0;
        rightArmRef.current.rotation.x += (targetX - rightArmRef.current.rotation.x) * relax;
        rightArmRef.current.rotation.z += (-0.08 - rightArmRef.current.rotation.z) * relax;
      }
      if (rightForearmRef.current) {
        const targetElbow = holdingCoffee ? -1.18 : -0.12;
        rightForearmRef.current.rotation.x += (targetElbow - rightForearmRef.current.rotation.x) * relax;
      }
      if (headRef.current) {
        headRef.current.rotation.y =
          st.pauseFaceYaw !== null ? Math.sin(st.idlePhase * 1.4) * 0.14 : Math.sin(st.idlePhase * 1.1) * 0.42;
      }
    }
  });

  return (
    <>
      {/* 3D Coffee Machine Station right inside the hall entrance */}
      <CoffeeStation />

      {/* Pan Janek NPC */}
      <group ref={rootRef} position={[initialSetup.startX, 0, initialSetup.startZ]}>
        <SpriteLabel position={[0, 2.08, 0]} text="Pan Janek" subtext="Mechanik" height={0.42} />

        {/* Comic speech bubble above head (visible for 10s when stopped) */}
        <sprite ref={bubbleSpriteRef} position={[0, 2.58, 0]} scale={[2.35, 0.53, 1]} visible={false}>
          <spriteMaterial map={speechBubble.texture} transparent depthTest={false} />
        </sprite>

        <group ref={bodyRef}>
          {/* ==================== LEGS, WORK BOOTS & RED HALL SLIPPERS ==================== */}
          {/* Left Leg (+X) */}
          <group ref={leftLegRef} position={[0.122, 0.78, 0]}>
            {/* Smooth rounded thigh & calf */}
            <mesh position={[0, -0.18, 0]} castShadow material={mats.denim}>
              <capsuleGeometry args={[0.102, 0.24, 8, 16]} />
            </mesh>
            <mesh position={[0, -0.46, 0]} castShadow material={mats.denim}>
              <capsuleGeometry args={[0.09, 0.24, 8, 16]} />
            </mesh>
            {/* Rounded rolled denim cuff */}
            <mesh position={[0, -0.635, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow material={mats.denimCuff}>
              <torusGeometry args={[0.088, 0.022, 10, 18]} />
            </mesh>
            <mesh position={[0, -0.635, 0]} castShadow material={mats.denimCuff}>
              <cylinderGeometry args={[0.094, 0.094, 0.055, 16]} />
            </mesh>

            {/* Black Work Boot (visible outdoors) */}
            <group ref={leftBootRef}>
              <mesh position={[0, -0.71, 0.01]} castShadow material={mats.boot}>
                <cylinderGeometry args={[0.078, 0.084, 0.1, 14]} />
              </mesh>
              <mesh position={[0, -0.725, 0.068]} rotation={[Math.PI / 2, 0, 0]} castShadow material={mats.boot}>
                <capsuleGeometry args={[0.062, 0.1, 8, 14]} />
              </mesh>
              <mesh position={[0, -0.768, 0.042]} rotation={[Math.PI / 2, 0, 0]} material={mats.sole}>
                <capsuleGeometry args={[0.068, 0.125, 6, 14]} />
              </mesh>
            </group>

            {/* Red House Slipper / Czerwony Kapeć (visible inside the hall!) */}
            <group ref={leftSlipperRef} visible={false}>
              {/* Cozy red upper */}
              <mesh position={[0, -0.735, 0.055]} rotation={[Math.PI / 2, 0, 0]} castShadow material={mats.slipperRed}>
                <capsuleGeometry args={[0.064, 0.12, 8, 14]} />
              </mesh>
              {/* Soft cream fluffy cuff rim */}
              <mesh position={[0, -0.705, 0.005]} rotation={[Math.PI / 2, 0, 0]} material={mats.slipperTrim}>
                <torusGeometry args={[0.062, 0.016, 8, 16]} />
              </mesh>
              {/* Flat dark-red slipper sole */}
              <mesh position={[0, -0.77, 0.052]} rotation={[Math.PI / 2, 0, 0]} material={mats.slipperSole}>
                <capsuleGeometry args={[0.066, 0.125, 6, 14]} />
              </mesh>
            </group>
          </group>

          {/* Right Leg (-X) */}
          <group ref={rightLegRef} position={[-0.122, 0.78, 0]}>
            <mesh position={[0, -0.18, 0]} castShadow material={mats.denim}>
              <capsuleGeometry args={[0.102, 0.24, 8, 16]} />
            </mesh>
            <mesh position={[0, -0.46, 0]} castShadow material={mats.denim}>
              <capsuleGeometry args={[0.09, 0.24, 8, 16]} />
            </mesh>
            <mesh position={[0, -0.635, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow material={mats.denimCuff}>
              <torusGeometry args={[0.088, 0.022, 10, 18]} />
            </mesh>
            <mesh position={[0, -0.635, 0]} castShadow material={mats.denimCuff}>
              <cylinderGeometry args={[0.094, 0.094, 0.055, 16]} />
            </mesh>

            {/* Black Work Boot (visible outdoors) */}
            <group ref={rightBootRef}>
              <mesh position={[0, -0.71, 0.01]} castShadow material={mats.boot}>
                <cylinderGeometry args={[0.078, 0.084, 0.1, 14]} />
              </mesh>
              <mesh position={[0, -0.725, 0.068]} rotation={[Math.PI / 2, 0, 0]} castShadow material={mats.boot}>
                <capsuleGeometry args={[0.062, 0.1, 8, 14]} />
              </mesh>
              <mesh position={[0, -0.768, 0.042]} rotation={[Math.PI / 2, 0, 0]} material={mats.sole}>
                <capsuleGeometry args={[0.068, 0.125, 6, 14]} />
              </mesh>
            </group>

            {/* Red House Slipper / Czerwony Kapeć (visible inside the hall!) */}
            <group ref={rightSlipperRef} visible={false}>
              <mesh position={[0, -0.735, 0.055]} rotation={[Math.PI / 2, 0, 0]} castShadow material={mats.slipperRed}>
                <capsuleGeometry args={[0.064, 0.12, 8, 14]} />
              </mesh>
              <mesh position={[0, -0.705, 0.005]} rotation={[Math.PI / 2, 0, 0]} material={mats.slipperTrim}>
                <torusGeometry args={[0.062, 0.016, 8, 16]} />
              </mesh>
              <mesh position={[0, -0.77, 0.052]} rotation={[Math.PI / 2, 0, 0]} material={mats.slipperSole}>
                <capsuleGeometry args={[0.066, 0.125, 6, 14]} />
              </mesh>
            </group>
          </group>

          {/* ==================== SMOOTH ORGANIC TORSO & DENIM OVERALLS ==================== */}
          {/* Rounded denim hips / waist */}
          <mesh position={[0, 0.86, 0]} scale={[1.18, 0.78, 0.85]} castShadow material={mats.denim}>
            <sphereGeometry args={[0.21, 18, 14]} />
          </mesh>
          {/* Upper chest in dark charcoal long-sleeve shirt */}
          <mesh position={[0, 1.18, -0.005]} scale={[1.12, 1.0, 0.82]} castShadow material={mats.shirt}>
            <capsuleGeometry args={[0.205, 0.18, 10, 18]} />
          </mesh>
          {/* Friendly stout mechanic belly in denim overalls */}
          <mesh position={[0, 1.02, 0.045]} scale={[1.08, 0.96, 0.88]} castShadow material={mats.denim}>
            <sphereGeometry args={[0.215, 18, 14]} />
          </mesh>
          {/* Curved front denim bib */}
          <mesh position={[0, 1.15, 0.125]} scale={[1.0, 1.05, 0.45]} castShadow material={mats.denim}>
            <capsuleGeometry args={[0.145, 0.11, 8, 16]} />
          </mesh>
          {/* Chest bib pocket + brass button */}
          <mesh position={[0, 1.16, 0.192]} material={mats.denimPocket}>
            <boxGeometry args={[0.165, 0.115, 0.022]} />
          </mesh>
          <mesh position={[0, 1.205, 0.205]} rotation={[Math.PI / 2, 0, 0]} material={mats.brass}>
            <cylinderGeometry args={[0.011, 0.011, 0.009, 12]} />
          </mesh>

          {/* Back overalls panel */}
          <mesh position={[0, 1.05, -0.12]} scale={[1.05, 0.92, 0.45]} castShadow material={mats.denim}>
            <capsuleGeometry args={[0.155, 0.08, 8, 16]} />
          </mesh>
          {/* Two back pockets */}
          {[-0.095, 0.095].map((px, i) => (
            <mesh key={i} position={[px, 0.88, -0.175]} material={mats.denimPocket}>
              <boxGeometry args={[0.105, 0.11, 0.018]} />
            </mesh>
          ))}

          {/* Overalls shoulder straps + brass buckles + Y-back */}
          {[-0.12, 0.12].map((sx, idx) => (
            <group key={idx}>
              <mesh position={[sx, 1.32, 0.132]} rotation={[0.24, 0, 0]} material={mats.denim}>
                <capsuleGeometry args={[0.026, 0.15, 6, 10]} />
              </mesh>
              <mesh position={[sx, 1.29, 0.154]} material={mats.brass}>
                <boxGeometry args={[0.056, 0.038, 0.018]} />
              </mesh>
              <mesh position={[sx, 1.395, 0.0]} rotation={[Math.PI / 2, 0, 0]} material={mats.denim}>
                <capsuleGeometry args={[0.026, 0.21, 6, 10]} />
              </mesh>
              <mesh
                position={[sx * 0.65, 1.27, -0.15]}
                rotation={[-0.18, 0, sx > 0 ? 0.3 : -0.3]}
                material={mats.denim}
              >
                <capsuleGeometry args={[0.025, 0.2, 6, 10]} />
              </mesh>
            </group>
          ))}

          {/* Chrome open-end wrench sticking out of back-right pocket */}
          <group position={[-0.125, 0.92, -0.19]} rotation={[0.15, 0.08, -0.22]}>
            <mesh material={mats.wrench}>
              <capsuleGeometry args={[0.011, 0.14, 6, 10]} />
            </mesh>
            <mesh position={[0, 0.095, 0]} material={mats.wrench}>
              <torusGeometry args={[0.023, 0.0085, 8, 14, Math.PI * 1.45]} />
            </mesh>
          </group>

          {/* Soft beige shop rag tucked in left hip pocket */}
          <mesh position={[0.22, 0.82, -0.05]} rotation={[0.14, 0, -0.18]} scale={[0.55, 1.1, 0.9]} castShadow material={mats.rag}>
            <capsuleGeometry args={[0.055, 0.12, 8, 12]} />
          </mesh>

          {/* ==================== SMOOTH ARTICULATED ARMS & HANDS ==================== */}
          {/* Left Arm (+X) */}
          <group ref={leftArmRef} position={[0.275, 1.32, 0]} rotation={[0, 0, 0.09]}>
            {/* Rounded shoulder cap */}
            <mesh castShadow material={mats.shirt}>
              <sphereGeometry args={[0.082, 14, 12]} />
            </mesh>
            {/* Upper arm + forearm */}
            <mesh position={[0.02, -0.14, 0]} castShadow material={mats.shirt}>
              <capsuleGeometry args={[0.068, 0.16, 8, 14]} />
            </mesh>
            <mesh position={[0.025, -0.33, 0.02]} rotation={[-0.12, 0, 0]} castShadow material={mats.shirt}>
              <capsuleGeometry args={[0.056, 0.16, 8, 14]} />
            </mesh>
            {/* Rounded hand */}
            <mesh position={[0.025, -0.465, 0.035]} scale={[0.85, 1.15, 0.9]} castShadow material={mats.skin}>
              <sphereGeometry args={[0.048, 12, 10]} />
            </mesh>
          </group>

          {/* Right Arm (-X, bends smoothly to hold steaming coffee mug!) */}
          <group ref={rightArmRef} position={[-0.275, 1.32, 0]} rotation={[0, 0, -0.09]}>
            <mesh castShadow material={mats.shirt}>
              <sphereGeometry args={[0.082, 14, 12]} />
            </mesh>
            <mesh position={[-0.02, -0.14, 0]} castShadow material={mats.shirt}>
              <capsuleGeometry args={[0.068, 0.16, 8, 14]} />
            </mesh>

            {/* Articulated elbow / forearm pivot */}
            <group ref={rightForearmRef} position={[-0.02, -0.25, 0]} rotation={[-0.12, 0, 0]}>
              <mesh position={[0, -0.09, 0]} castShadow material={mats.shirt}>
                <capsuleGeometry args={[0.056, 0.15, 8, 14]} />
              </mesh>
              {/* Rounded hand */}
              <mesh position={[0, -0.22, 0.01]} scale={[0.85, 1.15, 0.9]} castShadow material={mats.skin}>
                <sphereGeometry args={[0.048, 12, 10]} />
              </mesh>

              {/* Steaming Ceramic Coffee Mug (visible for 30s after visiting coffee machine!) */}
              <group ref={coffeeMugRef} position={[0, -0.24, 0.04]} rotation={[1.55, 0, 0]} visible={false}>
                <mesh castShadow material={mats.mugCeramic}>
                  <cylinderGeometry args={[0.04, 0.036, 0.095, 16]} />
                </mesh>
                {/* Mug handle */}
                <mesh position={[0.042, 0, 0]} material={mats.mugCeramic}>
                  <torusGeometry args={[0.024, 0.007, 8, 14]} />
                </mesh>
                {/* Hot dark coffee inside */}
                <mesh position={[0, 0.042, 0]} material={mats.coffeeLiquid}>
                  <cylinderGeometry args={[0.035, 0.035, 0.008, 14]} />
                </mesh>
                {/* Gentle rising steam wisps */}
                <group ref={steamRef} position={[0, 0.07, 0]}>
                  <mesh position={[-0.01, 0, 0]} material={mats.steam}>
                    <sphereGeometry args={[0.014, 8, 8]} />
                  </mesh>
                  <mesh position={[0.012, 0.022, 0.005]} material={mats.steam}>
                    <sphereGeometry args={[0.018, 8, 8]} />
                  </mesh>
                </group>
              </group>
            </group>
          </group>

          {/* ==================== EXPRESSIVE ROUNDED HEAD, MUSTACHE & CAP ==================== */}
          <group ref={headRef} position={[0, 1.46, 0.02]}>
            {/* Neck */}
            <mesh position={[0, -0.02, 0]} material={mats.skin}>
              <cylinderGeometry args={[0.072, 0.088, 0.1, 14]} />
            </mesh>
            {/* Smooth oval head */}
            <mesh position={[0, 0.115, 0]} scale={[0.97, 1.07, 0.98]} castShadow material={mats.skin}>
              <sphereGeometry args={[0.136, 20, 16]} />
            </mesh>
            {/* Friendly cheeks & rounded chin */}
            <mesh position={[0.068, 0.09, 0.095]} scale={[0.9, 0.85, 0.75]} material={mats.skinBlush}>
              <sphereGeometry args={[0.042, 12, 10]} />
            </mesh>
            <mesh position={[-0.068, 0.09, 0.095]} scale={[0.9, 0.85, 0.75]} material={mats.skinBlush}>
              <sphereGeometry args={[0.042, 12, 10]} />
            </mesh>
            <mesh position={[0, 0.02, 0.065]} scale={[1.1, 0.8, 0.9]} material={mats.skin}>
              <sphereGeometry args={[0.068, 14, 12]} />
            </mesh>
            {/* Ears */}
            <mesh position={[0.132, 0.105, -0.008]} scale={[0.65, 1.15, 0.85]} material={mats.skin}>
              <sphereGeometry args={[0.032, 10, 10]} />
            </mesh>
            <mesh position={[-0.132, 0.105, -0.008]} scale={[0.65, 1.15, 0.85]} material={mats.skin}>
              <sphereGeometry args={[0.032, 10, 10]} />
            </mesh>
            {/* Silver-grey side & back hair */}
            <mesh position={[0, 0.125, -0.045]} scale={[1.04, 0.92, 0.96]} material={mats.hair}>
              <sphereGeometry args={[0.124, 16, 14]} />
            </mesh>
            <mesh position={[0.115, 0.135, 0.02]} material={mats.hair}>
              <sphereGeometry args={[0.034, 10, 10]} />
            </mesh>
            <mesh position={[-0.115, 0.135, 0.02]} material={mats.hair}>
              <sphereGeometry args={[0.034, 10, 10]} />
            </mesh>

            {/* Rounded nose */}
            <mesh position={[0, 0.105, 0.135]} scale={[1.05, 0.92, 1.05]} material={mats.skinBlush}>
              <sphereGeometry args={[0.025, 12, 10]} />
            </mesh>
            {/* Eyes (white sclera + dark pupils) */}
            {[-0.044, 0.044].map((ex, i) => (
              <group key={i} position={[ex, 0.136, 0.116]}>
                <mesh scale={[1.1, 0.85, 0.7]} material={mats.eyeWhite}>
                  <sphereGeometry args={[0.017, 10, 10]} />
                </mesh>
                <mesh position={[0, 0, 0.009]} material={mats.eyeIris}>
                  <sphereGeometry args={[0.01, 10, 10]} />
                </mesh>
              </group>
            ))}
            {/* Expressive arched grey eyebrows */}
            <mesh position={[0.046, 0.164, 0.122]} rotation={[0, 0, -0.14]} material={mats.hair}>
              <capsuleGeometry args={[0.008, 0.03, 6, 8]} />
            </mesh>
            <mesh position={[-0.046, 0.164, 0.122]} rotation={[0, 0, 0.14]} material={mats.hair}>
              <capsuleGeometry args={[0.008, 0.03, 6, 8]} />
            </mesh>

            {/* Iconic thick curved handlebar mustache (smooth capsules, zero boxy edges!) */}
            <mesh position={[0.026, 0.074, 0.132]} rotation={[0.12, 0.18, 1.32]} material={mats.mustache}>
              <capsuleGeometry args={[0.017, 0.048, 8, 12]} />
            </mesh>
            <mesh position={[-0.026, 0.074, 0.132]} rotation={[0.12, -0.18, -1.32]} material={mats.mustache}>
              <capsuleGeometry args={[0.017, 0.048, 8, 12]} />
            </mesh>
            <mesh position={[0, 0.078, 0.136]} material={mats.mustache}>
              <sphereGeometry args={[0.018, 10, 10]} />
            </mesh>

            {/* Black baseball cap (smooth dome + curved visor + top button + back strap) */}
            <mesh position={[0, 0.172, -0.005]} scale={[1.04, 0.88, 1.06]} castShadow material={mats.cap}>
              <sphereGeometry args={[0.142, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.56]} />
            </mesh>
            {/* Curved cap brim / visor */}
            <mesh position={[0, 0.175, 0.145]} rotation={[0.18, 0, 0]} scale={[1.05, 0.18, 1.05]} castShadow material={mats.cap}>
              <sphereGeometry args={[0.105, 16, 10]} />
            </mesh>
            {/* Cap top button */}
            <mesh position={[0, 0.296, -0.005]} material={mats.cap}>
              <sphereGeometry args={[0.014, 10, 10]} />
            </mesh>
            {/* Back adjustment strap */}
            <mesh position={[0, 0.175, -0.145]} material={mats.cap}>
              <boxGeometry args={[0.075, 0.02, 0.012]} />
            </mesh>
          </group>
        </group>
      </group>
    </>
  );
});
