import * as THREE from 'three';
import type { ObjectKind } from '../../types';
import { BODY_KIT_MESH_NAME, hasBodyKit, KIT_PARTS } from '../../utils/bodyKit';
import { ATLAS, BodyKitGeometry, buildBodyKitGeometry } from '../../utils/bodyKitGeometry';
import type { BodyScan } from '../../utils/bodyScan';
import { CarDamageState, DAMAGE_PART_IDS, DamagePartId, PartStatus } from '../../utils/carDamage';
import { deformPositions, recomputeAffectedNormals } from '../../utils/carDeform';
import { CarTuning, resolveTuning } from '../../utils/carTuning';
import type { DamageAttachment } from './carDamageRig';

/** Damageable panel each kit part is bolted to (KIT_PARTS order); the sills never come off */
const CARRIERS: Array<DamagePartId | null> = ['frontBumper', 'rearBumper', null, 'hood', 'trunk', 'trunk', null, null];
const REAR_SLOT = KIT_PARTS.findIndex((p) => p.id === 'rearLip');
const CARRIER_INDEX = CARRIERS.map((id) => (id ? DAMAGE_PART_IDS.indexOf(id) : -1));

let material: THREE.MeshStandardMaterial | null = null;

/** Shared by all cars: weave / matte / paint bands in one small atlas (see ATLAS), colours in the vertices */
export function getBodyKitMaterial(): THREE.MeshStandardMaterial {
  if (material) return material;
  const W = 256;
  const H = 512;
  const albedo = new Uint8Array(W * H * 4);
  const surface = new Uint8Array(W * H * 4);
  const TOW = 8;
  for (let y = 0; y < H; y++) {
    const v = y / H;
    const carbon = v < ATLAS.carbonV;
    const matte = !carbon && v < (ATLAS.matteV + ATLAS.paintV) / 2;
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      let c = 255;
      if (carbon) {
        // 2x2 twill: warp and weft tows catch the light differently, darker at the tow edges
        const cx = Math.floor(x / TOW);
        const cy = Math.floor(y / TOW);
        const warp = (((cx - cy) % 4) + 4) % 4 < 2;
        const across = ((warp ? x : y) % TOW) / TOW;
        c = (warp ? 58 : 26) + 16 * Math.sin(Math.PI * across);
      }
      albedo[i] = albedo[i + 1] = albedo[i + 2] = c;
      albedo[i + 3] = 255;
      // glTF packing: G = roughness, B = metalness
      surface[i + 1] = (carbon ? 0.3 : matte ? 0.82 : 0.38) * 255;
      surface[i + 2] = (carbon ? 0.25 : matte ? 0 : 0.2) * 255;
      surface[i + 3] = 255;
    }
  }
  const texture = (data: Uint8Array<ArrayBuffer>, srgb: boolean) => {
    const t = new THREE.DataTexture(data, W, H);
    t.wrapS = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  const surfaceMap = texture(surface, false);
  material = new THREE.MeshStandardMaterial({
    name: 'body-kit',
    map: texture(albedo, true),
    roughness: 1,
    metalness: 1,
    roughnessMap: surfaceMap,
    metalnessMap: surfaceMap,
    vertexColors: true,
    envMapIntensity: 0.65,
  });
  return material;
}

/**
 * Body kit of one car: a single merged mesh in the sprung body. Dents bend it with the same function as
 * the sheet metal; a part whose panel hangs or falls off gets its own mesh inside that panel's group, so
 * it swings, flies and comes back on repair together with it.
 */
export class BodyKitRig implements DamageAttachment {
  private data: BodyKitGeometry | null = null;
  private key = '';
  private mesh: THREE.Mesh | null = null;
  private loose = new Map<number, { mesh: THREE.Mesh; status: number }>();
  private state: CarDamageState | null = null;
  private carrier: (partIndex: number) => THREE.Object3D | null = () => null;

  constructor(
    private readonly parent: THREE.Object3D,
    /** The car's own paint: body-coloured parts match its colour and finish and follow every repaint */
    private readonly paint: THREE.Material,
    private readonly scan: () => BodyScan
  ) {}

