import * as THREE from 'three';
import {
  CarDamageState,
  DAMAGE_PART_COUNT,
  DAMAGE_PART_IDS,
  PartStatus,
} from '../../utils/carDamage';
import type { DamageSplit, DamageSplitPiece } from '../../utils/carDamageParts';
import { deformPositions, recomputeAffectedNormals } from '../../utils/carDeform';
import { getDebrisContainer, removeDebris, removeDebrisOf, spawnDebris } from '../../utils/carDebris';
import { requestShadowMapUpdate } from '../../utils/renderControl';

/** Name of the (empty) anchor object a damageable car model adds to its body group */
export const CAR_DAMAGE_ANCHOR = 'car-damage-anchor';

interface RigPart {
  /** Pivot group (hinge) — child of the rig while attached, of the debris container once off */
  pivot: THREE.Group;
  restPos: THREE.Vector3;
  hangAxis: 'x' | 'y' | 'z';
  hangAngle: number;
  /** Centre of mass and half extents in pivot-local space (for the debris body) */
  comLocal: THREE.Vector3;
  halfExtents: THREE.Vector3;
  /** Car-space direction from the car centre to the part (launch direction) */
  outward: THREE.Vector3;
  shown: number;
}

const _v = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _ang = new THREE.Vector3();
const _q = new THREE.Quaternion();

/**
 * Per car instance: swaps the merged (cheap) body for the split body + part pivots on the
 * first damage, poses hanging parts and hands detached ones to the debris integrator.
 * Intact cars keep the merged meshes, so undamaged cars cost no extra draw calls.
 */
/** Per-instance vertex buffers of one template geometry, created on the first dent */
interface DeformBuffers {
  position: THREE.BufferAttribute;
  normal: THREE.BufferAttribute | null;
  affected: Uint8Array;
}

export class CarDamageRig {
  readonly anchor = new THREE.Group();
  /** state.version last drawn; -1 = never synced (a fresh rig applies state without debris) */
  syncedVersion = -1;
  private rigGroup: THREE.Group | null = null;
  private parts: (RigPart | null)[] = [];
  /** Every split mesh with the piece it draws (to swap in dented geometry) */
  private pieceMeshes: Array<{ mesh: THREE.Mesh; piece: DamageSplitPiece }> = [];
  /** Per source geometry; null = shared template buffers (not dented / not deformable) */
  private deform: (DeformBuffers | null)[] = [];
  /** dentVersion last applied; -1 = undeformed */
  private appliedDentVersion = -1;

  constructor(
    private readonly bodyParent: THREE.Object3D,
    private readonly intactMeshes: THREE.Object3D[],
    private readonly getSplit: () => DamageSplit,
    private readonly paintMaterials: THREE.Material[]
  ) {
    this.anchor.name = CAR_DAMAGE_ANCHOR;
    this.anchor.userData.damageRig = this;
    bodyParent.add(this.anchor);
  }

  private build(): void {
    if (this.rigGroup) return;
    const split = this.getSplit();
    const rig = new THREE.Group();
    rig.name = 'car-damage-split';
    const makeMesh = (piece: DamageSplitPiece) => {
      const mat = piece.paintIndex >= 0 ? this.paintMaterials[piece.paintIndex] : piece.material;
      const mesh = new THREE.Mesh(piece.geometry, mat ?? undefined);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      this.pieceMeshes.push({ mesh, piece });
      return mesh;
    };
    for (const piece of split.body) rig.add(makeMesh(piece));

    const carBox = new THREE.Box3();
    for (const p of split.parts) if (p) carBox.union(p.box);
    const carCenter = carBox.isEmpty() ? new THREE.Vector3() : carBox.getCenter(new THREE.Vector3());

    this.parts = split.parts.map((p) => {
      if (!p) return null;
      const pivot = new THREE.Group();
      pivot.name = `car-part-${p.id}`;
      pivot.position.copy(p.pivot);
      const inner = new THREE.Group();
      inner.position.copy(p.pivot).negate();
      inner.matrixAutoUpdate = false;
      inner.updateMatrix();
      for (const piece of p.pieces) inner.add(makeMesh(piece));
      pivot.add(inner);
      rig.add(pivot);
      const center = p.box.getCenter(new THREE.Vector3());
      const outward = center.clone().sub(carCenter);
      outward.y = 0;
      if (outward.lengthSq() < 1e-6) outward.set(0, 0, 1);
      outward.normalize();
      return {
        pivot,
        restPos: p.pivot.clone(),
        hangAxis: p.hangAxis,
        hangAngle: p.hangAngle,
        comLocal: center.clone().sub(p.pivot),
        halfExtents: p.box.getSize(new THREE.Vector3()).multiplyScalar(0.5),
        outward,
        shown: PartStatus.Attached,
      };
    });
    this.rigGroup = rig;
  }

  /** Show the merged or the split body */
  private setSplitVisible(split: boolean): void {
    if (split) {
      this.build();
      if (this.rigGroup && this.rigGroup.parent !== this.bodyParent) this.bodyParent.add(this.rigGroup);
    } else if (this.rigGroup && this.rigGroup.parent) {
      this.rigGroup.parent.remove(this.rigGroup);
    }
    for (const m of this.intactMeshes) m.visible = !split;
  }

