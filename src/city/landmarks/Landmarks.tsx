import React, { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { HALL_ELEVATION } from '../../utils/geometry';
import { ENV } from '../../utils/envState';
import { requestShadowMapUpdate } from '../../utils/renderControl';
import { cityState } from '../CityTiles';
import type { Arrays } from './kit';
import type { LandmarkId, Model, ModelReply, ModelRequest, Sign } from './model';
import { LANDMARKS, type LandmarkPlace } from './sites';

/**
 * Models of the city's landmarks. Each is built in a worker when the player gets near and thrown away behind them.
 * Tall ones also have a light version for the horizon: it stands within the reach of the camera, scaled down so that
 * it looks as big as the real thing further off, and the haze leaves a trace of it.
 */
const LOAD = 1100; // the tiles underneath come at 520 m from their edge
const DROP = 1400;
const NEAR = 640; // the full model; beyond, the one for the horizon
const EDGE = 690; // the camera sees 800 m
const GROUND_Y = -HALL_ELEVATION - 0.01;

type Uniforms = { uNight: { value: number }; uHaze: { value: number }; uFrom: { value: number } };

/** Painted vertices that glow at night, or at any hour where their alpha is below 1 (Paint.day), and mirror the sky, with a fog that keeps the shape of what is tall */
export function landmarkMaterial(from: number): { mat: THREE.MeshLambertMaterial; uniforms: Uniforms } {
  const uniforms: Uniforms = { uNight: { value: 0 }, uHaze: { value: 1 }, uFrom: { value: from } };
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 glow;\nvarying vec4 vGlow;\nvarying float vHigh;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;\nvHigh = position.y;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vGlow;\nvarying float vHigh;\nuniform float uNight, uHaze, uFrom;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += max(vGlow.rgb * uNight, vColor.rgb * (1.0 - vColor.a) * (1.0 - 0.3 * uNight));')
      .replace('#include <opaque_fragment>', `
        #ifdef USE_FOG
          float facing = saturate(dot(normalize(vViewPosition), normal));
          outgoingLight = mix(outgoingLight, fogColor, vGlow.a * (0.05 + 0.5 * pow(1.0 - facing, 3.0)));
        #endif
        #include <opaque_fragment>`)
      .replace('#include <fog_fragment>', `
        #ifdef USE_FOG
          float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
          fogFactor = min(fogFactor, mix(1.0, uHaze, smoothstep(uFrom, uFrom + 45.0, vHigh)));
          gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
        #endif`);
  };
  mat.customProgramCacheKey = () => 'landmark';
  return { mat, uniforms };
}

export function landmarkGeometry(a: Arrays): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(a.pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(a.nor, 4, true));
  g.setAttribute('color', new THREE.BufferAttribute(a.col, 4, true));
  g.setAttribute('glow', new THREE.BufferAttribute(a.glo, 4, true));
  g.setIndex(new THREE.BufferAttribute(a.index, 1));
  g.computeBoundingSphere();
  return g;
}

/** Paint on the ground: wins against it at any distance, and hides nothing that stands on it */
const paintMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8, depthWrite: false });
const PAINT_ORDER = -15; // after the ground of the tiles, before what stands on it

function signMesh(s: Sign): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const font = 'bold 100px "Arial Narrow", Arial, sans-serif';
  ctx.font = font;
  canvas.width = Math.ceil(ctx.measureText(s.text).width) + 16;
  canvas.height = 112;
  ctx.font = font;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(s.text, 8, 58);
  const map = new THREE.CanvasTexture(canvas);
  map.anisotropy = 4;
  const h = s.height * 1.4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry((h * canvas.width) / canvas.height, h), new THREE.MeshBasicMaterial({ map, color: s.color, transparent: true, depthWrite: false }));
  mesh.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-s.along[1], s.along[0]));
  if (s.tilt) mesh.rotateX(-s.tilt);
  mesh.renderOrder = 2;
  return mesh;
}

/** One landmark: its two versions and where they stand */
class Live {
  readonly group = new THREE.Group();
  readonly mesh: { near?: THREE.Mesh; far?: THREE.Mesh } = {};
  readonly asked = { near: 0, far: 0 };
  private paint: THREE.Mesh | null = null;
  private readonly signs: Array<{ mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; glow: number; color: THREE.Color }> = [];
  private readonly shared: ReturnType<typeof landmarkMaterial>;

  constructor(readonly place: LandmarkPlace) {
    this.shared = landmarkMaterial(place.tall?.from ?? 1e6);
    this.group.name = `landmark-${place.id}`;
  }

  accept(m: Model, far: boolean): void {
    // Heights count from its own ground: the haze thins with them
    for (const a of [m.near, m.flat]) if (a) for (let i = 1; i < a.pos.length; i += 3) a.pos[i] -= m.ground;
    const mesh = new THREE.Mesh(landmarkGeometry(m.near), this.shared.mat);
    mesh.castShadow = mesh.receiveShadow = !far;
    mesh.position.y = m.ground;
    this.mesh[far ? 'far' : 'near'] = mesh;
    this.group.add(mesh);
    if (!far && m.flat) {
      this.paint = new THREE.Mesh(landmarkGeometry(m.flat), paintMaterial);
      this.paint.receiveShadow = true;
      this.paint.renderOrder = PAINT_ORDER;
      mesh.add(this.paint);
    }
    if (!far) for (const s of m.signs ?? []) {
      const sign = signMesh(s);
      sign.position.set(s.at[0] - this.place.x, s.at[1] - m.ground, s.at[2] - this.place.z);
      mesh.add(sign);
      this.signs.push({ mesh: sign, glow: s.glow, color: new THREE.Color(s.color) });
    }
    mesh.updateMatrixWorld(true);
  }

