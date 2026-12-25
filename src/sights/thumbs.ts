import * as THREE from 'three';
import type { LandmarkId, ModelReply, ModelRequest } from '../city/landmarks/model';
import { LANDMARKS } from '../city/landmarks/sites';
import { isSeen, SIGHTS, type Sight } from './sights';

/**
 * Pictures of the seen sights for the big map, made of the very models that stand in the city: seen from the south and
 * from above, as the map is, and to its scale. Each is rendered once, the first time the map is open, on a graphics
 * context of its own that is let go afterwards.
 */
export interface Thumb {
  image: HTMLCanvasElement;
  /** Size (m), and where in it the middle of the sight stands on the ground */
  w: number;
  h: number;
  cx: number;
  cy: number;
}

/** How steeply the camera looks down */
const TILT = THREE.MathUtils.degToRad(48);
const [SIN, COS] = [Math.sin(TILT), Math.cos(TILT)];
const PIXELS = 512;
/** Room for the rim around it (m of the picture's longer side) */
const PAD = 0.05;

const thumbs = new Map<LandmarkId, Thumb>();
const failed = new Set<LandmarkId>();
let busy = false;

function draw(gl: THREE.WebGLRenderer, s: Sight, { model: { near, ground } }: ModelReply): Thumb {
  const place = LANDMARKS.find((l) => l.id === s.id)!;
  const { pos, index } = near;
  // Around the middle of the sight, on its own ground
  const [ox, oz] = [place.x - s.x, place.z - s.z];
  for (let i = 0; i < pos.length; i += 3) { pos[i] += ox; pos[i + 1] -= ground; pos[i + 2] += oz; }
  // What belongs to the model but stands further off (the bridge of the cathedral) would only make it smaller
  const kept: number[] = [];
  const box = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
  const cut = s.cut ?? s.r * 1.1;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3];
    if (Math.hypot(pos[a] + pos[b] + pos[c], pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3 > cut) continue;
    if (Math.max(pos[a + 1], pos[b + 1], pos[c + 1]) < -8) continue;
    kept.push(index[i], index[i + 1], index[i + 2]);
    for (const v of [a, b, c]) {
      const y = pos[v + 1] * COS - pos[v] * SIN;
      box.x0 = Math.min(box.x0, -pos[v + 2]);
      box.x1 = Math.max(box.x1, -pos[v + 2]);
      box.y0 = Math.min(box.y0, y);
      box.y1 = Math.max(box.y1, y);
    }
  }
  const pad = Math.max(box.x1 - box.x0, box.y1 - box.y0) * PAD;
  box.x0 -= pad; box.x1 += pad; box.y0 -= pad; box.y1 += pad;
  const [w, h] = [box.x1 - box.x0, box.y1 - box.y0];
  const scale = PIXELS / Math.max(w, h);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(near.nor, 4, true));
  geometry.setAttribute('color', new THREE.BufferAttribute(near.col, 4, true));
  geometry.setIndex(kept);
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = mesh.receiveShadow = true;
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight('#fff1d8', 4.3);
  const size = Math.max(cut, s.h) * 1.4;
  // From the south-west
  sun.position.set(size, size * 1.5, size * 0.9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = size / 500;
  Object.assign(sun.shadow.camera, { left: -size, right: size, top: size, bottom: -size, near: 1, far: size * 5 });
  scene.add(mesh, sun, new THREE.HemisphereLight('#dbe9ff', '#a39a8a', 3.2));

  const camera = new THREE.OrthographicCamera(box.x0, box.x1, box.y1, box.y0, 1, 4000);
  camera.position.set(COS * 1500, SIN * 1500, 0);
  camera.lookAt(0, 0, 0);
  gl.setSize(Math.ceil(w * scale), Math.ceil(h * scale), false);
  gl.render(scene, camera);

  const image = document.createElement('canvas');
  image.width = gl.domElement.width;
  image.height = gl.domElement.height;
  const ctx = image.getContext('2d')!;
  // A light rim, to stand out from the map and from its veil
  ctx.shadowColor = '#ffffff';
  ctx.shadowBlur = PIXELS * 0.012;
  for (let i = 0; i < 4; i++) ctx.drawImage(gl.domElement, 0, 0);
  sun.shadow.map?.dispose();
  geometry.dispose();
  material.dispose();
  return { image, w, h, cx: -box.x0, cy: box.y1 };
}

const build = (worker: Worker, id: LandmarkId): Promise<ModelReply> => new Promise((done, fail) => {
  worker.onmessage = (e: MessageEvent<ModelReply>) => done(e.data);
  worker.onerror = () => fail(new Error(`No model of ${id}`));
  worker.postMessage({ id, far: false } satisfies ModelRequest);
});

const missing = (): Sight | undefined => SIGHTS.find((s) => isSeen(s.id) && !thumbs.has(s.id) && !failed.has(s.id));

async function makeAll(): Promise<void> {
  busy = true;
  let worker: Worker | null = null;
  let gl: THREE.WebGLRenderer | null = null;
  try {
    worker = new Worker(new URL('../city/landmarks/landmarkWorker.ts', import.meta.url), { type: 'module' });
    gl = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    gl.shadowMap.enabled = true;
    gl.shadowMap.type = THREE.PCFSoftShadowMap;
    for (let s = missing(); s; s = missing()) {
      try {
        thumbs.set(s.id, draw(gl, s, await build(worker, s.id)));
      } catch { failed.add(s.id); /* its sign stays, until the next visit */ }
    }
  } catch {
    SIGHTS.forEach((s) => { if (!thumbs.has(s.id)) failed.add(s.id); });
  } finally {
    worker?.terminate();
    gl?.dispose();
    gl?.forceContextLoss();
    busy = false;
  }
}

/** Null until it is ready: the map is drawn again and again anyway */
export function thumbOf(id: LandmarkId): Thumb | null {
  const thumb = thumbs.get(id);
  if (thumb) return thumb;
  if (!busy && missing()) void makeAll();
  return null;
}