  private restPose(part: RigPart, hanging: boolean): void {
    part.pivot.position.copy(part.restPos);
    part.pivot.rotation.set(0, 0, 0);
    if (hanging && part.hangAngle !== 0) part.pivot.rotation[part.hangAxis] = part.hangAngle;
    part.pivot.scale.set(1, 1, 1);
    part.pivot.visible = true;
  }

  private reattach(part: RigPart): void {
    removeDebris(part.pivot);
    if (this.rigGroup && part.pivot.parent !== this.rigGroup) this.rigGroup.add(part.pivot);
  }

  private launch(part: RigPart, state: CarDamageState, nowSec: number, fresh: boolean): void {
    const container = getDebrisContainer();
    if (!container || !this.rigGroup) {
      part.pivot.visible = false;
      return;
    }
    // Keep its world pose: from the car's (possibly hanging) part pose into the scene container
    this.rigGroup.updateWorldMatrix(true, true);
    container.attach(part.pivot);
    part.pivot.updateMatrix();

    // Launch velocity: the car's own velocity at the hit plus a kick away from the body
    this.bodyParent.getWorldQuaternion(_q);
    const li = state.lastImpact;
    const recent = fresh && nowSec - li.time < 0.6;
    const carVx = recent ? li.carVx : 0;
    const carVz = recent ? li.carVz : 0;
    _v.copy(part.outward).applyQuaternion(_q);
    const kick = recent ? 0.7 + Math.min(1.8, li.severity * 0.55) : 0.5;
    const jitter = () => Math.random() * 2 - 1;
    _vel.set(
      carVx * 0.5 + _v.x * kick + jitter() * 0.5,
      (recent ? 1.2 : 0.5) + Math.random() * (recent ? 1.4 : 0.5),
      carVz * 0.5 + _v.z * kick + jitter() * 0.5
    );
    _ang.set(jitter() * 5, jitter() * 4, jitter() * 5).multiplyScalar(recent ? 1 : 0.3);
    spawnDebris(part.pivot, this, part.comLocal, part.halfExtents, _vel, _ang);
    requestShadowMapUpdate(1);
  }

  /** Bring the drawn car in line with its damage state */
  sync(state: CarDamageState, nowSec: number): void {
    const firstSync = this.syncedVersion === -1;
    this.syncedVersion = state.version;

    let anyDamage = state.dentCount > 0;
    for (let i = 0; i < DAMAGE_PART_COUNT; i++) if (state.status[i] !== PartStatus.Attached) anyDamage = true;

    if (!anyDamage) {
      this.releaseDeform();
      // Repaired (or never damaged): every part home, merged body back
      for (const part of this.parts) {
        if (!part) continue;
        this.reattach(part);
        this.restPose(part, false);
        part.shown = PartStatus.Attached;
      }
      this.setSplitVisible(false);
      return;
    }

    this.setSplitVisible(true);
    if (state.dentCount === 0) this.releaseDeform();
    else if (state.dentVersion !== this.appliedDentVersion) this.applyDents(state);
    for (let i = 0; i < this.parts.length; i++) {
      const part = this.parts[i];
      if (!part) continue;
      const want = state.status[i];
      if (want === part.shown) continue;
      if (want === PartStatus.Detached) {
        if (firstSync && nowSec - state.lastImpact.time > 0.6) {
          // Rig (re)mounted long after the part came off: its debris went with the old rig
          part.pivot.visible = false;
        } else {
          this.launch(part, state, nowSec, true);
        }
      } else {
        this.reattach(part);
        this.restPose(part, want === PartStatus.Hanging);
      }
      part.shown = want;
    }
    requestShadowMapUpdate(1);
  }

