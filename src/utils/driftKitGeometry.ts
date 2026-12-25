import type { BodyKitMount } from './bodyKit';
import type { BodyScan } from './bodyScan';
import { clamp01, FINISH_MATTE, FINISH_PAINT, Mesher, mix, P2, PathPoint, V3 } from './kitMesher';
import type { WheelZone } from './wheelRig';

/**
 * Classic Japanese drift kits: a plain band around the car that leans outwards to the ground, body coloured,
 * with one crisp line where it meets the body. Either as add-ons under the factory bumpers or as whole
 * bumpers with square openings. Every panel starts flush with the body at the seam and stays outside the
 * factory part everywhere (its shape comes from BodyScan). Overfenders are here too.
 */

export const smooth = (t: number) => {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
};
export const lerpLine = (line: ReadonlyArray<P2>, x: number): number => {
  if (x <= line[0][0]) return line[0][1];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    if (x <= b[0]) return mix(a[1], b[1], (x - a[0]) / (b[0] - a[0] || 1));
  }
  return line[line.length - 1][1];
};

/** Horizontal guide curve in plan, with arc length and outward normals */
export class Guide {
  readonly s: number[] = [0];
  private readonly n: P2[];

  constructor(private readonly p: P2[]) {
    for (let i = 1; i < p.length; i++) this.s.push(this.s[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
    this.n = p.map((_, i) => {
      const a = p[Math.max(0, i - 1)];
      const b = p[Math.min(p.length - 1, i + 1)];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
    });
  }

  /** Arc length at the first point past z (in the walking direction) */
  arcAtZ(z: number): number {
    for (let i = 1; i < this.p.length; i++) {
      const [a, b] = [this.p[i - 1][1], this.p[i][1]];
      if ((a - z) * (b - z) <= 0 && a !== b) return mix(this.s[i - 1], this.s[i], (z - a) / (b - a));
    }
    return this.s[this.s.length - 1];
  }

  at(s: number): { p: P2; n: P2 } {
    let i = 1;
    while (i < this.s.length - 1 && this.s[i] < s) i++;
    const f = clamp01((s - this.s[i - 1]) / (this.s[i] - this.s[i - 1] || 1));
    const lerp = (a: P2, b: P2): P2 => [mix(a[0], b[0], f), mix(a[1], b[1], f)];
    const n = lerp(this.n[i - 1], this.n[i]);
    const len = Math.hypot(n[0], n[1]) || 1;
    return { p: lerp(this.p[i - 1], this.p[i]), n: [n[0] / len, n[1] / len] };
  }
}

/** How far the body stands out from the guide curve, sampled once and read bilinearly */
export class SkinField {
  private readonly raw: Float32Array;
  private readonly cover: Float32Array;

  constructor(
    scan: BodyScan,
    guide: Guide,
    private readonly s0: number,
    private readonly s1: number,
    private readonly y0: number,
    private readonly y1: number,
    private readonly ns: number,
    private readonly ny: number,
    flip: 1 | -1,
    /** Cells a bump is widened by before it is softened: the more, the calmer the panel */
    widen = 2
  ) {
    const REACH = 0.3;
    this.raw = new Float32Array(ns * ny).fill(NaN);
    for (let i = 0; i < ns; i++) {
      const { p, n } = guide.at(mix(s0, s1, i / (ns - 1)));
      for (let j = 0; j < ny; j++) {
        const hit = scan.cast(mix(y0, y1, j / (ny - 1)), p[0] + n[0] * REACH, (p[1] + n[1] * REACH) * flip, -n[0], -n[1] * flip, REACH + 0.14);
        if (hit) this.raw[i + j * ns] = REACH - hit.t;
      }
    }
    // No skin (below the bumper, inside an air intake): deep enough not to push the panel out
    for (let k = 0; k < this.raw.length; k++) if (Number.isNaN(this.raw[k])) this.raw[k] = -0.14;
    // What a panel has to clear: the highest neighbour, softened so fog lights and plates don't show through
    const highest = (v: number[]) => Math.max(...v);
    const blur = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
    let field = this.raw;
    for (let i = 0; i < widen; i++) field = this.filter(field, highest);
    for (let i = 0; i < widen * 3 + 1; i++) field = this.filter(field, blur);
    this.cover = field.map((v, k) => Math.max(v, this.raw[k]));
  }

  private filter(src: Float32Array, pick: (v: number[]) => number): Float32Array {
    const { ns, ny } = this;
    const out = new Float32Array(src.length);
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < ns; i++) {
        const v: number[] = [];
        for (let b = Math.max(0, j - 1); b <= Math.min(ny - 1, j + 1); b++)
          for (let a = Math.max(0, i - 1); a <= Math.min(ns - 1, i + 1); a++) v.push(src[a + b * ns]);
        out[i + j * ns] = pick(v);
      }
    }
    return out;
  }

