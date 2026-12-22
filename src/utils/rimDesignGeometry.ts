import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { OvalWindows, RIM_COLORS, RIM_DESIGNS, RimDesign, SpokeWindows } from './rimDesigns';

/**
 * Generates the rims of RIM_DESIGNS: centre, lip, barrel, bolts and a brake disc in ONE mesh with vertex
 * colours, so a set costs one draw call per wheel. Wheels of the same pattern, size and colour share
 * the geometry (counted, freed with the last user).
 *
 * Built with the axle along Z and the outer face towards +Z, turned onto the wheel's X at the end.
 */
export interface RimDims {
  design: number;
  color: number;
  /** Rim radius, distance of the outer / inner lip from the wheel's middle, lip depth (m) */
  r: number;
  out: number;
  in: number;
  lip: number;
}

const POLISHED = '#c9ced3';
const DARK = '#1b1c1e';
const DISC = '#6f7276';
/** Barrel and centre share it, so the centre's edge never cuts through the barrel */
const SEGMENTS = 60;

let material: THREE.MeshStandardMaterial | null = null;
export function getRimMaterial(): THREE.MeshStandardMaterial {
  material ??= new THREE.MeshStandardMaterial({
    name: 'rim-design',
    vertexColors: true,
    roughness: 0.3,
    metalness: 0.45,
    envMapIntensity: 0.8,
    // The barrel is one sheet, seen from inside through the windows and from behind
    side: THREE.DoubleSide,
  });
  return material;
}

type P = THREE.Vector2;
const polar = (r: number, a: number): P => new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r);

/** Closed outline with rounded corners (radius per corner, shortened where an edge is too short) */
function rounded(corners: Array<{ p: P; round: number }>): P[] {
  const n = corners.length;
  return corners.flatMap(({ p, round }, i) => {
    if (round <= 0) return [p];
    const toPrev = corners[(i + n - 1) % n].p.clone().sub(p);
    const toNext = corners[(i + 1) % n].p.clone().sub(p);
    const cut = Math.min(round, toPrev.length() * 0.48, toNext.length() * 0.48);
    const a = p.clone().add(toPrev.setLength(cut));
    const b = p.clone().add(toNext.setLength(cut));
    return [0, 0.25, 0.5, 0.75, 1].map((t) =>
      new THREE.Vector2(
        (1 - t) ** 2 * a.x + 2 * t * (1 - t) * p.x + t * t * b.x,
        (1 - t) ** 2 * a.y + 2 * t * (1 - t) * p.y + t * t * b.y
      )
    );
  });
}

/** Hole between the spokes at angle 0 and `step` */
function spokeWindow(w: SpokeWindows, step: number): P[] {
  const aIn = Math.asin(Math.min(0.99, w.spokeIn / w.rIn));
  const aOut = Math.asin(Math.min(0.99, w.spokeOut / w.rOut));
  const inHalf = Math.max(step / 2 - aIn, 0.004);
  const mid = step / 2;
  const outHalf = step / 2 - aOut;
  // The outer edge follows the barrel: its corners are rounded on the first arc segment
  const arcs = Math.max(2, Math.ceil((outHalf * 2) / 0.32));
  const outer = Array.from({ length: arcs + 1 }, (_, i) => ({
    p: polar(w.rOut, mid - outHalf + (i / arcs) * outHalf * 2),
    round: i === 0 || i === arcs ? w.roundOut : 0,
  }));
  // Wide holes keep a round hub, narrow ones end in a single soft tip
  const inner = inHalf > 0.12
    ? [
        { p: polar(w.rIn, mid + inHalf), round: w.roundIn },
        // Big rounding turns the end of the hole into a U
        ...(w.roundIn < 0.15 ? [{ p: polar(w.rIn, mid), round: 0 }] : []),
        { p: polar(w.rIn, mid - inHalf), round: w.roundIn },
      ]
    : [{ p: polar(w.rIn, mid), round: w.roundIn }];
  return rounded([...outer, ...inner]);
}

