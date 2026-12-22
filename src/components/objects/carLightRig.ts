import * as THREE from 'three';
import { CAR_LIGHTS_NAME, CarLightSpec, LampBox } from '../../utils/carLights';

/**
 * Glowing lamps of one car: a thin layer over the model's own lamp triangles plus a soft halo, hung in
 * the sprung body so it moves with ride height and suspension. No light sources and no changes to the
 * model's (shared) materials: each rig has its own four, and only their colours change.
 */

export type LampGroup = 'head' | 'tail' | 'stop' | 'reverse';
const GROUPS: LampGroup[] = ['head', 'tail', 'stop', 'reverse'];

/** Halo brightness at its centre relative to the lamp itself */
const HALO = 0.38;
/** Fewer triangles than this left in the box: the lamp has been torn off or crushed */
const MIN_TRIANGLES = 2;

const _v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const _p = new THREE.Vector3();
const X_AXIS = new THREE.Vector3(1, 0, 0);
const _inv = new THREE.Matrix4();
const _rel = new THREE.Matrix4();

/** Bright centre fading to black. Black is invisible: the lamps are blended with max() */
function haloTexture(): THREE.Texture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, '#fff');
  g.addColorStop(0.12, '#fff');
  g.addColorStop(0.4, '#777');
  g.addColorStop(0.7, '#2c2c2c');
  g.addColorStop(1, '#000');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
let halo: THREE.Texture | null = null;

