import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useProgress } from '@react-three/drei';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { HALL } from '../../types';
import { DriftFxFrameData } from '../../utils/driftPhysics';
import { clampWalkthroughPosition, getGroundY, HALL_ELEVATION } from '../../utils/geometry';
import { createCarContact, detectCarContact } from '../../utils/carHitDetection';
import { createFlightPose, sampleFlight } from '../../utils/knockdownSim';
import {
  applyTumble,
  createKnockdownEvent,
  knockdownTime,
  startNpcKnockdown,
  type ActiveKnockdown,
} from '../../utils/playerKnockdown';
import { IBL_HOLDER } from '../../utils/lighting';
import { requestShadowMapUpdate } from '../../utils/renderControl';
import { SpriteLabel } from '../ui/SpriteLabel';
import { GlbErrorBoundary, useModel } from './GlbCarModel';
import { SoftShadow } from '../SoftShadows';

const PAN_JANEK_MODEL_URL = '/models/mechanic_kolory.glb';

type PanJanekAnimClip =
  | 'Idle'
  | 'Walk'
  | 'Run'
  | 'Wave'
  | 'Idle_Coffee'
  | 'Walk_Coffee'
  | 'MakeCoffee'
  | 'Drink';

type PanJanekMovement = 'idle' | 'walk' | 'run';

/** From here on he is a few pixels high (m) */
const AWAY_M = 300;

interface PanJanekAnimState {
  movement: PanJanekMovement;
  inSlippers: boolean;
  /** Monotonic trigger counters so AI can request one-shot animations without React re-renders */
  makeCoffeeSeq: number;
  waveSeq: number;
  /** Written by PanJanekGlbModel so AI knows when MakeCoffee finishes or if holding coffee */
  makingCoffee: boolean;
  hasCoffee: boolean;
  /** The camera is far from the hall: nobody sees him, so nothing moves */
  away: boolean;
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

  ctx.font = '700 34px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  const metrics = ctx.measureText(text);
  const padX = 40;
  const boxW = Math.min(w - 24, Math.max(240, Math.ceil(metrics.width + padX * 2)));
  const boxH = 88;
  const x = (w - boxW) / 2;
  const y = 14;
  const r = 24;

  ctx.save();
  ctx.shadowColor = 'rgba(15, 23, 42, 0.42)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 5;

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

  ctx.lineWidth = 4;
  ctx.strokeStyle = '#1e293b';
  ctx.stroke();

  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, y + boxH / 2 + 1, boxW - 32);
}

// Coffee station tucked cleanly beside the hall entrance against the Biuro wall (out of driving lane)
const COFFEE_STATION_X = 1.15;
const COFFEE_STATION_Z = 9.13;
const COFFEE_STAND_X = 1.15;
const COFFEE_STAND_Z = 8.33;

/**
 * Verified obstacle-free outdoor spots strictly on the open north concrete lane
 * (X = -12..-6, Z = -46..+66) and the wide plaza between the two segmented warehouses
 * (Z = 42..64, X = -42..-10). Each tour routes via the north lane so straight segments
 * NEVER cross any closed building or wall.
 */
const LANE_SPOTS: PatrolWaypoint[] = [
  { x: -8.5, z: 22.0, pauseSec: 2.0 },
  { x: -9.0, z: 36.0, pauseSec: 1.8 },
  { x: -10.0, z: 48.0, pauseSec: 2.8 },
  { x: -10.0, z: 62.0, pauseSec: 2.2 },
  { x: -8.5, z: -8.5, pauseSec: 2.6 },
  { x: -8.5, z: -24.0, pauseSec: 2.4 },
  { x: -9.5, z: -40.0, pauseSec: 2.5 },
];

const WEST_PLAZA_SPOTS: PatrolWaypoint[] = [
  { x: -24.0, z: 46.0, pauseSec: 3.0 },
  { x: -34.0, z: 54.0, pauseSec: 2.8 },
  { x: -22.0, z: 60.0, pauseSec: 2.4 },
];