  private read(f: Float32Array, s: number, y: number): number {
    const a = clamp01((s - this.s0) / (this.s1 - this.s0)) * (this.ns - 1);
    const b = clamp01((y - this.y0) / (this.y1 - this.y0)) * (this.ny - 1);
    const i = Math.min(this.ns - 2, Math.floor(a));
    const j = Math.min(this.ny - 2, Math.floor(b));
    const at = (di: number, dj: number) => f[i + di + (j + dj) * this.ns];
    return mix(mix(at(0, 0), at(1, 0), a - i), mix(at(0, 1), at(1, 1), a - i), b - j);
  }

  skin(s: number, y: number): number {
    return this.read(this.raw, s, y);
  }
  clear(s: number, y: number): number {
    return this.read(this.cover, s, y);
  }
}

/** Column line of a panel: position along it (0..1) at the bottom and the top of the openings */
export interface Column {
  u: P2;
  /** The strip from this line to the next one is an opening */
  open?: 'grille' | 'void';
}

/** A panel with openings. u = 0..1 along the guide, v = 0..1 from the bottom edge to the seam */
export interface PanelSpec {
  columns: Column[];
  /** Lower / upper edge of the openings by u; both are crisp body lines */
  low: ReadonlyArray<P2>;
  high: ReadonlyArray<P2>;
  /** How far the skin stands out from the guide at the bottom edge, the lower line, the upper line */
  out: (u: number) => readonly [number, number, number];
  depth: number;
  /** An add-on under the factory bumper: how far it reaches above that bumper's lower edge */
  lip?: number;
  /** Raises the bottom edge in the middle of the car (room for the factory exhaust) */
  raise?: (u: number) => number;
}

interface PanelShape {
  guide: Guide;
  field: SkinField;
  /** Arc length where the panel begins / ends at a height (wheel arches are round) */
  start: (y: number) => number;
  end: (y: number) => number;
  /** u is measured on [0, nominal end]; only the outermost strips follow the arches */
  length: number;
  bottom: (u: number) => number;
  /** Below this height there is no body behind the panel */
  bodyEdge: number;
  top: (u: number) => number;
  /** Turns guide space into car space */
  place: (x: number, y: number, w: number) => V3;
  facing: V3;
  finish: number;
}

const ROWS = [4, 7, 6];

export class Panel {
  private readonly cols: Array<{ block: number; f: number }> = [];

  constructor(private readonly k: Mesher, readonly spec: PanelSpec, readonly shape: PanelShape) {
    spec.columns.forEach((c, i) => {
      const next = spec.columns[i + 1];
      if (!next) return;
      const n = Math.max(2, Math.ceil((((next.u[0] - c.u[0] + next.u[1] - c.u[1]) / 2) * shape.length) / 0.035));
      for (let q = 0; q <= n; q++) this.cols.push({ block: i, f: q / n });
    });
  }

  /** (column block, fraction) x (row block, fraction) -> u, v */
  private uv(block: number, f: number, row: number, g: number): P2 {
    const { columns, low, high } = this.spec;
    const lean = row === 0 ? 0 : row === 2 ? 1 : g;
    const at = (c: Column) => mix(c.u[0], c.u[1], lean);
    const u = mix(at(columns[block]), at(columns[block + 1]), f);
    const a = lerpLine(low, u);
    const b = lerpLine(high, u);
    return [u, row === 0 ? a * g : row === 1 ? mix(a, b, g) : mix(b, 1, g)];
  }

  height(u: number, v: number): number {
    return mix(this.shape.bottom(u), this.shape.top(u), v);
  }

  arc(u: number, y: number): number {
    const { start, end, length } = this.shape;
    const first = this.spec.columns[1].u[0];
    const last = this.spec.columns[this.spec.columns.length - 2].u[0];
    // A big arch can reach past the outermost line: the line gives way, so the panel never folds back
    const a = Math.max(first * length, start(y) + 0.05);
    const b = Math.min(last * length, end(y) - 0.05);
    if (u < first) return mix(start(y), a, u / first);
    if (u > last) return mix(b, end(y), (u - last) / (1 - last));
    return mix(a, b, (u - first) / (last - first));
  }

  /** Distance of the skin from the guide */
  out(u: number, v: number): number {
    const { field, start, end } = this.shape;
    const y = this.height(u, v);
    const s = this.arc(u, y);
    const [o0, o1, o2] = this.spec.out(u);
    const a = lerpLine(this.spec.low, u);
    const b = lerpLine(this.spec.high, u);
    const yTop = this.shape.top(u) - 0.004;
    // A lip may cross the factory air intake: there it bridges the hole
    const seam = this.spec.lip ? field.clear(s, yTop) + 0.004 : field.skin(s, yTop) + 0.003;
    let o = v < a ? mix(o0, o1, v / a) : v < b ? mix(o1, o2, (v - a) / (b - a)) : mix(o2, seam, smooth((v - b) / (1 - b)));
    // Towards the arches the panel comes back to the body, so its edge meets the arch (and an overfender)
    const toEdge = Math.min(s - start(y), end(y) - s);
    const near = smooth(toEdge / 0.16);
    // but the leaning band runs on to the wheel and ends there in a straight cut
    const flare = v < a ? (o0 - o1) * (1 - v / a) * 0.85 : 0;
    o = mix(field.clear(s, Math.max(y, this.shape.bodyEdge)) + 0.008 + flare, o, near);
    const proud = mix(0.003, 0.014, clamp01((1 - v) * 9));
    return Math.max(o, mix(field.skin(s, y), field.clear(s, y), clamp01((1 - v) * 14)) + proud);
  }

