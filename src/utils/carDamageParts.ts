import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cutAlongLid, type LidShape } from '../engineBay/lid';
import { DAMAGE_PART_COUNT, DAMAGE_PART_IDS, DamagePartId } from './carDamage';

/**
 * Splits a car template (geometries already baked into car space: +Z front, +X left,
 * y = 0 on the ground, centred in X/Z) into detachable parts by zone boxes.
 *
 * None of the GLBs has separate door / hood nodes (they are merged per material), so every
 * triangle is assigned by its centroid, normalized to the car's bounding box:
 *   u = x / halfWidth  (+1 = left edge), v = y / height, w = z / halfLength (+1 = front)
 * A few material hints refine it: glass only goes into lights / doors / tailgate, wheel
 * materials never move, and a dedicated mirror material (when the model has one) defines
 * the mirror boxes. Load-time only; sub-geometries share the source vertex buffers and get
 * their own index, so the split costs no vertex memory.
 */

export interface DamageSplitSource {
  geometry: THREE.BufferGeometry;
  /** Index into the instance's paint materials, or -1 for a static (shared) material */
  paintIndex: number;
  material: THREE.Material | null;
}

export interface DamageSplitPiece {
  geometry: THREE.BufferGeometry;
  /** Index of the source geometry it was cut from (its vertex buffers are shared) */
  sourceIndex: number;
  paintIndex: number;
  material: THREE.Material | null;
  /** Structure behind the panels: drawn only while one of these parts is loose or gone */
  behind?: readonly number[];
  /** Something of the model's own under the bonnet (a painted-on engine, trays): makes room for the engine */
  inBay?: true;
}

export interface DamageSplitPart {
  id: DamagePartId;
  pieces: DamageSplitPiece[];
  /** Hinge / pivot point in car space */
  pivot: THREE.Vector3;
  /** Rotation axis ('x' | 'y' | 'z') and angle (rad) when hanging loose; 0 = no hanging pose */
  hangAxis: 'x' | 'y' | 'z';
  hangAngle: number;
  /** Bounding box of the part in car space */
  box: THREE.Box3;
}

export interface DamageSplit {
  /** The template geometries the pieces were cut from, in input order, then the added structure */
  sources: DamageSplitSource[];
  /** Per source: may be dented (wheel / tyre materials keep their shape) */
  deformable: boolean[];
  /** What stays on the car (everything not in a part) */
  body: DamageSplitPiece[];
  /** Indexed by DAMAGE_PART_IDS order; null when the model has no triangles for that part */
  parts: (DamageSplitPart | null)[];
  /** The cut-out bonnet or engine lid; missing for cars without an engine under it */
  lid?: LidShape;
}

const WHEEL_MAT_RE = /tire|tyre|pneumat|rim|brake|disk|wheel|kolo|krytk|bolt/;
const MIRROR_MAT_RE = /mirror/;
/** Cabin materials never leave the car with a panel */
const INTERIOR_MAT_RE = /interior|seat|int_rieur|floor|dessous|speedo|podlaha/;
/** A connected island smaller than this (fraction of car length / width / height) moves as a whole */
const ISLAND_MAX_L = 0.42;
const ISLAND_MAX_W = 0.62;
const ISLAND_MAX_H = 0.6;

const P = {
  frontBumper: 0,
  rearBumper: 1,
  hood: 2,
  trunk: 3,
  doorL: 4,
  doorR: 5,
  mirrorL: 6,
  mirrorR: 7,
  headlightL: 8,
  headlightR: 9,
} as const;

// Sanity: the constant map above must follow DAMAGE_PART_IDS order
for (const [id, i] of Object.entries(P)) {
  if (DAMAGE_PART_IDS[i] !== id) throw new Error(`carDamageParts: part order mismatch for ${id}`);
}

interface MirrorBoxes {
  left: THREE.Box3 | null;
  right: THREE.Box3 | null;
}

function isGlassMaterial(mat: THREE.Material | null): boolean {
  if (!mat) return false;
  const name = (mat.name || '').toLowerCase();
  return mat.transparent || /glass|window|vitre|okna/.test(name);
}

function materialName(mat: THREE.Material | null): string {
  return mat ? (mat.name || '').toLowerCase() : '';
}

