import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Building blocks shared by all car interiors (see cockpitSpecs.ts).
 *
 * Everything is authored in car-local metres: +X = left (driver side), +Y = up, +Z = front of the
 * car, origin on the ground under the car's centre. A part "faces the driver" when it looks at -Z.
 * All static parts of one interior are baked into three buckets, so it costs three draw calls.
 */

export type Vec3 = [number, number, number];

/** Regions of the per-car 1024 px dial / display atlas (x, y, w, h in px, canvas origin top-left) */
export const ATLAS_SIZE = 1024;
export const ATLAS = {
  speed: [0, 0, 400, 400],
  rpm: [400, 0, 400, 400],
  auxA: [800, 0, 200, 200],
  auxB: [800, 200, 200, 200],
  radio: [0, 400, 512, 200],
  climate: [512, 400, 512, 200],
  badge: [0, 600, 256, 256],
  screen: [256, 600, 512, 256],
} as const satisfies Record<string, readonly [number, number, number, number]>;
export type AtlasRegion = keyof typeof ATLAS;

/** One point of the dashboard side profile, from the windscreen base towards the driver's knees */
export interface DashPoint {
  z: number;
  y: number;
  /** Colour of the surface between this point and the next one */
  color: string;
}

export interface DashShape {
  /** Half width at the doors */
  halfWidth: number;
  points: DashPoint[];
  /** Index of the first point of the face that looks at the driver */
  faceFrom: number;
  /** How far the windscreen base / the face curve back towards the driver at the doors (m) */
  cowlBend: number;
  faceBend: number;
  /** How much lower the whole profile sits at the doors (m) */
  dropY?: number;
}

const _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

function roundedRect(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const x = w / 2;
  const y = h / 2;
  const q = Math.min(r, x, y);
  s.moveTo(-x + q, -y);
  s.lineTo(x - q, -y);
  s.quadraticCurveTo(x, -y, x, -y + q);
  s.lineTo(x, y - q);
  s.quadraticCurveTo(x, y, x - q, y);
  s.lineTo(-x + q, y);
  s.quadraticCurveTo(-x, y, -x, y - q);
  s.lineTo(-x, -y + q);
  s.quadraticCurveTo(-x, -y, -x + q, -y);
  return s;
}

type Bucket = 'matte' | 'metal' | 'decal';

export interface BakedParts {
  /** Vertex-coloured plastic, leather, fabric */
  matte: THREE.BufferGeometry | null;
  /** Vertex-coloured chrome / aluminium / gloss trim */
  metal: THREE.BufferGeometry | null;
  /** Atlas-mapped dials, displays and badges */
  decal: THREE.BufferGeometry | null;
}

export class CockpitKit {
  private parts: Record<Bucket, THREE.BufferGeometry[]> = { matte: [], metal: [], decal: [] };
  private frame = new THREE.Matrix4();