function ovalWindow(w: OvalWindows, step: number): P[] {
  const mid = step / 2;
  const c = polar(w.r, mid);
  const tilt = mid + Math.PI / 2 + THREE.MathUtils.degToRad(w.tiltDeg);
  return Array.from({ length: 22 }, (_, i) => {
    const a = (i / 22) * Math.PI * 2;
    const p = new THREE.Vector2(Math.cos(a) * w.along, Math.sin(a) * w.across).rotateAround(new THREE.Vector2(), tilt).add(c);
    // Bent along the barrel, so both ends stay inside the centre
    return p.length() > 0.93 ? p.setLength(0.93) : p;
  });
}

function tinted(g: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  out.deleteAttribute('uv');
  const c = new THREE.Color(hex);
  const n = out.getAttribute('position').count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(colors, i * 3);
  out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return out;
}

/** Cylinder along Z standing on z0 */
function stud(r: number, h: number, sides: number, x: number, y: number, z0: number, taper = 1): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(r * taper, r, h, sides).rotateX(Math.PI / 2).translate(x, y, z0 + h / 2);
}

function buildCentre(d: RimDesign, rc: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(Array.from({ length: SEGMENTS }, (_, i) => polar(rc * 0.997, (i / SEGMENTS) * Math.PI * 2)));
  const step = d.spokes ? (Math.PI * 2) / d.spokes : 0;
  const cut = (pts: P[], angle: number) => {
    shape.holes.push(new THREE.Path(pts.map((p) => p.clone().rotateAround(new THREE.Vector2(), angle).multiplyScalar(rc))));
  };
  for (let k = 0; k < d.spokes; k++) {
    // First spoke points up
    const a = Math.PI / 2 + k * step;
    if (d.windows) cut(d.windows.type === 'spokes' ? spokeWindow(d.windows, step) : ovalWindow(d.windows, step), a);
    if (d.slot) {
      const { from, to, half } = d.slot;
      const corner = (x: number, y: number) => ({ p: new THREE.Vector2(x, y), round: half * 0.7 });
      cut(rounded([corner(from, -half), corner(to, -half), corner(to, half), corner(from, half)]), a);
    }
  }
  if (d.hub.cap === 'none') cut(Array.from({ length: 16 }, (_, i) => polar(d.hub.capR, (i / 16) * Math.PI * 2)), 0);
  const bevel = Math.min(0.005, d.thickness * 0.25);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: d.thickness - 2 * bevel,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 1,
    curveSegments: 1,
  });
  // Face at z = 0, hub pulled in (or pushed out) by the dish
  g.translate(0, 0, bevel - d.thickness);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const s = Math.min(1, Math.hypot(pos.getX(i), pos.getY(i)) / rc);
    pos.setZ(i, pos.getZ(i) - d.dish * (1 - s * s));
  }
  g.computeVertexNormals();
  // The face is one curved surface: without this every triangle of it would catch the light on its own
  const nor = g.getAttribute('normal');
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    if (nor.getZ(i) < 0.9) continue;
    const slope = (2 * d.dish) / (rc * rc);
    n.set(-slope * pos.getX(i), -slope * pos.getY(i), 1).normalize();
    nor.setXYZ(i, n.x, n.y, n.z);
  }
  return g;
}

