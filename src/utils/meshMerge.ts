import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const _mat4 = new THREE.Matrix4();
const _euler = new THREE.Euler();
const _quat = new THREE.Quaternion();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3(1, 1, 1);
const _col = new THREE.Color();

/**
 * Utility for baking multiple static primitives into a single merged BufferGeometry
 * (with optional per-vertex linear RGB colors) to collapse dozens of draw calls into 1.
 */
export class MergedGeometryBuilder {
  private parts: THREE.BufferGeometry[] = [];
  private withColors: boolean;
  private keepUv: boolean;

  constructor(options: { vertexColors?: boolean; keepUv?: boolean } = {}) {
    this.withColors = options.vertexColors ?? true;
    this.keepUv = options.keepUv ?? false;
  }

  private pushGeom(
    raw: THREE.BufferGeometry,
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    colorHex?: string
  ): this {
    const g = raw.index ? raw.toNonIndexed() : raw;
    if (g !== raw) raw.dispose();

    if (rx !== 0 || ry !== 0 || rz !== 0 || x !== 0 || y !== 0 || z !== 0) {
      _euler.set(rx, ry, rz, 'XYZ');
      _quat.setFromEuler(_euler);
      _pos.set(x, y, z);
      _mat4.compose(_pos, _quat, _scale);
      g.applyMatrix4(_mat4);
    }

    if (!this.keepUv && g.getAttribute('uv')) {
      g.deleteAttribute('uv');
    }

    if (this.withColors) {
      _col.set(colorHex ?? '#ffffff');
      const count = g.getAttribute('position').count;
      const colors = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        const i3 = i * 3;
        colors[i3] = _col.r;
        colors[i3 + 1] = _col.g;
        colors[i3 + 2] = _col.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }

    this.parts.push(g);
    return this;
  }

  addBox(
    w: number,
    h: number,
    d: number,
    x = 0,
    y = 0,
    z = 0,
    colorHex?: string,
    rx = 0,
    ry = 0,
    rz = 0
  ): this {
    return this.pushGeom(new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz, colorHex);
  }

  addCylinder(
    rt: number,
    rb: number,
    h: number,
    segs: number,
    x = 0,
    y = 0,
    z = 0,
    colorHex?: string,
    rx = 0,
    ry = 0,
    rz = 0,
    openEnded = false,
    thetaStart = 0,
    thetaLength = Math.PI * 2
  ): this {
    return this.pushGeom(
      new THREE.CylinderGeometry(rt, rb, h, segs, 1, openEnded, thetaStart, thetaLength),
      x,
      y,
      z,
      rx,
      ry,
      rz,
      colorHex
    );
  }

  addSphere(
    r: number,
    ws: number,
    hs: number,
    x = 0,
    y = 0,
    z = 0,
    colorHex?: string,
    phiStart = 0,
    phiLen = Math.PI * 2,
    thetaStart = 0,
    thetaLen = Math.PI
  ): this {
    return this.pushGeom(
      new THREE.SphereGeometry(r, ws, hs, phiStart, phiLen, thetaStart, thetaLen),
      x,
      y,
      z,
      0,
      0,
      0,
      colorHex
    );
  }

  addPlane(
    w: number,
    h: number,
    x = 0,
    y = 0,
    z = 0,
    colorHex?: string,
    rx = 0,
    ry = 0,
    rz = 0
  ): this {
    return this.pushGeom(new THREE.PlaneGeometry(w, h), x, y, z, rx, ry, rz, colorHex);
  }

  build(): THREE.BufferGeometry {
    if (this.parts.length === 0) {
      return new THREE.BufferGeometry();
    }
    const merged = mergeGeometries(this.parts, false);
    for (const p of this.parts) p.dispose();
    this.parts.length = 0;
    if (!merged) {
      return new THREE.BufferGeometry();
    }
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    return merged;
  }
}