  point(u: number, v: number, inset = 0): V3 {
    const y = this.height(u, v);
    const { p, n } = this.shape.guide.at(this.arc(u, y));
    const o = this.out(u, v) - inset;
    return this.shape.place(p[0] + n[0] * o, y, p[1] + n[1] * o);
  }

  /** Recess that still ends in front of the factory part */
  private recess(u: number, v: number): number {
    const y = this.height(u, v);
    const room = this.out(u, v) - this.shape.field.clear(this.arc(u, y), y) - 0.006;
    return Math.max(0.006, Math.min(this.spec.depth, room));
  }

  /** Outward direction in the middle of a strip (a bumper turns by 90 degrees around the corner) */
  private facing(block?: number): V3 {
    if (block === undefined) return this.shape.facing;
    const at = this.uv(block, 0.5, 1, 0.5);
    const a = this.point(...at);
    const b = this.point(at[0], at[1], 0.05);
    return [a[0] - b[0], 0, a[2] - b[2]];
  }

  /** Strip between two edges given as (u, v, inset), both walked in the same direction */
  private strip(rows: Array<Array<readonly [number, number, number]>>, towards: V3): void {
    this.k.sheet(rows.map((r) => r.map(([u, v, i]) => this.point(u, v, i))), towards);
  }

  build(): void {
    const { k, spec, shape } = this;
    for (let row = 0; row < 3; row++) {
      // Neighbouring closed strips share one sheet, so the paint stays smooth across them
      let run: Array<{ block: number; f: number }> = [];
      const flush = () => {
        if (run.length > 1) {
          k.use(shape.finish);
          const n = ROWS[row];
          k.grid(
            Array.from({ length: n + 1 }, (_, g) => run.map(({ block, f }) => this.point(...this.uv(block, f, row, g / n)))),
            // A run around the corner is judged by its middle column
            this.facing(run[Math.floor(run.length / 2)].block)
          );
        }
        run = [];
      };
      if (row === 0 && spec.low.every(([, v]) => v === 0)) continue;
      for (const c of this.cols) {
        if (row === 1 && spec.columns[c.block].open) flush();
        else if (run.length === 0 || c.f > 0) run.push(c);
      }
      flush();
    }
    spec.columns.forEach((c, i) => {
      if (c.open) this.opening(i, c.open);
    });
    this.edges();
  }

