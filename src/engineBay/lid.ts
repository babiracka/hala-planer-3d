import * as THREE from 'three';
import { isRearEngine, type EnginePlace } from './places';

/**
 * Cuts the bonnet (or the engine lid) out of a car's body. The triangles crossing its outline are split along it, so
 * the opening has clean edges; the shape of the car stays the same. The new vertices go to the end of the shared
 * buffers: index lists made earlier (meshLod.ts) stay good.
 */

const CELL = 0.03;
/** What lies this close below the highest surface belongs to the lid (m) */
const SKIN = 0.09;
const TRIM = 0.05;

/** Height of the skin over the outline, looked up by place */
export class LidShape {
  readonly rear: boolean;
  readonly zMin: number;
  readonly zMax: number;
  private readonly half: number;
  private readonly nx: number;
  private readonly nz: number;
  private readonly top: Float32Array;

  constructor(readonly place: EnginePlace, /** Free width between the wheels (half, m) */ readonly inner: number, skins: readonly THREE.BufferGeometry[]) {
    this.rear = isRearEngine(place);
    this.zMin = Math.min(place.hinge[0], place.edge[0]);
    this.zMax = Math.max(place.hinge[0], place.edge[0]);
    this.half = Math.max(place.hinge[1], place.edge[1]);
    this.nx = Math.ceil((this.half * 2) / CELL) + 1;
    this.nz = Math.ceil((this.zMax - this.zMin) / CELL) + 1;
    this.top = new Float32Array(this.nx * this.nz).fill(-1);
    for (const g of skins) this.scan(g);
    this.fillGaps();
  }

  halfAt(z: number): number {
    const { hinge, edge } = this.place;
    return hinge[1] + ((edge[1] - hinge[1]) * (z - hinge[0])) / (edge[0] - hinge[0]);
  }

  /** Height of the skin (m) at the nearest place inside the outline */
  topAt(x: number, z: number): number {
    const i = Math.max(0, Math.min(this.nx - 1, Math.round((x + this.half) / CELL)));
    const k = Math.max(0, Math.min(this.nz - 1, Math.round((z - this.zMin) / CELL)));
    return this.top[k * this.nx + i];
  }

  /** Does a triangle with this middle go up with the lid? */
  has(x: number, y: number, z: number, paint = true): boolean {
    return this.over(x, z) && y > this.topAt(x, z) - (this.place.deep ?? this.place.skin ?? (paint ? SKIN : TRIM));
  }

  /** Is it in the room below the lid? */
  under(x: number, y: number, z: number): boolean {
    return this.over(x, z) && y > 0.1;
  }

  private over(x: number, z: number): boolean {
    return z > this.zMin && z < this.zMax && Math.abs(x) < this.halfAt(z);
  }

  private scan(g: THREE.BufferGeometry): void {
    const pos = g.getAttribute('position');
    const n = g.index ? g.index.count : pos.count;
    const put = (i: number, k: number, y: number) => {
      if (i < 0 || k < 0 || i >= this.nx || k >= this.nz) return;
      const at = k * this.nx + i;
      if (y > this.top[at]) this.top[at] = y;
    };
    const p = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let t = 0; t + 2 < n; t += 3) {
      for (let c = 0; c < 3; c++) {
        const v = g.index ? g.index.getX(t + c) : t + c;
        p[c * 3] = (pos.getX(v) + this.half) / CELL;
        p[c * 3 + 1] = pos.getY(v);
        p[c * 3 + 2] = (pos.getZ(v) - this.zMin) / CELL;
      }
      const x0 = Math.max(0, Math.ceil(Math.min(p[0], p[3], p[6])));
      const x1 = Math.min(this.nx - 1, Math.floor(Math.max(p[0], p[3], p[6])));
      const z0 = Math.max(0, Math.ceil(Math.min(p[2], p[5], p[8])));
      const z1 = Math.min(this.nz - 1, Math.floor(Math.max(p[2], p[5], p[8])));
      const d = (p[5] - p[8]) * (p[0] - p[6]) + (p[6] - p[3]) * (p[2] - p[8]);
      if (Math.abs(d) < 1e-9) continue;
      for (let k = z0; k <= z1; k++) {
        for (let i = x0; i <= x1; i++) {
          const a = ((p[5] - p[8]) * (i - p[6]) + (p[6] - p[3]) * (k - p[8])) / d;
          const b = ((p[8] - p[2]) * (i - p[6]) + (p[0] - p[6]) * (k - p[8])) / d;
          if (a >= -1e-4 && b >= -1e-4 && a + b <= 1.0001) put(i, k, a * p[1] + b * p[4] + (1 - a - b) * p[7]);
        }
      }
    }
  }

  /** Slits and lamps left holes in the map: their neighbours know better */
  private fillGaps(): void {
    for (let round = 0; round < 40; round++) {
      const old = this.top.slice();
      let left = false;
      for (let k = 0; k < this.nz; k++) {
        for (let i = 0; i < this.nx; i++) {
          if (old[k * this.nx + i] >= 0) continue;
          let best = -1;
          for (const [di, dk] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
            const [a, b] = [i + di, k + dk];
            if (a >= 0 && b >= 0 && a < this.nx && b < this.nz) best = Math.max(best, old[b * this.nx + a]);
          }
          this.top[k * this.nx + i] = best;
          if (best < 0) left = true;
        }
      }
      if (!left) return;
    }
  }
}

