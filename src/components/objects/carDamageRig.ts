import * as THREE from 'three';
import {
  CarDamageState,
  DAMAGE_PART_COUNT,
  DEBRIS_POSE_LENGTH,
  DAMAGE_PART_IDS,
  PartStatus,
} from '../../utils/carDamage';
import type { LidShape } from '../../engineBay/lid';
import type { DamageSplit, DamageSplitPiece } from '../../utils/carDamageParts';
import { deformPositions, recomputeAffectedNormals } from '../../utils/carDeform';
import { getDebrisContainer, removeDebris, removeDebrisOf, spawnDebris } from '../../utils/carDebris';
import { requestShadowMapUpdate } from '../../utils/renderControl';

/** Name of the (empty) anchor object a damageable car model adds to its body group */
export const CAR_DAMAGE_ANCHOR = 'car-damage-anchor';

/** Extra parts bolted to the car (body kit): told about every damage change of the car */
export interface DamageAttachment {
  /**
   * `carrier(i)` = group moving with damage part i, in car space; null when the part does not exist or
   * the car is drawn whole. `state` null = undamaged.
   */
  syncDamage(state: CarDamageState | null, carrier: (partIndex: number) => THREE.Object3D | null): void;
}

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

/** Shown state of a part that has been unbolted, next to PartStatus */
const UNBOLTED = 3;

const isSeatPiece = (piece: DamageSplitPiece): boolean => piece.paintIndex < 0 && !piece.behind && !!piece.material && !piece.material.transparent;
/** Triangles inside and outside of the holes */
function cutSeats(g: THREE.BufferGeometry, holes: readonly THREE.Box3[]): { seat: number[]; rest: number[] } {
  const seat: number[] = [];
  const rest: number[] = [];
  const pos = g.getAttribute('position');
  const count = g.index ? g.index.count : pos.count;
  for (let i = 0; i + 2 < count; i += 3) {
    const tri = [0, 1, 2].map((k) => (g.index ? g.index.getX(i + k) : i + k));
    _v.set(0, 0, 0);
    for (const v of tri) { _v.x += pos.getX(v) / 3; _v.y += pos.getY(v) / 3; _v.z += pos.getZ(v) / 3; }
    (holes.some((h) => h.containsPoint(_v)) ? seat : rest).push(...tri);
  }
  return { seat, rest };
}
/** The same vertices with other triangles */
function shareVertices(g: THREE.BufferGeometry, triangles: number[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(g.attributes)) out.setAttribute(name, g.getAttribute(name));
  out.setIndex(triangles);
  out.boundingBox = g.boundingBox?.clone() ?? null;
  out.boundingSphere = g.boundingSphere?.clone() ?? null;
  return out;
}

/** Dev measurement (ms): split lookup / build in the dent pass, vertex deform, and the last rig build */
export const lastDeformTiming = { splitMs: 0, deformMs: 0, buildMs: 0 };

export class CarDamageRig {
  readonly anchor = new THREE.Group();
  /** state.version last drawn; -1 = never synced (a fresh rig applies state without debris) */
  syncedVersion = -1;
  /** Flat tyres last drawn (flatTirePose.ts) */
  syncedTires = 0;
  private rigGroup: THREE.Group | null = null;
  private parts: (RigPart | null)[] = [];
  /** Every split mesh with the piece it draws (to swap in dented geometry) */
  private pieceMeshes: Array<{ mesh: THREE.Mesh; piece: DamageSplitPiece }> = [];
  /** Meshes currently drawing a per-instance dented geometry, with the shared one to restore */
  private dentedMeshes = new Map<THREE.Mesh, { shared: THREE.BufferGeometry; sourceIndex: number }>();
  /** Per source geometry; null = shared template buffers (not dented / not deformable) */
  private deform: (DeformBuffers | null)[] = [];
  /** dentVersion last applied; -1 = undeformed */
  private appliedDentVersion = -1;
  readonly attachments: DamageAttachment[] = [];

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