  private opening(block: number, kind: 'grille' | 'void'): void {
    const { k, shape } = this;
    const across = this.cols.filter((c) => c.block === block).map((c) => c.f);
    const down = Array.from({ length: ROWS[1] + 1 }, (_, g) => g / ROWS[1]);
    const at = (f: number, g: number, back: boolean): readonly [number, number, number] => {
      const [u, v] = this.uv(block, f, 1, g);
      return [u, v, back ? this.recess(u, v) : 0];
    };
    const mid = (from: P2, to: P2): V3 => {
      const a = this.point(...this.uv(block, from[0], 1, from[1]));
      const b = this.point(...this.uv(block, to[0], 1, to[1]));
      return [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    };
    // Walls in the panel's own finish, the bottom of the recess dark
    // A cut-out that reaches the bottom edge has the dark floor there
    const cutout = this.uv(block, 0.5, 1, 0)[1] === 0;
    k.use(cutout ? FINISH_MATTE : shape.finish, cutout);
    this.strip([across.map((f) => at(f, 0, false)), across.map((f) => at(f, 0, true))], mid([0.5, 0], [0.5, 1]));
    k.use(shape.finish);
    this.strip([across.map((f) => at(f, 1, false)), across.map((f) => at(f, 1, true))], mid([0.5, 1], [0.5, 0]));
    this.strip([down.map((g) => at(0, g, false)), down.map((g) => at(0, g, true))], mid([0, 0.5], [1, 0.5]));
    this.strip([down.map((g) => at(1, g, false)), down.map((g) => at(1, g, true))], mid([1, 0.5], [0, 0.5]));
    k.use(shape.finish, true);
    const back = down.map((g) => across.map((f) => at(f, g, true)));
    this.strip(back, this.facing(block));
    if (kind !== 'grille') return;
    // Mesh: thin bars just in front of the dark wall
    k.use(FINISH_MATTE);
    const bars = Math.max(3, Math.round((this.height(0.5, lerpLine(this.spec.high, 0.5)) - this.height(0.5, lerpLine(this.spec.low, 0.5))) / 0.032));
    for (let b = 1; b < bars; b++) {
      const rows = [-0.004, 0.004].map((d) =>
        across.map((f) => {
          const [u, v] = this.uv(block, f, 1, b / bars);
          return [u, v + d / 0.3, this.recess(u, v) - 0.005] as const;
        })
      );
      this.strip(rows, this.facing(block));
    }
  }

  /** Flanges back to the body, so no open edge shows its thickness: seam, both ends */
  private edges(): void {
    const { k, shape } = this;
    k.use(shape.finish);
    const us = this.cols.map(({ block, f }) => this.uv(block, f, 2, 1)[0]);
    this.strip([us.map((u) => [u, 1, 0] as const), us.map((u) => [u, 1, 0.025] as const)], [0, 1, 0]);
    const vs = Array.from({ length: 17 }, (_, i) => i / 16);
    for (const u of [0, 1]) {
      const a = this.point(u, 0.5);
      const b = this.point(u ? 0.97 : 0.03, 0.5);
      this.strip([vs.map((v) => [u, v, 0] as const), vs.map((v) => [u, v, Math.max(0.05, this.out(u, v) + 0.03)] as const)], [a[0] - b[0], 0, a[2] - b[2]]);
    }
  }

  /** Path along the bottom edge for splitters and floors */
  bottomPath(from: number, to: number, count: number): PathPoint[] {
    let s = 0;
    const pts = Array.from({ length: count + 1 }, (_, i) => this.point(mix(from, to, i / count), 0));
    return pts.map((p, i) => {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(count, i + 1)];
      const len = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
      if (i > 0) s += Math.hypot(p[0] - pts[i - 1][0], p[2] - pts[i - 1][2]);
      let n: P2 = [-(b[2] - a[2]) / len, (b[0] - a[0]) / len];
      // Outwards, whichever way the panel is walked
      const inner = this.point(mix(from, to, i / count), 0, 0.05);
      if ((p[0] - inner[0]) * n[0] + (p[2] - inner[2]) * n[1] < 0) n = [-n[0], -n[1]];
      return { p, n, s };
    }).map((at, i, all) => {
      // One step in the edge must not turn the floor and the splitter sideways
      const near = all.slice(Math.max(0, i - 2), i + 3);
      const [x, z] = [0, 1].map((axis) => near.reduce((sum, q) => sum + q.n[axis], 0));
      const len = Math.hypot(x, z) || 1;
      return { ...at, n: [x / len, z / len] };
    });
  }
}

/** Where the wheel arch cuts a panel at a height, as distance from the hub along the car */
export function archReach(radius: number, hubY: number, y: number): number {
  // Straight down below the hub: the panel's lower corner stays clear of the tyre
  const dy = Math.min(0, hubY - y);
  return Math.sqrt(Math.max(0.12 * 0.12, radius * radius - dy * dy));
}

const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
const DEG = Math.PI / 180;

export function archEdge(scan: BodyScan, w: WheelZone, side: 1 | -1): number {
  const r = median([-5, 5, 15, 25, 35].map((d) => scan.archRadius(w, side > 0 ? d * DEG : Math.PI - d * DEG)));
  return Math.max(r, w.rz + 0.03);
}

// ---------------------------------------------------------------------------
// Bumpers
// ---------------------------------------------------------------------------

/** Mirrors a right-to-left symmetrical panel described from the centre line outwards (0..1) */
export function mirrorSpec(half: { columns: Column[]; low: ReadonlyArray<P2>; high: ReadonlyArray<P2>; out: PanelSpec['out']; depth: number; lip?: number; raise?: PanelSpec['raise'] }): PanelSpec {
  const flip = (x: number) => 0.5 - x / 2;
  const keep = (x: number) => 0.5 + x / 2;
  const line = (l: ReadonlyArray<P2>): P2[] => [
    ...[...l].reverse().map(([x, v]): P2 => [flip(x), v]),
    ...l.map(([x, v]): P2 => [keep(x), v]),
  ];
  const cols = half.columns;
  const left: Column[] = cols.map((_, i) => {
    const c = cols[cols.length - 1 - i];
    const before = cols[cols.length - 2 - i];
    return { u: [flip(c.u[0]), flip(c.u[1])], open: before?.open };
  });
  const right: Column[] = cols.map((c) => ({ u: [keep(c.u[0]), keep(c.u[1])], open: c.open }));
  // The middle strip is one piece when it is open (or closed) on both sides of the centre line
  left.pop();
  right.shift();
  return { columns: [...left, ...right], low: line(half.low), high: line(half.high), out: (u) => half.out(Math.abs(u * 2 - 1)), depth: half.depth, lip: half.lip, raise: half.raise && ((u) => half.raise!(Math.abs(u * 2 - 1))) };
}

