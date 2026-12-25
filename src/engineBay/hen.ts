import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { IBL_HOLDER } from '../utils/lighting';

/** What sits under the bonnet of Julek's Trabant: a hen on her nest. Metres, nest on y = 0, beak towards +Z */
const FEATHER = '#a8552a';
const DARK = '#5e2c17';
const GOLD = '#c9823c';
const RED = '#c4201c';
const BEAK = '#e0a030';
const STRAW = ['#d9b85c', '#c49f45', '#e6cb7a'];

/** Top of the comb (m) */
export const HEN_HEIGHT = 0.47;
/** The head turns round this point */
const NECK = new THREE.Vector3(0, 0.27, 0.1);

function paint(g: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  flat.deleteAttribute('uv');
  const c = new THREE.Color(color);
  const data = new Float32Array(flat.getAttribute('position').count * 3);
  for (let i = 0; i < data.length; i += 3) c.toArray(data, i);
  flat.setAttribute('color', new THREE.BufferAttribute(data, 3));
  return flat;
}
/** Stretched ball, tilted round X */
const ball = (sx: number, sy: number, sz: number, x: number, y: number, z: number, color: string, tilt = 0): THREE.BufferGeometry =>
  paint(new THREE.SphereGeometry(1, 14, 10).scale(sx, sy, sz).rotateX(tilt).translate(x, y, z), color);

function sitting(): THREE.BufferGeometry {
  const g = [
    ball(0.115, 0.105, 0.165, 0, 0.18, 0, FEATHER),
    ball(0.085, 0.1, 0.085, 0, 0.21, 0.09, GOLD, 0.3),
    ...[-1, 1].map((s) => ball(0.03, 0.07, 0.12, s * 0.105, 0.19, -0.02, DARK, 0.15)),
    // Tail: a fan of feathers
    ...[-2, -1, 0, 1, 2].map((i) => ball(0.018, 0.1, 0.035, i * 0.022, 0.29 - Math.abs(i) * 0.012, -0.17, i % 2 ? FEATHER : DARK, -0.55)),
    // Nest: a ring with loose straws, and two eggs beside her
    paint(new THREE.TorusGeometry(0.17, 0.05, 8, 24).rotateX(Math.PI / 2).scale(1, 1, 1.1).translate(0, 0.05, 0), STRAW[1]),
    paint(new THREE.CylinderGeometry(0.17, 0.17, 0.04, 20).translate(0, 0.03, 0), STRAW[1]),
    ball(0.024, 0.024, 0.031, 0.125, 0.09, 0.115, '#f1e2cc'),
    ball(0.024, 0.024, 0.031, -0.12, 0.09, 0.125, '#e9cfae'),
  ];
  for (let i = 0; i < 90; i++) {
    const a = i * 2.4;
    const r = 0.13 + ((i * 7) % 11) * 0.009;
    g.push(paint(new THREE.BoxGeometry(0.004, 0.004, 0.12).rotateX(((i * 5) % 9) * 0.1 - 0.4).rotateY(a + 1.2 + ((i * 3) % 7) * 0.12)
      .translate(Math.sin(a) * r, 0.055 + ((i * 3) % 8) * 0.007, Math.cos(a) * r * 1.1), STRAW[i % 3]));
  }
  return mergeGeometries(g);
}

function head(): THREE.BufferGeometry {
  return mergeGeometries([
    ball(0.042, 0.085, 0.045, 0, 0.05, 0.02, GOLD, 0.25),
    ball(0.04, 0.04, 0.046, 0, 0.125, 0.045, FEATHER),
    paint(new THREE.ConeGeometry(0.016, 0.045, 8).rotateX(Math.PI / 2).translate(0, 0.12, 0.108), BEAK),
    ...[0, 1, 2].map((i) => ball(0.007, 0.022, 0.016, 0, 0.17 - Math.abs(i - 1) * 0.006, 0.02 + i * 0.022, RED)),
    ...[-1, 1].map((s) => ball(0.007, 0.02, 0.011, s * 0.012, 0.09, 0.09, RED)),
    ...[-1, 1].map((s) => ball(0.008, 0.008, 0.008, s * 0.034, 0.133, 0.062, '#e8932a')),
    ...[-1, 1].map((s) => ball(0.005, 0.005, 0.005, s * 0.0395, 0.133, 0.064, '#0b0b0b')),
  ]);
}

/** Shared by all the hens, never disposed */
let shapes: { body: THREE.BufferGeometry; head: THREE.BufferGeometry; material: THREE.MeshStandardMaterial } | null = null;

export function makeHen(): THREE.Group {
  shapes ??= { body: sitting(), head: head(), material: new THREE.MeshStandardMaterial({ name: 'hen', vertexColors: true, roughness: 0.9, envMapIntensity: 0.7 }) };
  const hen = new THREE.Group();
  hen.name = 'hen';
  const top = new THREE.Mesh(shapes.head, shapes.material);
  top.name = 'hen-head';
  top.position.copy(NECK);
  hen.add(new THREE.Mesh(shapes.body, shapes.material), top);
  for (const m of hen.children) m.receiveShadow = true;
  return hen;
}

/** She looks round in jerks, as hens do */
export function moveHen(hen: THREE.Object3D, now: number): void {
  const m = shapes!.material;
  const env = IBL_HOLDER.environment;
  if (m.envMap !== env) {
    if ((m.envMap === null) !== (env === null)) m.needsUpdate = true;
    m.envMap = env;
  }
  const at = (n: number): number => Math.sin(n * 12.9) * 0.75;
  const t = now / 0.9;
  const n = Math.floor(t);
  const f = Math.min(1, (t - n) * 7);
  const top = hen.children[1];
  top.rotation.y = at(n - 1) + (at(n) - at(n - 1)) * f;
  top.rotation.z = top.rotation.y * 0.25;
  top.rotation.x = Math.sin(f * Math.PI) * 0.12;
}
