import * as THREE from 'three';
import { CATALOG } from '../../types';
import type { ObjectKind } from '../../types';
import { BODY_KIT_MOUNTS } from '../../utils/bodyKit';
import type { BodyScan } from '../../utils/bodyScan';
import { CarDamageState, DAMAGE_PART_IDS, DamagePartId, PartStatus } from '../../utils/carDamage';
import { deformPositions, recomputeAffectedNormals } from '../../utils/carDeform';
import { CALIPERS, CarStyleFields, NEONS, RIM_COLORS, STYLE_KEYS, styleSupported, WINDOW_TINTS } from '../../utils/carStyle';
import { CarTuning, resolveTuning } from '../../utils/carTuning';
import { IBL_HOLDER } from '../../utils/lighting';
import { getCaliperGeometry, getRimGeometry } from '../../utils/rimGeometry';
import { measureRim, RimLip } from '../../utils/tireStretch';
import type { RigWheel, WheelRig } from '../../utils/wheelRig';
import { acquireDecalMaterial, buildDecals, DecalPatch, decalKey, releaseDecalMaterial } from '../../utils/windowDecals';
import type { CarDamageRig, DamageAttachment } from './carDamageRig';

// ---------------------------------------------------------------------------
// Shared materials: one per colour for all cars. Bounded by the option lists.
// ---------------------------------------------------------------------------

const materials = new Map<string, THREE.MeshStandardMaterial>();

function shared(key: string, make: () => THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  let m = materials.get(key);
  if (!m) {
    m = make();
    m.envMap = IBL_HOLDER.environment;
    materials.set(key, m);
  }
  return m;
}

/** Materials that need the baked environment map (see GlbCarMesh) */
export function carStyleMaterials(): Iterable<THREE.MeshStandardMaterial> {
  return materials.values();
}

const STOCK_RIM = '#b4b9bf';

function rimMaterial(color: number): THREE.MeshStandardMaterial {
  return shared(`rim|${color}`, () => {
    const matt = color === 1;
    return new THREE.MeshStandardMaterial({
      name: 'custom-rim',
      color: RIM_COLORS[color].color ?? STOCK_RIM,
      roughness: matt ? 0.6 : 0.34,
      metalness: matt ? 0.15 : 0.45,
      envMapIntensity: 0.9,
      side: THREE.DoubleSide,
    });
  });
}
const lipMaterial = () =>
  shared('lip', () => new THREE.MeshStandardMaterial({ name: 'custom-rim-lip', color: '#d5d9dd', roughness: 0.2, metalness: 0.75, envMapIntensity: 1.1, side: THREE.DoubleSide }));
const discMaterial = () =>
  shared('disc', () => new THREE.MeshStandardMaterial({ name: 'brake-disc', color: '#6d7278', roughness: 0.42, metalness: 0.6, envMapIntensity: 0.7, side: THREE.DoubleSide }));
const caliperMaterial = (color: number) =>
  shared(`caliper|${color}`, () => new THREE.MeshStandardMaterial({ name: 'brake-caliper', color: CALIPERS[color].color ?? '#4a4e53', roughness: 0.38, metalness: 0.15, envMapIntensity: 0.6 }));

const tints = new WeakMap<THREE.Material, Map<number, THREE.MeshStandardMaterial>>();

function tinted(glass: THREE.MeshStandardMaterial, level: number): THREE.MeshStandardMaterial {
  let perGlass = tints.get(glass);
  if (!perGlass) tints.set(glass, (perGlass = new Map()));
  let m = perGlass.get(level);
  if (!m) {
    m = shared(`tint|${glass.uuid}|${level}`, () => {
      const c = glass.clone();
      c.name = glass.name;
      c.map = null;
      c.color.set('#07090c');
      c.opacity = WINDOW_TINTS[level].opacity;
      c.roughness = 0.08;
      return c;
    });
    perGlass.set(level, m);
  }
  return m;
}