export function bumperPanel(k: Mesher, body: BodyScan, m: BodyKitMount, end: 'front' | 'rear', finish: number, spec: PanelSpec): Panel | null {
  const flip = end === 'front' ? 1 : -1;
  const wheel = body.wheels[end === 'front' ? 3 : 1];
  if (!wheel) return null;
  const scan = scanMirror(body, end === 'rear' ? m.towBar ?? 0 : 0);
  const mount = m[end];
  const seam = spec.lip ? [[0, mount.y + spec.lip] as const] : ((end === 'front' ? m.seamFront : m.seamRear) ?? [[0, mount.y + 0.27] as const]);
  // A low seam (Trabant) still gets a full-height panel
  const yb = Math.max(0.115, Math.min(mount.y - (end === 'front' ? 0.085 : 0.1), lerpLine(seam, 0) - (spec.lip ? 0.16 : 0.27)));
  const radius = archEdge(scan, wheel, flip);
  const hub = wheel.cz * flip;
  const focus = hub + radius;
  // Plan outline: outermost skin between the lower edge and the seam, seen from the arch line
  const N = 46;
  const reach: number[] = [];
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * (Math.PI / 2);
    const d: P2 = [Math.sin(a), Math.cos(a)];
    let best = 0;
    for (let q = 0; q <= 8; q++) {
      const y = mix(mount.y + 0.02, lerpLine(seam, d[0] * 0.8) - (spec.lip ? 0 : 0.03), q / 8);
      const hit = scan.cast(y, d[0] * 1.6, (focus + d[1] * 1.6) * flip, -d[0], -d[1] * flip, 1.6);
      if (hit) best = Math.max(best, 1.6 - hit.t);
    }
    reach.push(best);
  }
  const at = (i: number) => reach[Math.min(N, Math.abs(i))];
  const outline: P2[] = [];
  for (let i = -N; i <= N; i++) {
    const near = [-3, -2, -1, 0, 1, 2, 3].map((d) => at(Math.abs(i + d) > N ? N : i + d));
    const r = near.reduce((a, b) => a + b, 0) / near.length;
    const a = (i / N) * (Math.PI / 2);
    outline.push([Math.sin(a) * r, focus + Math.cos(a) * r]);
  }
  const [lx, lw] = outline[outline.length - 1];
  for (let q = 1; q <= 6; q++) {
    outline.push([lx, lw - q * 0.08]);
    outline.unshift([-lx, lw - q * 0.08]);
  }
  const guide = new Guide(outline);
  const total = guide.s[guide.s.length - 1];
  const reachAt = (y: number) => {
    const w = hub + archReach(radius, wheel.cy, y);
    // The outline is symmetrical: measure on the left half, which ends the curve
    const half = guide.s.length >> 1;
    for (let i = guide.s.length - 1; i > half; i--) if (outline[i - 1][1] >= w) return mix(guide.s[i], guide.s[i - 1], clamp01((w - outline[i][1]) / (outline[i - 1][1] - outline[i][1] || 1)));
    return total;
  };
  const nominal = reachAt(wheel.cy);
  // Guide arcs are shifted so that the panel's nominal start is 0
  const shift = total - nominal;
  const shifted: Guide = Object.assign(Object.create(Guide.prototype) as Guide, guide, { s: guide.s.map((s) => s - shift) });
  const length = nominal - shift;
  const topAt = (u: number) => lerpLine(seam, Math.abs(shifted.at(clamp01(u) * length).p[0]));
  const yTop = Math.max(...seam.map((p) => p[1]));
  const endAt = (y: number) => reachAt(y) - shift;
  return new Panel(k, spec, {
    guide: shifted,
    field: new SkinField(scan, shifted, -shift, length + shift, yb, yTop + 0.01, 90, 28, flip, spec.lip ? 5 : 2),
    start: (y) => length - endAt(y),
    end: endAt,
    length,
    bottom: (u) => yb + (spec.raise?.(u) ?? 0),
    bodyEdge: mount.y + 0.05,
    top: topAt,
    place: (x, y, w) => [x, y, w * flip],
    facing: [0, 0, flip],
    finish,
  });
}

/**
 * The scan keeps the left half only: rays on the right are answered by their mirror image.
 * Rays at a tow bar are answered by the bumper next to it: the bar sticks out through the panel.
 */
function scanMirror(scan: BodyScan, towBar: number): BodyScan {
  return Object.assign(Object.create(scan) as BodyScan, {
    cast: (y: number, ox: number, oz: number, dx: number, dz: number, max: number) => {
      const [x, d] = ox < 0 ? [-ox, -dx] : [ox, dx];
      return x < towBar ? scan.cast(y, towBar, oz, 0, dz, max) : scan.cast(y, x, oz, d, dz, max);
    },
  });
}

/** Flat floor from the bottom edge inwards: nothing of the factory bumper shows from below */
export function floor(k: Mesher, path: PathPoint[], depth: number): void {
  k.use(FINISH_MATTE);
  const edge = path.map(({ p }): V3 => [p[0], p[1] + 0.004, p[2]]);
  const inner = path.map(({ p, n }): V3 => {
    const d = Math.min(depth, Math.abs(n[1]) * depth + 0.06);
    return [p[0] - n[0] * d, p[1] + 0.012, p[2] - n[1] * d];
  });
  k.grid([edge, inner], [0, -1, 0]);
}

