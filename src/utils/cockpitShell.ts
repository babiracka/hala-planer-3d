import * as THREE from 'three';
import { getSprungBody } from './sprungBody';
import type { CockpitSpec, CutBox, ShellSpec } from './cockpitSpecs';

/**
 * First-person cabin made of the driven car's own model.
 *
 * In cockpit view the car's glass is hidden (tinted panes would dim the road) and every body mesh that
 * reaches into the dashboard area is replaced by a copy without those triangles, so the car's low-poly
 * dash, wheel and mirrors never overlap the detailed ones from cockpitSpecs.ts. The trim is recoloured
 * per zone. Seen from outside (chase view, other players, mirrors) the car keeps its untouched model.
 *
 * Originals are hidden with `layers`, not `visible`: CarDamageRig owns the visibility of these meshes.
 */

const _v = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _c = new THREE.Color();

/** Frames between checks for meshes swapped by the damage rig */
const RECHECK_FRAMES = 10;

function inCut(cut: CutBox[], x: number, y: number, z: number): boolean {
  for (const b of cut) {
    if (x >= b[0] && x <= b[1] && y >= b[2] && y <= b[3] && z >= b[4] && z <= b[5]) return true;
  }
  return false;
}

function zoneColor(s: ShellSpec, x: number, y: number, z: number): string {
  if (y > s.beltY && Math.abs(x) > s.seatX * 0.96) return s.liner;
  const ax = Math.abs(x);
  const headrest = s.seatX > 0 && ax > 0.14 && ax < 0.56 && z < 0 && y < s.beltY + 0.3;
  if (y > s.beltY + 0.17) return headrest ? s.seat : s.liner;
  if (y < s.floorY + 0.03) return s.carpet;
  if (ax < s.seatX) {
    // Two front seats at |x| ~ 0.36; the rear bench gets inserts on the same lines
    return ax > 0.2 && ax < 0.5 && z < 0.4 ? s.seatInsert : s.seat;
  }
  const t = (y - s.floorY) / (s.beltY - s.floorY);
  return t > 0.45 && t < 0.8 ? s.doorInsert : s.door;
}

interface SwappedMesh {
  source: THREE.Mesh;
  copy: THREE.Mesh;
  sourceGeometry: THREE.BufferGeometry;
}

export class CockpitShell {
  /** Add to the cockpit group: its space is the sprung body's space */
  readonly group = new THREE.Group();
  private hidden: THREE.Mesh[] = [];
  private swapped: SwappedMesh[] = [];
  private lined: THREE.BufferGeometry | null = null;
  private body: THREE.Object3D | null = null;
  private spec: CockpitSpec | null = null;
  private signature = '';
  private frame = 0;

  constructor(private readonly trimMaterial: THREE.Material) {}

  /** Call every cockpit frame; rebuilds only when the car or its set of body meshes changes */
  show(carGroup: THREE.Object3D, spec: CockpitSpec): void {
    const body = getSprungBody(carGroup);
    if (!body) {
      this.hide();
      return;
    }
    const same = body === this.body && spec === this.spec;
    if (same && this.frame++ % RECHECK_FRAMES !== 0) return;
    const meshes = this.collect(body);
    const signature = meshes.map((m) => m.id).join();
    if (!same || signature !== this.signature) {
      this.hide();
      this.body = body;
      this.spec = spec;
      this.signature = signature;
      this.build(body, meshes, spec);
      return;
    }
    // Dents swap the geometry of a mesh in place: follow them, the triangle list stays the same
    for (const s of this.swapped) {
      if (s.source.geometry === s.sourceGeometry) continue;
      s.sourceGeometry = s.source.geometry;
      for (const name of Object.keys(s.copy.geometry.attributes)) {
        const attr = s.sourceGeometry.getAttribute(name);
        if (attr) s.copy.geometry.setAttribute(name, attr);
      }
    }
  }

  /** Give the car its complete model back */
  hide(): void {
    if (!this.body) return;
    for (const m of this.hidden) m.layers.set(0);
    this.hidden = [];
    for (const s of this.swapped) {
      this.group.remove(s.copy);
      // Vertex buffers belong to the car model: detach them so only the index is freed
      for (const name of Object.keys(s.copy.geometry.attributes)) s.copy.geometry.deleteAttribute(name);
      s.copy.geometry.dispose();
    }
    this.swapped = [];
    this.group.clear();
    this.lined?.dispose();
    this.lined = null;
    this.body = null;
    this.spec = null;
    this.signature = '';
  }

