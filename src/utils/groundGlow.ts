import * as THREE from 'three';
import { getGroundY } from './geometry';
import { renderOrigin } from './renderOrigin';

/** Light patches on the road (headlight beams, brake glow): one mesh whose strips follow the ground */
const COLS = 3;

export class GroundGlow {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  private readonly pos: THREE.BufferAttribute;
  private readonly uv: THREE.BufferAttribute;
  private readonly col: THREE.BufferAttribute;
  private n = 0;

  constructor(
    material: THREE.Material,
    private readonly max: number,
    private readonly rows: number
  ) {
    const verts = max * rows * COLS;
    const attr = (size: number) => new THREE.BufferAttribute(new Float32Array(verts * size), size).setUsage(THREE.DynamicDrawUsage);
    this.pos = attr(3);
    this.uv = attr(2);
    this.col = attr(3);
    const index: number[] = [];
    for (let s = 0; s < max; s++) {
      for (let r = 0; r < rows - 1; r++) {
        for (let c = 0; c < COLS - 1; c++) {
          const a = (s * rows + r) * COLS + c;
          const b = a + COLS;
          index.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', this.pos);
    g.setAttribute('uv', this.uv);
    g.setAttribute('color', this.col);
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.raycast = () => undefined;
  }

  begin(): void {
    this.n = 0;
    this.mesh.position.set(renderOrigin.x, 0, renderOrigin.z);
  }

  /**
   * One strip from (x, z) along the unit direction (dx, dz). `reach` cuts it short (a wall in the way)
   * without squeezing the picture. `lit` says whether light gets to a point at all.
   */
  add(
    x: number, z: number, dx: number, dz: number, length: number, reach: number, width: number,
    r: number, g: number, b: number, lit: ((x: number, z: number) => boolean) | null
  ): void {
    if (this.n >= this.max) return;
    let i = this.n++ * this.rows * COLS;
    for (let row = 0; row < this.rows; row++) {
      const d = (reach * row) / (this.rows - 1);
      for (let c = 0; c < COLS; c++, i++) {
        const side = (c / (COLS - 1) - 0.5) * width;
        const vx = x + dx * d + dz * side;
        const vz = z + dz * d - dx * side;
        const k = !lit || lit(vx, vz) ? 1 : 0;
        this.pos.setXYZ(i, vx - renderOrigin.x, getGroundY(vx, vz) + 0.04, vz - renderOrigin.z);
        this.uv.setXY(i, c / (COLS - 1), d / length);
        this.col.setXYZ(i, r * k, g * k, b * k);
      }
    }
  }

  end(): void {
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    this.mesh.geometry.setDrawRange(0, this.n * (this.rows - 1) * (COLS - 1) * 6);
    this.pos.needsUpdate = this.uv.needsUpdate = this.col.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