export function splitter(k: Mesher, path: PathPoint[], out: number, finish: number): void {
  const total = path[path.length - 1].s;
  k.use(finish === FINISH_PAINT ? FINISH_MATTE : finish);
  k.sweep(path, (s) => {
    const f = mix(0.15, 1, smooth(Math.min(s, total - s) / 0.35));
    return [
      [-0.05, 0.008],
      [out * f, 0.004],
      [out * f + 0.002, -0.01],
      [-0.05, -0.014],
    ];
  });
}

/** Closed strip from the centre line to the arch */
export const PLAIN: Column[] = [{ u: [0, 0] }, { u: [0.5, 0.5] }, { u: [0.9, 0.9] }, { u: [1, 1] }];

const FRONT_SPECS = [
  // Band under the factory bumper
  mirrorSpec({
    columns: PLAIN,
    low: [[0, 0.84], [1, 0.84]],
    high: [[0, 0.96], [1, 0.96]],
    out: () => [0.085, 0.022, 0.014],
    depth: 0.03,
    lip: 0.075,
  }),
  // Whole bumper: a wide mouth, a square opening on each side, the band below
  mirrorSpec({
    columns: [
      { u: [0, 0], open: 'grille' },
      { u: [0.38, 0.38] },
      { u: [0.49, 0.49], open: 'void' },
      { u: [0.7, 0.7] },
      { u: [1, 1] },
    ],
    low: [[0, 0.4], [1, 0.4]],
    high: [[0, 0.74], [0.38, 0.74], [0.49, 0.7], [1, 0.7]],
    out: () => [0.095, 0.03, 0.03],
    depth: 0.1,
  }),
];

export function buildDriftFront(k: Mesher, scan: BodyScan, m: BodyKitMount, variant: number, finish: number): void {
  const panel = bumperPanel(k, scan, m, 'front', finish, FRONT_SPECS[variant]);
  if (!panel) return;
  panel.build();
  const path = panel.bottomPath(0.005, 0.995, 60);
  floor(k, path, 0.32);
  // Thin black rubber edge
  splitter(k, path, 0.006, finish);
}

const REAR_SPECS = [
  // Band under the factory bumper, higher in the middle where the exhaust comes out
  mirrorSpec({
    columns: PLAIN,
    low: [[0, 0.84], [1, 0.84]],
    high: [[0, 0.96], [1, 0.96]],
    out: (u) => [0.05 + 0.035 * smooth((u - 0.4) / 0.3), 0.022, 0.014],
    depth: 0.03,
    lip: 0.075,
    raise: (u) => 0.075 * (1 - smooth((u - 0.5) / 0.14)),
  }),
  // Whole smooth bumper with one cut-out for the exhaust
  mirrorSpec({
    columns: [{ u: [0, 0], open: 'void' }, { u: [0.46, 0.4] }, { u: [0.6, 0.6] }, { u: [1, 1] }],
    low: [[0, 0], [0.47, 0], [0.56, 0.4], [1, 0.4]],
    high: [[0, 0.36], [0.4, 0.36], [0.56, 0.72], [1, 0.72]],
    out: (u) => [0.05 + 0.045 * smooth((u - 0.4) / 0.25), 0.03, 0.03],
    depth: 0.1,
  }),
];

export function buildDriftRear(k: Mesher, scan: BodyScan, m: BodyKitMount, variant: number, finish: number): void {
  const panel = bumperPanel(k, scan, m, 'rear', finish, REAR_SPECS[variant]);
  if (!panel) return;
  panel.build();
  const path = panel.bottomPath(0.005, 0.995, 80);
  floor(k, path, variant === 0 ? 0.06 : 0.3);
  if (variant === 0) return;
  // One big exhaust in the cut-out, on the side of the factory pipe
  const side = m.exhaustX ?? -0.45;
  const pipeX = Math.sign(side) * Math.min(Math.abs(side), 0.27);
  const z = Math.min(...[-0.05, 0, 0.05].map((d) => nearestBottom(path, pipeX + d)[2])) - 0.05;
  pipe(k, pipeX, panel.height(0.5, 0) + 0.075, z, 0.058, 0.3);
}

export const nearestBottom = (path: PathPoint[], x: number): V3 =>
  path.reduce((a, b) => (Math.abs(b.p[0] - x) < Math.abs(a[0] - x) && b.p[2] < 0 ? b.p : a), path[Math.floor(path.length / 2)].p);

/** Tailpipe: round tube along the car (or turned by `yaw`, see ExhaustTip), open to the back, slightly raised */
export function pipe(k: Mesher, x: number, y: number, z: number, r: number, len: number, yaw = 0): void {
  const N = 20;
  const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
  k.tips.push([x, y, z, yaw]);
  const ring = (rad: number, dz: number): V3[] =>
    Array.from({ length: N + 1 }, (_, i) => {
      const a = (i / N) * Math.PI * 2;
      const across = Math.cos(a) * rad;
      return [x + across * cos - dz * sin, y + Math.sin(a) * rad - dz * 0.06, z + across * sin + dz * cos];
    });
  k.metal();
  k.tube([ring(r, len), ring(r, 0.008), ring(r - 0.003, 0)], false);
  k.tube([ring(r - 0.003, 0), ring(r - 0.008, 0.004)], false);
  k.use(FINISH_MATTE, true);
  k.tube([ring(r - 0.008, 0.004), ring(r - 0.01, 0.09), ring(0.001, 0.095)], true);
}

