import * as THREE from 'three';
import { markReflectorDirty } from './renderControl';

/**
 * A material drawn for the first time needs its shader program at once, and the whole game stands still until the browser
 * has built it: 0.1-0.9 s, whenever something new comes into view. Here such materials are found before the picture is
 * drawn and built off the main thread (KHR_parallel_shader_compile). What wears them appears once they are ready; all that
 * shares a program with something drawn before is ready right away, and nothing is ever missing because of it.
 * A material in use that needs another program (`needsUpdate`, e.g. the paint of a dented car turning two-sided) is drawn
 * with the one it has until then.
 */

/** Hidden things are looked through this often (ms): mostly they are ready by the time they are shown */
const HIDDEN_MS = 500;
/** Then it is drawn anyway, whatever the browser says */
const GIVE_UP_MS = 8000;

/** More than this being built, e.g. all of them after a switch to the plan: the last picture stays instead of an empty one */
const MANY = 20;

type Program = { isReady: () => boolean };
/** What three.js keeps about a material (WebGLRenderer.js, 0.169) */
type Kept = { programs?: Map<string, Program>; currentProgram?: Program; __version?: number };
type Drawn = THREE.Object3D & { material?: THREE.Material | THREE.Material[]; isInstancedMesh?: boolean; instanceColor?: unknown; isSkinnedMesh?: boolean };

/** Kinds of objects that get programs of their own from the same material */
function variantOf(o: Drawn, intoTexture: boolean): number {
  const kind = o.isInstancedMesh ? (o.instanceColor ? 2 : 1) : o.isSkinnedMesh ? 3 : 0;
  return 1 << (intoTexture ? kind + 4 : kind);
}

/** From now on, renders of `main` wait for no shader. Returns the way back */
export function installShaderGate(gl: THREE.WebGLRenderer, main: THREE.Scene, isWarm: () => boolean): () => void {
  const { render, renderBufferDirect } = gl;
  /** Variants already built, as bits, and the version of the material they were built for */
  const known = new WeakMap<THREE.Material, { variants: number; version: number }>();
  /** Being built, and since when */
  const waiting = new Map<THREE.Material, number>();
  /** Drawn with their old program, and the new one they wait for */
  const held = new Map<THREE.Material, Program>();
  const changed = new Map<THREE.Material, Program>();
  const fresh: Drawn[] = [];
  let bit = false; // drawn into a texture?
  let nested = false;
  let hiddenAt = 0;

  const kept = (m: THREE.Material) => gl.properties.get(m) as Kept;
  const note = (o: Drawn, m: THREE.Material, variant: number): void => {
    const had = known.get(m);
    if (had && had.variants & variant) {
      if (had.version === m.version) return;
      had.version = m.version;
      // three.js itself turns these around twice per picture
      if (m.transparent && m.side === THREE.DoubleSide && !m.forceSinglePass) return;
      const now = kept(m).currentProgram;
      if (!now) return;
      changed.set(m, now);
    } else {
      if (had) had.variants |= variant;
      else known.set(m, { variants: variant, version: m.version });
      waiting.set(m, performance.now());
    }
    if (fresh[fresh.length - 1] !== o) fresh.push(o);
  };
  const look = (object: THREE.Object3D): void => {
    const o = object as Drawn;
    const m = o.material;
    if (!m) return;
    const variant = variantOf(o, bit);
    if (Array.isArray(m)) for (const one of m) note(o, one, variant);
    else note(o, m, variant);
  };
  const isBuilt = (m: THREE.Material): boolean => {
    const { programs } = kept(m);
    if (programs) for (const p of programs.values()) if (!p.isReady()) return false;
    return true;
  };
  /** `compile` wants a scene graph, and only walks it */
  const list = {
    traverse: (fn: (o: THREE.Object3D) => void) => fresh.forEach(fn),
    traverseVisible: () => undefined,
  } as unknown as THREE.Object3D;

  const prepare = (camera: THREE.Camera): void => {
    bit = gl.getRenderTarget() !== null;
    const now = performance.now();
    if (now - hiddenAt > HIDDEN_MS) {
      hiddenAt = now;
      main.traverse(look);
    } else main.traverseVisible(look);
    if (fresh.length) {
      gl.compile(list, camera, main);
      fresh.length = 0;
      changed.forEach((old, m) => {
        const k = kept(m);
        const next = k.currentProgram;
        held.delete(m);
        if (!next || next === old || next.isReady() || !old.isReady()) return;
        k.currentProgram = old;
        k.__version = m.version;
        held.set(m, next);
      });
      changed.clear();
    }
    held.forEach((next, m) => {
      const k = kept(m);
      // Disposed of meanwhile: nothing is kept about it any more
      if (k.currentProgram && !next.isReady()) return;
      held.delete(m);
      if (k.currentProgram) k.__version = -1; // looks for its program again
    });
    if (!waiting.size) return;
    waiting.forEach((since, m) => {
      if (!isBuilt(m) && now - since < GIVE_UP_MS) return;
      waiting.delete(m);
      markReflectorDirty();
    });
  };

  gl.render = (scene: THREE.Object3D, camera: THREE.Camera) => {
    if (scene !== main || nested || !isWarm()) return render.call(gl, scene, camera);
    nested = true;
    try {
      prepare(camera);
      if (!bit && waiting.size > MANY) return;
      render.call(gl, scene, camera);
    } finally {
      nested = false;
    }
  };
  gl.renderBufferDirect = (camera, scene, geometry, material, object, group) => {
    if (waiting.size && scene === main && waiting.has(material)) return;
    renderBufferDirect.call(gl, camera, scene, geometry, material, object, group);
  };
  return () => {
    gl.render = render;
    gl.renderBufferDirect = renderBufferDirect;
  };
}
