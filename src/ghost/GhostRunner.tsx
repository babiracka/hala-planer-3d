import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { isCityReady } from '../city/cityWorld';
import { isOnSite } from '../city/bounds';
import { earnOnce } from '../economy/once';
import { GHOST_BEATEN } from '../economy/rewards';
import { CarModel } from '../components/objects/CarModel';
import { SpriteLabel } from '../components/ui/SpriteLabel';
import { isWorldFrozen, photo } from '../photo/photoState';
import { requestTeleport } from '../travel/teleport';
import { CATALOG, type SceneObject } from '../types';
import type { RemoteCarLiveState } from '../utils/multiplayer';
import { CAR_DRIFT_SPECS, type DriftFxFrameData } from '../utils/driftPhysics';
import { computeCarRoadPose, NO_SINK, type CarRoadPose } from '../utils/suspensionPhysics';
import { acceptTrackTimer, getTrackTimerSnapshot } from '../utils/trackTimer';
import { updateRemoteCarWheels } from '../utils/wheelMotion';
import type { GhostRun } from './format';
import { getGhostView, ghostDriver, setGhostView, showResult, useGhostView } from './ghostStore';
import { GhostGap, makePose, poseAt } from './path';
import { resultText } from './places';
import { getLiveRun, stepRecorder, watchClocks } from './recorder';
import { isJumpTooFar, leadInstead } from '../mode/lineUp';
import { localPlayerPose } from '../utils/playerPresence';

const OPACITY = 0.5;
/** A ghost right around us would hide the road: it fades away between these distances (m) */
const [GONE, FULL] = [2.5, 9];
const REACH = 700;
/** Stays at the finish line for a moment (ms) */
const LINGER_MS = 2500;
const GAP_EVERY_MS = 150;

/** Keeps the whole model see-through, whatever its parts (which load late and change) are drawn with */
class GhostSkin {
  private readonly made = new Map<THREE.Material, THREE.Material>();
  private readonly own = new Set<THREE.Material>();

  public put(root: THREE.Object3D): void {
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = false;
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map((m) => this.of(m)) : this.of(mesh.material);
    });
    // The reflections come a moment after the car
    for (const [from, to] of this.made) {
      const [a, b] = [from as THREE.MeshStandardMaterial, to as THREE.MeshStandardMaterial];
      if (a.isMeshStandardMaterial && a.envMap !== b.envMap) { b.envMap = a.envMap; b.needsUpdate = true; }
    }
  }

  public fade(k: number): void {
    for (const m of this.own) m.opacity = (m.userData.ghost as number) * k;
  }

  public dispose(): void { this.own.forEach((m) => m.dispose()); }

  private of(m: THREE.Material): THREE.Material {
    if (this.own.has(m) || !m.colorWrite) return m;
    let ghost = this.made.get(m);
    if (!ghost) {
      ghost = m.clone();
      ghost.transparent = true;
      ghost.userData = { ghost: m.opacity * OPACITY };
      const std = ghost as THREE.MeshStandardMaterial;
      // Seen at night as well
      if (std.isMeshStandardMaterial && !std.emissiveMap) { std.emissive.set('#7fb2ff'); std.emissiveIntensity = 0.12; }
      this.made.set(m, ghost);
      this.own.add(ghost);
    }
    return ghost;
  }
}

interface GhostCarProps {
  run: GhostRun;
  /** Time of the run to show (ms), instead of that of the recorder */
  elapsed?: () => number;
  /** Fades away between these distances from the camera (m) */
  fade?: readonly [number, number];
  subtext?: string;
}