/** Where the boot lid is sawn out: |x| < u of the half width (mirrors included), z < w of the half length */
export interface TailgateLimits {
  u: number;
  w: number;
}

/** Does the material belong to the skin a lid is cut from? Windows only where the engine is behind the seats */
export function isLidSkin(material: THREE.Material | null, rear: boolean): boolean {
  const name = materialName(material);
  return !WHEEL_MAT_RE.test(name) && !INTERIOR_MAT_RE.test(name) && !/lamp|light|lens/.test(name) && (rear || !isGlassMaterial(material));
}

const DEFAULT_TAILGATE: TailgateLimits = { u: 0.82, w: -0.55 };

/**
 * Part index for a triangle centroid in normalized car space, or -1 to stay on the body.
 * `x, y, z` are raw car-space coordinates (for the mirror-material boxes).
 */
function classify(
  u: number,
  v: number,
  w: number,
  x: number,
  y: number,
  z: number,
  glass: boolean,
  mirrors: MirrorBoxes,
  mirrorFromMaterial: boolean,
  tailgate: TailgateLimits,
  doorTop: number
): number {
  const au = Math.abs(u);
  // Mirrors: the widest point of the car near the A-pillar, at shoulder height
  if (mirrorFromMaterial) {
    if (mirrors.left && mirrors.left.containsPoint(_p.set(x, y, z))) return P.mirrorL;
    if (mirrors.right && mirrors.right.containsPoint(_p.set(x, y, z))) return P.mirrorR;
  } else if (au > 0.88 && v > 0.48 && v < 0.82 && w > -0.25 && w < 0.6) {
    return u > 0 ? P.mirrorL : P.mirrorR;
  }
  // Headlights: glass at the front corners
  if (glass && w > 0.74 && v > 0.2 && v < 0.62 && au > 0.25) {
    return u > 0 ? P.headlightL : P.headlightR;
  }
  if (w > 0.84 && v < 0.42) return P.frontBumper;
  if (w < -0.84 && v < 0.42) return P.rearBumper;
  if (!glass && w > 0.36 && v >= 0.42 && v < 0.78 && au < 0.82) return P.hood;
  if (w < tailgate.w && v >= 0.42 && v < 0.93 && au < tailgate.u) return P.trunk;
  // Front doors (lower skin, plus the side window glass)
  if (au > 0.6 && w > -0.22 && w < 0.3 && v > 0.14 && v < (glass ? 0.88 : doorTop)) {
    return u > 0 ? P.doorL : P.doorR;
  }
  return -1;
}

const _p = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();

/** Boxes around the two door mirrors; the interior mirror (same material, near the centre line) is ignored */
function findMirrorBoxes(sources: DamageSplitSource[], cx: number, halfW: number): MirrorBoxes {
  const left = new THREE.Box3();
  const right = new THREE.Box3();
  for (const src of sources) {
    if (src.paintIndex >= 0 || !MIRROR_MAT_RE.test(materialName(src.material))) continue;
    const pos = src.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      _p.fromBufferAttribute(pos, i);
      if (Math.abs(_p.x - cx) < halfW * 0.5) continue;
      (_p.x >= cx ? left : right).expandByPoint(_p);
    }
  }
  const grow = (b: THREE.Box3): THREE.Box3 | null => {
    if (b.isEmpty()) return null;
    // The mirror glass sits inside a painted housing: grow towards the body and around it
    const size = b.getSize(new THREE.Vector3());
    const m = Math.max(size.x, size.y, size.z);
    b.expandByVector(new THREE.Vector3(m * 0.45, m * 0.45, m * 0.6));
    return b;
  };
  return { left: grow(left), right: grow(right) };
}

/** Union-find over vertices joined by triangles; returns the island root of every vertex */
export function islandsByVertex(index: THREE.BufferAttribute | null, vertexCount: number, triCount: number): Int32Array {
  const parent = new Int32Array(vertexCount);
  for (let i = 0; i < vertexCount; i++) parent[i] = i;
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };
  for (let t = 0; t < triCount; t++) {
    const a = index ? index.getX(t * 3) : t * 3;
    const b = index ? index.getX(t * 3 + 1) : t * 3 + 1;
    const c = index ? index.getX(t * 3 + 2) : t * 3 + 2;
    union(a, b);
    union(b, c);
  }
  for (let i = 0; i < vertexCount; i++) parent[i] = find(i);
  return parent;
}