// ---------------------------------------------------------------------------
// Side skirts
// ---------------------------------------------------------------------------

/** u runs from the front wheel to the rear one */
export interface SkirtSpec extends PanelSpec {
  /** Seam above the sill's lower edge, by u */
  rise: (u: number) => number;
  /** Bottom edge below the sill's lower edge */
  drop: number;
}

const SKIRT_SPECS: SkirtSpec[] = [
  // One leaning board
  {
    columns: [{ u: [0, 0] }, { u: [0.1, 0.1] }, { u: [0.9, 0.9] }, { u: [1, 1] }],
    low: [[0, 0.8], [1, 0.8]],
    high: [[0, 0.95], [1, 0.95]],
    out: () => [0.085, 0.022, 0.014],
    depth: 0.03,
    rise: () => 0.115,
    drop: 0.06,
  },
  // The same, widening to the rear wheel
  {
    columns: [{ u: [0, 0] }, { u: [0.1, 0.1] }, { u: [0.9, 0.9] }, { u: [1, 1] }],
    low: [[0, 0.72], [1, 0.82]],
    high: [[0, 0.95], [1, 0.95]],
    out: (u) => [0.09 + 0.045 * u * u, 0.026 + 0.012 * u, 0.016],
    depth: 0.03,
    rise: () => 0.15,
    drop: 0.06,
  },
];

export function buildDriftSkirts(k: Mesher, scan: BodyScan, m: BodyKitMount, variant: number, finish: number): void {
  for (const path of skirtPanels(k, scan, m, SKIRT_SPECS[variant], finish)) splitter(k, path, 0.006, finish);
}

/** Both skirts with their floors; returns the bottom edges */
export function skirtPanels(k: Mesher, scan: BodyScan, m: BodyKitMount, spec: SkirtSpec, finish: number): PathPoint[][] {
  const paths: PathPoint[][] = [];
  const [, rear, , front] = scan.wheels;
  if (!rear || !front) return paths;
  const rf = archEdge(scan, front, -1);
  const rr = archEdge(scan, rear, 1);
  const yb = Math.max(0.12, m.sill.y - spec.drop);
  const topAt = (u: number) => m.sill.y + spec.rise(clamp01(u));
  const yt = Math.max(...Array.from({ length: 21 }, (_, i) => topAt(i / 20)));
  const z0 = front.cz - rf;
  const z1 = rear.cz + rr;
  // Straight guide along the sill: the outermost skin, front to rear
  const xs = Array.from({ length: 21 }, (_, i) => {
    const z = mix(z0 - 0.03, z1 + 0.03, i / 20);
    const hits = [0.02, 0.05, 0.08, 0.11].map((d) => scan.side(m.sill.y + d, z, 0.5)).filter((x): x is number => x !== null);
    return hits.length ? Math.max(...hits) : m.sill.line[0][0];
  });
  const line: P2[] = [];
  for (let i = -6; i <= 26; i++) {
    const c = [-2, -1, 0, 1, 2].map((d) => xs[Math.max(0, Math.min(20, i + d))]);
    line.push([c.reduce((a, b) => a + b, 0) / 5, mix(z0, z1, i / 20)]);
  }
  for (const side of [1, -1] as const) {
    const guide = new Guide(line);
    const s0 = guide.arcAtZ(z0);
    const shifted: Guide = Object.assign(Object.create(Guide.prototype) as Guide, guide, { s: guide.s.map((s) => s - s0) });
    const length = shifted.arcAtZ(z1);
    const panel = new Panel(k, spec, {
      guide: shifted,
      field: new SkinField(scan, shifted, -0.2, length + 0.2, yb, yt + 0.01, 70, 18, 1),
      start: (y) => shifted.arcAtZ(front.cz - archReach(rf, front.cy, y)),
      end: (y) => shifted.arcAtZ(rear.cz + archReach(rr, rear.cy, y)),
      length,
      bottom: () => yb,
      bodyEdge: m.sill.y + 0.03,
      top: topAt,
      place: (x, y, z) => [x * side, y, z],
      facing: [side, 0, 0],
      finish,
    });
    panel.build();
    const path = panel.bottomPath(0.005, 0.995, 40);
    floor(k, path, 0.02);
    paths.push(path);
  }
  return paths;
}

// ---------------------------------------------------------------------------
// Overfenders
// ---------------------------------------------------------------------------

export interface FenderSpec {
  bolted: boolean;
  /** How far up the body they reach (m) */
  width: number;
  /** How far they stand out, [front, rear] (m); 0 = none on that axle */
  swell: readonly [number, number];
  /** Flat upright edge over the tyre instead of an even bulge */
  square?: boolean;
}

