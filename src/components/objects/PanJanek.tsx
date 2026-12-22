import React, { Suspense, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { HALL } from '../../types';
import { getGroundY, HALL_ELEVATION } from '../../utils/geometry';
import { IBL_HOLDER } from '../../utils/lighting';
import { requestShadowMapUpdate } from '../../utils/renderControl';
import { SpriteLabel } from '../ui/SpriteLabel';
import { GlbErrorBoundary } from './GlbCarModel';

const PAN_JANEK_MODEL_URL = '/models/mechanic_kolory.glb';
useGLTF.preload(PAN_JANEK_MODEL_URL);

type PanJanekAnimClip = 'Idle' | 'Walk' | 'Run' | 'Wave';

interface PanJanekAnimState {
  clip: PanJanekAnimClip;
  holdingCoffee: boolean;
  idlePhase: number;
}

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
    // 2. Stroll through a random indoor corridor spot with coffee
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

/** Builds the steaming ceramic coffee mug attached to Pan Janek's RightHand bone */
function createCoffeeMug(): {
  mugGroup: THREE.Group;
  steamGroup: THREE.Group;
  dispose: () => void;
} {
  const mugGroup = new THREE.Group();
  mugGroup.position.set(0, 0.06, 0.035);
  mugGroup.rotation.set(Math.PI / 2, 0, 0);
  mugGroup.visible = false;

  const mugCeramic = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.3, metalness: 0.05 });
  const coffeeLiquid = new THREE.MeshStandardMaterial({ color: '#3b1e0e', roughness: 0.22, metalness: 0.1 });
  const steamMat = new THREE.MeshBasicMaterial({ color: '#f8fafc', transparent: true, opacity: 0.42 });

  const bodyGeo = new THREE.CylinderGeometry(0.04, 0.036, 0.095, 16);
  const handleGeo = new THREE.TorusGeometry(0.024, 0.007, 8, 14);
  const liquidGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.008, 14);
  const steamGeo1 = new THREE.SphereGeometry(0.014, 8, 8);
  const steamGeo2 = new THREE.SphereGeometry(0.018, 8, 8);

  const body = new THREE.Mesh(bodyGeo, mugCeramic);
  body.castShadow = true;
  mugGroup.add(body);

  const handle = new THREE.Mesh(handleGeo, mugCeramic);
  handle.position.set(0.042, 0, 0);
  mugGroup.add(handle);

  const liquid = new THREE.Mesh(liquidGeo, coffeeLiquid);
  liquid.position.set(0, 0.042, 0);
  mugGroup.add(liquid);

  const steamGroup = new THREE.Group();
  steamGroup.position.set(0, 0.07, 0);
  const wisp1 = new THREE.Mesh(steamGeo1, steamMat);
  wisp1.position.set(-0.01, 0, 0);
  const wisp2 = new THREE.Mesh(steamGeo2, steamMat);
  wisp2.position.set(0.012, 0.022, 0.005);
  steamGroup.add(wisp1, wisp2);
  mugGroup.add(steamGroup);

  const dispose = () => {
    bodyGeo.dispose();
    handleGeo.dispose();
    liquidGeo.dispose();
    steamGeo1.dispose();
    steamGeo2.dispose();
    mugCeramic.dispose();
    coffeeLiquid.dispose();
    steamMat.dispose();
  };

  return { mugGroup, steamGroup, dispose };
}

interface PanJanekGlbModelProps {
  animStateRef: React.MutableRefObject<PanJanekAnimState>;
}

