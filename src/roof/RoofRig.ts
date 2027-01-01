import * as THREE from 'three';
import type { ObjectKind } from '../types';
import { requestShadowMapUpdate } from '../utils/renderControl';
import { ROOFS } from './roof';
import type { RoofPart } from './roofParts';

/** Name of the roof's meshes: the cockpit view leaves them as they are (utils/cockpitShell.ts) */
export const ROOF_MESH = 'folding-roof';

/** Seconds for the whole way */
const TRAVEL_TIME = { soft: 3.2, hard: 4.5 } as const;
/** How far the door panes go down (m) */
const WINDOW_DROP = 0.37;

/**
 * Side view of the NB's soft top: back edge on the body, bow above the seats, front edge on the windscreen (car space,
 * m). It folds like the letter Z: the back lies down forwards, the front folds in half on top of it.
 */
const BACK = { y: 0.87, z: -1.18 };
const BOW = { y: 1.19, z: -0.68 };
const FRONT = { y: 1.215, z: 0.03 };
/** The back part is a little longer than the place for it */
const BACK_FOLDED = 0.5;
/** Each layer lies on the one before (m) */
const LAYER = 0.018;

const ease = (k: number): number => {
  const c = Math.min(1, Math.max(0, k));
  return c * c * (3 - 2 * c);
};
/** Share of the way from a to b, eased */
const phase = (t: number, a: number, b: number) => ease((t - a) / (b - a));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** Moves the vertices of the cloth, `t` from 0 (closed) to 1 (folded). `dy`, `dz`: where this car wears it */
function foldCloth(from: THREE.BufferAttribute, to: THREE.BufferAttribute, t: number, dy: number, dz: number): void {
  const backClosed = Math.atan2(BOW.y - BACK.y, BOW.z - BACK.z);
  const frontClosed = Math.atan2(FRONT.y - BOW.y, FRONT.z - BOW.z);
  const backLength = Math.hypot(BOW.y - BACK.y, BOW.z - BACK.z);
  const half = Math.hypot(FRONT.y - BOW.y, FRONT.z - BOW.z) / 2;
  // Angles of the three parts, 0 = pointing forwards
  const back = mix(backClosed, 0, phase(t, 0.35, 1));
  const middle = mix(frontClosed, Math.PI, phase(t, 0, 0.9));
  const front = mix(frontClosed, 0, phase(t, 0, 0.9));
  const length = mix(backLength, BACK_FOLDED, t);
  const lift = LAYER * t;
  const bowY = BACK.y + Math.sin(back) * length;
  const bowZ = BACK.z + Math.cos(back) * length;
  const midY = bowY + Math.sin(middle) * half + lift;
  const midZ = bowZ + Math.cos(middle) * half;
  const flat = 1 - 0.9 * ease(t);
  const narrow = 1 - 0.05 * t;
  for (let i = 0; i < from.count; i++) {
    const x = from.getX(i);
    const y = from.getY(i) - dy;
    const z = from.getZ(i) - dz;
    // How far along the roof line, and how far below it
    const onBack = z < BOW.z;
    let u = onBack ? (z - BACK.z) / (BOW.z - BACK.z) : (z - BOW.z) / (FRONT.z - BOW.z);
    const line = onBack ? mix(BACK.y, BOW.y, u) : mix(BOW.y, FRONT.y, u);
    const below = line - y;
    let py: number;
    let pz: number;
    let turn: number;
    // The corners behind the doors hang from the bow and go with the back
    if (onBack || (below > 0.1 && z < BOW.z + 0.3)) {
      if (!onBack) u = 1;
      py = BACK.y + Math.sin(back) * length * u;
      pz = BACK.z + Math.cos(back) * length * u + (onBack ? 0 : (z - BOW.z) * (1 - t));
      turn = back - backClosed;
    } else if (u < 0.5) {
      py = bowY + Math.sin(middle) * half * u * 2 + lift * u * 2;
      pz = bowZ + Math.cos(middle) * half * u * 2;
      // Upside down it still hangs below its line
      turn = (middle - frontClosed) * (1 - ease(t));
    } else {
      const k = u * 2 - 1;
      py = midY + Math.sin(front) * half * k + lift * k;
      pz = midZ + Math.cos(front) * half * k;
      turn = front - frontClosed;
    }
    const d = -below * flat;
    py += Math.cos(turn) * d;
    pz -= Math.sin(turn) * d;
    // The lower edge is sewn to the body
    const free = ease((y - 0.85) / 0.08);
    to.setXYZ(i, x * mix(1, narrow, free), mix(y, py, free) + dy, mix(z, pz, free) + dz);
  }
  to.needsUpdate = true;
}