/** Bounding box over all sources (car space) */
function computeCarBox(sources: DamageSplitSource[]): THREE.Box3 {
  const box = new THREE.Box3();
  for (const s of sources) {
    if (!s.geometry.boundingBox) s.geometry.computeBoundingBox();
    box.union(s.geometry.boundingBox!);
  }
  return box;
}

function makeIndexed(source: THREE.BufferGeometry, tris: number[], vertexCount: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const name of Object.keys(source.attributes)) {
    g.setAttribute(name, source.getAttribute(name));
  }
  const arr = vertexCount > 65535 ? new Uint32Array(tris) : new Uint16Array(tris);
  g.setIndex(new THREE.BufferAttribute(arr, 1));
  g.boundingBox = source.boundingBox ? source.boundingBox.clone() : null;
  g.boundingSphere = source.boundingSphere ? source.boundingSphere.clone() : null;
  if (!g.boundingSphere) g.computeBoundingSphere();
  return g;
}

function hingeFor(id: DamagePartId, box: THREE.Box3): { pivot: THREE.Vector3; axis: 'x' | 'y' | 'z'; angle: number } {
  const c = box.getCenter(new THREE.Vector3());
  switch (id) {
    case 'hood':
      // Hinged at the windscreen, the crumpled front pops up
      return { pivot: new THREE.Vector3(c.x, box.max.y, box.min.z), axis: 'x', angle: -0.24 };
    case 'trunk':
      return { pivot: new THREE.Vector3(c.x, box.max.y, box.max.z), axis: 'x', angle: 0.26 };
    case 'doorL':
      // Front hinge, the rear edge swings out (+X)
      return { pivot: new THREE.Vector3(c.x, c.y, box.max.z), axis: 'y', angle: -0.42 };
    case 'doorR':
      return { pivot: new THREE.Vector3(c.x, c.y, box.max.z), axis: 'y', angle: 0.42 };
    case 'frontBumper':
      // Still clipped on the left end, the right end drops
      return { pivot: new THREE.Vector3(box.max.x, box.max.y, c.z), axis: 'z', angle: 0.16 };
    case 'rearBumper':
      return { pivot: new THREE.Vector3(box.min.x, box.max.y, c.z), axis: 'z', angle: -0.16 };
    default:
      return { pivot: c, axis: 'x', angle: 0 };
  }
}

/** Shared by all cars, never disposed */
const STRUCTURE_MATERIAL = new THREE.MeshStandardMaterial({ name: 'damage_structure', vertexColors: true, roughness: 0.85, metalness: 0.2 });

/**
 * The models are empty shells, so a missing bumper would show the ground through the car. This is what
 * stands behind it: a bulkhead across the car, a bumper beam and a block (engine / boot well) further in.
 * `end` = +1 front, -1 rear. Segmented, so the dents bend it together with the body.
 */
