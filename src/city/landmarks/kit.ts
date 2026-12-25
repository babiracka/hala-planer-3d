import { Color, ShapeUtils, Vector2, Vector3 } from 'three';

/**
 * Small modelling kit for landmarks: everything ends up in one geometry with painted vertices, so that a whole
 * building is a single draw call. Plan coordinates (x, z) are those of the hall's map, heights are metres above the
 * yard of the hall. Faces take a hint where they look to, winding and normals follow from it.
 */
export type P2 = readonly [number, number];
export type P3 = readonly [number, number, number];

export interface Paint {
  color: string;
  /** Light it gives off at night */
  glow?: string;
  /** 0..1, mirrors the sky at a flat angle */
  gloss?: number;
  /** 0..1, under lamps that are always on: how much of its colour it shows without any daylight */
  day?: number;
}

const linear = new Map<string, [number, number, number]>();
function rgb(hex: string): [number, number, number] {
  let c = linear.get(hex);
  if (!c) {
    const t = new Color(hex);
    linear.set(hex, (c = [t.r * 255, t.g * 255, t.b * 255]));
  }
  return c;
}

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp01 = (t: number): number => Math.max(0, Math.min(1, t));
/** Repeatable noise 0..1 */
export const noise = (a: number, b = 0): number => Math.abs(Math.sin(a * 12.9898 + b * 78.233) * 43758.5453) % 1;

/** x0,z0 x1,z1 ... as copied from the map */
export const ring = (text: string): P2[] => text.trim().split(/\s+/).map((p) => { const [x, z] = p.split(','); return [Number(x), Number(z)] as const; });

export function area(r: readonly P2[]): number {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1];
  return a / 2;
}

/** The ring, running so that the outside is on the right: (dz, -dx) points out of the building */
export const outward = (r: readonly P2[]): P2[] => (area(r) > 0 ? [...r] : [...r].reverse());

export function centre(r: readonly P2[]): P2 {
  let [x, z] = [0, 0];
  for (const p of r) { x += p[0] / r.length; z += p[1] / r.length; }
  return [x, z];
}

/** `n` points evenly along a line (closed: once around), rounded off between the given ones when `smooth` */
export function resample(r: readonly P2[], n: number, closed: boolean, smooth = false): P2[] {
  let src = r;
  if (smooth) {
    const at = (i: number) => (closed ? r[(i + r.length) % r.length] : r[Math.max(0, Math.min(r.length - 1, i))]);
    const out: P2[] = [];
    const last = closed ? r.length : r.length - 1;
    for (let i = 0; i < last; i++) {
      const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      for (let k = 0; k < 8; k++) {
        const t = k / 8;
        const f = (p: number, q: number, s: number, u: number) => 0.5 * (2 * q + (s - p) * t + (2 * p - 5 * q + 4 * s - u) * t * t + (3 * q - p - 3 * s + u) * t * t * t);
        out.push([f(a[0], b[0], c[0], d[0]), f(a[1], b[1], c[1], d[1])]);
      }
    }
    if (!closed) out.push(r[r.length - 1]);
    src = out;
  }
  const pts = closed ? [...src, src[0]] : src;
  const len = [0];
  for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const out: P2[] = [];
  const steps = closed ? n : n - 1;
  for (let k = 0, i = 1; k < n; k++) {
    const s = (len[len.length - 1] * k) / steps;
    while (i < pts.length - 1 && len[i] < s) i++;
    const t = clamp01((s - len[i - 1]) / (len[i] - len[i - 1] || 1));
    out.push([lerp(pts[i - 1][0], pts[i][0], t), lerp(pts[i - 1][1], pts[i][1], t)]);
  }
  return out;
}

export interface Openings {
  /** Width of a bay, number of bays follows from the length of the wall */
  bay: number;
  /** Width, foot and head of the window; `rise` = height of its arch, `pointed` arches are gothic */
  w: number;
  y0: number;
  y1: number;
  rise?: number;
  pointed?: boolean;
  /** How deep it sits in the wall */
  deep?: number;
  glass: Paint;
  /** Share of the windows lit at night */
  lit?: number;
  frame?: Paint;
  /** Glazing bars: columns and rows */
  bars?: readonly [number, number];
  max?: number;
}