  /** Run `fn` in a nested coordinate frame */
  at(pos: Vec3, rot: Vec3, fn: () => void): void {
    const saved = this.frame.clone();
    this.frame.multiply(
      new THREE.Matrix4().compose(
        new THREE.Vector3(...pos),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2], 'YXZ')),
        new THREE.Vector3(1, 1, 1)
      )
    );
    fn();
    this.frame.copy(saved);
  }

  /** Current frame, e.g. to hang a live needle on it */
  matrix(): THREE.Matrix4 {
    return this.frame.clone();
  }

  private push(bucket: Bucket, raw: THREE.BufferGeometry, color?: string): void {
    const g = raw.index ? raw.toNonIndexed() : raw;
    if (g !== raw) raw.dispose();
    g.applyMatrix4(this.frame);
    if (bucket !== 'decal') {
      g.deleteAttribute('uv');
      if (!g.getAttribute('color')) {
        _c.set(color ?? '#ffffff');
        const n = g.getAttribute('position').count;
        const arr = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) arr.set([_c.r, _c.g, _c.b], i * 3);
        g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
      }
    }
    this.parts[bucket].push(g);
  }

  box(size: Vec3, pos: Vec3, color: string, rot: Vec3 = [0, 0, 0], metal = false): void {
    this.at(pos, rot, () => this.push(metal ? 'metal' : 'matte', new THREE.BoxGeometry(...size), color));
  }

  /** Rounded panel in the XY plane, soft edges, thickness along Z */
  slab(w: number, h: number, d: number, r: number, pos: Vec3, color: string, rot: Vec3 = [0, 0, 0], metal = false): void {
    const bevel = Math.min(0.006, d * 0.3);
    const g = new THREE.ExtrudeGeometry(roundedRect(w - bevel * 2, h - bevel * 2, r), {
      depth: d - bevel * 2,
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 1,
      curveSegments: 4,
    });
    g.translate(0, 0, -(d - bevel * 2) / 2);
    this.at(pos, rot, () => this.push(metal ? 'metal' : 'matte', g, color));
  }

  /** Cylinder whose axis points at the driver (knobs, dial housings, bezels) */
  disc(r: number, d: number, pos: Vec3, color: string, metal = false, rBack = r, segs = 20): void {
    const g = new THREE.CylinderGeometry(rBack, r, d, segs);
    g.rotateX(Math.PI / 2);
    this.at(pos, [0, 0, 0], () => this.push(metal ? 'metal' : 'matte', g, color));
  }

  ring(r: number, tube: number, pos: Vec3, color: string, metal = true, arc = Math.PI * 2, segs = 28): void {
    const g = new THREE.TorusGeometry(r, tube, 6, segs, arc);
    this.at(pos, [0, 0, 0], () => this.push(metal ? 'metal' : 'matte', g, color));
  }

  ball(r: number, pos: Vec3, color: string, metal = false, scale: Vec3 = [1, 1, 1]): void {
    const g = new THREE.SphereGeometry(r, 12, 9);
    g.scale(...scale);
    this.at(pos, [0, 0, 0], () => this.push(metal ? 'metal' : 'matte', g, color));
  }

  /** Straight round bar between two points */
  bar(a: Vec3, b: Vec3, r0: number, r1: number, color: string, metal = false): void {
    const va = new THREE.Vector3(...a);
    const dir = new THREE.Vector3(...b).sub(va);
    const g = new THREE.CylinderGeometry(r1, r0, dir.length(), 10);
    g.translate(0, dir.length() / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize()));
    this.at(a, [0, 0, 0], () => this.push(metal ? 'metal' : 'matte', g, color));
  }

  /** Atlas region on a flat rectangle or a disc, readable from the driver's side */
  decal(region: AtlasRegion, w: number, h: number, pos: Vec3, round = false): void {
    const g: THREE.BufferGeometry = round ? new THREE.CircleGeometry(0.5, 32) : new THREE.PlaneGeometry(1, 1);
    g.scale(w, h, 1);
    g.rotateY(Math.PI);
    const [rx, ry, rw, rh] = ATLAS[region];
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (rx + uv.getX(i) * rw) / ATLAS_SIZE, 1 - (ry + (1 - uv.getY(i)) * rh) / ATLAS_SIZE);
    }
    this.at(pos, [0, 0, 0], () => this.push('decal', g));
  }

  /* ---------------------------------------------------------------- composite blocks */

  /** Dashboard body: the side profile swept across the cabin and curved towards the doors */
  dash(shape: DashShape): void {
    const { points, halfWidth, faceFrom, cowlBend, faceBend, dropY = 0 } = shape;
    const cols = 18;
    const pos: number[] = [];
    const col: number[] = [];
    const nrm: number[] = [];
    const zAt = (p: number, u: number) => {
      const bend = p >= faceFrom ? faceBend : cowlBend + (faceBend - cowlBend) * (p / Math.max(1, faceFrom));
      return points[p].z - bend * u * u;
    };
    // Normals from the profile (averaged on the soft upper pad, hard below the lip)
    const segNormal = (p: number, u: number) => {
      const dz = zAt(p + 1, u) - zAt(p, u);
      const dy = points[p + 1].y - points[p].y;
      const l = Math.hypot(dz, dy) || 1;
      return [dz / l, -dy / l] as const; // (ny, -nz) of the outward side
    };
    const vertexNormal = (seg: number, end: 0 | 1, u: number) => {
      const p = seg + end;
      const [ny, nzNeg] = segNormal(seg, u);
      const other = end === 0 ? seg - 1 : seg + 1;
      const soft = p > 0 && p <= faceFrom && other >= 0 && other < points.length - 1;
      if (!soft) return [0, -ny, -nzNeg] as const;
      const [ny2, nz2] = segNormal(other, u);
      const a = ny + ny2;
      const b = nzNeg + nz2;
      const l = Math.hypot(a, b) || 1;
      return [0, -a / l, -b / l] as const;
    };
    for (let s = 0; s < points.length - 1; s++) {
      _c.set(points[s].color);
      for (let i = 0; i < cols; i++) {
        const u0 = (i / cols) * 2 - 1;
        const u1 = ((i + 1) / cols) * 2 - 1;
        const quad: [number, 0 | 1][] = [
          [u0, 0], [u1, 1], [u0, 1],
          [u0, 0], [u1, 0], [u1, 1],
        ];
        for (const [u, e] of quad) {
          pos.push(u * halfWidth, points[s + e].y - dropY * u * u, zAt(s + e, u));
          nrm.push(...vertexNormal(s, e, u));
          col.push(_c.r, _c.g, _c.b);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.push('matte', g);
  }

  /** Run `fn` in a frame lying on the dash face at (x, y); local -Z points out of the dash */
  onDash(shape: DashShape, x: number, y: number, yaw: number, fn: () => void): void {
    const { points, faceFrom, faceBend, halfWidth } = shape;
    let i = faceFrom;
    while (i < points.length - 2 && points[i + 1].y > y) i++;
    const a = points[i];
    const b = points[i + 1];
    const t = THREE.MathUtils.clamp((a.y - y) / Math.max(1e-4, a.y - b.y), 0, 1);
    const u = x / halfWidth;
    const z = a.z + (b.z - a.z) * t - faceBend * u * u;
    const slope = (2 * faceBend * u) / halfWidth;
    this.at([x, y, z], [Math.atan2(a.z - b.z, a.y - b.y), Math.atan(slope) + yaw, 0], fn);
  }

  /** Round eyeball vent */
  roundVent(r: number, ringColor: string, metal = true): void {
    this.disc(r * 0.98, 0.02, [0, 0, 0.002], '#0a0b0d');
    this.ring(r, r * 0.13, [0, 0, -0.008], ringColor, metal);
    for (const y of [-0.45, 0, 0.45]) {
      this.box([r * 2 * Math.sqrt(1 - y * y) * 0.9, r * 0.12, 0.008], [0, y * r, -0.01], '#2a2c30');
    }
    this.box([r * 0.16, r * 1.5, 0.008], [0, 0, -0.013], '#34373c');
  }

  /** Rectangular vent with horizontal slats */
  slotVent(w: number, h: number, frameColor: string, slats = 4, metal = false): void {
    this.slab(w + 0.014, h + 0.014, 0.014, 0.012, [0, 0, 0], frameColor, [0, 0, 0], metal);
    this.slab(w, h, 0.008, 0.008, [0, 0, -0.006], '#08090a');
    for (let i = 0; i < slats; i++) {
      this.box([w * 0.94, h * 0.07, 0.006], [0, h * ((i + 0.5) / slats - 0.5), -0.011], '#303338');
    }
    this.box([0.008, h * 0.86, 0.006], [0, 0, -0.013], '#3c4046');
  }

  /** Arched instrument hood open towards the driver, `w` x `h` inside, running `depth` forward */
  hood(w: number, h: number, depth: number, thick: number, color: string): void {
    const arch = (a: number, b: number, base: number, reverse: boolean) => {
      const pts: THREE.Vector2[] = [];
      for (let i = 0; i <= 18; i++) {
        const t = (i / 18) * Math.PI;
        const c = Math.cos(t);
        // Superellipse: flatter top, rounded shoulders
        pts.push(new THREE.Vector2(Math.sign(c) * Math.pow(Math.abs(c), 0.7) * a, base + Math.pow(Math.sin(t), 0.7) * b));
      }
      return reverse ? pts.reverse() : pts;
    };
    const shape = new THREE.Shape([
      ...arch(w / 2 + thick, h + thick, -h / 2, false),
      ...arch(w / 2, h, -h / 2, true),
    ]);
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
    this.at([0, 0, -depth * 0.45], [0, 0, 0], () => this.push('matte', g, color));
  }

  knob(r: number, color: string, ringColor?: string): void {
    if (ringColor) this.disc(r * 1.28, 0.006, [0, 0, -0.002], ringColor, true);
    this.disc(r * 0.86, 0.02, [0, 0, -0.012], color, false, r);
    this.box([r * 0.16, r * 0.8, 0.003], [0, r * 0.35, -0.023], '#e5e7eb');
  }

  buttons(n: number, w: number, h: number, gap: number, color: string): void {
    for (let i = 0; i < n; i++) {
      this.slab(w, h, 0.008, 0.003, [(i - (n - 1) / 2) * (w + gap), 0, -0.004], color);
    }
  }

  /** Gear lever with a leather boot; origin at the console surface */
  shifter(height: number, knobColor: string, metalKnob: boolean, bootColor = '#141517'): void {
    const g = new THREE.ConeGeometry(0.05, 0.075, 10);
    this.at([0, 0.03, 0], [0, 0, 0], () => this.push('matte', g, bootColor));
    this.bar([0, 0.03, 0], [0, height - 0.02, -0.02], 0.007, 0.006, '#b8bcc2', true);
    this.ball(0.023, [0, height, -0.022], knobColor, metalKnob, [1, 1.25, 1]);
  }

  handbrake(length: number, color: string): void {
    this.bar([0, 0, 0], [0, length * 0.32, -length], 0.012, 0.015, color);
    this.ball(0.008, [0, length * 0.33, -length - 0.012], '#c8ccd2', true);
  }

  /** Front seat (used where the car model itself has no cabin); origin at the seat base centre */
  seat(w: number, seatColor: string, insertColor: string, headrest = true, backHeight = 0.52): void {
    this.slab(w, 0.46, 0.13, 0.06, [0, 0.12, 0], seatColor, [Math.PI / 2 - 0.1, 0, 0]);
    this.slab(w * 0.62, 0.4, 0.02, 0.04, [0, 0.192, 0.01], insertColor, [Math.PI / 2 - 0.1, 0, 0]);
    this.at([0, 0.16, -0.22], [-0.24, 0, 0], () => {
      this.slab(w, backHeight, 0.11, 0.07, [0, backHeight / 2, 0], seatColor);
      this.slab(w * 0.62, backHeight * 0.84, 0.02, 0.04, [0, backHeight / 2, 0.056], insertColor);
      if (headrest) this.slab(w * 0.52, 0.15, 0.08, 0.05, [0, backHeight + 0.09, 0], seatColor);
    });
  }

  bake(): BakedParts {
    const out: BakedParts = { matte: null, metal: null, decal: null };
    for (const key of ['matte', 'metal', 'decal'] as const) {
      const list = this.parts[key];
      if (!list.length) continue;
      const merged = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      if (!merged) continue;
      merged.computeBoundingSphere();
      out[key] = merged;
    }
    this.parts = { matte: [], metal: [], decal: [] };
    return out;
  }
}