  /** Returns true when the fitted parts changed */
  update(kind: ObjectKind, tuningIn: CarTuning | undefined): boolean {
    const t = resolveTuning(tuningIn);
    const key = hasBodyKit(kind, t) ? `${kind}|${KIT_PARTS.map((p) => `${t[p.id]}${t[`${p.id}Finish`]}`).join()}` : '';
    if (key === this.key) return false;
    this.clear();
    this.key = key;
    this.data = key ? buildBodyKitGeometry(kind, t, this.scan) : null;
    this.apply();
    return true;
  }

  syncDamage(state: CarDamageState | null, carrier: (partIndex: number) => THREE.Object3D | null): void {
    this.state = state;
    this.carrier = carrier;
    if (this.data) this.apply();
  }

  dispose(): void {
    this.clear();
    this.data = null;
    this.key = '';
  }

  private clear(): void {
    this.parent.userData.exhaustTips = undefined;
    for (const [slot] of this.loose) this.dropLoose(slot);
    if (this.mesh) {
      this.mesh.removeFromParent();
      this.mesh.geometry.dispose();
      this.mesh = null;
    }
  }

  private dropLoose(slot: number): void {
    const entry = this.loose.get(slot);
    if (!entry) return;
    entry.mesh.removeFromParent();
    entry.mesh.geometry.dispose();
    this.loose.delete(slot);
  }

  private makeMesh(position: Float32Array, normal: Float32Array, index: Uint32Array): THREE.Mesh {
    const d = this.data!;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    g.setAttribute('color', new THREE.BufferAttribute(d.color, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(d.uv, 2));
    // Painted triangles last, in a group of their own
    const sorted = new Uint32Array(index.length);
    let split = 0;
    let end = index.length;
    for (let i = 0; i < index.length; i += 3) {
      const at = d.painted[index[i]] ? (end -= 3) : (split += 3) - 3;
      for (let k = 0; k < 3; k++) sorted[at + k] = index[i + k];
    }
    g.setIndex(new THREE.BufferAttribute(sorted, 1));
    if (split > 0) g.addGroup(0, split, 0);
    if (split < sorted.length) g.addGroup(split, sorted.length - split, 1);
    const mesh = new THREE.Mesh(g, [getBodyKitMaterial(), this.paint]);
    mesh.name = BODY_KIT_MESH_NAME;
    // The car's shadow comes from its shadow proxy
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    return mesh;
  }

  /** Rebuild the meshes from the fitted parts and the damage state (on change only, never per frame) */
  private apply(): void {
    const d = this.data;
    if (!d) return;
    const state = this.state;
    let position = d.position;
    let normal = d.normal;
    if (state && state.dentCount > 0) {
      const count = position.length / 3;
      const affected = new Uint8Array(count);
      position = new Float32Array(d.position.length);
      normal = new Float32Array(d.normal.length);
      deformPositions(d.position, position, count, state.dents, state.dentCount, affected);
      recomputeAffectedNormals(position, normal, d.normal, d.index, count, affected);
    }

    const fixed: number[] = [];
    d.ranges.forEach(([start, count], slot) => {
      if (count === 0) return;
      const partIndex = CARRIER_INDEX[slot];
      const status = state && partIndex >= 0 ? state.status[partIndex] : PartStatus.Attached;
      const carrier = status === PartStatus.Attached ? null : this.carrier(partIndex);
      const indices = d.index.subarray(start, start + count);
      const old = this.loose.get(slot);
      if (!carrier) {
        this.dropLoose(slot);
        for (const i of indices) fixed.push(i);
        return;
      }
      // Lying on the ground: keeps the shape it flew off with
      if (old && old.status === PartStatus.Detached && status === PartStatus.Detached && old.mesh.parent === carrier) return;
      this.dropLoose(slot);
      const mesh = this.makeMesh(position, normal, indices.slice());
      carrier.add(mesh);
      this.loose.set(slot, { mesh, status });
    });

    // The pipe goes with the bumper it is part of: without it the factory ones are back
    this.parent.userData.exhaustTips = d.tips && !this.loose.has(REAR_SLOT) ? d.tips : undefined;

    if (this.mesh) {
      this.mesh.removeFromParent();
      this.mesh.geometry.dispose();
      this.mesh = null;
    }
    if (fixed.length > 0) {
      this.mesh = this.makeMesh(position, normal, new Uint32Array(fixed));
      this.parent.add(this.mesh);
    }
  }
}