export interface Arrays { pos: Float32Array; nor: Int8Array; col: Uint8Array; glo: Uint8Array; index: Uint16Array | Uint32Array }

export class Kit {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private glo: number[] = [];
  private index: number[] = [];
  private c: [number, number, number] = [255, 255, 255];
  private g: [number, number, number] = [0, 0, 0];
  private s = 0;
  private d = 0;

  constructor(readonly ox: number, readonly oz: number) {}

  get triangles(): number { return this.index.length / 3; }

  paint(p: Paint, shade = 1, lit = 1): this {
    const c = rgb(p.color);
    this.c = [c[0] * shade, c[1] * shade, c[2] * shade];
    const g = p.glow ? rgb(p.glow) : [0, 0, 0];
    this.g = [g[0] * lit, g[1] * lit, g[2] * lit];
    this.s = (p.gloss ?? 0) * 255;
    this.d = (p.day ?? 0) * 255;
    return this;
  }

  private vert(p: P3, nx: number, ny: number, nz: number): number {
    this.pos.push(p[0] - this.ox, p[1], p[2] - this.oz);
    this.nor.push(nx * 127, ny * 127, nz * 127, 0);
    this.col.push(Math.min(255, this.c[0]), Math.min(255, this.c[1]), Math.min(255, this.c[2]), 255 - this.d);
    this.glo.push(this.g[0], this.g[1], this.g[2], this.s);
    return this.pos.length / 3 - 1;
  }