/** Rigged & animated GLB character model for Pan Janek (/models/mechanic_kolory.glb) */
const PanJanekGlbModel: React.FC<PanJanekGlbModelProps> = React.memo(({ animStateRef }) => {
  const { scene, animations } = useGLTF(PAN_JANEK_MODEL_URL);

  const { clonedScene, mixer, actions, stdMaterials, mugGroup, steamGroup, disposeMug } = useMemo(() => {
    const clone = cloneSkeleton(scene);
    const mats: THREE.MeshStandardMaterial[] = [];

    clone.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      // Prevent SkinnedMesh from disappearing near frustum edges during animation
      mesh.frustumCulled = false;

      const matList = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of matList) {
        const std = m as THREE.MeshStandardMaterial;
        if (std && std.isMeshStandardMaterial) {
          std.envMapIntensity = 0.45;
          mats.push(std);
        }
      }
    });

    const animMixer = new THREE.AnimationMixer(clone);
    const actionMap: Partial<Record<PanJanekAnimClip, THREE.AnimationAction>> = {};
    for (const clip of animations) {
      const name = clip.name as PanJanekAnimClip;
      if (name === 'Idle' || name === 'Walk' || name === 'Run' || name === 'Wave') {
        const action = animMixer.clipAction(clip);
        action.loop = THREE.LoopRepeat;
        if (name === 'Walk') action.timeScale = 1.05;
        if (name === 'Run') action.timeScale = 1.1;
        actionMap[name] = action;
      }
    }

    // Attach steaming coffee mug to the RightHand bone
    const mug = createCoffeeMug();
    const rightHand = clone.getObjectByName('RightHand');
    if (rightHand) {
      rightHand.add(mug.mugGroup);
    }

    return {
      clonedScene: clone,
      mixer: animMixer,
      actions: actionMap,
      stdMaterials: mats,
      mugGroup: mug.mugGroup,
      steamGroup: mug.steamGroup,
      disposeMug: mug.dispose,
    };
  }, [scene, animations]);

  const activeClipRef = useRef<PanJanekAnimClip | null>(null);
  const boundEnvRef = useRef<THREE.Texture | null>(null);

  useEffect(() => {
    const initialClip = animStateRef.current.clip;
    const initialAction = actions[initialClip] ?? actions.Idle;
    if (initialAction) {
      initialAction.reset().play();
      activeClipRef.current = initialClip;
    }
    requestShadowMapUpdate(2);

    return () => {
      mixer.stopAllAction();
      mixer.uncacheRoot(clonedScene);
      mugGroup.removeFromParent();
      disposeMug();
    };
  }, [actions, mixer, clonedScene, mugGroup, disposeMug, animStateRef]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    if (dt <= 0) return;

    // Bind baked IBL environment map when available so metallic parts reflect nicely
    const env = IBL_HOLDER.environment;
    if (env !== boundEnvRef.current) {
      boundEnvRef.current = env;
      for (const mat of stdMaterials) {
        if (mat.envMap === env) continue;
        const togglesDefine = (mat.envMap === null) !== (env === null);
        mat.envMap = env;
        if (togglesDefine) mat.needsUpdate = true;
      }
    }

    // Crossfade smoothly between Idle / Walk / Run / Wave clips
    const targetClip = animStateRef.current.clip;
    if (targetClip !== activeClipRef.current) {
      const prevAction = activeClipRef.current ? actions[activeClipRef.current] : undefined;
      const nextAction = actions[targetClip] ?? actions.Idle;
      if (nextAction) {
        if (prevAction && prevAction !== nextAction) {
          prevAction.fadeOut(0.22);
        }
        nextAction.reset().fadeIn(0.22).play();
        activeClipRef.current = targetClip;
      }
    }

    mixer.update(dt);

    // Toggle coffee mug visibility & rising steam wisps
    const holdingCoffee = animStateRef.current.holdingCoffee;
    if (mugGroup.visible !== holdingCoffee) {
      mugGroup.visible = holdingCoffee;
    }
    if (holdingCoffee) {
      const phase = animStateRef.current.idlePhase;
      steamGroup.position.y = 0.065 + ((phase * 0.08) % 0.045);
      steamGroup.rotation.y = phase * 1.4;
    }
  });

  return <primitive object={clonedScene} />;
});

interface PanJanekProps {
  gateOpen: boolean;
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
}

/**
 * Autonomous NPC "Pan Janek":
 * - Rigged & animated 3D mechanic model (/models/mechanic_kolory.glb) with Idle, Walk, Run & Wave clips.
 * - Randomized patrol routes every session, always heading for coffee near the entrance early,
 *   then walking with a steaming coffee mug in hand for 30 seconds.
 * - Only dodges ACTUALLY MOVING cars (never gets stuck on parked cars in the hall).
 */
export const PanJanek: React.FC<PanJanekProps> = React.memo(({ gateOpen, carGroupRefs }) => {
  const rootRef = useRef<THREE.Group>(null);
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

  useEffect(() => {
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

  // Shared animation state ref read by PanJanekGlbModel without React re-renders
  const animStateRef = useRef<PanJanekAnimState>({
    clip: 'Idle',
    holdingCoffee: false,
    idlePhase: 0,
  });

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
    waveTimer: 0,
    lastQuoteIdx: -1,
    idlePhase: 0,
    dodging: false,
    pauseFaceYaw: null as number | null,
  });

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
    if (st.waveTimer > 0) {
      st.waveTimer = Math.max(0, st.waveTimer - dt);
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
      // Run briskly out of the moving car's way
      st.dodging = true;
      st.speechTimer = 0;
      st.waveTimer = 0;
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
            if (!wp.isCoffee) {
              st.waveTimer = 2.5;
            }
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

    // 3. Speech bubble timer (10s while stopped, smooth pop-in & fade-out)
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

    // 4. Update GLB skeletal animation state
    animStateRef.current.clip = isMoving
      ? st.dodging
        ? 'Run'
        : 'Walk'
      : st.waveTimer > 0
        ? 'Wave'
        : 'Idle';
    animStateRef.current.holdingCoffee = st.coffeeTimer > 0;
    animStateRef.current.idlePhase = st.idlePhase;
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

        <GlbErrorBoundary fallback={null}>
          <Suspense fallback={null}>
            <PanJanekGlbModel animStateRef={animStateRef} />
          </Suspense>
        </GlbErrorBoundary>
      </group>
    </>
  );
});
