import * as THREE from 'three';
import { currentSidewall, getWheelProfiles, sectionShare, TIRE_TREAD_NAME, TireShape, WheelProfile } from './tireStretch';
import type { RigWheel, WheelRig } from './wheelRig';

/**
 * Knobbly tread of the rally and A/T tyres: rubber blocks standing on the car's own tyre, one mesh per wheel.
 * The A/T tyre also has raised white letters on its outer side. They are looks only, the rolling radius stays that of the tyre under them.
 */
interface TreadPattern {
  /** Blocks around the wheel */
  count: number;
  /** Height of the blocks (m) */
  height: number;
  /** White letters on the sidewall */
  letters?: string;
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
    letters: 'HALA A/T',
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

/** Band of the sidewall with the letters (section height) */
const LETTERS_FROM = 8 / 24;
const LETTERS_TO = 18 / 24;
/** Above the rubber (m), so the flat facets of a low-poly tyre do not cut through */
const LETTERS_LIFT = 0.003;
const LETTERS_REPEAT = 2;

const letterMaterials = new Map<string, THREE.MeshStandardMaterial>();

/** Half a turn of the sidewall: the name once, the rest is empty */
function getLetterMaterial(text: string): THREE.MeshStandardMaterial {
  let mat = letterMaterials.get(text);
  if (mat) return mat;
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#fff';
  ctx.font = '900 150px "Arial Black", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, canvas.width / 2, 118, canvas.width * 0.6);
  const alphaMap = new THREE.CanvasTexture(canvas);
  alphaMap.wrapS = THREE.RepeatWrapping;
  alphaMap.anisotropy = 8;
  mat = new THREE.MeshStandardMaterial({ name: 'tire-letters', color: 0xe9e7e0, roughness: 0.85, alphaMap, transparent: true, depthWrite: false });
  letterMaterials.set(text, mat);
  return mat;
}

function buildLetters(wheel: RigWheel): THREE.BufferGeometry {
  const side = wheel.sideSign;
  const at = currentSidewall(wheel, side);
  // One ring per measured sample (1/24 of the height): fewer would cut through a bulging sidewall
  const [RINGS, STEPS] = [10, 64];
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let j = 0; j <= RINGS; j++) {
    const v = j / RINGS;
    const { x, r } = at(LETTERS_FROM + (LETTERS_TO - LETTERS_FROM) * v);
    for (let i = 0; i <= STEPS; i++) {
      const a = (i / STEPS) * Math.PI * 2;
      position.push(x + side * LETTERS_LIFT, Math.cos(a) * r, Math.sin(a) * r);
      // Read clockwise from the outside on both sides of the car
      uv.push((-side * i * LETTERS_REPEAT) / STEPS, v);
      if (j === RINGS || i === STEPS) continue;
      const p = j * (STEPS + 1) + i;
      const up = p + STEPS + 1;
      if (side > 0) index.push(p, up, up + 1, p, up + 1, p + 1);
      else index.push(p, up + 1, up, p, p + 1, up + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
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
    const parts = [new THREE.Mesh(buildTread(p, shapes[wheel.index], pattern), getMaterial())];
    if (pattern.letters) parts.push(new THREE.Mesh(buildLetters(wheel), getLetterMaterial(pattern.letters)));
    for (const mesh of parts) {
      mesh.name = TIRE_TREAD_NAME;
      mesh.receiveShadow = true;
      wheel.tire.add(mesh);
      meshes.push(mesh);
    }
  }
  states.set(rig, { key, meshes });
}