  /** Flat polygon (a fan) that looks towards `to`; `through` lights it from behind, as a membrane is */
  face(p: readonly P3[], to: P3, through = false): void {
    let [nx, ny, nz] = [0, 0, 0];
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      nx += (p[j][1] - p[i][1]) * (p[j][2] + p[i][2]);
      ny += (p[j][2] - p[i][2]) * (p[j][0] + p[i][0]);
      nz += (p[j][0] - p[i][0]) * (p[j][1] + p[i][1]);
    }
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-6) return;
    const s = nx * to[0] + ny * to[1] + nz * to[2] >= 0 ? 1 : -1;
    const at = this.pos.length / 3;
    const n = (through ? -s : s) / l;
    for (const q of p) this.vert(q, nx * n, ny * n, nz * n);
    for (let i = 1; i < p.length - 1; i++) this.index.push(at, at + (s > 0 ? i : i + 1), at + (s > 0 ? i + 1 : i));
  }

  /** Seen from both sides */
  sheet(p: readonly P3[], to: P3): void {
    this.face(p, to);
    this.face(p, [-to[0], -to[1], -to[2]]);
  }

  /** Quad with a normal of its own at either end, for round walls: a and b run along the foot, outside on the right */
  round(a: P2, b: P2, na: P2, nb: P2, a0: number, a1: number, b0: number, b1: number): void {
    if (a1 <= a0 && b1 <= b0) return;
    const i = this.vert([a[0], a0, a[1]], na[0], 0, na[1]);
    this.vert([b[0], b0, b[1]], nb[0], 0, nb[1]);
    this.vert([b[0], Math.max(b0, b1), b[1]], nb[0], 0, nb[1]);
    this.vert([a[0], Math.max(a0, a1), a[1]], na[0], 0, na[1]);
    // Right of a->b is outside: seen from there b lies to the left
    this.index.push(i, i + 2, i + 1, i, i + 3, i + 2);
  }

  /** Upright wall, outside on the right of a->b */
  wall(a: P2, b: P2, y0: number, y1: number): void {
    if (y1 <= y0) return;
    this.face([[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], [b[1] - a[1], 0, a[0] - b[0]]);
  }

  /** Level polygon with holes */
  slab(outer: readonly P2[], y: number | ((x: number, z: number) => number), up = true, holes: ReadonlyArray<readonly P2[]> = []): void {
    const v = (r: readonly P2[]) => r.map((p) => new Vector2(p[0], p[1]));
    const all = [outer, ...holes].flat();
    const h = typeof y === 'number' ? () => y : y;
    for (const t of ShapeUtils.triangulateShape(v(outer), holes.map(v))) this.face(t.map((i) => [all[i][0], h(all[i][0], all[i][1]), all[i][1]] as const), [0, up ? 1 : -1, 0]);
  }

  /** Walls around a ring with a flat top */
  block(r: readonly P2[], y0: number, y1: number, top?: Paint): void {
    const o = outward(r);
    o.forEach((p, i) => this.wall(p, o[(i + 1) % o.length], y0, y1));
    if (top) this.paint(top);
    this.slab(o, y1);
  }

  /** Box around (x, z), its length along (dx, dz) */
  box(x: number, z: number, dx: number, dz: number, length: number, width: number, y0: number, y1: number, bottom = false): void {
    const l = Math.hypot(dx, dz) || 1;
    const [ux, uz] = [(dx / l) * (length / 2), (dz / l) * (length / 2)];
    const [vx, vz] = [(-dz / l) * (width / 2), (dx / l) * (width / 2)];
    const r = outward([[x - ux - vx, z - uz - vz], [x + ux - vx, z + uz - vz], [x + ux + vx, z + uz + vz], [x - ux + vx, z - uz + vz]]);
    r.forEach((p, i) => this.wall(p, r[(i + 1) % 4], y0, y1));
    this.slab(r, y1);
    if (bottom) this.slab(r, y0, false);
  }

  /** Regular column or cone */
  column(x: number, z: number, r0: number, r1: number, y0: number, y1: number, n = 8, cap = true): void {
    const at = (i: number, r: number): P2 => [x + Math.cos((i / n) * 2 * Math.PI) * r, z + Math.sin((i / n) * 2 * Math.PI) * r];
    for (let i = 0; i < n; i++) {
      const [a, b, c, d] = [at(i, r0), at(i + 1, r0), at(i + 1, r1), at(i, r1)];
      const out: P3 = [Math.cos(((i + 0.5) / n) * 2 * Math.PI), 0.01, Math.sin(((i + 0.5) / n) * 2 * Math.PI)];
      if (r1 > 0.01) this.face([[a[0], y0, a[1]], [b[0], y0, b[1]], [c[0], y1, c[1]], [d[0], y1, d[1]]], out);
      else this.face([[a[0], y0, a[1]], [b[0], y0, b[1]], [x, y1, z]], out);
    }
    if (cap && r1 > 0.01) this.slab(Array.from({ length: n }, (_, i) => at(i, r1)), y1);
  }

  /** Square bar between two points in space */
  bar(a: P3, b: P3, w: number): void {
    const d = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    const u = new Vector3(0, 1, 0);
    if (Math.abs(d.y) > 0.95) u.set(1, 0, 0);
    u.cross(d).normalize();
    const v = d.clone().cross(u);
    const h = w / 2;
    for (const [n, m] of [[u, v], [v, u]]) for (const s of [1, -1]) {
      const c = (p: P3, t: number): P3 => [p[0] + (n.x * s + m.x * t) * h, p[1] + (n.y * s + m.y * t) * h, p[2] + (n.z * s + m.z * t) * h];
      this.face([c(a, -1), c(b, -1), c(b, 1), c(a, 1)], [n.x * s, n.y * s, n.z * s]);
    }
  }

  /**
   * Wall with a row of recessed windows, outside on the right of a->b. Nothing lies over anything else, so it does
   * not flicker from afar.
   */
  windows(a: P2, b: P2, y0: number, y1: number, wall: Paint, o: Openings, seed = 0): void {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let n = Math.floor((len + 0.3 * o.bay) / o.bay);
    if (o.max) n = Math.min(n, o.max);
    if (n < 1 || len < o.w + 0.3) { this.paint(wall); this.wall(a, b, y0, y1); return; }
    const [dx, dz] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const deep = o.deep ?? 0.25;
    const rise = o.rise ?? 0;
    const p = (s: number, y: number, d = 0): P3 => [a[0] + dx * s - dz * d, y, a[1] + dz * s + dx * d];
    const out: P3 = [dz, 0, -dx];
    const flat = (s0: number, s1: number, h0: number, h1: number, d = 0) => { if (s1 > s0 && h1 > h0) this.face([p(s0, h0, d), p(s1, h0, d), p(s1, h1, d), p(s0, h1, d)], out); };
    this.paint(wall);
    flat(0, len, y0, o.y0);
    flat(0, len, o.y1, y1);
    const bay = len / n;
    const steps = rise > 0 ? 5 : 0;
    // Outline of the opening's head from left to right: s from its middle, height
    const head: Array<[number, number]> = [];
    if (steps) {
      for (let i = -steps; i <= steps; i++) {
        const t = i / steps;
        const y = o.pointed ? Math.sqrt(Math.max(0, 1 - ((Math.abs(t) + 0.45) / 1.45) ** 2)) / Math.sqrt(1 - (0.45 / 1.45) ** 2) : Math.sqrt(1 - t * t);
        head.push([(t * o.w) / 2, o.y1 - rise + rise * y]);
      }
    } else head.push([-o.w / 2, o.y1], [o.w / 2, o.y1]);
    for (let i = 0; i < n; i++) {
      const m = (i + 0.5) * bay;
      const [l, r] = [m - o.w / 2, m + o.w / 2];
      this.paint(wall);
      flat(i * bay, l, o.y0, o.y1);
      flat(r, (i + 1) * bay, o.y0, o.y1);
      for (let k = 0; k < head.length - 1 && steps; k++) this.face([p(m + head[k][0], head[k][1]), p(m + head[k + 1][0], head[k + 1][1]), p(m + head[k + 1][0], o.y1), p(m + head[k][0], o.y1)], out);
      this.paint(o.frame ?? wall, 0.85);
      const outline: Array<[number, number]> = [[-o.w / 2, o.y0], ...head, [o.w / 2, o.y0]];
      for (let k = 0; k < outline.length; k++) {
        const [u, v] = [outline[k], outline[(k + 1) % outline.length]];
        // Into the opening
        const [ds, dy] = [-(u[0] + v[0]) / 2, (o.y0 + o.y1) / 2 - (u[1] + v[1]) / 2];
        const to: P3 = [dx * ds, dy, dz * ds];
        this.face([p(m + u[0], u[1]), p(m + v[0], v[1]), p(m + v[0], v[1], deep), p(m + u[0], u[1], deep)], to);
      }
      const on = noise(seed + i * 7.1, a[0] + o.y0) < (o.lit ?? 0.5);
      this.paint(o.glass, 0.85 + 0.3 * noise(seed + i, o.y0), on ? 0.75 + 0.25 * noise(i, seed) : 0.04);
      this.face([[-o.w / 2, o.y0], ...head, [o.w / 2, o.y0]].map(([s, y]) => p(m + s, y, deep)), out);
      if (o.bars) {
        this.paint(o.frame ?? wall);
        const bw = Math.min(0.12, o.w * 0.06);
        for (let k = 1; k < o.bars[0]; k++) { const s = -o.w / 2 + (o.w * k) / o.bars[0]; flat(m + s - bw / 2, m + s + bw / 2, o.y0, headAt(head, s), deep - 0.06); }
        for (let k = 1; k < o.bars[1]; k++) { const y = o.y0 + ((o.y1 - rise - o.y0) * k) / (o.bars[1] - (rise ? 1 : 0) || 1); flat(l, r, y - bw / 2, y + bw / 2, deep - 0.05); }
      }
    }
  }

  arrays(): Arrays {
    const n = this.pos.length / 3;
    return {
      pos: new Float32Array(this.pos), nor: new Int8Array(this.nor), col: new Uint8Array(this.col), glo: new Uint8Array(this.glo),
      index: n > 65535 ? new Uint32Array(this.index) : new Uint16Array(this.index),
    };
  }
}

function headAt(head: Array<[number, number]>, s: number): number {
  for (let i = 1; i < head.length; i++) if (s <= head[i][0]) { const [a, b] = [head[i - 1], head[i]]; return lerp(a[1], b[1], (s - a[0]) / (b[0] - a[0] || 1)); }
  return head[head.length - 1][1];
}