  /** Factory materials of the merged body, before any swap */
  private readonly stockMaterials = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  private swaps: ReadonlyMap<THREE.Material, THREE.Material> = new Map();
  /** Glass that is no part of the body (folding roof): only follows the swaps */
  readonly panes: THREE.Mesh[] = [];

  /** Draw some of the model's own materials with others (window tint), on the whole car and on its loose parts */
  setMaterialSwaps(swaps: ReadonlyMap<THREE.Material, THREE.Material>): void {
    this.swaps = swaps;
    for (const m of [...this.intactMeshes, ...this.panes]) {
      const mesh = m as THREE.Mesh;
      const stock = this.stockMaterials.get(mesh) ?? mesh.material;
      this.stockMaterials.set(mesh, stock);
      if (!Array.isArray(stock)) mesh.material = swaps.get(stock) ?? stock;
    }
    for (const { mesh, piece } of this.pieceMeshes) {
      if (piece.paintIndex < 0 && piece.material) mesh.material = swaps.get(piece.material) ?? piece.material;
    }
  }

  /** Cuts the body into parts ahead of the first dent. Kept for the model, so it happens once */
  prepare(): void {
    if (!this.rigGroup) this.getSplit();
  }

  private build(): void {
    if (this.rigGroup) return;
    const tSplit = performance.now();
    const split = this.getSplit();
    lastDeformTiming.buildMs = performance.now() - tSplit;
    const rig = new THREE.Group();
    rig.name = 'car-damage-split';
    const makeMesh = (piece: DamageSplitPiece) => {
      const mat = piece.paintIndex >= 0 ? this.paintMaterials[piece.paintIndex] : piece.material && (this.swaps.get(piece.material) ?? piece.material);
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

  /** Parts somebody has unbolted (assembly/): bit = DAMAGE_PART_IDS index. Hidden, without any debris */
  private removed = 0;
  /** Where seats have been taken out, in car space */
  private seatHoles: readonly THREE.Box3[] = [];
  private cutMeshes = new Map<THREE.Mesh, THREE.BufferGeometry>();

  /** `holes`: the same array as long as nothing changes */
  setRemoved(mask: number, holes: readonly THREE.Box3[], state: CarDamageState, nowSec: number): void {
    if (mask === this.removed && holes === this.seatHoles) return;
    this.removed = mask;
    this.seatHoles = holes;
    this.sync(state, nowSec);
  }
  hasPart(index: number): boolean {
    return this.getSplit().parts[index] != null;
  }
  /** Meshes of a part in car space, sharing everything with the car */
  partMeshes(index: number): THREE.Mesh[] {
    this.build();
    return (this.parts[index]?.pivot.children[0]?.children ?? []).flatMap((o) => {
      const m = o as THREE.Mesh;
      return m.isMesh ? [new THREE.Mesh(m.geometry, m.material)] : [];
    });
  }
  /** What the model has inside `hole`: its seat, if there is one */
  seatMeshes(hole: THREE.Box3): THREE.Mesh[] {
    return this.getSplit().body.flatMap((piece) => {
      const cut = isSeatPiece(piece) ? cutSeats(piece.geometry, [hole]).seat : [];
      if (!cut.length) return [];
      const g = shareVertices(piece.geometry, cut);
      return [new THREE.Mesh(g, this.swaps.get(piece.material!) ?? piece.material!)];
    });
  }

  private closeSeatHoles(): void {
    this.cutMeshes.forEach((whole, mesh) => {
      const g = mesh.geometry;
      mesh.geometry = whole;
      // The vertex buffers belong to the car
      for (const name of Object.keys(g.attributes)) g.deleteAttribute(name);
      g.dispose();
    });
    this.cutMeshes.clear();
  }
  private cutSeatHoles(): void {
    if (!this.seatHoles.length) return;
    for (const { mesh, piece } of this.pieceMeshes) {
      if (!isSeatPiece(piece) || mesh.parent !== this.rigGroup) continue;
      const { seat, rest } = cutSeats(piece.geometry, this.seatHoles);
      if (!seat.length) continue;
      this.cutMeshes.set(mesh, mesh.geometry);
      mesh.geometry = shareVertices(mesh.geometry, rest);
    }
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
    // With a panel off the inside of the others is in view: single-sided paint would be see-through there
    const side = split ? THREE.DoubleSide : THREE.FrontSide;
    for (const mat of this.paintMaterials) {
      if (mat.side === side) continue;
      mat.side = side;
      mat.needsUpdate = true;
    }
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

  private launch(part: RigPart, state: CarDamageState, nowSec: number, fresh: boolean, index: number): void {
    const container = getDebrisContainer();
    if (!container || !this.rigGroup) {
      part.pivot.visible = false;
      return;
    }
    // Keep its world pose: from the car's (possibly hanging) part pose into the scene container
    this.rigGroup.updateWorldMatrix(true, true);
    container.attach(part.pivot);
    part.pivot.updateMatrix();

    // Multiplayer: came off on another player's screen (damageSync.ts)
    const hint = state.debrisHint?.[index];
    if (hint) {
      state.debrisHint![index] = null;
      const p = hint.pose;
      if (p && p.length >= DEBRIS_POSE_LENGTH) {
        part.pivot.position.set(p[0], p[1], p[2]);
        part.pivot.quaternion.set(p[3], p[4], p[5], p[6]).normalize();
        part.pivot.updateMatrix();
        _vel.set(p[7], p[8], p[9]);
        _ang.set(p[10], p[11], p[12]);
        spawnDebris(part.pivot, this, part.comLocal, part.halfExtents, _vel, _ang);
        requestShadowMapUpdate(1);
        return;
      }
      fresh = false;
    }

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
    if (!hint) {
      const pv = part.pivot;
      (state.lastLaunch ??= [])[index] = {
        pose: [pv.position.x, pv.position.y, pv.position.z, pv.quaternion.x, pv.quaternion.y, pv.quaternion.z, pv.quaternion.w, _vel.x, _vel.y, _vel.z, _ang.x, _ang.y, _ang.z],
        time: nowSec,
      };
    }
  }

  /** Multiplayer: pose of a part lying in the scene (debris container space), null if not shown */
  detachedPartPose(index: number): number[] | null {
    const part = this.parts[index];
    const container = getDebrisContainer();
    if (!part || part.shown !== PartStatus.Detached || !container) return null;
    const pv = part.pivot;
    if (pv.parent !== container || !pv.visible) return null;
    return [pv.position.x, pv.position.y, pv.position.z, pv.quaternion.x, pv.quaternion.y, pv.quaternion.z, pv.quaternion.w];
  }

  /** pivot > inner group: car space, moving with the part */
  private readonly carrier = (index: number): THREE.Object3D | null => this.parts[index]?.pivot.children[0] ?? null;

  /** Bring the drawn car in line with its damage state */
  sync(damage: CarDamageState, nowSec: number): void {
    let state = damage;
    if (this.removed) {
      damage.lastLaunch ??= []; // written by launch(): shared with the copy
      state = { ...damage, status: damage.status.map((s, i) => (this.removed & (1 << i) ? PartStatus.Detached : s)) };
    }
    this.closeSeatHoles();
    this.syncBody(state, nowSec);
    this.cutSeatHoles();
    for (const a of this.attachments) a.syncDamage(state, this.carrier);
  }

  /** Open a front door by hand (rad, 0 = shut again and the car as its damage has it). A door that came off stays off */
  swingDoor(state: CarDamageState, nowSec: number, left: boolean, angle: number): void {
    const index = DAMAGE_PART_IDS.indexOf(left ? 'doorL' : 'doorR');
    if (state.status[index] === PartStatus.Detached || this.removed & (1 << index)) return;
    const mirror = this.parts[DAMAGE_PART_IDS.indexOf(left ? 'mirrorL' : 'mirrorR')];
    if (angle === 0) {
      if (mirror?.shown === PartStatus.Attached) this.restPose(mirror, false);
      this.sync(state, nowSec);
      return;
    }
    if (this.parts[index]?.shown !== PartStatus.Hanging || !this.rigGroup?.parent) {
      // Drawn as if it hung loose: split off the body, with whatever is stuck to it
      const status = state.status.slice();
      status[index] = PartStatus.Hanging;
      this.sync({ ...state, status }, nowSec);
    }
    const door = this.parts[index];
    if (!door) return;
    const turn = left ? -angle : angle;
    door.pivot.rotation.set(0, turn, 0);
    // The mirror is a part of its own, but it sits on the door
    const m = this.parts[DAMAGE_PART_IDS.indexOf(left ? 'mirrorL' : 'mirrorR')];
    if (m?.shown !== PartStatus.Attached) return;
    m.pivot.rotation.set(0, turn, 0);
    m.pivot.position.copy(m.restPos).sub(door.restPos).applyEuler(door.pivot.rotation).add(door.restPos);
  }

  /** The opening the engine is looked at through; null for cars without one. Builds the split on the first call */
  lid(): LidShape | null {
    return this.getSplit().lid ?? null;
  }

  /** Where the sprung body is drawn: the engine goes with it */
  get body(): THREE.Object3D {
    return this.bodyParent;
  }

  /** The engine stands where the plain block behind the panels would be */
  private bayShown = false;
  showBay(on: boolean): void {
    if (this.bayShown === on) return;
    this.bayShown = on;
    if (this.lastState) this.updateBehind(this.lastState);
  }

  /** Open the bonnet or the engine lid (rad, 0 = shut and the car as its damage has it). One that came off stays off */
  swingLid(state: CarDamageState, nowSec: number, angle: number): void {
    const lid = this.lid();
    const index = DAMAGE_PART_IDS.indexOf(lid?.rear ? 'trunk' : 'hood');
    if (!lid || state.status[index] === PartStatus.Detached || this.removed & (1 << index)) return;
    if (angle === 0) {
      this.sync(state, nowSec);
      const part = this.parts[index];
      if (part?.shown === PartStatus.Hanging) this.restPose(part, true);
      return;
    }
    if (this.parts[index]?.shown !== PartStatus.Hanging || !this.rigGroup?.parent) {
      const status = state.status.slice();
      status[index] = PartStatus.Hanging;
      this.sync({ ...state, status }, nowSec);
    }
    this.parts[index]?.pivot.rotation.set(lid.rear ? angle : -angle, 0, 0);
  }

  private lastState: CarDamageState | null = null;
  private updateBehind(state: CarDamageState): void {
    const end = this.bayShown ? DAMAGE_PART_IDS.indexOf(this.lid()?.rear ? 'trunk' : 'hood') : -1;
    for (const { mesh, piece } of this.pieceMeshes) {
      if (piece.inBay) mesh.visible = !this.bayShown;
      if (piece.behind) mesh.visible = !piece.behind.includes(end) && piece.behind.some((i) => state.status[i] !== PartStatus.Attached);
    }
  }

  private syncBody(state: CarDamageState, nowSec: number): void {
    const firstSync = this.syncedVersion === -1;
    this.syncedVersion = state.version;

    let partsDamaged = this.seatHoles.length > 0;
    for (let i = 0; i < DAMAGE_PART_COUNT; i++) if (state.status[i] !== PartStatus.Attached) partsDamaged = true;

    if (!partsDamaged) {
      // Only dents (or nothing): keep the cheap merged meshes, dented in place
      if (state.dentCount === 0) this.releaseDeform();
      else if (state.dentVersion !== this.appliedDentVersion || this.rigGroup?.parent) this.applyDents(state, false);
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

    const wasSplit = Boolean(this.rigGroup?.parent);
    this.setSplitVisible(true);
    const dentsDue = state.dentVersion !== this.appliedDentVersion || !wasSplit;
    for (let i = 0; i < this.parts.length; i++) {
      const part = this.parts[i];
      if (!part) continue;
      const want = this.removed & (1 << i) ? UNBOLTED : state.status[i];
      if (want === part.shown) continue;
      if (want === UNBOLTED) {
        this.reattach(part);
        part.pivot.visible = false;
        part.shown = want;
        continue;
      }
      if (want === PartStatus.Detached) {
        if (firstSync && nowSec - state.lastImpact.time > 0.6 && !state.debrisHint?.[i]) {
          // Rig (re)mounted long after the part came off: its debris went with the old rig
          part.pivot.visible = false;
        } else {
          this.launch(part, state, nowSec, true, i);
        }
      } else {
        this.reattach(part);
        this.restPose(part, want === PartStatus.Hanging);
      }
      part.shown = want;
    }
    this.lastState = state;
    this.updateBehind(state);
    if (state.dentCount === 0) this.releaseDeform();
    else if (dentsDue) this.applyDents(state, true);
    requestShadowMapUpdate(1);
  }

  /**
   * Part status at the previous dent pass. Pieces already off then are frozen; a piece torn
   * off by this very hit still takes its dent first and flies away crumpled.
   */
  private frozenStatus: Uint8Array | null = null;

  /**
   * Re-deform every deformable source from the template positions with all dents of the
   * state. Runs on impact only. Dented meshes draw per-instance geometries that share index /
   * uv buffers with the template and own their positions and normals. `split` picks which
   * meshes to point at them: the split rig (parts damaged) or the merged intact meshes.
   */
  private applyDents(state: CarDamageState, split: boolean): void {
    const t0 = performance.now();
    const data = this.getSplit();
    const t1 = performance.now();
    if (this.deform.length !== data.sources.length) this.deform = data.sources.map(() => null);

    // Vertices of pieces lying on the ground keep the dents they flew off with
    const frozen: (Uint8Array | null)[] = data.sources.map(() => null);
    const prev = this.frozenStatus;
    if (split && prev) {
      for (let pi = 0; pi < data.parts.length; pi++) {
        const part = data.parts[pi];
        if (!part || prev[pi] !== PartStatus.Detached || state.status[pi] !== PartStatus.Detached) continue;
        for (const piece of part.pieces) {
          const idx = piece.geometry.index;
          if (!idx) continue;
          const count = data.sources[piece.sourceIndex].geometry.getAttribute('position').count;
          let mask = frozen[piece.sourceIndex];
          if (!mask) mask = frozen[piece.sourceIndex] = new Uint8Array(count);
          const arr = idx.array;
          for (let k = 0; k < arr.length; k++) mask[arr[k]] = 1;
        }
      }
    }

    for (let si = 0; si < data.sources.length; si++) {
      if (!data.deformable[si]) continue;
      const src = data.sources[si].geometry;
      const srcPos = src.getAttribute('position') as THREE.BufferAttribute | undefined;
      if (!srcPos || srcPos.itemSize !== 3 || 'isInterleavedBufferAttribute' in srcPos) continue;
      const srcNrm = src.getAttribute('normal') as THREE.BufferAttribute | undefined;
      const hasNrm = Boolean(srcNrm && srcNrm.itemSize === 3 && !('isInterleavedBufferAttribute' in srcNrm));
      let buf = this.deform[si];
      if (!buf) {
        // Start from the template so frozen vertices never read zeros
        buf = {
          position: new THREE.BufferAttribute(Float32Array.from(srcPos.array as ArrayLike<number>), 3),
          normal: hasNrm ? new THREE.BufferAttribute(Float32Array.from(srcNrm!.array as ArrayLike<number>), 3) : null,
          affected: new Uint8Array(srcPos.count),
        };
        this.deform[si] = buf;
      }
      const pos = buf.position.array as Float32Array;
      deformPositions(srcPos.array, pos, srcPos.count, state.dents, state.dentCount, buf.affected, frozen[si]);
      buf.position.needsUpdate = true;
      if (buf.normal && srcNrm) {
        recomputeAffectedNormals(
          pos,
          buf.normal.array as Float32Array,
          srcNrm.array,
          src.index ? src.index.array : null,
          srcPos.count,
          buf.affected,
          frozen[si]
        );
        buf.normal.needsUpdate = true;
      }
    }

    // Point the visible meshes at the dented buffers
    if (split) {
      for (const pm of this.pieceMeshes) this.useDented(pm.mesh, pm.piece.geometry, pm.piece.sourceIndex);
    } else {
      for (const m of this.intactMeshes) {
        const mesh = m as THREE.Mesh;
        const shared = this.dentedMeshes.get(mesh)?.shared ?? mesh.geometry;
        const si = data.sources.findIndex((src) => src.geometry === shared);
        if (si >= 0) this.useDented(mesh, shared, si);
      }
    }
    this.frozenStatus = Uint8Array.from(state.status);
    this.appliedDentVersion = state.dentVersion;
    lastDeformTiming.splitMs = t1 - t0;
    lastDeformTiming.deformMs = performance.now() - t1;
    requestShadowMapUpdate(1);
  }

  private useDented(mesh: THREE.Mesh, shared: THREE.BufferGeometry, sourceIndex: number): void {
    const buf = this.deform[sourceIndex];
    if (!buf || this.dentedMeshes.has(mesh)) return;
    const g = new THREE.BufferGeometry();
    for (const name of Object.keys(shared.attributes)) {
      if (name === 'position' || (name === 'normal' && buf.normal)) continue;
      g.setAttribute(name, shared.getAttribute(name));
    }
    g.setAttribute('position', buf.position);
    if (buf.normal) g.setAttribute('normal', buf.normal);
    g.setIndex(shared.index);
    for (const grp of shared.groups) g.addGroup(grp.start, grp.count, grp.materialIndex);
    // Dents only push inwards (≤ MAX_TOTAL_DENT): the template bounds still cover them
    g.boundingBox = shared.boundingBox ? shared.boundingBox.clone() : null;
    g.boundingSphere = shared.boundingSphere ? shared.boundingSphere.clone() : null;
    if (g.boundingSphere) g.boundingSphere.radius += 0.4;
    mesh.geometry = g;
    this.dentedMeshes.set(mesh, { shared, sourceIndex });
  }

  /** Back to the shared template geometry; frees only the per-instance position / normal buffers */
  private releaseDeform(): void {
    if (this.appliedDentVersion === -1 && this.dentedMeshes.size === 0) return;
    this.dentedMeshes.forEach(({ shared, sourceIndex }, mesh) => {
      const g = mesh.geometry;
      mesh.geometry = shared;
      if (g === shared) return;
      // Strip shared buffers first: disposing them would drop the template's GPU buffers
      const buf = this.deform[sourceIndex];
      for (const name of Object.keys(g.attributes)) {
        const attr = g.getAttribute(name);
        if (!buf || (attr !== buf.position && attr !== buf.normal)) g.deleteAttribute(name);
      }
      g.setIndex(null);
      g.dispose();
    });
    this.dentedMeshes.clear();
    this.deform = [];
    this.frozenStatus = null;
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
    this.closeSeatHoles();
    this.removed = 0;
    this.seatHoles = [];
    for (const part of this.parts) {
      if (!part) continue;
      this.reattach(part);
      this.restPose(part, false);
      part.shown = PartStatus.Attached;
    }
    this.releaseDeform();
    this.setSplitVisible(false);
    this.syncedVersion = -1;
    for (const a of this.attachments) a.syncDamage(null, this.carrier);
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