export function GhostCar({ run, elapsed, fade: [gone, full] = [GONE, FULL], subtext }: GhostCarProps) {
  const group = useRef<THREE.Group>(null);
  const label = useRef<THREE.Group>(null);
  const skin = useMemo(() => new GhostSkin(), []);
  useEffect(() => () => skin.dispose(), [skin]);
  const at = useRef({ pose: makePose(), road: { y: 0, pitch: 0, roll: 0 } as CarRoadPose, known: false, rotY: 0, skinAt: 0 });
  const { width, length, height } = CATALOG[run.kind];

  // Mounted later than GhostRunner, so this comes after the recorder in every frame
  useFrame(({ camera }, delta) => {
    const g = group.current;
    if (!g) return;
    const s = at.current;
    const live = getLiveRun();
    const t = elapsed ? elapsed() : live?.place === run.place ? live.elapsed : 0;
    const { x, z, rotY, vx, vz } = poseAt(run.path, t, s.pose);
    const d = Math.hypot(x - camera.position.x, z - camera.position.z);
    g.visible = d < REACH && t < run.timeMs + LINGER_MS && (isOnSite(x, z) || isCityReady(x, z, 5));
    if (!g.visible) { s.known = false; return; }
    // The height a moment ago tells a bridge from the street below it
    computeCarRoadPose(x, z, rotY, length, width, s.road, s.known ? s.road.y - (s.road.kerb ?? 0) : undefined, NO_SINK);
    s.known = true;
    g.position.set(x, s.road.y, z);
    g.rotation.set(s.road.pitch, rotY, s.road.roll, 'YXZ');
    const turned = Math.atan2(Math.sin(rotY - s.rotY), Math.cos(rotY - s.rotY));
    s.rotY = rotY;
    if (d < 80) {
      const wheels = { interpRotY: rotY, vx, vz, interpSteer: 0, isDrifting: false } as RemoteCarLiveState;
      updateRemoteCarWheels(g, wheels, vx * Math.sin(rotY) + vz * Math.cos(rotY), turned / Math.max(delta, 1e-3), CAR_DRIFT_SPECS[run.kind].drivetrain, Math.min(delta, 0.05));
    }
    const now = performance.now();
    if (now > s.skinAt) { s.skinAt = now + 400; skin.put(g); }
    const k = Math.max(0, Math.min(1, (d - gone) / (full - gone)));
    skin.fade(k);
    if (label.current) label.current.visible = k > 0.5 && d < 250;
  });

  return (
    <group ref={group} visible={false}>
      <CarModel kind={run.kind} color={run.color} tuning={run.tuning} showOpenDoors={false} selected={false} />
      <group ref={label}>
        <SpriteLabel position={[0, height + 0.7, 0]} text={run.nick} subtext={subtext ?? resultText(run.place, run.timeMs)} height={0.48} />
      </group>
    </group>
  );
}

interface Props {
  objects: readonly SceneObject[];
  drivingCarId: string | null;
  driftFxRef: MutableRefObject<DriftFxFrameData>;
  walkthrough: boolean;
}

/** Records our timed runs and races the ghost out of a link. Mounted after everything that drives and measures time */
export function GhostRunner({ objects, drivingCarId, driftFxRef, walkthrough }: Props) {
  const { challenge, asked } = useGhostView();
  const gap = useMemo(() => new GhostGap(), []);
  const seen = useRef({ gapAt: 0, wasRunning: false });
  useEffect(watchClocks, []);

  useFrame((_, delta) => {
    const now = performance.now();
    const fx = driftFxRef.current;
    const view = getGhostView();
    const s = seen.current;
    // Alone in photo mode the car stands still, but is still ours
    if (!isWorldFrozen()) {
      const at = fx.active && drivingCarId ? { x: fx.carX, z: fx.carZ, rotY: fx.rotY } : null;
      stepRecorder(at, Math.min(delta, 0.05), now, ({ place, timeMs, start, path }) => {
        const car = objects.find((o) => o.id === drivingCarId);
        if (!car) return;
        const run: GhostRun = { place, timeMs, start, path, nick: ghostDriver.nick, kind: car.kind, color: car.color, tuning: car.tuning };
        const rival = view.challenge && !view.asked && view.challenge.place === place ? view.challenge : null;
        showResult(run, rival ? timeMs - rival.timeMs : null);
        // Our own ghost is no rival
        if (rival && timeMs < rival.timeMs && rival.nick !== ghostDriver.nick) earnOnce(`duch:${place}:${rival.nick}:${rival.timeMs}`, GHOST_BEATEN, `Pokonany duch: ${rival.nick}`);
      });
    }

    const run = view.challenge;
    if (!run || view.asked) return;
    if (view.going && fx.active && drivingCarId === view.going) {
      const { x, z, rotY } = run.start;
      setGhostView({ going: null });
      if (isJumpTooFar(fx.active ? { x: fx.carX, z: fx.carZ } : localPlayerPose, run.start)) leadInstead({ x, z, name: 'Start ducha', radius: 20 });
      else requestTeleport({
        x, z,
        // A little further back when somebody stands there
        places: () => [0, 8, 16, 24].map((back) => ({ x: x - Math.sin(rotY) * back, z: z - Math.cos(rotY) * back, rotY })),
      }, 'Jedziesz na start…');
    }
    if (run.place === 'krzywa' && getTrackTimerSnapshot().phase === 'prompt') acceptTrackTimer();

    const live = getLiveRun();
    const running = live?.place === run.place;
    if (running !== view.running) setGhostView({ running, gap: null });
    // The clock went back to zero: another lap
    if (!running || live.elapsed < s.gapAt - GAP_EVERY_MS) { gap.reset(); s.gapAt = 0; }
    if (!running || photo.active || live.elapsed < s.gapAt) return;
    s.gapAt = live.elapsed + GAP_EVERY_MS;
    const ghost = gap.timeAt(run.path, fx.carX, fx.carZ);
    const next = ghost === null ? null : Math.round((live.elapsed - ghost) / 10) * 10;
    if (next !== null && next !== getGhostView().gap) setGhostView({ gap: next });
  });

  return walkthrough && challenge && !asked ? <GhostCar key={`${challenge.place}:${challenge.nick}:${challenge.timeMs}`} run={challenge} /> : null;
}
