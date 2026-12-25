import React, { useRef, useState, useSyncExternalStore } from 'react';
import type * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useProgress } from '@react-three/drei';
import { IBL_HOLDER } from '../utils/lighting';
import { hasFloatTargets } from '../utils/skyQuality';

/**
 * The first picture needs 80-90 shader programs. Drawn right away, each is waited for in turn and the page stands
 * still, for half a minute in a browser that has not cached them yet. So the scene is not drawn until the browser has
 * built them all side by side, off the main thread (KHR_parallel_shader_compile; without it nothing is worse than before).
 */

/** How often to look for materials that have come in since (ms) */
const COMPILE_MS = 400;
/** Models that take this long appear later, as they always have */
const GIVE_UP_MS = 45_000;

let warm = false;
const listeners = new Set<() => void>();
/** The scene is being drawn. Passes of their own (mirrors) wait for it too */
export const isSceneWarm = (): boolean => warm;
function setWarm(): void {
  warm = true;
  listeners.forEach((fn) => fn());
}
function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

type Program = { isReady: () => boolean };

const Warmup: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const state = useRef({ since: performance.now(), at: 0, programs: -1 });

  // A positive priority also keeps R3F from drawing the scene
  useFrame(({ camera }) => {
    const s = state.current;
    const now = performance.now();
    if (now - s.since > GIVE_UP_MS) return onDone();
    if (now - s.at < COMPILE_MS) return;
    // Reflections of the sky are a part of the car materials' programs
    if (!IBL_HOLDER.environment && hasFloatTargets(gl)) return;
    const programs = gl.info.programs as unknown as Program[];
    if (!programs.every((p) => p.isReady())) return;
    gl.compile(scene, camera as THREE.PerspectiveCamera);
    // Nothing new, twice in a row, and no model on its way
    if (programs.length === s.programs && !useProgress.getState().active) return onDone();
    s.programs = programs.length;
    s.at = performance.now();
  }, 1);
  return null;
};

export const SceneWarmup: React.FC = () => {
  const [done, setDone] = useState(warm);
  return done ? null : <Warmup onDone={() => { setWarm(); setDone(true); }} />;
};

export const useSceneWarm = (): boolean => useSyncExternalStore(subscribe, isSceneWarm);

/** Over the empty canvas meanwhile */
export const LoadingFade: React.FC = () => {
  const ready = useSceneWarm();
  return (
    <div className={`poznan-fade ${ready ? '' : 'on'}`} role="status">
      {!ready && <span>Ładowanie gry…</span>}
    </div>
  );
};