function lampMaterial(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    map: (halo ??= haloTexture()),
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    // max() instead of adding: overlapping glass layers of the models must not sum up
    blending: THREE.CustomBlending,
    blendEquation: THREE.MaxEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    side: THREE.DoubleSide,
    toneMapped: false,
    fog: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

function inBox(b: LampBox, sign: number, x: number, y: number, z: number): boolean {
  const sx = x * sign;
  return sx >= b[0] && sx <= b[1] && y >= b[2] && y <= b[3] && z >= b[4] && z <= b[5];
}

function setGeometry(mesh: THREE.Mesh, pos: number[], uv: number[], col: number[]): void {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  if (pos.length) g.computeBoundingSphere();
  mesh.geometry.dispose();
  mesh.geometry = g;
  mesh.visible = false;
}

export class CarLightRig {
  private readonly group = new THREE.Group();
  private readonly meshes = {} as Record<LampGroup, THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>>;
  /** Pop-up headlights: hung in the moving nodes, sharing the material of `head` */
  private readonly partMeshes: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  /** What each headlight centre is relative to: the body, or the moving node of a pop-up lamp */
  readonly headSpace: [THREE.Object3D | null, THREE.Object3D | null] = [null, null];
  /** Where a pop-up lamp looks, in the space of its moving node */
  readonly headAhead = new THREE.Vector3(0, 0, 1);
  /** Lamp centres in headSpace, only of those still in one piece: left / right headlight */
  readonly headlights: [THREE.Vector3 | null, THREE.Vector3 | null] = [null, null];
  /** What the lamps were cut from */
  body: THREE.Object3D | null = null;
  damageVersion = -1;

  constructor() {
    this.group.name = CAR_LIGHTS_NAME;
    for (const key of GROUPS) {
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), lampMaterial());
      mesh.renderOrder = 3;
      mesh.matrixAutoUpdate = false;
      mesh.visible = false;
      mesh.raycast = () => undefined;
      this.group.add(mesh);
      this.meshes[key] = mesh;
    }
    for (let i = 0; i < 2; i++) {
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.meshes.head.material);
      mesh.name = CAR_LIGHTS_NAME;
      mesh.renderOrder = 3;
      mesh.visible = false;
      mesh.raycast = () => undefined;
      this.partMeshes.push(mesh);
    }
  }

  /**
   * Cut the lamps out of what is drawn right now. Called when the car gets its lights and after each
   * crash, so dented lamps glow dented, and torn off or crushed ones stay dark.
   */
  build(body: THREE.Object3D, spec: CarLightSpec, damageVersion: number): boolean {
    this.detach();
    body.updateWorldMatrix(true, true);
    let sources: THREE.Mesh[] = [];
    const visit = (o: THREE.Object3D) => {
      if (!o.visible) return;
      const mesh = o as THREE.Mesh;
      const mat = mesh.material as THREE.Material | undefined;
      if (mesh.isMesh && mat && !Array.isArray(mat) && spec.material.test((mat.name || '').toLowerCase())) sources.push(mesh);
      for (const c of o.children) visit(c);
    };
    visit(body);
    const found = sources.length > 0;

    _inv.copy(body.matrixWorld).invert();
    this.headlights[0] = this.headlights[1] = null;
    this.headSpace[0] = this.headSpace[1] = body;
    for (const key of GROUPS) {
      const pos: number[] = [];
      const uv: number[] = [];
      const col: number[] = [];
      for (const box of spec[key] ?? []) {
        const sides = box[0] < 0 ? [1] : [1, -1];
        for (const sign of sides) {
          const centre = this.cutLamp(sources, box, sign, pos, uv, col);
          if (centre && key === 'head') this.headlights[sign > 0 ? 0 : 1] = centre;
        }
      }
      setGeometry(this.meshes[key], pos, uv, col);
    }
    const raised = spec.headRaised ?? 0;
    this.headAhead.set(0, 0, 1).applyAxisAngle(X_AXIS, -raised);
    for (let i = 0; i < 2; i++) {
      const part = spec.headParts && body.getObjectByName(spec.headParts[i]);
      const pos: number[] = [];
      const uv: number[] = [];
      const col: number[] = [];
      if (part) {
        sources = [];
        visit(part);
        _inv.copy(part.matrixWorld).invert();
        this.headlights[i] = this.cutLamp(sources, null, i ? -1 : 1, pos, uv, col, raised, spec.headParts![0] === spec.headParts![1]);
        this.headSpace[i] = part;
        part.add(this.partMeshes[i]);
      }
      setGeometry(this.partMeshes[i], pos, uv, col);
    }
    body.add(this.group);
    this.body = body;
    this.damageVersion = damageVersion;
    return found;
  }

  private cutLamp(
    sources: THREE.Mesh[],
    box: LampBox | null,
    sign: number,
    pos: number[],
    uv: number[],
    col: number[],
    /** Moving node with pop-up lamps: its rotation.x when raised */
    raised = 0,
    /** One node carries both lamps: take only this side */
    oneSide = false
  ): THREE.Vector3 | null {
    const bounds = new THREE.Box3();
    let tris = 0;
    for (const mesh of sources) {
      const p = mesh.geometry.getAttribute('position');
      const index = mesh.geometry.index;
      const count = index ? index.count : p.count;
      // Geometry is in car space; only a panel hanging loose moves it away from there
      _rel.multiplyMatrices(_inv, mesh.matrixWorld);
      for (let i = 0; i + 2 < count; i += 3) {
        for (let k = 0; k < 3; k++) _v[k].fromBufferAttribute(p, index ? index.getX(i + k) : i + k);
        const [a, b, c] = _v;
        if (box && !inBox(box, sign, (a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3, (a.z + b.z + c.z) / 3)) continue;
        if (oneSide && (a.x + b.x + c.x) * sign < 0) continue;
        for (const v of _v) {
          v.applyMatrix4(_rel);
          bounds.expandByPoint(_p.copy(v).applyAxisAngle(X_AXIS, raised));
          pos.push(v.x, v.y, v.z);
          uv.push(0.5, 0.5);
          col.push(1, 1, 1);
        }
        tris++;
      }
    }
    if (tris < MIN_TRIANGLES) return null;

    // Halo: an upright quad just outside the glass
    const front = !box || box[5] > 0;
    const centre = bounds.getCenter(new THREE.Vector3());
    const hw = (bounds.max.x - bounds.min.x) * 0.5 + 0.17;
    const hh = (bounds.max.y - bounds.min.y) * 0.5 + 0.17;
    const z = front ? bounds.max.z + 0.015 : bounds.min.z - 0.015;
    for (const [qx, qy] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      _p.set(centre.x + qx * hw, centre.y + qy * hh, z).applyAxisAngle(X_AXIS, -raised);
      pos.push(_p.x, _p.y, _p.z);
      uv.push((qx + 1) / 2, (qy + 1) / 2);
      col.push(HALO, HALO, HALO);
    }
    centre.z = front ? bounds.max.z : bounds.min.z;
    return centre.applyAxisAngle(X_AXIS, -raised);
  }

  /** Linear RGB; all zero = off */
  set(key: LampGroup, r: number, g: number, b: number): void {
    const mesh = this.meshes[key];
    mesh.visible = r > 0 && mesh.geometry.getAttribute('position')?.count > 0;
    mesh.material.color.setRGB(r, g, b);
    if (key !== 'head') return;
    for (const part of this.partMeshes) part.visible = r > 0 && part.geometry.getAttribute('position')?.count > 0;
  }

  /** Take the lamps off the car; the rig (with its materials) can be used for another one */
  detach(): void {
    this.group.removeFromParent();
    for (const part of this.partMeshes) part.removeFromParent();
    this.body = null;
  }

  dispose(): void {
    this.detach();
    for (const key of GROUPS) {
      this.meshes[key].geometry.dispose();
      this.meshes[key].material.dispose();
    }
    for (const part of this.partMeshes) part.geometry.dispose();
  }
}