interface Piece {
  part: RoofPart;
  mesh: THREE.Mesh;
}

/** The moving roof of one car. Paint and glass are the car's own materials */
export class RoofRig {
  /** Glass, for the window tint */
  readonly panes: THREE.Mesh[] = [];
  private readonly pieces: Piece[];
  private readonly spec;
  /** 0 = closed, 1 = open; -1 = not drawn yet */
  private travel = -1;

  constructor(body: THREE.Object3D, kind: ObjectKind, parts: readonly RoofPart[], paint: THREE.Material) {
    this.spec = ROOFS[kind]!;
    this.pieces = parts.map((part) => {
      const mesh = new THREE.Mesh(part.geometry, part.material ?? paint);
      mesh.name = ROOF_MESH;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      // Its box is the one of the closed roof
      mesh.frustumCulled = false;
      if (part.material?.transparent) this.panes.push(mesh);
      body.add(mesh);
      return { part, mesh };
    });
  }

  /** Every frame. The first time the roof is simply where it should be */
  update(dt: number, open: boolean): void {
    const target = open ? 1 : 0;
    if (this.travel === target) return;
    const step = Math.min(dt, 0.1) / TRAVEL_TIME[this.spec.type];
    const now = this.travel;
    this.travel = now < 0 ? target : target > now ? Math.min(1, now + step) : Math.max(0, now - step);
    for (const piece of this.pieces) this.pose(piece, this.travel);
    requestShadowMapUpdate(1);
  }

  private pose({ part, mesh }: Piece, t: number): void {
    const { role } = part;
    if (role === 'cloth') {
      mesh.visible = t < 1 || !this.spec.ownStack;
      if (mesh.visible) this.fold(part, mesh, phase(t, 0.2, 1));
      return;
    }
    if (role === 'window') {
      const k = phase(t, 0, 0.25);
      mesh.visible = k < 1;
      mesh.matrix.makeTranslation(0, -WINDOW_DROP * k, 0);
    } else if (role === 'rear') {
      // Up, and back down once the panel has gone under it
      const up = phase(t, 0, 0.3) - phase(t, 0.7, 1);
      turnAbout(mesh.matrix, -0.42 * up, 0.9, -1.5, 0, 0);
    } else {
      const up = phase(t, 0.15, 0.35);
      const back = phase(t, 0.3, 0.55);
      const down = phase(t, 0.5, 0.75);
      turnAbout(mesh.matrix, -1.45 * down, 1.18, -0.36, 0.1 * up - 0.62 * down, -0.5 * back);
      mesh.visible = t < 0.75;
    }
    mesh.matrixWorldNeedsUpdate = true;
  }

  private fold(part: RoofPart, mesh: THREE.Mesh, t: number): void {
    if (t === 0) {
      if (mesh.geometry !== part.geometry) mesh.geometry.dispose();
      mesh.geometry = part.geometry;
      return;
    }
    // A shape of its own only while it is not simply closed
    if (mesh.geometry === part.geometry) mesh.geometry = part.geometry.clone();
    const [dy, dz] = this.spec.borrowed ?? [0, 0];
    foldCloth(part.geometry.getAttribute('position') as THREE.BufferAttribute, mesh.geometry.getAttribute('position') as THREE.BufferAttribute, t, dy, dz);
    mesh.geometry.computeVertexNormals();
  }

  dispose(): void {
    for (const { part, mesh } of this.pieces) if (mesh.geometry !== part.geometry) mesh.geometry.dispose();
  }
}

const _t = new THREE.Matrix4();
/** Turn (rad) about the line across the car at y, z, then move */
function turnAbout(out: THREE.Matrix4, angle: number, y: number, z: number, dy: number, dz: number): void {
  out.makeTranslation(0, y + dy, z + dz).multiply(_t.makeRotationX(angle)).multiply(_t.makeTranslation(0, -y, -z));
}