function buildStructure(end: 1 | -1, cx: number, minY: number, cz: number, bodyHalfW: number, height: number, halfL: number): THREE.BufferGeometry {
  // |x| < u of the body's half width, v0..v1 of the height, w0..w1 of the half length
  const box = (u: number, v0: number, v1: number, w0: number, w1: number, color: string): THREE.BufferGeometry => {
    const g = new THREE.BoxGeometry(u * 2 * bodyHalfW, (v1 - v0) * height, (w1 - w0) * halfL, 8, 3, 2);
    g.translate(cx, minY + ((v0 + v1) / 2) * height, cz + (end * (w0 + w1) * halfL) / 2);
    g.deleteAttribute('uv');
    const c = new THREE.Color(color);
    const colors = new Float32Array(g.getAttribute('position').count * 3);
    for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return g;
  };
  const merged = mergeGeometries([
    box(0.84, 0.16, 0.42, 0.79, 0.82, '#17191c'),
    box(0.7, 0.27, 0.34, 0.82, 0.87, '#7d838a'),
    box(0.52, 0.18, 0.42, 0.4, 0.79, '#222529'),
  ]);
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Build the split for one car template. Load-time only (allocates freely).
 * `doorTop`: upper edge of the door skin as a share of the car's height (low coupes have a high belt line)
 */
export function buildDamageSplit(templateSources: DamageSplitSource[], tailgate: TailgateLimits = DEFAULT_TAILGATE, doorTop = 0.64, lid?: LidShape): DamageSplit {
  const sources = [...templateSources];
  const lidPart = lid?.rear ? P.trunk : P.hood;
  const carBox = computeCarBox(sources);
  const cx = (carBox.min.x + carBox.max.x) * 0.5;
  const cz = (carBox.min.z + carBox.max.z) * 0.5;
  const halfW = Math.max(0.01, (carBox.max.x - carBox.min.x) * 0.5);
  const halfL = Math.max(0.01, (carBox.max.z - carBox.min.z) * 0.5);
  const height = Math.max(0.01, carBox.max.y - carBox.min.y);
  const minY = carBox.min.y;

  const mirrors = findMirrorBoxes(sources, cx, halfW);
  const mirrorFromMaterial = Boolean(mirrors.left && mirrors.right);

  const body: DamageSplitPiece[] = [];
  const partPieces: DamageSplitPiece[][] = [];
  const partBoxes: THREE.Box3[] = [];
  for (let i = 0; i < DAMAGE_PART_COUNT; i++) {
    partPieces.push([]);
    partBoxes.push(new THREE.Box3());
  }

  for (let srcIndex = 0; srcIndex < sources.length; srcIndex++) {
    const src = sources[srcIndex];
    const geom = src.geometry;
    if (lid && !WHEEL_MAT_RE.test(materialName(src.material)) && (lid.rear || !isGlassMaterial(src.material))) cutAlongLid(geom, lid);
    const pos = geom.getAttribute('position');
    if (!pos) continue;
    const index = geom.index;
    const triCount = Math.floor((index ? index.count : pos.count) / 3);
    const matName = materialName(src.material);
    const wheelMat = src.paintIndex < 0 && WHEEL_MAT_RE.test(matName);
    if (wheelMat || triCount === 0) {
      body.push({ geometry: geom, sourceIndex: srcIndex, paintIndex: src.paintIndex, material: src.material });
      continue;
    }
    const glass = src.paintIndex < 0 && isGlassMaterial(src.material);

    const buckets: number[][] = [];
    // The last one: what the model has in the engine bay
    for (let i = 0; i <= DAMAGE_PART_COUNT + 1; i++) buckets.push([]);
    const interior = INTERIOR_MAT_RE.test(matName);
    if (interior && !lid) {
      body.push({ geometry: geom, sourceIndex: srcIndex, paintIndex: src.paintIndex, material: src.material });
      continue;
    }

    // Connected islands (triangles sharing vertex indices): small ones (lamps, mirrors,
    // handles, separate panels) move as one piece instead of being sawn along a zone edge
    const inLid = lid && isLidSkin(src.material, lid.rear) ? lid : null;
    const vertIsland = islandsByVertex(index, pos.count, triCount);
    const islandBoxes = new Map<number, THREE.Box3>();
    for (let t = 0; t < triCount; t++) {
      const ia = index ? index.getX(t * 3) : t * 3;
      const root = vertIsland[ia];
      let b = islandBoxes.get(root);
      if (!b) {
        b = new THREE.Box3();
        islandBoxes.set(root, b);
      }
      for (let k = 0; k < 3; k++) {
        const vi = index ? index.getX(t * 3 + k) : t * 3 + k;
        b.expandByPoint(_a.fromBufferAttribute(pos, vi));
      }
    }
    const islandPart = new Map<number, number>();
    islandBoxes.forEach((b, root) => {
      const sx = b.max.x - b.min.x;
      const sy = b.max.y - b.min.y;
      const sz = b.max.z - b.min.z;
      if (sx > ISLAND_MAX_W * halfW * 2 || sy > ISLAND_MAX_H * height || sz > ISLAND_MAX_L * halfL * 2) return;
      const ix = (b.min.x + b.max.x) * 0.5;
      const iy = (b.min.y + b.max.y) * 0.5;
      const iz = (b.min.z + b.max.z) * 0.5;
      islandPart.set(
        root,
        classify((ix - cx) / halfW, (iy - minY) / height, (iz - cz) / halfL, ix, iy, iz, glass, mirrors, mirrorFromMaterial, tailgate, doorTop)
      );
    });

    for (let t = 0; t < triCount; t++) {
      const ia = index ? index.getX(t * 3) : t * 3;
      const ib = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const ic = index ? index.getX(t * 3 + 2) : t * 3 + 2;
      _a.fromBufferAttribute(pos, ia);
      _b.fromBufferAttribute(pos, ib);
      _c.fromBufferAttribute(pos, ic);
      let part = interior ? -1 : islandPart.get(vertIsland[ia]);
      if (part === undefined && src.paintIndex < 0) {
        // Large trim / rubber / glass shells stay whole on the body; only paint gets sawn
        part = -1;
      } else if (part === undefined) {
        const x = (_a.x + _b.x + _c.x) / 3;
        const y = (_a.y + _b.y + _c.y) / 3;
        const z = (_a.z + _b.z + _c.z) / 3;
        part = classify((x - cx) / halfW, (y - minY) / height, (z - cz) / halfL, x, y, z, glass, mirrors, mirrorFromMaterial, tailgate, doorTop);
      }
      // The outline decides about the lid, not the zone
      if (lid) {
        const x = (_a.x + _b.x + _c.x) / 3;
        const y = (_a.y + _b.y + _c.y) / 3;
        const z = (_a.z + _b.z + _c.z) / 3;
        // Only paint is thick: a lining close below it is the model's own engine cover
        if (inLid?.has(x, y, z, src.paintIndex >= 0)) part = lidPart;
        else if (part === lidPart) part = -1;
        if (part !== lidPart && lid.under(x, y, z)) part = DAMAGE_PART_COUNT;
      }
      const bucket = buckets[part + 1];
      bucket.push(ia, ib, ic);
      if (part >= 0 && part < DAMAGE_PART_COUNT) {
        partBoxes[part].expandByPoint(_a).expandByPoint(_b).expandByPoint(_c);
      }
    }

    if (buckets[0].length === triCount * 3) {
      body.push({ geometry: geom, sourceIndex: srcIndex, paintIndex: src.paintIndex, material: src.material });
      continue;
    }
    for (let k = 0; k <= DAMAGE_PART_COUNT + 1; k++) {
      const tris = buckets[k];
      if (tris.length === 0) continue;
      const piece: DamageSplitPiece = {
        sourceIndex: srcIndex,
        geometry: makeIndexed(geom, tris, pos.count),
        paintIndex: src.paintIndex,
        material: src.material,
      };
      if (k === 0) body.push(piece);
      else if (k > DAMAGE_PART_COUNT) body.push({ ...piece, inBay: true });
      else partPieces[k - 1].push(piece);
    }
  }

  const parts: (DamageSplitPart | null)[] = [];
  for (let i = 0; i < DAMAGE_PART_COUNT; i++) {
    const pieces = partPieces[i];
    const box = partBoxes[i];
    if (pieces.length === 0 || box.isEmpty()) {
      parts.push(null);
      continue;
    }
    const id = DAMAGE_PART_IDS[i];
    const h = hingeFor(id, box);
    parts.push({ id, pieces, pivot: h.pivot, hangAxis: h.axis, hangAngle: h.angle, box });
  }
  const addStructure = (end: 1 | -1, behind: readonly number[]) => {
    const bumper = parts[behind[0]];
    if (!bumper) return;
    // The car box includes the mirrors; the bumper is as wide as the body itself
    const bodyHalfW = Math.min(halfW, (bumper.box.max.x - bumper.box.min.x) * 0.5);
    const geometry = buildStructure(end, cx, minY, cz, bodyHalfW, height, halfL);
    body.push({ geometry, sourceIndex: sources.length, paintIndex: -1, material: STRUCTURE_MATERIAL, behind });
    sources.push({ geometry, paintIndex: -1, material: STRUCTURE_MATERIAL });
  };
  addStructure(1, [P.frontBumper, P.hood, P.headlightL, P.headlightR]);
  addStructure(-1, [P.rearBumper, P.trunk]);
  const deformable = sources.map((src) => src.paintIndex >= 0 || !WHEEL_MAT_RE.test(materialName(src.material)));
  return { sources, deformable, body, parts, lid };
}
