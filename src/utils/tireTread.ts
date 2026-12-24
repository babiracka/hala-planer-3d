import * as THREE from 'three';
import { getWheelProfiles, sectionShare, TIRE_TREAD_NAME, TireShape, WheelProfile } from './tireStretch';
import type { WheelRig } from './wheelRig';

/**
 * Knobbly tread of the rally and A/T tyres: rubber blocks standing on the car's own tyre, one mesh per wheel.
 * They are looks only, the rolling radius stays that of the tyre under them.
 */
interface TreadPattern {
  /** Blocks around the wheel */
  count: number;
  /** Height of the blocks (m) */
  height: number;
  /** Rows across: from / to as a share of the half width (-1..1), length as a share of the pitch, shift in pitches */
  rows: ReadonlyArray<{ from: number; to: number; length: number; shift: number }>;
}

/** By `tireCompound` */
const PATTERNS: Readonly<Record<number, TreadPattern>> = {
  // Rally: small square blocks in dense rows
  3: {
    count: 44,
    height: 0.009,
    rows: [
      { from: -0.98, to: -0.62, length: 0.62, shift: 0 },
      { from: -0.52, to: -0.08, length: 0.6, shift: 0.5 },
      { from: 0.08, to: 0.52, length: 0.6, shift: 0 },
      { from: 0.62, to: 0.98, length: 0.62, shift: 0.5 },
    ],
  },
  // A/T: big blocks, the outer ones reach over the shoulder
  4: {
    count: 26,
    height: 0.013,
    rows: [
      { from: -1, to: -0.5, length: 0.66, shift: 0 },
      { from: -0.4, to: 0.06, length: 0.74, shift: 0.5 },
      { from: -0.06, to: 0.4, length: 0.74, shift: 0 },
      { from: 0.5, to: 1, length: 0.66, shift: 0.5 },
    ],
  },
};

/** How deep the blocks sit in the tyre (m): low-poly tyres are not quite round */
const SUNK = 0.012;

let material: THREE.MeshStandardMaterial | null = null;
const getMaterial = () =>
  (material ??= new THREE.MeshStandardMaterial({ name: TIRE_TREAD_NAME, color: 0x17181a, roughness: 0.95, metalness: 0 }));

function buildTread(p: WheelProfile, shape: TireShape | null, pattern: TreadPattern): THREE.BufferGeometry {
  const outerR = shape?.outerR ?? p.rOuter;
  const beadR = p.rInner * (shape?.growth ?? 1);
  const kWidth = shape?.treadWidth ?? 1;
  // Point on the tyre's surface at a share of its half width
  const surface = (u: number) => {
    const { envelope } = p.sides[u < 0 ? 0 : 1];
    const half = Math.max(...envelope.slice(envelope.length >> 1));
    const x = Math.abs(u) * half;
    return { x: Math.sign(u) * x * kWidth, r: beadR + (outerR - beadR) * sectionShare(envelope, x) };
  };
  const out: number[] = [];
  const point = (x: number, r: number, a: number) => [x, Math.cos(a) * r, Math.sin(a) * r];
  const quad = (a: number[], b: number[], c: number[], d: number[]) => out.push(...a, ...b, ...c, ...a, ...c, ...d);
  const pitch = (Math.PI * 2) / pattern.count;
  for (const row of pattern.rows) {
    const from = surface(row.from);
    const to = surface(row.to);
    const half = (pitch * row.length) / 2;
    for (let i = 0; i < pattern.count; i++) {
      const mid = (i + row.shift) * pitch;
      const ring = (dr: number, w: number) => [
        point(from.x, from.r + dr, mid - w),
        point(to.x, to.r + dr, mid - w),
        point(to.x, to.r + dr, mid + w),
        point(from.x, from.r + dr, mid + w),
      ];
      // Narrower at the top, like a real block
      const top = ring(pattern.height, half * 0.86);
      const low = ring(-SUNK, half);
      quad(top[3], top[2], top[1], top[0]);
      for (let k = 0; k < 4; k++) {
        const n = (k + 1) % 4;
        quad(top[k], top[n], low[n], low[k]);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

const states = new WeakMap<WheelRig, { key: string; meshes: THREE.Mesh[] }>();

export function releaseTread(rig: WheelRig): void {
  states.get(rig)?.meshes.forEach((mesh) => {
    mesh.removeFromParent();
    mesh.geometry.dispose();
  });
  states.delete(rig);
}

/** Puts the blocks on the wheels (after `applyTireShapes`); rebuilds only when the tyre or the compound changes */
export function applyTread(rig: WheelRig, compound: number, shapes: Array<TireShape | null>): void {
  const pattern = PATTERNS[compound];
  const key = pattern ? `${compound}|${JSON.stringify(shapes)}` : '';
  if ((states.get(rig)?.key ?? '') === key) return;
  releaseTread(rig);
  if (!pattern) return;
  const profiles = getWheelProfiles(rig);
  const meshes: THREE.Mesh[] = [];
  for (const wheel of rig.wheels) {
    const p = profiles[wheel.index];
    if (!p) continue;
    const mesh = new THREE.Mesh(buildTread(p, shapes[wheel.index], pattern), getMaterial());
    mesh.name = TIRE_TREAD_NAME;
    mesh.receiveShadow = true;
    wheel.tire.add(mesh);
    meshes.push(mesh);
  }
  states.set(rig, { key, meshes });
}