const tubes = new Map<number, THREE.MeshBasicMaterial>();
const glows = new Map<string, THREE.MeshBasicMaterial>();
let glowTexture: THREE.CanvasTexture | null = null;

/** Soft light spilling out around the car, darker right under it */
function getGlowTexture(): THREE.CanvasTexture {
  if (glowTexture) return glowTexture;
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [64, 128];
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(64, 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 64; x++) {
      // Distance outside a rounded car footprint, in texture halves
      const dx = Math.max(0, Math.abs((x + 0.5) / 32 - 1) - 0.42) / 0.58;
      const dy = Math.max(0, Math.abs((y + 0.5) / 64 - 1) - 0.62) / 0.38;
      const f = Math.max(0, 1 - Math.hypot(dx, dy));
      const i = (y * 64 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255 * f * f;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  glowTexture = new THREE.CanvasTexture(canvas);
  return glowTexture;
}

function tubeMaterial(neon: number): THREE.MeshBasicMaterial {
  let m = tubes.get(neon);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ name: 'neon-tube', color: new THREE.Color(NEONS[neon].color).lerp(new THREE.Color('#ffffff'), 0.35), toneMapped: false });
    tubes.set(neon, m);
  }
  return m;
}

/** Light on the floor; weaker when the car hangs on a lift */
function glowMaterial(neon: number, lifted: boolean): THREE.MeshBasicMaterial {
  const key = `${neon}|${lifted}`;
  let m = glows.get(key);
  if (!m) {
    m = new THREE.MeshBasicMaterial({
      name: 'neon-glow',
      color: new THREE.Color(NEONS[neon].color).multiplyScalar(lifted ? 0.2 : 0.42),
      map: getGlowTexture(),
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });
    glows.set(key, m);
  }
  return m;
}

const GLOW_PLANE = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const TUBE = new THREE.CylinderGeometry(0.011, 0.011, 1, 8).rotateX(Math.PI / 2);

// ---------------------------------------------------------------------------

export interface CarStyleSources {
  /** The whole car (stands on the ground) and its body on the springs */
  root: THREE.Object3D;
  sprung: THREE.Object3D;
  wheels: WheelRig | null;
  damage: CarDamageRig;
  /** Window glass of the model */
  glass: THREE.MeshStandardMaterial[];
  scan: () => BodyScan;
}

const triangles = (m: THREE.Mesh) => m.geometry.index?.count ?? m.geometry.getAttribute('position').count;
const isCaliper = (m: THREE.Mesh) => /caliper|bremssattel|zacisk|porcelain_sat_red/i.test((m.material as THREE.Material).name);

/** Looks-only tuning of one car: stickers, window tint, rims, calipers, underglow. Works on change only. */
export class CarStyleRig implements DamageAttachment {
  private key = '';
  private style: CarStyleFields | null = null;
  private kind: ObjectKind | null = null;
  private decals: DecalPatch[] = [];
  private decalMeshes: Array<{ mesh: THREE.Mesh; key: string }> = [];
  private readonly wheelParts: THREE.Object3D[] = [];
  private readonly stockWheels = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  private neonTubes: THREE.Group | null = null;
  private glow: THREE.Mesh | null = null;
  private state: CarDamageState | null = null;
  private carrier: (partIndex: number) => THREE.Object3D | null = () => null;
  private lips: Array<[RimLip, RimLip] | null> | null = null;

  constructor(private readonly src: CarStyleSources) {}

  /** Measures the factory rims: call before a stretched tyre replaces the factory one */
  measure(): void {
    this.lips ??= this.src.wheels?.wheels.map((w) => measureRim(w)) ?? [];
  }