export function buildFenders(k: Mesher, scan: BodyScan, m: BodyKitMount, variant: number, finish: number): void {
  const bolted = variant === 1;
  const swell = bolted ? 0.05 : 0.06;
  fenderArches(k, scan, m, finish, { bolted, width: bolted ? 0.085 : 0.105, swell: [swell, swell] });
}

export function fenderArches(k: Mesher, scan: BodyScan, m: BodyKitMount, finish: number, spec: FenderSpec): void {
  const { bolted, width } = spec;
  for (const [axle, wheel] of [scan.wheels[3], scan.wheels[1]].entries()) {
    const swell = spec.swell[axle];
    if (!wheel || swell <= 0) continue;
    const N = 40;
    const from = -Math.asin(clamp01((wheel.cy - m.sill.y - 0.03) / (wheel.ry * 1.1)));
    const angles = Array.from({ length: N + 1 }, (_, i) => mix(from, Math.PI - from, i / N));
    const radii = angles.map((a) => scan.archRadius(wheel, a));
    const radius = angles.map((_, i) => {
      const near = [-3, -2, -1, 0, 1, 2, 3].map((d) => radii[Math.max(0, Math.min(N, i + d))]);
      const mid = median(near);
      const keep = near.filter((r) => Math.abs(r - mid) < 0.03);
      return Math.max(keep.reduce((a, b) => a + b, 0) / keep.length, wheel.rz + 0.02);
    });
    const skins = angles.map((a, i) => {
      const at = (d: number) => scan.side(wheel.cy + Math.sin(a) * (radius[i] + d), wheel.cz + Math.cos(a) * (radius[i] + d), wheel.xMax - 0.2);
      const near = [0.012, 0.025, 0.04].map(at).filter((x): x is number => x !== null);
      return { inner: near.length ? Math.max(...near) : null, outer: at(width) };
    });
    const fill = (pick: 'inner' | 'outer') => {
      const v = skins.map((s) => s[pick]);
      const full = v.map((x, i) => {
        for (let d = 0; x === null && d <= N; d++) x = v[i - d] ?? v[i + d] ?? null;
        return x ?? wheel.xMax;
      });
      return full.map((_, i) => {
        const c = [-2, -1, 0, 1, 2].map((d) => full[Math.max(0, Math.min(N, i + d))]);
        return c.reduce((a, b) => a + b, 0) / 5;
      });
    };
    const inner = fill('inner');
    const outer = fill('outer');
    const T = [0, 0.12, 0.25, 0.4, 0.55, 0.7, 0.82, 0.92, 1];
    // The body between the two edges: arches that swell themselves would otherwise come through
    const under = T.map((t) => {
      const d = mix(width, 0.012, t);
      const row = angles.map((a, i) => scan.side(wheel.cy + Math.sin(a) * (radius[i] + d), wheel.cz + Math.cos(a) * (radius[i] + d), wheel.xMax - 0.2) ?? 0);
      return row.map((_, i) => Math.max(row[Math.max(0, i - 1)], row[i], row[Math.min(N, i + 1)]));
    });
    for (const side of [1, -1]) {
      const at = (i: number, d: number, x: number): V3 => [
        side * x,
        wheel.cy + Math.sin(angles[i]) * (radius[i] + d),
        wheel.cz + Math.cos(angles[i]) * (radius[i] + d),
      ];
      const all = angles.map((_, i) => i);
      const fade = (i: number) => mix(0.35, 1, smooth(Math.min(i, N - i) / 7));
      const lip = (i: number) => Math.max(inner[i], outer[i] - 0.01) + swell * fade(i);
      const edge = (i: number) => outer[i] + 0.012;
      // Outer face: from the edge on the body, bulging to the lip over the tyre
      const face = (i: number, t: number): V3 =>
        at(i, mix(width, 0.0, t), Math.max(mix(edge(i), lip(i), spec.square ? smooth(t * 1.7) : bolted ? smooth(t * 1.15) : t ** 1.6), (under[T.indexOf(t)]?.[i] ?? 0) + 0.006));
      k.use(finish);
      k.grid(T.map((t) => all.map((i) => face(i, t))), [side, 0, 0]);
      k.radialSheet(all.map((i) => face(i, 0)), all.map((i) => at(i, width, outer[i] - 0.03)), [0, wheel.cy, wheel.cz], 1);
      k.radialSheet(all.map((i) => face(i, 1)), all.map((i) => at(i, 0.004, inner[i] - 0.05)), [0, wheel.cy, wheel.cz], -1);
      for (const i of [0, N]) {
        const rows = [T.map((t) => face(i, t)), T.map((t) => at(i, mix(width, 0, t), inner[i] - 0.03))];
        k.grid(rows, [0, -1, 0]);
      }
      if (!bolted) continue;
      k.metal();
      for (let i = 3; i < N - 1; i += 4) k.dome(face(i, 0.17), [side, 0, 0], 0.0085);
    }
  }
}