function build(dims: RimDims): THREE.BufferGeometry {
  const d = RIM_DESIGNS[dims.design - 1];
  const { r } = dims;
  const paint = RIM_COLORS[dims.color]?.hex ?? RIM_COLORS[d.color].hex!;
  const lipColor = d.polishedLip ? POLISHED : paint;
  const face = dims.out - dims.lip;
  const rc = r * d.centreR;
  const parts: THREE.BufferGeometry[] = [];

  // From the back edge through the drop centre to the outer lip
  const back = -dims.in;
  const well = r * 0.86;
  const behind = face - d.thickness;
  const profile: Array<[number, number]> = [
    [r, back],
    [r * 0.965, back + 0.004],
    [r * 0.94, back + 0.018],
    [well, back + 0.035],
    [well, Math.max(back + 0.04, behind - 0.012)],
    [rc, behind],
    [rc, face],
  ];
  if (dims.lip > 0.02) profile.push([rc + (r * 0.945 - rc) * 0.25, face + 0.004], [r * 0.945, dims.out - 0.012]);
  profile.push([r * 0.955, dims.out - 0.004], [r * 0.975, dims.out], [r, dims.out - 0.002]);
  const barrel = new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), SEGMENTS).rotateX(Math.PI / 2);
  parts.push(tinted(barrel, lipColor));

  parts.push(tinted(buildCentre(d, rc).translate(0, 0, face), paint));

  const hubZ = face - d.dish;
  const { hub } = d;
  if (hub.r > 0 && hub.cap === 'none') {
    const ring = new THREE.LatheGeometry(
      [
        [hub.capR * rc, -0.03],
        [hub.capR * rc, hub.height],
        [hub.r * rc * 0.94, hub.height],
        [hub.r * rc, -0.004],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
      24
    ).rotateX(Math.PI / 2);
    parts.push(tinted(ring.translate(0, 0, hubZ), paint));
  } else if (hub.r > 0) {
    parts.push(tinted(stud(hub.r * rc, hub.height, 24, 0, 0, hubZ, 0.94), paint));
  }
  const top = hubZ + (hub.r > 0 ? hub.height : 0);
  if (hub.cap === 'flat') parts.push(tinted(stud(hub.capR * rc, 0.012, 20, 0, 0, top - 0.002, 0.9), d.id === 'ssr_mk1' ? paint : DARK));
  if (hub.cap === 'hex') {
    parts.push(tinted(stud(hub.capR * rc, 0.006, 24, 0, 0, top, 0.95), DARK));
    parts.push(tinted(stud(hub.capR * rc * 0.62, 0.02, 6, 0, 0, top, 0.9), POLISHED));
  }
  for (let i = 0; i < hub.lugs; i++) {
    const p = polar(hub.lugR * rc, Math.PI / 2 + ((i + (d.spokes === hub.lugs ? 0 : 0.5)) / hub.lugs) * Math.PI * 2);
    parts.push(tinted(stud(0.0095, 0.012, 6, p.x, p.y, top - 0.002), DARK));
  }
  if (d.rivets) {
    const { count, r: rr, size } = d.rivets;
    for (let i = 0; i < count; i++) {
      const p = polar(rr * rc, ((i + 0.5) / count) * Math.PI * 2);
      parts.push(tinted(stud(size * rc, 0.006, 6, p.x, p.y, face - d.dish * (1 - rr * rr) - 0.001, 0.75), POLISHED));
    }
  }

  // Brake disc behind the windows
  if (d.spokes) {
    const rd = Math.min(r * 0.74, 0.15);
    parts.push(tinted(stud(rd, 0.016, 32, 0, 0, Math.max(back + 0.03, hubZ - d.thickness - 0.045)), DISC));
  }

  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  // Axle from Z to X
  merged.rotateY(Math.PI / 2);
  merged.computeBoundingSphere();
  return merged;
}

const cache = new Map<string, { geometry: THREE.BufferGeometry; users: number }>();
const mm = (v: number) => Math.round(v * 1000);
const keyOf = (d: RimDims) => [d.design, d.color, mm(d.r), mm(d.out), mm(d.in), mm(d.lip)].join('|');

export function acquireRim(dims: RimDims): { key: string; geometry: THREE.BufferGeometry } {
  const key = keyOf(dims);
  let entry = cache.get(key);
  if (!entry) cache.set(key, (entry = { geometry: build(dims), users: 0 }));
  entry.users++;
  return { key, geometry: entry.geometry };
}

export function releaseRim(key: string): void {
  const entry = cache.get(key);
  if (!entry || --entry.users > 0) return;
  entry.geometry.dispose();
  cache.delete(key);
}