  /** Returns true when anything changed */
  update(kind: ObjectKind, tuning: CarTuning | undefined): boolean {
    const t = resolveTuning(tuning);
    const key = `${kind}|${STYLE_KEYS.map((k) => t[k]).join()}|${t.bannerText}`;
    if (key === this.key) return false;
    this.key = key;
    this.style = t;
    this.kind = kind;
    this.applyTint(kind, t);
    this.applyWheels(t);
    this.applyNeon(kind, t);
    const anyDecal = t.banner > 0 || t.sideDecal > 0 || t.rearDecal > 0;
    this.decals = anyDecal ? buildDecals(kind, this.src.scan(), CATALOG[kind].height, t) : [];
    this.applyDecals();
    return true;
  }

  /** Keeps the light on the floor: call when the ride height or the lift moves the car */
  place(liftElevation: number): void {
    if (!this.glow || !this.style) return;
    this.glow.position.y = 0.021 - this.src.root.position.y - liftElevation;
    this.glow.material = glowMaterial(this.style.neon, liftElevation > 0.25);
    this.glow.updateMatrix();
  }

  syncDamage(state: CarDamageState | null, carrier: (partIndex: number) => THREE.Object3D | null): void {
    this.state = state;
    this.carrier = carrier;
    if (this.decals.length > 0) this.applyDecals();
  }

  /** Gives back shared textures; a later update() draws everything again */
  dispose(): void {
    this.clearDecals();
    this.decals = [];
    this.key = '';
  }

  private applyTint(kind: ObjectKind, t: CarStyleFields): void {
    const swaps = new Map<THREE.Material, THREE.Material>();
    if (t.windowTint > 0 && styleSupported(kind, 'windowTint')) for (const g of this.src.glass) swaps.set(g, tinted(g, t.windowTint));
    this.src.damage.setMaterialSwaps(swaps);
  }

  private applyWheels(t: CarStyleFields): void {
    for (const o of this.wheelParts) o.removeFromParent();
    this.wheelParts.length = 0;
    this.stockWheels.forEach((material, mesh) => {
      mesh.material = material;
      mesh.visible = true;
    });
    this.stockWheels.clear();
    if (!this.src.wheels || (!t.rimStyle && !t.rimColor && !t.caliper)) return;
    this.measure();
    this.src.wheels.wheels.forEach((wheel, i) => this.dressWheel(wheel, this.lips?.[i] ?? null, t));
  }

  private dressWheel(wheel: RigWheel, lips: [RimLip, RimLip] | null, t: CarStyleFields): void {
    const meshes = (g: THREE.Group) => g.children.filter((c): c is THREE.Mesh => (c as THREE.Mesh).isMesh);
    const rims = meshes(wheel.rim);
    const calipers = meshes(wheel.fixed).filter(isCaliper);
    for (const m of [...rims, ...calipers]) this.stockWheels.set(m, m.material);

    if (!t.rimStyle || !lips) {
      // Factory rim: only its main part is painted, bolts and badges stay
      const main = rims.reduce<THREE.Mesh | null>((a, b) => (a && triangles(a) >= triangles(b) ? a : b), null);
      if (main && t.rimColor) main.material = rimMaterial(t.rimColor);
      if (t.caliper) for (const m of calipers) m.material = caliperMaterial(t.caliper);
      return;
    }

    for (const m of [...rims, ...calipers]) m.visible = false;
    const [minus, plus] = lips;
    const half = (minus.lipX + plus.lipX) / 2;
    const radius = Math.max(minus.lipR, plus.lipR);
    const add = (parent: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[]) => {
      // In a group of their own: tyre stretch measures the direct children of the rim group
      const holder = new THREE.Group();
      holder.name = 'custom-wheel-part';
      const mesh = new THREE.Mesh(geometry, material);
      mesh.receiveShadow = true;
      mesh.position.x = (plus.lipX - minus.lipX) / 2;
      mesh.scale.set(half * wheel.sideSign, radius, radius);
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      holder.add(mesh);
      parent.add(holder);
      this.wheelParts.push(holder);
    };
    add(wheel.rim, getRimGeometry(t.rimStyle), [rimMaterial(t.rimColor), lipMaterial(), discMaterial()]);
    add(wheel.fixed, getCaliperGeometry(), caliperMaterial(t.caliper));
  }

