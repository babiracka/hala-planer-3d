import * as THREE from 'three';
import type { RigWheel } from '../../utils/wheelRig';

/**
 * Glow of a hot brake disc: a ring laid over whatever is seen between the spokes, which is the model's own disc.
 * The models do not say where that is, so it is measured once per wheel from the shape of its outer side.
 */

/** Ring in shares of the rim's radius */
const INNER = 0.34;
const OUTER = 0.7;
const SPOKES = 48;
const RINGS = 5;
/** Depth between the spokes and what is between them (m), going round at one radius; less = a hubcap that hides the brakes */
const MIN_DEPTH = 0.01;
const LEVELS = 24;

let ring: THREE.BufferGeometry | null = null;
/** Facing +X, radius 1; fades out towards the hub and the edge */
function ringGeometry(): THREE.BufferGeometry {
  if (ring) return ring;
  const g = new THREE.RingGeometry(INNER, OUTER, 40, 4);
  const p = g.attributes.position;
  const colors = new Float32Array(p.count * 4).fill(1);
  for (let i = 0; i < p.count; i++) {
    const s = (Math.hypot(p.getX(i), p.getY(i)) - INNER) / (OUTER - INNER);
    colors[i * 4 + 3] = 0.3 + 0.7 * Math.sin(Math.PI * s);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 4));
  return (ring = g.rotateY(Math.PI / 2));
}

const materials: THREE.MeshBasicMaterial[] = [];
/** One per step of heat for all cars: dark red, then orange bright enough to bloom */
function glowMaterial(heat: number): THREE.MeshBasicMaterial {
  const level = Math.max(1, Math.round(heat * LEVELS));
  return (materials[level] ??= (() => {
    const h = level / LEVELS;
    const m = new THREE.MeshBasicMaterial({
      name: 'brake-glow', vertexColors: true, transparent: true, depthWrite: false, opacity: Math.min(1, 0.15 + 1.6 * h),
      side: THREE.DoubleSide, toneMapped: false, fog: false, polygonOffset: true, polygonOffsetFactor: -2,
    });
    m.color.setRGB(0.35 + 2.4 * h * h, 0.01 + 0.24 * h * h * h, 0.03 * h ** 4);
    return m;
  })());
}

const toSpin = new THREE.Matrix4();
const m4 = new THREE.Matrix4();
const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

interface Seat { x: number; radius: number }

/** Where the disc is seen, or null when the wheel is closed */
function measure(wheel: RigWheel, meshes: THREE.Mesh[]): Seat | null {
  const side = wheel.sideSign;
  wheel.spin.updateWorldMatrix(true, true);
  toSpin.copy(wheel.spin.matrixWorld).invert();
  const eachTriangle = (fn: () => void) => {
    for (const mesh of meshes) {
      m4.multiplyMatrices(toSpin, mesh.matrixWorld);
      const { position } = mesh.geometry.attributes;
      const index = mesh.geometry.index;
      const n = index ? index.count : position.count;
      for (let i = 0; i + 2 < n; i += 3) {
        for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(position, index ? index.getX(i + k) : i + k).applyMatrix4(m4);
        fn();
      }
    }
  };
  let radius = 0;
  eachTriangle(() => { for (const p of v) radius = Math.max(radius, Math.hypot(p.y, p.z)); });
  if (radius <= 0) return null;

  // Outermost surface at points spread over the ring
  const depth = new Float32Array(SPOKES * RINGS).fill(-Infinity);
  const py = new Float32Array(depth.length);
  const pz = new Float32Array(depth.length);
  for (let i = 0; i < depth.length; i++) {
    const r = radius * (INNER + ((OUTER - INNER) * ((i % RINGS) + 0.5)) / RINGS);
    const a = ((Math.floor(i / RINGS) + 0.37) / SPOKES) * Math.PI * 2;
    py[i] = Math.cos(a) * r;
    pz[i] = Math.sin(a) * r;
  }
  eachTriangle(() => {
    const [a, b, c] = v;
    const det = (b.y - a.y) * (c.z - a.z) - (c.y - a.y) * (b.z - a.z);
    if (Math.abs(det) < 1e-10) return;
    const y0 = Math.min(a.y, b.y, c.y), y1 = Math.max(a.y, b.y, c.y), z0 = Math.min(a.z, b.z, c.z), z1 = Math.max(a.z, b.z, c.z);
    for (let i = 0; i < depth.length; i++) {
      const y = py[i], z = pz[i];
      if (y < y0 || y > y1 || z < z0 || z > z1) continue;
      const s = ((y - a.y) * (c.z - a.z) - (c.y - a.y) * (z - a.z)) / det;
      const t = ((b.y - a.y) * (z - a.z) - (y - a.y) * (b.z - a.z)) / det;
      if (s < 0 || t < 0 || s + t > 1) continue;
      depth[i] = Math.max(depth[i], (a.x + s * (b.x - a.x) + t * (c.x - a.x)) * side);
    }
  });
  const seen = Array.from(depth).filter(Number.isFinite).sort((p, q) => p - q);
  // Hardly anything in there: open spokes with no disc modelled, so it goes a little behind them
  if (seen.length < depth.length * 0.15) return null;
  const front = seen[Math.floor(seen.length * 0.9)];
  if (seen.length < depth.length * 0.85) return { x: (front - 0.05) * side, radius };
  const back = seen[Math.floor(seen.length * 0.2)];
  let gap = 0;
  for (let k = 0; k < RINGS; k++) {
    const round = Array.from({ length: SPOKES }, (_, i) => depth[i * RINGS + k]).filter(Number.isFinite).sort((p, q) => p - q);
    if (round.length) gap = Math.max(gap, round[Math.floor(round.length * 0.9)] - round[Math.floor(round.length * 0.2)]);
  }
  return Math.min(gap, front - back) < MIN_DEPTH ? null : { x: (back + 0.003) * side, radius };
}

interface Glow { key: string; mesh: THREE.Mesh | null }
const glows = new WeakMap<RigWheel, Glow>();

/** `heat` 0..1, 0 = no glow. Cheap while nothing changes */
export function showDiscGlow(wheel: RigWheel, heat: number): void {
  let glow = glows.get(wheel);
  if (heat <= 0) {
    if (glow?.mesh) glow.mesh.visible = false;
    return;
  }
  // Other rims from the workshop: measure again
  let key = '';
  for (const o of wheel.spin.children) if (o.name === 'rim-design') key = (o as THREE.Mesh).geometry.uuid;
  if (!key) for (const o of wheel.rim.children) key += (o as THREE.Mesh).geometry?.uuid ?? '';
  if (glow?.key !== key) {
    glow?.mesh?.removeFromParent();
    const own = wheel.spin.children.filter((o) => o.name === 'rim-design') as THREE.Mesh[];
    const meshes = own.length ? own : (wheel.rim.children.filter((o) => (o as THREE.Mesh).isMesh) as THREE.Mesh[]);
    const seat = measure(wheel, meshes);
    let mesh: THREE.Mesh | null = null;
    if (seat) {
      mesh = new THREE.Mesh(ringGeometry());
      mesh.name = 'brake-glow';
      mesh.raycast = () => undefined;
      mesh.position.x = seat.x;
      mesh.scale.set(1, seat.radius, seat.radius);
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      wheel.spin.add(mesh);
    }
    glows.set(wheel, (glow = { key, mesh }));
  }
  if (!glow.mesh) return;
  glow.mesh.material = glowMaterial(heat);
  glow.mesh.visible = true;
}