const INDOOR_CORRIDOR_SPOTS: PatrolWaypoint[] = [
  { x: 4.5, z: 7.25, pauseSec: 2.4, requiresGateOpen: true },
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

/**
 * Builds a fresh randomized patrol route that ALWAYS starts by heading for coffee near the entrance
 * and routes every outdoor leg along the open concrete lane (zero building crossings).
 */
function buildRandomizedRoute(): PatrolWaypoint[] {
  const lane = shuffle(LANE_SPOTS);
  const plaza = shuffle(WEST_PLAZA_SPOTS);
  const indoor = shuffle(INDOOR_CORRIDOR_SPOTS);

  const route: PatrolWaypoint[] = [
    // 1. Approach gate and walk inside for morning coffee!
    { x: -4.2, z: 7.25, pauseSec: 0.25 },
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
    // 3. Exit smoothly through the gate back onto the north lane
    { x: 1.15, z: 7.25, pauseSec: 0.2, requiresGateOpen: true },
    { x: -5.5, z: 7.25, pauseSec: 0.25, requiresGateOpen: true },
    // 4. First outdoor leg along the clear north concrete lane
    ...lane.slice(0, 3),
    // 5. Detour into the open west plaza via the clear junction at (-10, 48)
    { x: -10.0, z: 48.0, pauseSec: 0.2 },
    plaza[0],
    plaza[1],
    { x: -10.0, z: 48.0, pauseSec: 0.2 },
    // 6. Return to hall for another stroll / coffee refill
    { x: -6.5, z: 7.25, pauseSec: 0.25 },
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
    { x: -5.5, z: 7.25, pauseSec: 0.25, requiresGateOpen: true },
    ...lane.slice(3),
  ];

  return route;
}

/** 3D Workshop Coffee Station & Espresso Machine placed near the hall entrance */
const CoffeeStation: React.FC = React.memo(() => (
  <group position={[COFFEE_STATION_X, HALL_ELEVATION, COFFEE_STATION_Z]}>
    <mesh position={[0, 0.43, 0]} castShadow receiveShadow>
      <boxGeometry args={[0.74, 0.86, 0.46]} />
      <meshStandardMaterial color="#1f242d" roughness={0.78} metalness={0.22} />
    </mesh>
    <mesh position={[0, 0.88, 0]} castShadow receiveShadow>
      <boxGeometry args={[0.8, 0.045, 0.52]} />
      <meshStandardMaterial color="#8c6239" roughness={0.62} metalness={0.05} />
    </mesh>
    <mesh position={[0, 0.66, -0.236]}>
      <boxGeometry args={[0.16, 0.018, 0.018]} />
      <meshStandardMaterial color="#94a3b8" metalness={0.75} roughness={0.3} />
    </mesh>
    <mesh position={[0, 0.34, -0.236]}>
      <boxGeometry args={[0.16, 0.018, 0.018]} />
      <meshStandardMaterial color="#94a3b8" metalness={0.75} roughness={0.3} />
    </mesh>

    <group position={[-0.08, 0.902, 0.02]}>
      <mesh position={[0, 0.19, 0.04]} castShadow>
        <boxGeometry args={[0.32, 0.38, 0.28]} />
        <meshStandardMaterial color="#161920" roughness={0.42} metalness={0.45} />
      </mesh>
      <mesh position={[0, 0.26, -0.105]}>
        <boxGeometry args={[0.29, 0.14, 0.04]} />
        <meshStandardMaterial color="#cbd5e1" roughness={0.25} metalness={0.85} />
      </mesh>
      <mesh position={[0, 0.025, -0.09]}>
        <boxGeometry args={[0.3, 0.05, 0.14]} />
        <meshStandardMaterial color="#272d38" roughness={0.5} metalness={0.5} />
      </mesh>
      <mesh position={[0, 0.052, -0.1]}>
        <boxGeometry args={[0.26, 0.008, 0.1]} />
        <meshStandardMaterial color="#94a3b8" roughness={0.3} metalness={0.82} />
      </mesh>
      <mesh position={[0, 0.18, -0.115]}>
        <cylinderGeometry args={[0.036, 0.032, 0.036, 14]} />
        <meshStandardMaterial color="#cbd5e1" roughness={0.25} metalness={0.85} />
      </mesh>
      <mesh position={[0.04, 0.175, -0.17]} rotation={[Math.PI / 2, 0, -0.35]}>
        <cylinderGeometry args={[0.01, 0.012, 0.11, 10]} />
        <meshStandardMaterial color="#111318" roughness={0.55} />
      </mesh>
      <mesh position={[0, 0.44, 0.04]}>
        <cylinderGeometry args={[0.075, 0.045, 0.12, 16]} />
        <meshStandardMaterial color="#3b2618" roughness={0.45} metalness={0.1} />
      </mesh>
      <mesh position={[-0.1, 0.28, -0.128]}>
        <sphereGeometry args={[0.009, 8, 8]} />
        <meshBasicMaterial color="#22c55e" />
      </mesh>
      <mesh position={[-0.07, 0.28, -0.128]}>
        <sphereGeometry args={[0.009, 8, 8]} />
        <meshBasicMaterial color="#f59e0b" />
      </mesh>
    </group>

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

interface PanJanekGlbModelProps {
  animStateRef: React.MutableRefObject<PanJanekAnimState>;
}

const COFFEE_DURATION_SEC = 38;
const FIRST_SIP_DELAY_SEC = 1.1;
const REPEAT_SIP_INTERVAL_SEC = 5.5;

/**
 * Rigged & animated GLB character model for Pan Janek (/models/mechanic_kolory.glb).
 * Supports built-in Boots/Slippers footwear swap, Mug + animated Steam, MakeCoffee,
 * Drink (sipping while stopped), Idle_Coffee, Walk_Coffee, Wave, Idle, Walk & Run.
 */
const PanJanekGlbModel: React.FC<PanJanekGlbModelProps> = React.memo(({ animStateRef }) => {
  const { scene, animations } = useModel(PAN_JANEK_MODEL_URL);

  const { clonedScene, mixer, actions, parts, stdMaterials } = useMemo(() => {
    const clone = cloneSkeleton(scene);
    const mats: THREE.MeshStandardMaterial[] = [];
    const namedParts: {
      Boots?: THREE.Object3D;
      Slippers?: THREE.Object3D;
      Mug?: THREE.Object3D;
      Steam?: THREE.Object3D;
    } = {};

    clone.traverse((child) => {
      if (
        child.name === 'Boots' ||
        child.name === 'Slippers' ||
        child.name === 'Mug' ||
        child.name === 'Steam'
      ) {
        namedParts[child.name] = child;
      }

      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      const isSteam = mesh.name.startsWith('Steam');
      mesh.castShadow = !isSteam;
      mesh.receiveShadow = !isSteam;
      mesh.frustumCulled = false;

      const matList = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of matList) {
        if (!m) continue;
        if (isSteam) {
          m.depthWrite = false;
        }
        const std = m as THREE.MeshStandardMaterial;
        if (std.isMeshStandardMaterial) {
          std.envMapIntensity = 0.45;
          mats.push(std);
        }
      }
    });

    // Default visibility: outdoor boots on, slippers & coffee mug hidden
    if (namedParts.Boots) namedParts.Boots.visible = true;
    if (namedParts.Slippers) namedParts.Slippers.visible = false;
    if (namedParts.Mug) namedParts.Mug.visible = false;
    if (namedParts.Steam) namedParts.Steam.visible = false;

    const animMixer = new THREE.AnimationMixer(clone);
    const actionMap: Record<string, THREE.AnimationAction> = {};
    for (const clip of animations) {
      const action = animMixer.clipAction(clip);
      if (clip.name === 'MakeCoffee' || clip.name === 'Drink' || clip.name === 'Wave') {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      } else {
        action.setLoop(THREE.LoopRepeat, Infinity);
      }
      if (clip.name === 'Walk' || clip.name === 'Walk_Coffee') {
        action.timeScale = 1.65;
      } else if (clip.name === 'Run') {
        action.timeScale = 1.35;
      }
      actionMap[clip.name] = action;
    }

    return {
      clonedScene: clone,
      mixer: animMixer,
      actions: actionMap,
      parts: namedParts,
      stdMaterials: mats,
    };
  }, [scene, animations]);

  const ctrlRef = useRef({
    currentAction: null as THREE.AnimationAction | null,
    busy: null as 'MakeCoffee' | 'Drink' | 'Wave' | null,
    coffeeLeft: 0,
    sipTimer: FIRST_SIP_DELAY_SEC,
    lastMakeCoffeeSeq: 0,
    lastWaveSeq: 0,
    inSlippers: false,
  });
  const boundEnvRef = useRef<THREE.Texture | null>(null);

  useEffect(() => {
    const playClip = (name: PanJanekAnimClip, fade = 0.22) => {
      const next = actions[name] ?? actions.Idle;
      if (!next) return;
      const c = ctrlRef.current;
      if (c.currentAction === next && !(c.busy === name && !next.isRunning())) return;
      const prev = c.currentAction;
      next.reset().play();
      if (prev && prev !== next) {
        next.crossFadeFrom(prev, fade, false);
      }
      c.currentAction = next;
    };

    // Play continuous steam animation on its own layer
    actions.Steam?.play();
    playClip('Idle', 0);

    const onFinished = (e: { action: THREE.AnimationAction }) => {
      const c = ctrlRef.current;
      if (!c.busy || e.action !== actions[c.busy]) return;
      if (c.busy === 'MakeCoffee') {
        c.coffeeLeft = COFFEE_DURATION_SEC;
        c.sipTimer = FIRST_SIP_DELAY_SEC;
        if (parts.Mug) parts.Mug.visible = true;
        if (parts.Steam) parts.Steam.visible = true;
        animStateRef.current.makingCoffee = false;
        animStateRef.current.hasCoffee = true;
      }
      c.busy = null;
    };

    mixer.addEventListener('finished', onFinished);
    requestShadowMapUpdate(2);

    return () => {
      mixer.removeEventListener('finished', onFinished);
      mixer.stopAllAction();
      mixer.uncacheRoot(clonedScene);
    };
  }, [actions, mixer, clonedScene, parts, animStateRef]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    if (dt <= 0) return;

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

    const st = animStateRef.current;
    if (st.away) return;
    const c = ctrlRef.current;

    const playClip = (name: PanJanekAnimClip, fade = 0.22) => {
      const next = actions[name] ?? actions.Idle;
      if (!next) return;
      if (c.currentAction === next && !(c.busy === name && !next.isRunning())) return;
      const prev = c.currentAction;
      next.reset().play();
      if (prev && prev !== next) {
        next.crossFadeFrom(prev, fade, false);
      }
      c.currentAction = next;
    };

    // 1. Footwear swap: red slippers inside hall, black work boots outdoors
    if (st.inSlippers !== c.inSlippers) {
      c.inSlippers = st.inSlippers;
      if (parts.Boots) parts.Boots.visible = !st.inSlippers;
      if (parts.Slippers) parts.Slippers.visible = st.inSlippers;
    }

    // 2. Trigger MakeCoffee when arriving at the espresso station
    if (st.makeCoffeeSeq !== c.lastMakeCoffeeSeq) {
      c.lastMakeCoffeeSeq = st.makeCoffeeSeq;
      if (c.busy !== 'MakeCoffee' && actions.MakeCoffee) {
        c.busy = 'MakeCoffee';
        c.coffeeLeft = 0;
        st.makingCoffee = true;
        st.hasCoffee = false;
        if (parts.Mug) parts.Mug.visible = false;
        if (parts.Steam) parts.Steam.visible = false;
        playClip('MakeCoffee', 0.2);
      }
    }

    // 3. Trigger Wave when stopping without coffee
    if (st.waveSeq !== c.lastWaveSeq) {
      c.lastWaveSeq = st.waveSeq;
      if (!c.busy && c.coffeeLeft <= 0 && st.movement === 'idle' && actions.Wave) {
        c.busy = 'Wave';
        playClip('Wave', 0.2);
      }
    }

    // 4. Advance MakeCoffee / Drink / Coffee timer
    if (c.busy === 'MakeCoffee') {
      const t = actions.MakeCoffee?.time ?? 0;
      if (parts.Mug) parts.Mug.visible = t > 0.5;
      if (parts.Steam) parts.Steam.visible = t > 1.4;
    } else {
      // Moving interrupts sipping or waving
      if (c.busy && st.movement !== 'idle') {
        c.busy = null;
      }
      if (c.coffeeLeft > 0) {
        c.coffeeLeft = Math.max(0, c.coffeeLeft - dt);
        if (c.coffeeLeft <= 0) {
          if (c.busy === 'Drink') c.busy = null;
          if (parts.Mug) parts.Mug.visible = false;
          if (parts.Steam) parts.Steam.visible = false;
          st.hasCoffee = false;
        } else if (st.movement !== 'idle') {
          c.sipTimer = FIRST_SIP_DELAY_SEC;
        } else if (!c.busy) {
          c.sipTimer -= dt;
          if (c.sipTimer <= 0 && c.coffeeLeft > 3 && actions.Drink) {
            c.sipTimer = REPEAT_SIP_INTERVAL_SEC;
            c.busy = 'Drink';
            playClip('Drink', 0.16);
          }
        }
      }
    }

    // 5. Base locomotion / idle clip when no one-shot animation is active
    if (!c.busy) {
      const hasCoffee = c.coffeeLeft > 0;
      const clip: PanJanekAnimClip =
        st.movement === 'idle'
          ? hasCoffee
            ? 'Idle_Coffee'
            : 'Idle'
          : st.movement === 'run'
            ? hasCoffee
              ? 'Walk_Coffee'
              : 'Run'
            : hasCoffee
              ? 'Walk_Coffee'
              : 'Walk';
      playClip(clip);
    }

    mixer.update(dt);
  });

  return <primitive object={clonedScene} />;
});

interface PanJanekProps {
  gateOpen: boolean;
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
  driftFxRef?: React.MutableRefObject<DriftFxFrameData>;
}

const DRIFT_DODGE_QUOTE = 'kurła, drifterzy, co wyście narobili';

const KNOCKDOWN_QUOTE = 'kurła, patrz pan, jak jeździsz!';

const PAN_JANEK_RADIUS = 0.42;
const carContact = createCarContact();
const flightPose = createFlightPose();
const clampScratch: [number, number] = [0, 0];

/**
 * Autonomous NPC "Pan Janek":
 * - Rigged & animated 3D mechanic model (/models/mechanic_kolory.glb) with Boots/Slippers swap,
 *   built-in coffee mug + steam, MakeCoffee & Drink sipping animations, and speech bubbles on stops.
 * - Strictly clamped against all hall walls, closed gate, and exterior estate buildings every frame.
 * - Only dodges ACTUALLY MOVING cars (never gets stuck on parked cars in the hall).
 */
export const PanJanek: React.FC<PanJanekProps> = React.memo(({ gateOpen, carGroupRefs, driftFxRef }) => {
  const rootRef = useRef<THREE.Group>(null);
  const bubbleSpriteRef = useRef<THREE.Sprite>(null);
  const bodyRef = useRef<THREE.Group>(null);
  // Hit by a car: the flight being played (local to this client, like Pan Janek himself)
  const knockdownRef = useRef<ActiveKnockdown | null>(null);

  // His model is 3 MB: it waits until the hall and its cars have been fetched, but no longer than 15 s, and until somebody comes near
  const [hallLoaded, setHallLoaded] = useState(false);
  useEffect(() => {
    if (hallLoaded) return;
    const since = performance.now();
    const timer = window.setInterval(() => {
      if (animStateRef.current.away) return;
      if (!useProgress.getState().active || performance.now() - since > 15_000) setHallLoaded(true);
    }, 500);
    return () => window.clearInterval(timer);
  }, [hallLoaded]);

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

  // Randomized start position strictly in the open concrete lane outside the gate
  const initialSetup = useMemo(() => {
    const rawX = -5.5 - Math.random() * 4.0;
    const rawZ = 4.5 + Math.random() * 5.5;
    const [startX, startZ] = clampWalkthroughPosition(rawX, rawZ, PAN_JANEK_RADIUS, true);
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
    movement: 'idle',
    inSlippers: false,
    makeCoffeeSeq: 0,
    waveSeq: 0,
    makingCoffee: false,
    hasCoffee: false,
    away: false,
  });

  // Mutable 60 FPS AI state (zero React re-renders)
  const ai = useRef({
    x: initialSetup.startX,
    z: initialSetup.startZ,
    rotY: Math.PI / 2,
    route: initialSetup.route,
    waypointIdx: 0,
    pauseTimer: 0.6,
    speechTimer: 0,
    speechDuration: 10.0,
    driftDodgeBubble: false,
    stuckTimer: 0,
    lastQuoteIdx: -1,
    dodging: false,
    pauseFaceYaw: null as number | null,
  });

  useFrame(({ camera }, delta) => {
    const dt = Math.min(delta, 0.05);
    if (dt <= 0) return;
    const root = rootRef.current;
    if (!root) return;

    const st = ai.current;
    const anim = animStateRef.current;
    // His skinned mesh is never frustum culled, so out in the city he would still be drawn, also into the shadow map
    const far = Math.hypot(camera.position.x - st.x, camera.position.z - st.z);
    const away = !knockdownRef.current && far > (anim.away ? AWAY_M - 20 : AWAY_M);
    if (away !== anim.away) {
      anim.away = away;
      root.visible = !away;
      // Cars moved meanwhile: compared with where they stood before, they would all seem to be racing
      prevCarPosRef.current = {};
      requestShadowMapUpdate(2);
    }
    if (away) return;
    const prevX = st.x;
    const prevZ = st.z;

    // 0. Knocked down by a car: same flight as for players, with his running clip kicking the legs
    const body = bodyRef.current;
    if (!knockdownRef.current) {
      detectCarContact(st.x, st.z, st.x, st.z, 0.3, carContact);
      if (carContact.kind === 'hit') {
        knockdownRef.current = startNpcKnockdown(
          createKnockdownEvent(carContact, st.x, st.z, st.rotY, gateOpenRef.current)
        );
      }
    }
    const kd = knockdownRef.current;
    if (kd && body) {
      const { flight } = kd;
      const t = knockdownTime(kd);
      if (bubbleSpriteRef.current) bubbleSpriteRef.current.visible = false;
      sampleFlight(flight, t, flight.restX, flight.restZ, st.rotY, flightPose);
      applyTumble(root, body, flightPose);
      requestShadowMapUpdate(1);
      anim.movement = t < flight.settleT ? 'run' : 'idle';
      st.x = flightPose.x;
      st.z = flightPose.z;
      if (t < flight.duration) return;
      knockdownRef.current = null;
      body.position.set(0, 0, 0);
      body.rotation.set(0, 0, 0);
      // Back on his feet, and he has something to say about it
      st.pauseTimer = 3.5;
      st.speechDuration = 3.5;
      st.speechTimer = 3.5;
      st.driftDodgeBubble = true;
      drawSpeechBubble(speechBubble.canvas, KNOCKDOWN_QUOTE);
      speechBubble.texture.needsUpdate = true;
    }

    // 1. Detect ONLY ACTUALLY MOVING cars (speed > 0.6 m/s) so parked cars never block Pan Janek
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
    let moveSpeed = anim.hasCoffee ? 1.05 : 1.15;

    if (nearestMovingDistSq < 11.0 && !anim.makingCoffee) {
      // Step/run briskly out of the moving car's way (still clamped against all walls & buildings!)
      const wasDodging = st.dodging;
      st.dodging = true;
      st.stuckTimer = 0;

      // If a drifting car approaches Pan Janek, show his iconic drift reaction bubble while dodging!
      const fx = driftFxRef?.current;
      const latSpeed = fx ? Math.abs(fx.vx * Math.cos(fx.rotY) - fx.vz * Math.sin(fx.rotY)) : 0;
      const isDriftingNear =
        Boolean(fx && fx.active && (fx.rearWheelSlip > 0.2 || latSpeed > 1.2)) &&
        Math.hypot(st.x - (fx?.carX ?? 9999), st.z - (fx?.carZ ?? 9999)) < 7.5;
      if (isDriftingNear && (!st.driftDodgeBubble || !wasDodging)) {
        st.driftDodgeBubble = true;
        st.speechDuration = 4.8;
        st.speechTimer = 4.8;
        drawSpeechBubble(speechBubble.canvas, DRIFT_DODGE_QUOTE);
        speechBubble.texture.needsUpdate = true;
      } else if (!st.driftDodgeBubble) {
        st.speechTimer = 0;
      }

      moveSpeed = anim.hasCoffee ? 1.35 : 2.35;
      st.x += dodgeX * moveSpeed * dt;
      st.z += dodgeZ * moveSpeed * dt;
      const targetYaw = Math.atan2(dodgeX, dodgeZ);
      const diff = Math.atan2(Math.sin(targetYaw - st.rotY), Math.cos(targetYaw - st.rotY));
      st.rotY += diff * Math.min(1, dt * 8);
      isMoving = true;
    } else {
      st.dodging = false;

      const currentlyInside = st.x >= 0 && st.x <= HALL.LENGTH && st.z >= 0 && st.z <= HALL.WIDTH;
      let wp = st.route[st.waypointIdx];

      // Never try to cross the closed gate (neither entering from outside nor exiting from inside)
      const isPointInsideHall = (px: number, pz: number) =>
        px >= 0 && px <= HALL.LENGTH && pz >= 0 && pz <= HALL.WIDTH;
      let guard = 0;
      while (
        !gateOpenRef.current &&
        ((wp.requiresGateOpen && !currentlyInside) || isPointInsideHall(wp.x, wp.z) !== currentlyInside) &&
        guard < st.route.length
      ) {
        st.waypointIdx = (st.waypointIdx + 1) % st.route.length;
        wp = st.route[st.waypointIdx];
        guard += 1;
      }

      if (anim.makingCoffee || st.pauseTimer > 0) {
        if (st.pauseTimer > 0) st.pauseTimer = Math.max(0, st.pauseTimer - dt);
        st.stuckTimer = 0;
        if (st.pauseFaceYaw !== null) {
          const diff = Math.atan2(Math.sin(st.pauseFaceYaw - st.rotY), Math.cos(st.pauseFaceYaw - st.rotY));
          st.rotY += diff * Math.min(1, dt * 6);
        }
      } else {
        st.pauseFaceYaw = null;
        const dx = wp.x - st.x;
        const dz = wp.z - st.z;
        const dist = Math.hypot(dx, dz);

        if (dist < 0.34) {
          // Arrived at waypoint!
          st.stuckTimer = 0;
          const isRealStop = wp.pauseSec >= 1.0;
          if (isRealStop) {
            st.pauseTimer = 10.0;
            st.speechDuration = 10.0;
            st.speechTimer = 10.0;
            st.driftDodgeBubble = false;
            let qIdx = Math.floor(Math.random() * PAN_JANEK_QUOTES.length);
            if (qIdx === st.lastQuoteIdx) {
              qIdx = (qIdx + 1) % PAN_JANEK_QUOTES.length;
            }
            st.lastQuoteIdx = qIdx;
            drawSpeechBubble(speechBubble.canvas, PAN_JANEK_QUOTES[qIdx]);
            speechBubble.texture.needsUpdate = true;

            if (wp.isCoffee) {
              anim.makeCoffeeSeq += 1;
            } else if (!anim.hasCoffee) {
              anim.waveSeq += 1;
            }
          } else {
            st.pauseTimer = wp.pauseSec;
          }
          st.pauseFaceYaw = wp.faceYaw ?? null;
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

    // 2. Hard collision clamp against ALL hall walls, closed gate & exterior buildings
    clampWalkthroughPosition(st.x, st.z, PAN_JANEK_RADIUS, gateOpenRef.current, clampScratch);
    st.x = clampScratch[0];
    st.z = clampScratch[1];

    // If blocked against a wall/closed gate while trying to walk, recover by advancing waypoint
    if (isMoving && !st.dodging) {
      const actualMoved = Math.hypot(st.x - prevX, st.z - prevZ);
      if (actualMoved < moveSpeed * dt * 0.25) {
        st.stuckTimer += dt;
        if (st.stuckTimer > 1.2) {
          st.stuckTimer = 0;
          st.waypointIdx = (st.waypointIdx + 1) % st.route.length;
        }
      } else {
        st.stuckTimer = 0;
      }
    }

    // 3. Ground-following height (walks smoothly up/down the 80 cm hall ramp)
    const groundY = getGroundY(st.x, st.z);
    root.position.set(st.x, groundY, st.z);
    root.rotation.y = st.rotY;

    // 4. Speech bubble timer (10s while stopped, or 4.8s while dodging a drifting car!)
    if (st.speechTimer > 0) {
      st.speechTimer = Math.max(0, st.speechTimer - dt);
      if (st.speechTimer <= 0) {
        st.driftDodgeBubble = false;
      }
    }
    if (bubbleSpriteRef.current) {
      const showBubble = st.speechTimer > 0 && (!isMoving || st.driftDodgeBubble);
      bubbleSpriteRef.current.visible = showBubble;
      if (showBubble) {
        const elapsed = st.speechDuration - st.speechTimer;
        const popIn = Math.min(1, elapsed / 0.22);
        const popOut = Math.min(1, st.speechTimer / 0.25);
        const s = popIn * popOut;
        bubbleSpriteRef.current.scale.set(2.55 * s, 0.56 * s, 1);
      }
    }

    // 5. Update GLB character state (footwear + locomotion)
    anim.inSlippers = st.x >= 0.0 && st.x <= HALL.LENGTH && st.z >= 0.0 && st.z <= HALL.WIDTH;
    anim.movement = isMoving ? (st.dodging ? 'run' : 'walk') : 'idle';
  });

  return (
    <>
      {/* 3D Coffee Machine Station right inside the hall entrance */}
      <CoffeeStation />

      {/* Pan Janek NPC */}
      <group ref={rootRef} position={[initialSetup.startX, 0, initialSetup.startZ]}>
        <SpriteLabel position={[0, 2.08, 0]} text="Pan Janek" subtext="Mechanik" height={0.42} />

        {/* Comic speech bubble above head (visible for 10s when stopped) */}
        <sprite ref={bubbleSpriteRef} position={[0, 2.58, 0]} scale={[2.35, 0.53, 1]} visible={false} renderOrder={20}>
          <spriteMaterial map={speechBubble.texture} transparent depthTest={false} />
        </sprite>

        <group ref={bodyRef}>
          <GlbErrorBoundary fallback={null}>
            <Suspense fallback={null}>
              {hallLoaded && <PanJanekGlbModel animStateRef={animStateRef} />}
            </Suspense>
          </GlbErrorBoundary>
        </group>
      </group>

      {/* Soft contact shadow under Pan Janek, following him around the hall */}
      <SoftShadow targetRef={rootRef} rx={0.5} rz={0.44} opacity={0.46} />
    </>
  );
});