  drop(which: 'near' | 'far'): void {
    const mesh = this.mesh[which];
    this.asked[which] = 0;
    if (!mesh) return;
    this.group.remove(mesh);
    mesh.geometry.dispose();
    delete this.mesh[which];
    if (which === 'near') { this.paint?.geometry.dispose(); this.paint = null; }
    if (which === 'near') for (const s of this.signs.splice(0)) { s.mesh.geometry.dispose(); s.mesh.material.map?.dispose(); s.mesh.material.dispose(); }
  }

  /** `d`: distance over the ground, `night` 0..1, `clear` 0..1: how far one sees today */
  update(camera: THREE.Camera, d: number, night: number, clear: number): void {
    const { near, far } = this.mesh;
    const horizon = !!far && (d > NEAR || !near);
    if (near) near.visible = !horizon && d < EDGE + 200;
    if (far) far.visible = horizon;
    const { uniforms } = this.shared;
    uniforms.uNight.value = night;
    const t = THREE.MathUtils.clamp((d - 900) / ((this.place.tall?.reach ?? 0) - 900), 0, 1);
    uniforms.uHaze.value = 1 - 0.3 * clear * (1 - t);
    if (horizon && t >= 1) far!.visible = false;
    const high = GROUND_Y - camera.position.y;
    const s = horizon ? Math.min(1, EDGE / Math.max(1, d)) : 1;
    const { x, y, z } = camera.position;
    this.group.position.set(x + (this.place.x - x) * s, y + high * s, z + (this.place.z - z) * s);
    this.group.scale.setScalar(s);
    this.group.updateMatrixWorld(true);
    // Unlit letters: as bright as the day, at night on their own
    const day = 1 - 0.93 * night;
    for (const g of this.signs) g.mesh.material.color.copy(g.color).multiplyScalar(Math.max(day * 0.85, g.glow * night * 1.4));
  }

  dispose(): void { this.drop('near'); this.drop('far'); this.shared.mat.dispose(); }
}

class LandmarkLoader {
  /** Models on their way, for measurements */
  pending = 0;
  private worker: Worker | null = null;
  private readonly live = new Map<LandmarkId, Live>();
  private restartAt = 0;

  constructor(private readonly root: THREE.Group) {}

  private ask(l: Live, far: boolean): void {
    const now = performance.now();
    if (now < this.restartAt) return;
    if (!this.worker) {
      this.worker = new Worker(new URL('./landmarkWorker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<ModelReply>) => {
        this.pending--;
        const { id, far: isFar, model } = e.data;
        const to = this.live.get(id);
        const which = isFar ? 'far' : 'near';
        if (!to?.asked[which] || to.mesh[which]) return;
        to.accept(model, isFar);
        requestShadowMapUpdate(1);
      };
      // Its script did not load: ask again in a while
      this.worker.onerror = () => { this.stop(); this.restartAt = performance.now() + 4000; };
    }
    l.asked[far ? 'far' : 'near'] = now;
    this.pending++;
    this.worker.postMessage({ id: l.place.id, far } satisfies ModelRequest);
  }

  private stop(): void {
    this.worker?.terminate();
    this.worker = null;
    this.pending = 0;
    this.live.forEach((l) => { l.asked.near = l.asked.far = 0; });
  }

  update(camera: THREE.Camera, scene: THREE.Scene): void {
    const { x, z } = camera.position;
    const night = THREE.MathUtils.smoothstep(-ENV.sunAltDeg, -3, 5);
    const fog = scene.fog as THREE.Fog | null;
    const clear = fog?.isFog ? THREE.MathUtils.clamp((fog.far - 260) / 180, 0, 1) : 1;
    for (const place of LANDMARKS) {
      const d = Math.hypot(place.x - x, place.z - z);
      const reach = place.tall?.reach ?? 0;
      let l = this.live.get(place.id);
      if (d > Math.max(reach, DROP) + 300) {
        if (l) { this.root.remove(l.group); l.dispose(); this.live.delete(place.id); }
        continue;
      }
      if (d > Math.max(reach, LOAD) && !l) continue;
      if (!l) { l = new Live(place); this.live.set(place.id, l); this.root.add(l.group); }
      if (d < LOAD && !l.asked.near) this.ask(l, false);
      else if (d > DROP && l.asked.near) l.drop('near');
      if (reach && !l.asked.far) this.ask(l, true);
      l.update(camera, d, night, clear);
    }
  }

  sleep(): void {
    this.live.forEach((l) => { this.root.remove(l.group); l.dispose(); });
    this.live.clear();
    this.stop();
  }
}

export const Landmarks: React.FC = () => {
  const root = useRef<THREE.Group>(null);
  const loader = useRef<LandmarkLoader | null>(null);
  useEffect(() => () => { loader.current?.sleep(); loader.current = null; }, []);
  useFrame(({ camera, scene }) => {
    if (!cityState.awake) { loader.current?.sleep(); loader.current = null; return; }
    if (!root.current) return;
    loader.current ??= new LandmarkLoader(root.current);
    loader.current.update(camera, scene);
    if (import.meta.env.DEV) (window as unknown as { __landmarks?: LandmarkLoader }).__landmarks = loader.current;
  });
  return <group ref={root} name="landmarks" />;
};