  private applyNeon(kind: ObjectKind, t: CarStyleFields): void {
    this.neonTubes?.removeFromParent();
    this.glow?.removeFromParent();
    this.neonTubes = null;
    this.glow = null;
    if (!t.neon) return;
    const { width, length } = CATALOG[kind];
    const sill = BODY_KIT_MOUNTS[kind]?.sill;
    const line = sill?.line ?? [[width * 0.42, -0.6], [width * 0.42, 0.6]];
    const [z0, z1] = [line[0][1] + 0.04, line[line.length - 1][1] - 0.04];
    const x = Math.min(...line.map((p) => p[0])) - 0.09;
    const group = new THREE.Group();
    for (const side of [1, -1]) {
      const tube = new THREE.Mesh(TUBE, tubeMaterial(t.neon));
      tube.position.set(x * side, (sill?.y ?? 0.2) - 0.012, (z0 + z1) / 2);
      tube.scale.z = z1 - z0;
      tube.matrixAutoUpdate = false;
      tube.updateMatrix();
      group.add(tube);
    }
    this.neonTubes = group;
    this.src.sprung.add(group);
    const glow = new THREE.Mesh(GLOW_PLANE, glowMaterial(t.neon, false));
    glow.scale.set(width * 1.75, 1, length * 1.32);
    glow.renderOrder = 2;
    glow.matrixAutoUpdate = false;
    this.glow = glow;
    this.src.root.add(glow);
  }

  private clearDecals(): void {
    for (const { mesh, key } of this.decalMeshes) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      releaseDecalMaterial(key);
    }
    this.decalMeshes = [];
  }

  /** The damage part the glass under a sticker belongs to (same zones as carDamageParts) */
  private partOf(d: DecalPatch): DamagePartId | null {
    if (d.slot === 'banner' || !this.kind) return null;
    const { length, height } = CATALOG[this.kind];
    let [y, z] = [0, 0];
    const n = d.position.length / 3;
    for (let i = 0; i < n; i++) {
      y += d.position[i * 3 + 1] / n;
      z += d.position[i * 3 + 2] / n;
    }
    const w = z / (length / 2);
    if (d.slot === 'rear') return w < -0.55 && y / height < 0.93 ? 'trunk' : null;
    return w > -0.22 && w < 0.3 ? (d.slot === 'left' ? 'doorL' : 'doorR') : null;
  }

  private applyDecals(): void {
    this.clearDecals();
    if (!this.style) return;
    for (const d of this.decals) {
      const { state } = this;
      let { position, normal } = d;
      if (state && state.dentCount > 0) {
        const count = position.length / 3;
        const affected = new Uint8Array(count);
        position = new Float32Array(d.position.length);
        normal = new Float32Array(d.normal.length);
        deformPositions(d.position, position, count, state.dents, state.dentCount, affected);
        recomputeAffectedNormals(position, normal, d.normal, d.index, count, affected);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(position, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(d.uv, 2));
      g.setIndex(new THREE.BufferAttribute(d.index, 1));
      const key = decalKey(d.slot, this.style);
      const mesh = new THREE.Mesh(g, acquireDecalMaterial(key, IBL_HOLDER.environment));
      mesh.name = 'window-decal';
      // After the glass it lies on, whatever the distances say
      mesh.renderOrder = 1;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      const part = this.partOf(d);
      const index = part ? DAMAGE_PART_IDS.indexOf(part) : -1;
      const off = state !== null && index >= 0 && state.status[index] !== PartStatus.Attached;
      ((off && this.carrier(index)) || this.src.sprung).add(mesh);
      this.decalMeshes.push({ mesh, key });
    }
  }
}