  private collect(body: THREE.Object3D): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    const visit = (o: THREE.Object3D) => {
      if (!o.visible) return;
      const mesh = o as THREE.Mesh;
      // The invisible shadow proxy is the only body mesh that casts shadows
      if (mesh.isMesh && !mesh.castShadow) out.push(mesh);
      for (const c of o.children) visit(c);
    };
    for (const c of body.children) visit(c);
    return out;
  }

  private build(body: THREE.Object3D, meshes: THREE.Mesh[], spec: CockpitSpec): void {
    const { shell, scale } = spec;
    const scaled = (b: CutBox): CutBox =>
      [b[0] * scale[0], b[1] * scale[0], b[2] * scale[1], b[3] * scale[1], b[4] * scale[2], b[5] * scale[2]];
    const [x0, x1, ...yz] = shell.doorMirror;
    const doorMirrors: CutBox[] = [shell.doorMirror, [-x1, -x0, ...yz]];
    const cut = [...shell.cut, ...doorMirrors].map(scaled);
    const cutPaint = [...(shell.cutPaint ?? []), ...doorMirrors].map(scaled);
    const pos: number[] = [];
    const nrm: number[] = [];
    const col: number[] = [];
    body.updateWorldMatrix(true, true);
    const toBody = body.matrixWorld.clone().invert();

    for (const mesh of meshes) {
      const material = mesh.material as THREE.MeshStandardMaterial;
      const isPaint = !material.name;
      if (material.transparent) {
        this.conceal(mesh);
        continue;
      }
      const g = mesh.geometry;
      const p = g.getAttribute('position');
      const n = g.getAttribute('normal');
      const index = g.index;
      const triCount = (index ? index.count : p.count) / 3;
      _m.multiplyMatrices(toBody, mesh.matrixWorld);
      const isTrim = !isPaint && shell.trim.test(material.name);
      const line = isPaint && Boolean(shell.lineBody);
      const kept: number[] = [];
      const tri = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

      for (let t = 0; t < triCount; t++) {
        const ids = [0, 1, 2].map((k) => (index ? index.getX(t * 3 + k) : t * 3 + k));
        let cx = 0;
        let cy = 0;
        let cz = 0;
        for (let k = 0; k < 3; k++) {
          tri[k].fromBufferAttribute(p, ids[k]).applyMatrix4(_m);
          cx += tri[k].x / 3;
          cy += tri[k].y / 3;
          cz += tri[k].z / 3;
        }
        const removed = inCut(isPaint ? cutPaint : cut, cx, cy, cz);
        if (!removed) kept.push(ids[0], ids[1], ids[2]);
        if ((!isTrim || removed) && !line) continue;
        if (line && (cz > spec.dash.points[0].z || cy < shell.floorY - 0.02)) continue;
        // Body lining: the painted skin seen from behind, so flip winding and normals
        const order = line ? [0, 2, 1] : [0, 1, 2];
        _c.set(zoneColor(shell, cx, cy, cz));
        for (const k of order) {
          pos.push(tri[k].x, tri[k].y, tri[k].z);
          if (n) {
            _v.fromBufferAttribute(n, ids[k]).transformDirection(_m);
            if (line) _v.negate();
            nrm.push(_v.x, _v.y, _v.z);
          } else nrm.push(0, 1, 0);
          col.push(_c.r, _c.g, _c.b);
        }
      }

      if (isTrim) {
        this.conceal(mesh);
      } else if (kept.length < triCount * 3) {
        this.conceal(mesh);
        const copyGeo = new THREE.BufferGeometry();
        for (const name of Object.keys(g.attributes)) copyGeo.setAttribute(name, g.getAttribute(name));
        copyGeo.setIndex(kept);
        const copy = new THREE.Mesh(copyGeo, material);
        copy.matrixAutoUpdate = false;
        copy.matrix.copy(_m);
        copy.frustumCulled = false;
        this.group.add(copy);
        this.swapped.push({ source: mesh, copy, sourceGeometry: g });
      }
    }

    if (pos.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      this.lined = g;
      const mesh = new THREE.Mesh(g, this.trimMaterial);
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
  }

  private conceal(mesh: THREE.Mesh): void {
    mesh.layers.disableAll();
    this.hidden.push(mesh);
  }
}