  /**
   * Re-deform every deformable source from the template positions with all dents of the
   * state. Runs on impact only; the split meshes switch to per-instance geometries that
   * share index / uv buffers with the template and own their positions and normals.
   */
  private applyDents(state: CarDamageState): void {
    const split = this.getSplit();
    if (this.deform.length === 0) this.deform = split.sources.map(() => null);
    const dentedGeoms = new Map<number, THREE.BufferGeometry>();
    for (let si = 0; si < split.sources.length; si++) {
      if (!split.deformable[si]) continue;
      const src = split.sources[si].geometry;
      const srcPos = src.getAttribute('position') as THREE.BufferAttribute | undefined;
      if (!srcPos || srcPos.itemSize !== 3) continue;
      let buf = this.deform[si];
      if (!buf) {
        const srcNrm = src.getAttribute('normal') as THREE.BufferAttribute | undefined;
        buf = {
          position: new THREE.BufferAttribute(new Float32Array(srcPos.count * 3), 3),
          normal: srcNrm && srcNrm.itemSize === 3 ? new THREE.BufferAttribute(new Float32Array(srcPos.count * 3), 3) : null,
          affected: new Uint8Array(srcPos.count),
        };
        this.deform[si] = buf;
      }
      const pos = buf.position.array as Float32Array;
      deformPositions(srcPos.array, pos, srcPos.count, state.dents, state.dentCount, buf.affected);
      buf.position.needsUpdate = true;
      if (buf.normal) {
        const srcNrm = src.getAttribute('normal') as THREE.BufferAttribute;
        recomputeAffectedNormals(
          pos,
          buf.normal.array as Float32Array,
          srcNrm.array,
          src.index ? src.index.array : null,
          srcPos.count,
          buf.affected
        );
        buf.normal.needsUpdate = true;
      }
    }

    // Point every split mesh at the dented buffers of its source
    for (const pm of this.pieceMeshes) {
      const buf = this.deform[pm.piece.sourceIndex];
      if (!buf) continue;
      if (pm.mesh.geometry !== pm.piece.geometry) continue; // already per-instance
      let g = dentedGeoms.get(pm.mesh.id);
      if (!g) {
        g = new THREE.BufferGeometry();
        const shared = pm.piece.geometry;
        for (const name of Object.keys(shared.attributes)) {
          if (name === 'position' || (name === 'normal' && buf.normal)) continue;
          g.setAttribute(name, shared.getAttribute(name));
        }
        g.setAttribute('position', buf.position);
        if (buf.normal) g.setAttribute('normal', buf.normal);
        g.setIndex(shared.index);
        // Dents only push inwards (≤ MAX_TOTAL_DENT): the template bounds still cover them
        g.boundingBox = shared.boundingBox ? shared.boundingBox.clone() : null;
        g.boundingSphere = shared.boundingSphere ? shared.boundingSphere.clone() : null;
        if (g.boundingSphere) g.boundingSphere.radius += 0.4;
        dentedGeoms.set(pm.mesh.id, g);
      }
      pm.mesh.geometry = g;
    }
    this.appliedDentVersion = state.dentVersion;
    requestShadowMapUpdate(1);
  }

  /** Back to the shared template geometry; frees only the per-instance position / normal buffers */
  private releaseDeform(): void {
    if (this.appliedDentVersion === -1) return;
    for (const pm of this.pieceMeshes) {
      const g = pm.mesh.geometry;
      if (g === pm.piece.geometry) continue;
      pm.mesh.geometry = pm.piece.geometry;
      // Strip shared buffers first: disposing them would drop the template's GPU buffers
      const own = new Set<THREE.BufferAttribute | THREE.InterleavedBufferAttribute>();
      const buf = this.deform[pm.piece.sourceIndex];
      if (buf) {
        own.add(buf.position);
        if (buf.normal) own.add(buf.normal);
      }
      for (const name of Object.keys(g.attributes)) {
        if (!own.has(g.getAttribute(name))) g.deleteAttribute(name);
      }
      g.setIndex(null);
      g.dispose();
    }
    this.deform = [];
    this.appliedDentVersion = -1;
  }

  /** Dev aid: push every part outward so the zone split can be checked by eye */
  debugExplode(distance: number): void {
    this.setSplitVisible(distance > 0);
    for (const part of this.parts) {
      if (!part || part.shown === PartStatus.Detached) continue;
      part.pivot.position.copy(part.restPos).addScaledVector(part.outward, distance);
      part.pivot.position.y += distance * 0.5;
    }
  }

  partNames(): string[] {
    return this.parts.map((p, i) => (p ? DAMAGE_PART_IDS[i] : `(${DAMAGE_PART_IDS[i]} missing)`));
  }

  /**
   * Take this car's debris out of the scene and put every part back (call before the car's
   * materials are disposed). Recoverable: a later sync re-applies the stored state without
   * spawning debris, so React StrictMode double effects are harmless.
   */
  dispose(): void {
    removeDebrisOf(this);
    for (const part of this.parts) {
      if (!part) continue;
      this.reattach(part);
      this.restPose(part, false);
      part.shown = PartStatus.Attached;
    }
    this.releaseDeform();
    this.setSplitVisible(false);
    this.syncedVersion = -1;
    // Geometries are shared with the cached split; materials belong to the car instance
  }
}

interface RigLookup {
  rig: CarDamageRig | null;
  retryAt: number;
}
const lookups = new WeakMap<THREE.Object3D, RigLookup>();

function isLive(rig: CarDamageRig, root: THREE.Object3D): boolean {
  let p: THREE.Object3D | null = rig.anchor;
  while (p) {
    if (p === root) return true;
    p = p.parent;
  }
  return false;
}

/** Cached lookup of the damage rig inside a car group; null for models without one */
export function getCarDamageRig(carGroup: THREE.Object3D, nowMs: number): CarDamageRig | null {
  let entry = lookups.get(carGroup);
  if (entry && entry.rig && isLive(entry.rig, carGroup)) return entry.rig;
  if (entry && !entry.rig && nowMs < entry.retryAt) return null;
  const anchor = carGroup.getObjectByName(CAR_DAMAGE_ANCHOR);
  const rig = (anchor?.userData.damageRig as CarDamageRig | undefined) ?? null;
  if (!entry) {
    entry = { rig, retryAt: nowMs + 400 };
    lookups.set(carGroup, entry);
  } else {
    entry.rig = rig;
    entry.retryAt = nowMs + 400;
  }
  return rig;
}