/** Splits the triangles of `g` along the outline of the lid, in place */
export function cutAlongLid(g: THREE.BufferGeometry, lid: LidShape): void {
  const pos = g.getAttribute('position');
  if (!pos) return;
  const { hinge, edge } = lid.place;
  // Signed distances to the four edges; the slanted sides are planes too
  const slope = (edge[1] - hinge[1]) / (edge[0] - hinge[0]);
  const planes: ((x: number, z: number) => number)[] = [
    (_x, z) => z - lid.zMin,
    (_x, z) => lid.zMax - z,
    (x, z) => hinge[1] + slope * (z - hinge[0]) - x,
    (x, z) => hinge[1] + slope * (z - hinge[0]) + x,
  ];
  const names = Object.keys(g.attributes);
  const count = pos.count;
  /** New vertex = `f` of the way from a to b */
  const added: { a: number; b: number; f: number }[] = [];
  const at: number[] = [];
  for (let i = 0; i < count; i++) at.push(pos.getX(i), pos.getY(i), pos.getZ(i));
  const known = new Map<string, number>();
  const between = (a: number, b: number, plane: number, da: number, db: number): number => {
    if (a > b) return between(b, a, plane, db, da);
    const key = `${a}_${b}_${plane}`;
    let v = known.get(key);
    if (v !== undefined) return v;
    const f = da / (da - db);
    v = count + added.length;
    added.push({ a, b, f });
    for (let k = 0; k < 3; k++) at.push(at[a * 3 + k] + (at[b * 3 + k] - at[a * 3 + k]) * f);
    known.set(key, v);
    return v;
  };
  const out: number[] = [];
  const cut = (a: number, b: number, c: number, plane: number): void => {
    if (plane === 4) { out.push(a, b, c); return; }
    const tri = [a, b, c];
    const d = tri.map((v) => { const s = planes[plane](at[v * 3], at[v * 3 + 2]); return Math.abs(s) < 1e-5 ? 0 : s; });
    if (d.every((s) => s <= 0)) { out.push(a, b, c); return; } // outside: whole
    if (d.every((s) => s >= 0)) { cut(a, b, c, plane + 1); return; }
    const inside: number[] = [];
    const outside: number[] = [];
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      if (d[i] >= 0) inside.push(tri[i]);
      if (d[i] <= 0) outside.push(tri[i]);
      if (d[i] * d[j] < 0) {
        const v = between(tri[i], tri[j], plane, d[i], d[j]);
        inside.push(v);
        outside.push(v);
      }
    }
    for (let i = 2; i < outside.length; i++) out.push(outside[0], outside[i - 1], outside[i]);
    for (let i = 2; i < inside.length; i++) cut(inside[0], inside[i - 1], inside[i], plane + 1);
  };
  const corners = g.index ? g.index.count : count;
  for (let t = 0; t + 2 < corners; t += 3) {
    const v = [0, 1, 2].map((k) => (g.index ? g.index.getX(t + k) : t + k));
    const zs = v.map((i) => at[i * 3 + 2]);
    if (Math.max(...zs) <= lid.zMin || Math.min(...zs) >= lid.zMax) out.push(v[0], v[1], v[2]);
    else cut(v[0], v[1], v[2], 0);
  }
  if (!added.length) return;

  // Frees the old buffers on the card; the next draw uploads the new ones
  g.dispose();
  const total = count + added.length;
  for (const name of names) {
    const old = g.getAttribute(name);
    const size = old.itemSize;
    const data = new Float32Array(total * size);
    for (let i = 0; i < count; i++) for (let k = 0; k < size; k++) data[i * size + k] = old.getComponent(i, k);
    added.forEach(({ a, b, f }, i) => {
      for (let k = 0; k < size; k++) data[(count + i) * size + k] = data[a * size + k] + (data[b * size + k] - data[a * size + k]) * f;
    });
    g.setAttribute(name, new THREE.BufferAttribute(data, size));
  }
  g.setIndex(new THREE.BufferAttribute(total > 65535 ? new Uint32Array(out) : new Uint16Array(out), 1));
}
