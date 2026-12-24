/**
 * Generates public/models/range_rover_p38.glb: an own, simple model of the 1999 Range Rover P38.
 * Run: node scripts/build-range-rover-p38.mjs
 *
 * Car space: +Z front, +X left, y = 0 on the ground, metres, bounding box = catalogue size.
 * The lower body and cabin sides are panels cut out of one surface wrapped around the car
 * (`skin(s, y)`), so doors, wings, corners and tailgate always line up. The cabin lining is the same
 * surface moved inwards, so nothing of the interior can poke through the bodywork.
 *
 * Material names matter to the game (wheelRig.ts, carDamageParts.ts, cockpitShell.ts):
 * "tire" = road wheels only, "glass" = see-through, "interior" = cabin, and no other name may
 * contain "rim", "wheel" or "bolt". Equal-looking materials get merged, so every one looks different.
 */
import { writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { compressGlb } from './lib/dracoGlb.mjs';

const OUT = new URL('../public/models/range_rover_p38.glb', import.meta.url);

const MATERIALS = {
  carpaint: { color: '#17465f', rough: 0.35, metal: 0.2 },
  plastic_black: { color: '#17181a', rough: 0.78, metal: 0, double: true },
  grille_black: { color: '#0c0d0e', rough: 0.6, metal: 0, double: true },
  pillar_black: { color: '#0a0b0c', rough: 0.36, metal: 0.1, double: true },
  grille_grey: { color: '#43474b', rough: 0.55, metal: 0.25 },
  badge_silver: { color: '#d9dde0', rough: 0.36, metal: 0.4, double: true },
  window_glass: { color: '#26333a', rough: 0.1, metal: 0.1, alpha: 0.5, double: true },
  glass_headlight: { color: '#e4edf2', rough: 0.1, metal: 0.1, alpha: 0.3 },
  lamp_reflector: { color: '#c9d0d6', rough: 0.35, metal: 0.45, double: true },
  lamp_orange: { color: '#e8821c', rough: 0.4, metal: 0 },
  lamp_red: { color: '#b3141a', rough: 0.38, metal: 0 },
  lamp_smoke: { color: '#8f9599', rough: 0.36, metal: 0.1 },
  lamp_white: { color: '#dfe3e4', rough: 0.4, metal: 0 },
  mirror_face: { color: '#9fb0bc', rough: 0.35, metal: 0.45 },
  plate_white: { color: '#eceeec', rough: 0.55, metal: 0 },
  plate_blue: { color: '#1c3f94', rough: 0.55, metal: 0 },
  badge_green: { color: '#0d5a3c', rough: 0.4, metal: 0.1 },
  tire_rubber: { color: '#1b1c1d', rough: 0.92, metal: 0 },
  rim_alloy: { color: '#b4b9be', rough: 0.4, metal: 0.42 },
  brake_disk: { color: '#5c5f62', rough: 0.6, metal: 0.4 },
  underbody: { color: '#101112', rough: 0.95, metal: 0, double: true },
  chassis_steel: { color: '#2c2d2e', rough: 0.8, metal: 0.3 },
  interior_shell: { color: '#b8ad98', rough: 0.9, metal: 0, double: true },
  interior_floor: { color: '#232426', rough: 1, metal: 0, double: true },
  interior_seat: { color: '#c2b498', rough: 0.95, metal: 0 },
  interior_dash: { color: '#2a2b2e', rough: 0.85, metal: 0, double: true },
};

/* ------------------------------------------------------------------ mesh store */

const store = {};
for (const name of Object.keys(MATERIALS)) store[name] = { pos: [], nrm: [], idx: [] };

/** verts: [x,y,z][], normals: same length, tris: flat index list. `mirror` adds the right-hand twin. */
function add(mat, verts, normals, tris, mirror = false) {
  const put = (sx) => {
    const m = store[mat];
    const base = m.pos.length / 3;
    verts.forEach((p, i) => {
      m.pos.push(p[0] * sx, p[1], p[2]);
      m.nrm.push(normals[i][0] * sx, normals[i][1], normals[i][2]);
    });
    for (let t = 0; t < tris.length; t += 3) {
      const [a, b, c] = sx > 0 ? [tris[t], tris[t + 1], tris[t + 2]] : [tris[t], tris[t + 2], tris[t + 1]];
      m.idx.push(base + a, base + b, base + c);
    }
  };
  put(1);
  if (mirror) put(-1);
}

function addGeometry(mat, g, mirror = false) {
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  const verts = [];
  const normals = [];
  for (let i = 0; i < p.count; i++) {
    verts.push([p.getX(i), p.getY(i), p.getZ(i)]);
    normals.push([n.getX(i), n.getY(i), n.getZ(i)]);
  }
  add(mat, verts, normals, g.index ? [...g.index.array] : verts.map((_, i) => i), mirror);
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const lerp = (a, b, t) => a + (b - a) * t;
const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const smooth = (x, a, b) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Catmull-Rom through [t, value] points, clamped at the ends */
function curve(points) {
  return (t) => {
    if (t <= points[0][0]) return points[0][1];
    const n = points.length - 1;
    if (t >= points[n][0]) return points[n][1];
    let i = 0;
    while (t > points[i + 1][0]) i++;
    const [t0, a] = points[i];
    const [t1, b] = points[i + 1];
    const slope = (j) => {
      const p = points[Math.max(0, j - 1)];
      const q = points[Math.min(n, j + 1)];
      return (q[1] - p[1]) / (q[0] - p[0]);
    };
    const h = t1 - t0;
    const u = (t - t0) / h;
    const u2 = u * u;
    const u3 = u2 * u;
    return a * (2 * u3 - 3 * u2 + 1) + slope(i) * h * (u3 - 2 * u2 + u) + b * (3 * u2 - 2 * u3) + slope(i + 1) * h * (u3 - u2);
  };
}

/** Flat 2D polygon with holes, cut into small triangles and mapped through fn(u, v) -> [x, y, z] */
function patch(mat, outline, fn, { holes = [], mirror = true, max = 0.15, flip = false } = {}) {
  const contour = outline.map((p) => new THREE.Vector2(p[0], p[1]));
  const holeV = holes.map((h) => h.map((p) => new THREE.Vector2(p[0], p[1])));
  // triangulateShape wants a counter-clockwise outline and clockwise holes
  if (THREE.ShapeUtils.isClockWise(contour)) contour.reverse();
  for (const h of holeV) if (!THREE.ShapeUtils.isClockWise(h)) h.reverse();
  let tris = THREE.ShapeUtils.triangulateShape(contour, holeV).flat();
  const pts = [...contour, ...holeV.flat()].map((p) => [p.x, p.y]);
  for (let pass = 0; pass < 8; pass++) {
    const mids = new Map();
    // Decided per edge, so neighbours always agree and no cracks appear
    const mid = (a, b) => {
      if (Math.hypot(pts[a][0] - pts[b][0], pts[a][1] - pts[b][1]) <= max) return -1;
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      if (!mids.has(key)) {
        mids.set(key, pts.length);
        pts.push([(pts[a][0] + pts[b][0]) / 2, (pts[a][1] + pts[b][1]) / 2]);
      }
      return mids.get(key);
    };
    const next = [];
    for (let t = 0; t < tris.length; t += 3) {
      let [a, b, c] = [tris[t], tris[t + 1], tris[t + 2]];
      let m = [mid(a, b), mid(b, c), mid(c, a)];
      const count = m.filter((x) => x >= 0).length;
      if (count === 0) next.push(a, b, c);
      else if (count === 3) next.push(a, m[0], m[2], m[0], b, m[1], m[2], m[1], c, m[0], m[1], m[2]);
      else {
        // Rotate so that the first edge is split and (for two) the last one is not
        while (!(m[0] >= 0 && m[2] < 0)) {
          [a, b, c] = [b, c, a];
          m = [m[1], m[2], m[0]];
        }
        if (count === 1) next.push(a, m[0], c, m[0], b, c);
        else next.push(a, m[0], c, m[0], m[1], c, m[0], b, m[1]);
      }
    }
    if (mids.size === 0) break;
    tris = next;
  }
  const verts = pts.map(([u, v]) => fn(u, v));
  const e = 1e-4;
  const sign = flip !== Boolean(fn.inward) ? -1 : 1;
  const normals = pts.map(([u, v]) => {
    const n = unit(cross(sub(fn(u + e, v), fn(u - e, v)), sub(fn(u, v + e), fn(u, v - e))));
    return n.map((k) => k * sign);
  });
  orient(verts, normals, tris);
  add(mat, verts, normals, tris, mirror);
}

/** Make the winding of every triangle agree with its normals */
function orient(verts, normals, tris) {
  for (let t = 0; t < tris.length; t += 3) {
    const [a, b, c] = [tris[t], tris[t + 1], tris[t + 2]];
    const face = cross(sub(verts[b], verts[a]), sub(verts[c], verts[a]));
    const n = [0, 1, 2].map((k) => normals[a][k] + normals[b][k] + normals[c][k]);
    if (dot(face, n) < 0) [tris[t + 1], tris[t + 2]] = [c, b];
  }
}

/** Grid of points (rows x cols) with smooth normals; `out` points roughly away from the surface */
function grid(mat, rows, out, mirror = false) {
  const nr = rows.length;
  const nc = rows[0].length;
  const verts = rows.flat();
  const tris = [];
  for (let r = 0; r < nr - 1; r++) {
    for (let c = 0; c < nc - 1; c++) {
      const a = r * nc + c;
      tris.push(a, a + 1, a + nc, a + 1, a + nc + 1, a + nc);
    }
  }
  const normals = verts.map(() => [0, 0, 0]);
  for (let t = 0; t < tris.length; t += 3) {
    const [a, b, c] = [tris[t], tris[t + 1], tris[t + 2]];
    const n = cross(sub(verts[b], verts[a]), sub(verts[c], verts[a]));
    for (const i of [a, b, c]) for (let k = 0; k < 3; k++) normals[i][k] += n[k];
  }
  let agree = 0;
  verts.forEach((p, i) => (agree += Math.sign(dot(normals[i], out(p)))));
  const s = agree < 0 ? -1 : 1;
  const unitN = normals.map((n) => unit(n.map((k) => k * s)));
  orient(verts, unitN, tris);
  add(mat, verts, unitN, tris, mirror);
}

const at = (g, x, y, z) => g.translate(x, y, z);
/** Box with slightly rounded edges (bevelled extrusion), centred */
function softBox(w, h, d, r = 0.02) {
  const q = Math.min(r, w / 2.2, h / 2.2, d / 2.2);
  const s = new THREE.Shape();
  const x = w / 2 - q;
  const y = h / 2 - q;
  s.moveTo(-x, -y).lineTo(x, -y).lineTo(x, y).lineTo(-x, y).closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * q, bevelEnabled: true, bevelSize: q, bevelThickness: q, bevelSegments: 2 });
  g.translate(0, 0, -(d - 2 * q) / 2);
  return g;
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const tubeX = (r, len, seg = 14) => new THREE.CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2);
const tubeZ = (r, len, seg = 10) => new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2);

/* ------------------------------------------------------------------ body surface */

/** Half width of the painted body, front / rear face, corner radii */
const W = 0.93;
const FRONT = 2.25;
const REAR = -2.25;
const RF = 0.16;
const RR = 0.13;
const AXLE_F = 1.527;
const AXLE_R = AXLE_F - 2.745;
const WHEEL_R = 0.3675; // 235/70 R16
const TIRE_W = 0.235;
const HALF_TRACK = 0.768;
const ARCH_R = 0.45;
const ARCH_Y = 0.4;
const BELT = 1.15;
const GUTTER = 1.71;

const zF = FRONT - RF;
const zR = REAR + RR;
const S_FRONT_FLAT = zF + (RF * Math.PI) / 2;
const S_REAR_FLAT = zR - (RR * Math.PI) / 2;
/** Perimeter coordinate: equals z along the side, goes on around both corners to the centre line */
const sFrontX = (x) => S_FRONT_FLAT + (W - RF - x);
const sRearX = (x) => S_REAR_FLAT - (W - RR - x);

function rim2d(s) {
  if (s > S_FRONT_FLAT) return { x: W - RF - (s - S_FRONT_FLAT), z: FRONT, nx: 0, nz: 1 };
  if (s < S_REAR_FLAT) return { x: W - RR + (s - S_REAR_FLAT), z: REAR, nx: 0, nz: -1 };
  if (s > zF) {
    const a = (s - zF) / RF;
    return { x: W - RF + RF * Math.cos(a), z: zF + RF * Math.sin(a), nx: Math.cos(a), nz: Math.sin(a) };
  }
  if (s < zR) {
    const a = (zR - s) / RR;
    return { x: W - RR + RR * Math.cos(a), z: zR - RR * Math.sin(a), nx: Math.cos(a), nz: -Math.sin(a) };
  }
  return { x: W, z: s, nx: 1, nz: 0 };
}

const sideInset = curve([[0.38, 0.045], [0.55, 0.014], [0.8, 0], [1.0, 0.006], [1.13, 0.024], [1.3, 0.058], [1.5, 0.108], [1.74, 0.172]]);
const rearInset = curve([[0.38, 0.01], [0.7, 0], [1.0, 0.006], [1.13, 0.02], [1.74, 0.02]]);
const frontInset = curve([[0.38, 0], [0.75, 0], [1.0, 0.018], [1.2, 0.03]]);

/** The whole tail above the belt leans forwards; the lean fades out along the side up to the C pillar */
const LEAN = 0.36;
const LEAN_FROM = -0.9;
const lean = (y) => {
  const t = Math.max(0, (y - 1.12) / (GUTTER - 1.12));
  return LEAN * ((t * t) / (t + 0.07)) * 1.07;
};
const leanShare = (s) => Math.max(0, Math.min(1, (LEAN_FROM - s) / (LEAN_FROM - zR)));

function inset(s, y) {
  const p = rim2d(s);
  const side = p.nx * p.nx;
  const front = p.nz > 0;
  const bow = 0.02 * Math.pow(Math.min(Math.abs(s), 2.1) / 2.1, 2);
  const u = Math.max(-1, Math.min(1, p.x / (W - RF)));
  const nose = front ? 0.03 * u * u : 0.014 * Math.pow(Math.max(-1, Math.min(1, p.x / (W - RR))), 2);
  return side * bow + (1 - side) * ((front ? frontInset(y) : rearInset(y)) + nose);
}

/** Outer skin at perimeter position s and height y, moved out by `off` */
const skin = (off = 0) => {
  const fn = (s, y) => {
    const p = rim2d(s);
    const d = off - inset(s, y);
    return [p.x * (1 - sideInset(y) / W) + p.nx * d, y, p.z + p.nz * d + lean(y) * leanShare(s)];
  };
  // s runs forwards and y up, so the cross product of the two points into the car
  fn.inward = true;
  return fn;
};

/** Bonnet, one flat clamshell reaching over both wings */
const deckMid = curve([[0.7, 1.172], [1.0, 1.165], [1.5, 1.142], [1.95, 1.105], [2.25, 1.062]]);
const DECK_ROUND = 0.05;
function deckY(x, z) {
  const ax = Math.abs(x);
  const cx = Math.max(ax - (W - RF), 0);
  const cz = Math.max(z - zF, 0);
  const edge = cx > 0 && cz > 0 ? RF - Math.hypot(cx, cz) : Math.min(W - ax, FRONT - z);
  const e = Math.max(0, Math.min(1, (edge - 0.012) / DECK_ROUND));
  // The famous castellations: raised outer edges, sunken middle
  const ridge = 0.016 * smooth(ax, 0.56, 0.62) * (1 - smooth(z, 2.16, 2.24));
  return deckMid(z) + ridge - DECK_ROUND * (1 - Math.sqrt(1 - (1 - e) * (1 - e)));
}
const deck = (off = 0) => (x, z) => [x, deckY(x, z) + off, z];
/** Height where the outer skin meets the deck */
function topY(s) {
  let y = 1.05;
  for (let i = 0; i < 12; i++) {
    const [x, , z] = skin()(s, y);
    y = deckY(x, z);
  }
  return y;
}
const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => lerp(a, b, i / n));
/** Upper edge of the skin from s0 to s1, a touch higher than the deck so no light gets through the joint */
const topEdge = (s0, s1, n) => range(s0, s1, n).map((s) => [s, topY(s) + 0.004]);
/** Wheel arch as part of an outline, from angle a0 to a1 (deg, 0 = front, 90 = top) */
const arch = (z, a0, a1, r = ARCH_R, n = 16) =>
  range(a0, a1, n).map((d) => {
    const a = (d * Math.PI) / 180;
    return [z + r * Math.cos(a), ARCH_Y + r * Math.sin(a)];
  });
const degAtY = (y, r = ARCH_R) => (Math.asin((y - ARCH_Y) / r) * 180) / Math.PI;
const degAtZ = (dz, r = ARCH_R) => (Math.acos(dz / r) * 180) / Math.PI;

const strip = (z0, z1, y0, y1) => [[z0, y0], [z1, y0], [z1, y1], [z0, y1]];
const SILL = 0.47;
const GAP = 0.004;
const DOOR_F = 0.87;
const DOOR_M = -0.13;
const DOOR_R = -1.03;
const TAIL_X = 0.745;
/** Windscreen side edge: from the wing top to the gutter */
const PILLAR_B = [0.9, topY(0.9)];
const PILLAR_T = [0.3, GUTTER];
const pillarAt = (y) => lerp(PILLAR_B[0], PILLAR_T[0], (y - PILLAR_B[1]) / (PILLAR_T[1] - PILLAR_B[1]));

/* ---- lower panels ---- */
const paint = skin();
const wingFrontS = zF + 0.1;
const LAMP_SIDE = zF - 0.05;
const NOSE = { y0: 0.79, y1: 0.985 };
// Front wing with the arch
patch('carpaint', [
  [DOOR_F + GAP, SILL], ...arch(AXLE_F, 180 - degAtY(SILL), degAtY(0.62)), [wingFrontS, 0.62],
  ...topEdge(wingFrontS, DOOR_F + GAP, 14),
], paint, { max: 0.14 });
// Doors
patch('carpaint', [[DOOR_M + GAP, SILL], [DOOR_F - GAP, SILL], [DOOR_F - GAP, 1.06], [pillarAt(BELT) - 0.012, BELT - GAP], [DOOR_M + GAP, BELT - GAP]], paint);
const rearCut = degAtZ(DOOR_R + GAP - AXLE_R);
patch('carpaint', [
  [DOOR_M - GAP, SILL], ...arch(AXLE_R, degAtY(SILL), rearCut), [DOOR_R + GAP, BELT - GAP], [DOOR_M - GAP, BELT - GAP],
], paint);
// Rear quarter, running around the corner to the tailgate
const S_TAIL = sRearX(TAIL_X);
patch('carpaint', [
  ...arch(AXLE_R, degAtZ(DOOR_R - GAP - AXLE_R), 180 - degAtY(0.58)), [S_TAIL + GAP, 0.58], [S_TAIL + GAP, BELT - GAP], [DOOR_R - GAP, BELT - GAP],
], paint, { max: 0.08 });

// Dark ground behind the shut lines, wide enough for a slanting look into the gap
const seam = (s0, s1, y0, y1) => patch('underbody', strip(s0, s1, y0, y1), skin(-0.01), { max: 0.1 });
for (const [s, y0] of [[DOOR_F, SILL], [DOOR_M, SILL], [DOOR_R, ARCH_Y + Math.sqrt(ARCH_R ** 2 - (DOOR_R - AXLE_R) ** 2)], [S_TAIL, 0.58]]) seam(s - 0.04, s + 0.04, y0, BELT + 0.01);
seam(S_TAIL, pillarAt(BELT) - 0.012, BELT - 0.015, BELT + 0.015);
seam(S_TAIL - 0.035, S_TAIL + 0.035, BELT, GUTTER);
// Edge of the clamshell bonnet along the wing
patch('grille_black', strip(DOOR_F + GAP, LAMP_SIDE, 0.989, 0.995), skin(0.0025), { max: 0.3 });

/* ---- upper side: all pillars black, the glass looks like one band ---- */
const WIN_B = 1.185;
const WIN_T = 1.665;
const windowF = [[DOOR_M + 0.05, WIN_B], [pillarAt(WIN_B) - 0.07, WIN_B], [pillarAt(WIN_T) - 0.065, WIN_T], [DOOR_M + 0.05, WIN_T]];
const windowR = [[DOOR_R + 0.06, WIN_B], [DOOR_M - 0.05, WIN_B], [DOOR_M - 0.05, WIN_T], [DOOR_R + 0.06, WIN_T]];
const windowQ = [[-1.87, WIN_B], [DOOR_R - 0.055, WIN_B], [DOOR_R - 0.055, WIN_T], [-1.87, WIN_T]];
patch('pillar_black', [
  [zR, BELT + GAP], [pillarAt(BELT) - 0.012, BELT + GAP], [PILLAR_T[0] - 0.006, GUTTER], [zR, GUTTER],
], paint, { holes: [windowF, windowR, windowQ], max: 0.18 });
const grow = (poly, d) => {
  const cx = poly.reduce((a, p) => a + p[0], 0) / poly.length;
  const cy = poly.reduce((a, p) => a + p[1], 0) / poly.length;
  return poly.map(([x, y]) => [x + Math.sign(x - cx) * d, y + Math.sign(y - cy) * d]);
};
for (const w of [windowF, windowR, windowQ]) patch('window_glass', grow(w, 0.004), skin(-0.008), { max: 0.14 });
// Fixed quarter light in the rear door
patch('pillar_black', strip(DOOR_R + 0.235, DOOR_R + 0.262, WIN_B - 0.004, WIN_T + 0.004), skin(-0.002), { max: 0.1 });
// Upper door shut lines
for (const z of [DOOR_M, DOOR_R]) patch('grille_black', strip(z - 0.003, z + 0.003, BELT, GUTTER - 0.012), skin(0.003), { max: 0.08 });
// Weather strip along the belt
patch('grille_black', strip(-1.9, pillarAt(1.18) - 0.03, 1.156, 1.176), skin(0.006), { max: 0.3 });

/* ---- tail: black upper corners, wrap-around lamps, split tailgate ---- */
patch('pillar_black', [[S_TAIL + GAP, BELT + GAP], [zR, BELT + GAP], [zR, GUTTER], [S_TAIL + GAP, GUTTER]], paint, { max: 0.045 });
const S_MID_R = sRearX(0);
const LAMP = { y0: 0.79, y1: 1.005, in: 0.49, side: zR + 0.075 };
const lampPart = (mat, s0, s1, y0, y1, off) => patch(mat, strip(s0, s1, y0, y1), skin(off), { max: 0.045 });
for (const [s0, s1] of [[sRearX(LAMP.in), S_TAIL - 0.006], [S_TAIL + 0.006, LAMP.side]]) {
  lampPart('grille_black', s0, s1, LAMP.y0, LAMP.y1, 0.006);
  lampPart('lamp_red', s0 + 0.007, s1 - 0.007, LAMP.y0 + 0.007, 0.936, 0.017);
  lampPart('lamp_smoke', s0 + 0.007, s1 - 0.007, 0.943, LAMP.y1 - 0.007, 0.017);
}
const tailWin = [[S_MID_R, 1.215], [sRearX(0.7), 1.215], [sRearX(0.7), 1.655], [S_MID_R, 1.655]];
// Left and right halves share the centre line
patch('carpaint', [[S_MID_R, 0.66], [S_TAIL - GAP, 0.66], [S_TAIL - GAP, BELT + 0.012], [S_MID_R, BELT + 0.012]], paint, { max: 0.1 });
patch('pillar_black', [
  [S_MID_R, BELT + 0.012], [S_TAIL - GAP, BELT + 0.012], [S_TAIL - GAP, GUTTER], [S_MID_R, GUTTER], tailWin[3], tailWin[2], tailWin[1], tailWin[0],
], paint, { max: 0.1 });
patch('window_glass', [[S_MID_R, 1.211], [sRearX(0.704), 1.211], [sRearX(0.704), 1.659], [S_MID_R, 1.659]], skin(-0.008), { max: 0.1 });
// Where the tailgate splits into the glass half and the drop-down half
patch('grille_black', strip(S_TAIL - GAP, S_MID_R, 1.062, 1.07), skin(0.0025), { max: 0.1 });
patch('plastic_black', strip(S_TAIL - GAP, S_MID_R, 0.665, 0.7), skin(0.004), { max: 0.1 });
// Wiper and the round release button
addGeometry('plastic_black', at(box(0.012, 0.4, 0.012).rotateZ(1.25).rotateX(0.55), -0.16, 1.27, REAR + 0.045));
addGeometry('plastic_black', at(tubeZ(0.018, 0.012, 14), -0.4, 1.035, REAR + 0.003));

/* ---- lettering, stroke by stroke ---- */
const STROKES = {
  R: [[0, 0, 0, 1], [0, 1, 1, 1], [1, 1, 1, 0.45], [1, 0.45, 0, 0.45], [0.45, 0.45, 1, 0]],
  A: [[0, 0, 0.5, 1], [0.5, 1, 1, 0], [0.22, 0.35, 0.78, 0.35]],
  N: [[0, 0, 0, 1], [0, 1, 1, 0], [1, 0, 1, 1]],
  G: [[1, 1, 0, 1], [0, 1, 0, 0], [0, 0, 1, 0], [1, 0, 1, 0.5], [1, 0.5, 0.55, 0.5]],
  E: [[1, 1, 0, 1], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0.5, 0.85, 0.5]],
  O: [[0, 0, 0, 1], [0, 1, 1, 1], [1, 1, 1, 0], [1, 0, 0, 0]],
  V: [[0, 1, 0.5, 0], [0.5, 0, 1, 1]],
};
function lettering(text, width, h, fn) {
  const pitch = width / text.length;
  const lw = pitch * 0.62;
  const t = 0.0042;
  [...text].forEach((ch, i) => {
    const x0 = -width / 2 + i * pitch + (pitch - lw) / 2;
    for (const [a, b, c, d] of STROKES[ch] ?? []) {
      const p = [x0 + a * lw, b * h];
      const q = [x0 + c * lw, d * h];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const n = [(-(q[1] - p[1]) / l) * t, ((q[0] - p[0]) / l) * t];
      const e = [((q[0] - p[0]) / l) * t, ((q[1] - p[1]) / l) * t];
      patch('badge_silver', [
        [p[0] + n[0] - e[0], p[1] + n[1] - e[1]], [q[0] + n[0] + e[0], q[1] + n[1] + e[1]],
        [q[0] - n[0] + e[0], q[1] - n[1] + e[1]], [p[0] - n[0] - e[0], p[1] - n[1] - e[1]],
      ], fn, { mirror: false });
    }
  });
}
lettering('RANGE ROVER', 0.84, 0.034, (u, v) => deck(0.003)(u, 2.2 - v));
lettering('RANGE ROVER', 0.8, 0.034, (u, v) => skin(0.004)(sRearX(-u), 1.09 + v));

/* ---- nose ---- */
const S_MID_F = sFrontX(0);
const GR_X = 0.425;
const LAMP_X0 = 0.44;
const LAMP_X1 = 0.735;
const FACE_B = 0.79;
const lampHole = [[sFrontX(LAMP_X0), NOSE.y0], [sFrontX(LAMP_X1), NOSE.y0], [sFrontX(LAMP_X1), NOSE.y1], [sFrontX(LAMP_X0), NOSE.y1]];
patch('carpaint', [
  [wingFrontS + GAP, 0.62], [S_MID_F, 0.62], [S_MID_F, FACE_B], [sFrontX(GR_X), FACE_B], [sFrontX(GR_X), NOSE.y1 + 0.003], [S_MID_F, NOSE.y1 + 0.003],
  ...topEdge(S_MID_F, wingFrontS + GAP, 14),
], paint, { holes: [lampHole], max: 0.08 });
// Rectangular headlamp: two square reflectors behind one lens; indicator wrapped around the corner
patch('lamp_reflector', lampHole, skin(-0.05), { max: 0.1 });
for (const x of [0.518, 0.66]) {
  addGeometry('lamp_reflector', at(softBox(0.13, 0.16, 0.02, 0.02), x, 0.888, FRONT - 0.07), true);
  addGeometry('lamp_white', at(new THREE.SphereGeometry(0.036, 12, 8).scale(1, 1, 0.5), x, 0.888, FRONT - 0.062), true);
}
for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0]]) {
  const p = lampHole;
  grid('grille_black', [[skin(0)(...p[a]), skin(0)(...p[b])], [skin(-0.05)(...p[a]), skin(-0.05)(...p[b])]], () => [0, 0, 1], true);
}
patch('glass_headlight', grow(lampHole, 0.004), skin(0.006), { max: 0.08 });
patch('grille_black', strip(LAMP_SIDE - 0.006, sFrontX(LAMP_X1 + 0.004), NOSE.y0 - 0.004, NOSE.y1 + 0.003), skin(0.003), { max: 0.035 });
patch('lamp_orange', strip(LAMP_SIDE, sFrontX(LAMP_X1 + 0.01), NOSE.y0, NOSE.y1 - 0.002), skin(0.008), { max: 0.035 });
// Grille: recess, six slim bars, green oval
patch('grille_black', [[sFrontX(GR_X), FACE_B], [S_MID_F, FACE_B], [S_MID_F, NOSE.y1 + 0.003], [sFrontX(GR_X), NOSE.y1 + 0.003]], skin(-0.03));
const bar = (y, h, depth) => {
  const rows = [[-0.028, -h], [depth - 0.006, -h], [depth, 0], [depth - 0.002, h], [-0.028, h]].map(([o, dy]) =>
    range(GR_X, 0, 8).map((x) => skin(o)(sFrontX(x), y + dy))
  );
  grid('grille_grey', rows, (p) => [0, p[1] - y, 0.02], true);
};
for (const y of range(0.806, 0.972, 5)) bar(y, 0.0095, 0.006);
addGeometry('badge_green', at(new THREE.CylinderGeometry(0.046, 0.046, 0.012, 20).rotateX(Math.PI / 2).scale(1, 0.52, 1), 0.2, 0.84, FRONT - 0.003));

/* ---- bonnet, scuttle ---- */
const deckOutline = (d, z0, n = 10) => {
  // From the centre of the nose around the corner and back along the side; d = distance from the edge
  const pts = [];
  for (const s of [...range(S_MID_F, S_FRONT_FLAT, 8), ...range(S_FRONT_FLAT, zF, n).slice(1), ...range(zF, z0, 10).slice(1)]) {
    const [x, , z] = skin(-d)(s, topY(s));
    pts.push([Math.max(0, x), z]);
  }
  return pts;
};
const HOOD_BACK = 1.03;
// Cut along the castellations, so that the step stays a straight line
const noseAt = (xs) => xs.map((x) => { const p = skin()(sFrontX(x), topY(sFrontX(x))); return [x, p[2]]; });
const RIDGE = [0.56, 0.62];
patch('carpaint', [...noseAt(range(0, RIDGE[0], 6)), [RIDGE[0], HOOD_BACK], [0, HOOD_BACK]], deck(), { max: 0.09, flip: true });
patch('carpaint', [...noseAt(RIDGE), [RIDGE[1], HOOD_BACK], [RIDGE[0], HOOD_BACK]], deck(), { max: 0.09, flip: true });
patch('carpaint', [...noseAt([RIDGE[1]]), ...deckOutline(0, 0.9).filter(([x, z]) => x > RIDGE[1] + 0.01 || z < 2), [0.8, 0.9], [0.8, HOOD_BACK], [RIDGE[1], HOOD_BACK]], deck(), { max: 0.06, flip: true });
patch('grille_black', [[0, 0.98], ...deckOutline(0.05, 0.98)], deck(-0.014), { max: 0.25, flip: true });
patch('plastic_black', [[0, 0.88], [0.82, 0.84], [0.845, 0.9], [0.8, HOOD_BACK + 0.01], [0, HOOD_BACK + 0.01]], deck(-0.006), { max: 0.12, flip: true });

// Bulkhead below the scuttle's inner edge, or the driver looks through between dash and windscreen
{
  const xs = range(-0.86, 0.86, 12);
  const z = (x) => lerp(0.882, 0.842, Math.abs(x) / 0.82);
  grid('underbody', [xs.map((x) => [x, deckY(x, z(x)) - 0.004, z(x)]), xs.map((x) => [x, 0.95, z(x)])], () => [0, 0, -1]);
}

/* ---- roof: long and flat ---- */
const REAR_EDGE = skin()(S_REAR_FLAT, GUTTER)[2];
const roofH = (z) => lerp(0.107, 0.072, smooth(-z, 0, 1.75));
const roofN = () => 3.1;
/** Half width at gutter height, rounded at the rear corners */
const leanK = LEAN / (LEAN_FROM - zR);
const roofX = (z) => {
  const back = zR + lean(GUTTER);
  const s = z > LEAN_FROM ? z : (Math.max(z, back) - leanK * LEAN_FROM) / (1 - leanK);
  const x0 = skin()(Math.max(s, zR), GUTTER)[0];
  if (z >= back) return x0;
  const k = Math.min(1, (back - z) / RR);
  return x0 - RR * (1 - Math.sqrt(Math.max(0, 1 - k * k * 0.98)));
};
const ROOF_END = REAR_EDGE;
/** u = -1..1 across the car */
const roofAt = (z, u, off = 0) => {
  const n = roofN(z);
  const x = roofX(z) - off;
  const lip = 1 - 0.55 * Math.pow(Math.max(0, (ROOF_END + 0.12 - z) / 0.12), 2);
  const y = GUTTER + (roofH(z) * lip - off) * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), n)), 1 / n);
  return [x * u, y, z];
};
const us = [];
for (const p of range(-1, 1, 24)) us.push(Math.sign(p) * Math.pow(Math.sin((Math.abs(p) * Math.PI) / 2), 0.62));
const headZ = (u) => PILLAR_T[0] + 0.05 * (1 - u * u);
const roofZs = [
  ...range(0, 1, 5).map((t) => ({ t, z: -0.1 })), ...range(-0.1, ROOF_END + 0.14, 12).slice(1).map((z) => ({ t: 1, z })),
  ...range(ROOF_END + 0.14, ROOF_END, 7).slice(1).map((z) => ({ t: 1, z })),
];
const roofRows = (off) => roofZs.map(({ t, z }) => us.map((u) => roofAt(t < 1 ? lerp(headZ(u), z, t) : z, u, off)));
grid('carpaint', roofRows(0), () => [0, 1, 0]);
grid('interior_shell', roofRows(0.03), () => [0, -1, 0]);
// Rear edge of the roof down to the tailgate glass
grid('carpaint', [0, 0.5, 1].map((k) => us.map((u) => {
  const p = roofAt(ROOF_END, u);
  return [p[0], lerp(p[1], GUTTER - 0.004, k), p[2] - 0.012 * k];
})), () => [0, 0, -1]);
// Drip rail and the two long seams in the roof
patch('grille_black', strip(S_REAR_FLAT + 0.02, PILLAR_T[0], GUTTER - 0.012, GUTTER + 0.006), skin(0.006), { max: 0.2 });
for (const u of [0.87]) grid('grille_black', [u - 0.006, u + 0.006].map((k) => range(ROOF_END + 0.1, PILLAR_T[0] - 0.02, 16).map((z) => { const p = roofAt(z, k); return [p[0], p[1] + 0.002, z]; })), () => [0, 1, 0], true);

/* ---- windscreen and A pillars ---- */
const screenLow = (u) => {
  const e = skin()(PILLAR_B[0], PILLAR_B[1]);
  return [e[0] * u, PILLAR_B[1] + 0.045 * (1 - u * u), PILLAR_B[0] + 0.08 * (1 - u * u)];
};
const screen = (off = 0) => (u, v) => {
  const top = roofAt(headZ(u), u);
  const p = lerp3(screenLow(u), top, v);
  const bulge = 0.012 * Math.sin(Math.PI * v);
  return [p[0], p[1] + (bulge + off) * 0.7, p[2] + (bulge + off) * 0.71];
};
const rect = (u0, u1, v0, v1) => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
patch('pillar_black', rect(0.9, 1, 0, 1), screen(), { max: 0.08 });
patch('carpaint', rect(-0.0, 0.905, 0.95, 1), screen());
patch('window_glass', rect(-0.905, 0.905, 0.0, 0.95), screen(-0.002), { mirror: false, max: 0.16 });
patch('pillar_black', [...rect(-0.905, 0.905, 0, 0.955)], screen(0.005), { mirror: false, max: 0.08, holes: [rect(-0.885, 0.885, 0.055, 0.925)] });
for (const x of [0.36, -0.3]) addGeometry('plastic_black', at(box(0.52, 0.012, 0.012).rotateZ(0.05), x, 1.19, 0.965));

/* ---- cabin lining ---- */
const lining = skin(-0.034);
patch('interior_shell', [
  [S_REAR_FLAT, 0.56], ...arch(AXLE_R, 180 - degAtY(0.56, ARCH_R + 0.02), degAtY(0.56, ARCH_R + 0.02), ARCH_R + 0.02), [0.99, 0.56], [0.99, 1.06], [PILLAR_B[0] - 0.014, PILLAR_B[1] - 0.02], [PILLAR_T[0] - 0.014, GUTTER + 0.004], [S_REAR_FLAT, GUTTER + 0.004],
], lining, { holes: [grow(windowF, 0.012), grow(windowR, 0.012), grow(windowQ, 0.012)], flip: true, max: 0.24 });
patch('interior_shell', [
  [S_MID_R, 0.7], [S_REAR_FLAT, 0.7], [S_REAR_FLAT, GUTTER], [S_MID_R, GUTTER], ...[...tailWin].reverse(),
], lining, { flip: true, max: 0.2 });
patch('interior_shell', rect(0.89, 0.985, 0, 1), screen(-0.036), { flip: true, max: 0.1 });
patch('interior_shell', rect(0, 0.89, 0.935, 1), screen(-0.026), { flip: true });

// Inner skin of the front door, a separate piece: it swings and falls off together with the painted outside
patch('underbody', strip(-0.5, 0.69, 0.47, BELT - 0.01), skin(-0.03), { flip: true, max: 0.3 });
// Window reveals: close the edge between the lining and the frame, or its back side opens a gap from inside
const reveal = (poly, fn, open = false, mirror = true) => {
  const pts = [];
  const n = open ? poly.length - 1 : poly.length;
  for (let i = 0; i < n; i++) for (const t of range(0, 1, 6)) pts.push([lerp(poly[i][0], poly[(i + 1) % poly.length][0], t), lerp(poly[i][1], poly[(i + 1) % poly.length][1], t)]);
  grid('grille_black', [pts.map((p) => fn(-0.001)(...p)), pts.map((p) => fn(-0.038)(...p))], () => [0, 1, 0], mirror);
};
for (const w of [windowF, windowR, windowQ]) reveal(grow(w, 0.012), skin);
reveal(tailWin, skin, true);
reveal(rect(-0.89, 0.89, 0, 0.945), screen, false, false);

/* ---- bumpers, sills, rubbing strips, arch lips ---- */
function sweep(mat, ss, profile, base = 0) {
  // profile(s) -> [offset, y][]
  grid(mat, ss.map((s) => profile(s).map(([o, y]) => skin(o + base)(s, Math.min(1.1, y)))), (p) => {
    const l = Math.hypot(p[0], p[2]);
    return [p[0] / l, 0, p[2] / l];
  }, true);
}
// Deep one-piece bumper with a step for the lower spoiler
const bumperF = (s) => {
  const o = lerp(0.024, 0.1, smooth(s, zF - 0.1, zF + 0.17));
  return [[-0.02, 0.745], [o - 0.022, 0.745], [o - 0.004, 0.732], [o, 0.71], [o, 0.6], [o - 0.012, 0.585], [o - 0.016, 0.5], [o - 0.022, 0.42], [o - 0.05, 0.375], [-0.02, 0.37]];
};
const archEndF = AXLE_F + Math.sqrt(ARCH_R ** 2 - 0.2 ** 2) + 0.03;
sweep('plastic_black', [...range(archEndF, zF, 3), ...range(zF, S_FRONT_FLAT, 9).slice(1), ...range(S_FRONT_FLAT, S_MID_F, 8).slice(1)], bumperF);
const bumperR = (s) => {
  const o = lerp(0.024, 0.1065, 1 - smooth(s, zR - 0.17, zR + 0.06));
  return [[-0.02, 0.675], [o - 0.02, 0.675], [o - 0.004, 0.663], [o, 0.64], [o, 0.52], [o - 0.02, 0.45], [-0.02, 0.43]];
};
const archEndR = AXLE_R - Math.sqrt(ARCH_R ** 2 - 0.2 ** 2) - 0.03;
sweep('plastic_black', [...range(archEndR, zR, 6), ...range(zR, S_REAR_FLAT, 7).slice(1), ...range(S_REAR_FLAT, S_MID_R, 8).slice(1)], bumperR);
// Air intake and fog lamps in the front bumper
const inBumper = (mat, x0, x1, y0, y1, off) => patch(mat, strip(sFrontX(x0), sFrontX(x1), y0, y1), skin(off), { max: 0.08 });
inBumper('grille_black', 0.42, 0, 0.475, 0.555, 0.09);
inBumper('grille_black', 0.7, 0.5, 0.475, 0.555, 0.09);
inBumper('lamp_white', 0.675, 0.545, 0.487, 0.543, 0.0935);
// Number plates
const plate = (z, y, dir) => {
  addGeometry('plate_white', at(box(0.52, 0.114, 0.008), 0, y, z));
  addGeometry('plate_blue', at(box(0.042, 0.112, 0.009), dir * -0.238, y, z + dir * 0.0005));
};
plate(2.3515, 0.655, 1);
plate(REAR - 0.003, 0.93, -1);
addGeometry('badge_green', at(new THREE.CylinderGeometry(0.036, 0.036, 0.01, 20).rotateX(Math.PI / 2).scale(1, 0.55, 1), 0.36, 0.9, REAR + 0.004));
// Sills and the wide black rubbing strip
const sill = [[0, 0.545], [0.012, 0.535], [0.014, 0.44], [-0.02, 0.41], [-0.1, 0.41]];
sweep('plastic_black', range(AXLE_R + 0.45, AXLE_F - 0.45, 12), () => sill);
const rub = [[0, 0.79], [0.009, 0.783], [0.011, 0.755], [0.009, 0.727], [0, 0.72]];
const archZ = Math.sqrt((ARCH_R + 0.05) ** 2 - (0.755 - ARCH_Y) ** 2) + 0.01;
sweep('plastic_black', range(DOOR_M + 0.008, DOOR_F - 0.008, 8), () => rub);
sweep('plastic_black', range(DOOR_F + 0.008, AXLE_F - archZ, 3), () => rub);
// Split where the damage code saws the front door off, or the whole strip hangs from it
sweep('plastic_black', range(AXLE_R + archZ, -0.517, 4), () => rub);
sweep('plastic_black', range(-0.517, DOOR_M - 0.008, 3), () => rub);
sweep('plastic_black', [...range(AXLE_R - archZ, zR, 4), ...range(zR, S_TAIL + 0.01, 6).slice(1)], () => rub.map(([o, y]) => [o, y - 0.035]));
// Arch lips: painted flare with a black edge
for (const z of [AXLE_F, AXLE_R]) {
  const a0 = degAtY(z === AXLE_F ? 0.62 : 0.5);
  const a1 = 180 - degAtY(z === AXLE_F ? 0.5 : 0.62);
  const ring = (r, o) => arch(z, a0, a1, r, 24).map(([s, y]) => skin(o)(s, y));
  grid('carpaint', [ring(ARCH_R + 0.05, 0.001), ring(ARCH_R + 0.03, 0.011), ring(ARCH_R + 0.004, 0.0135)], () => [1, 0, 0], true);
  grid('plastic_black', [ring(ARCH_R + 0.004, 0.0135), ring(ARCH_R - 0.01, 0.012), ring(ARCH_R - 0.012, -0.04)], () => [1, 0, 0], true);
  // Liner
  const line = (x) => arch(z, -8, 188, ARCH_R + 0.01, 18).map(([s, y]) => [Math.min(x, skin(-0.02)(s, Math.max(0.42, y))[0]), y, s]);
  grid('underbody', [line(1), line(0.56)], (p) => [0, 0.4 - p[1], z - p[2]], true);
  const back = arch(z, -8, 188, ARCH_R + 0.01, 18).map(([s, y]) => [0.56, y, s]);
  grid('underbody', [back, back.map(([x, , s]) => [x, 0.33, s])], () => [1, 0, 0], true);
}

/* ---- underneath: floor, ladder frame, axles, exhaust ---- */
const pan = (z0, z1, x) => addGeometry('underbody', at(box(x * 2, 0.03, z1 - z0), 0, 0.46, (z0 + z1) / 2));
pan(-2.2, 2.15, 0.56);
pan(AXLE_R + 0.47, AXLE_F - 0.47, 0.87);
pan(-2.2, AXLE_R - 0.47, 0.8);
addGeometry('chassis_steel', at(box(0.08, 0.12, 4.2), 0.42, 0.4, 0), true);
for (const z of [-2.0, -0.4, 0.7, 2.05]) addGeometry('chassis_steel', at(box(0.8, 0.08, 0.1), 0, 0.4, z));
for (const [z, dx] of [[AXLE_F, 0.16], [AXLE_R, -0.12]]) {
  addGeometry('chassis_steel', at(tubeX(0.045, 1.2), 0, WHEEL_R, z));
  addGeometry('chassis_steel', at(new THREE.SphereGeometry(0.13, 12, 9), dx, WHEEL_R, z));
}
addGeometry('chassis_steel', at(tubeZ(0.03, 3.1), -0.28, 0.36, -0.55));
addGeometry('chassis_steel', at(tubeZ(0.09, 0.5, 12).scale(1.3, 0.8, 1), -0.28, 0.36, -0.2));
addGeometry('chassis_steel', at(tubeZ(0.026, 0.2), -0.55, 0.39, -2.24));

/* ---- mirrors, handles, tow ball ---- */
addGeometry('plastic_black', at(softBox(0.2, 0.155, 0.11, 0.035), 1.01, 1.235, 0.66), true);
addGeometry('plastic_black', at(softBox(0.1, 0.06, 0.08, 0.015), 0.9, 1.185, 0.665), true);
addGeometry('mirror_face', at(box(0.165, 0.12, 0.006), 1.01, 1.235, 0.602), true);
for (const z of [DOOR_M + 0.13, DOOR_R + 0.13]) {
  const [x] = paint(z, 1.045);
  addGeometry('plastic_black', at(softBox(0.022, 0.035, 0.16, 0.009), x + 0.003, 1.045, z), true);
}
addGeometry('chassis_steel', at(box(0.06, 0.04, 0.16), 0, 0.375, -2.25));
addGeometry('chassis_steel', at(new THREE.SphereGeometry(0.026, 10, 8), 0, 0.415, -2.328));

/* ---- wheels ---- */
function wheelParts() {
  const w = TIRE_W / 2;
  const r = WHEEL_R;
  const ri = 0.205;
  const v = (pairs) => pairs.map(([rad, x]) => new THREE.Vector2(rad, x));
  // Lathe axis Y -> X
  const lathe = (pairs, seg) => new THREE.LatheGeometry(v(pairs), seg).rotateZ(-Math.PI / 2);
  const tire = lathe([[ri, -w * 0.82], [ri + 0.05, -w * 0.98], [r - 0.055, -w], [r - 0.018, -w * 0.9], [r - 0.002, -w * 0.72], [r, -w * 0.3], [r, w * 0.3], [r - 0.002, w * 0.72], [r - 0.018, w * 0.9], [r - 0.055, w], [ri + 0.05, w * 0.98], [ri, w * 0.82]], 36);
  const barrel = lathe([[ri - 0.01, -w * 0.8], [ri - 0.03, -w * 0.5], [ri - 0.03, w * 0.5], [ri - 0.012, w * 0.72], [ri + 0.004, w * 0.84], [ri + 0.004, w * 0.78]], 30);
  // Five fat spokes: a disc with five windows
  const face = new THREE.Shape().absarc(0, 0, ri - 0.012, 0, Math.PI * 2, false);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const hole = new THREE.Path();
    const pt = (rad, da) => [Math.cos(a + da) * rad, Math.sin(a + da) * rad];
    const pts = [pt(0.082, -0.16), pt(0.12, -0.33), pt(0.168, -0.37), pt(0.175, -0.2), pt(0.177, 0), pt(0.175, 0.2), pt(0.168, 0.37), pt(0.12, 0.33), pt(0.082, 0.16)];
    pts.reverse().forEach(([x, y], k) => (k ? hole.lineTo(x, y) : hole.moveTo(x, y)));
    face.holes.push(hole);
  }
  const spokes = new THREE.ExtrudeGeometry(face, { depth: 0.022, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.006, bevelSegments: 1, curveSegments: 20 })
    .rotateY(Math.PI / 2).translate(w * 0.5, 0, 0);
  const cap = lathe([[0.001, w * 0.5 + 0.045], [0.03, w * 0.5 + 0.043], [0.04, w * 0.5 + 0.03], [0.045, w * 0.5]], 16);
  const disc = tubeX(0.15, 0.024, 24).translate(-0.005, 0, 0);
  return { tire, rim: [barrel, spokes, cap], disc };
}
for (const z of [AXLE_F, AXLE_R]) {
  const { tire, rim, disc } = wheelParts();
  addGeometry('tire_rubber', at(tire, HALF_TRACK, WHEEL_R, z), true);
  for (const g of rim) addGeometry('rim_alloy', at(g, HALF_TRACK, WHEEL_R, z), true);
  addGeometry('brake_disk', at(disc, HALF_TRACK, WHEEL_R, z), true);
}

/* ---- cabin ---- */
addGeometry('interior_floor', at(box(1.72, 0.02, 1.55), 0, 0.6, 0.12));
addGeometry('interior_floor', at(box(1.1, 0.02, 1.4), 0, 0.72, -1.38));
addGeometry('interior_floor', at(box(1.1, 0.13, 0.02), 0, 0.66, -0.67));
for (const [x, w] of [[0.4, 0.52], [-0.4, 0.52]]) {
  addGeometry('interior_seat', at(softBox(w, 0.16, 0.52, 0.06), x, 0.87, 0.02));
  addGeometry('interior_seat', at(softBox(w, 0.66, 0.14, 0.06).rotateX(-0.2), x, 1.2, -0.29));
  addGeometry('interior_seat', at(softBox(0.27, 0.17, 0.09, 0.04).rotateX(-0.15), x, 1.585, -0.385));
  addGeometry('interior_seat', at(box(0.4, 0.2, 0.4), x, 0.7, 0.02));
}
addGeometry('interior_seat', at(softBox(1.34, 0.17, 0.48, 0.06), 0, 0.93, -0.88));
addGeometry('interior_seat', at(softBox(1.34, 0.62, 0.13, 0.05).rotateX(-0.22), 0, 1.25, -1.16));
for (const x of [0.42, -0.42]) addGeometry('interior_seat', at(softBox(0.26, 0.15, 0.08, 0.035).rotateX(-0.2), x, 1.58, -1.24));
// Simple dash and steering wheel, seen from outside only (the cockpit view brings its own)
{
  const ys = [[0.93, 1.09], [0.78, 1.13], [0.62, 1.13], [0.56, 1.08], [0.58, 0.86], [0.7, 0.72]];
  grid('interior_dash', ys.map(([z, y]) => range(-0.84, 0.84, 6).map((x) => [x, y, z - 0.06 * (x / 0.84) ** 2])), () => [0, 1, -0.5]);
  addGeometry('interior_dash', at(box(0.24, 0.24, 1.0), 0, 0.73, 0.25));
  addGeometry('interior_dash', at(new THREE.TorusGeometry(0.185, 0.015, 8, 28).rotateX(0.38), 0.39, 1.17, 0.4));
  addGeometry('interior_dash', at(softBox(0.16, 0.12, 0.05, 0.02).rotateX(0.38), 0.39, 1.17, 0.41));
  addGeometry('interior_dash', at(tubeZ(0.03, 0.2).rotateX(0.38), 0.39, 1.13, 0.5));
}

/* ------------------------------------------------------------------ GLB */

const chunks = [];
let offset = 0;
const views = [];
const accessors = [];
const meshes = [];
const nodes = [];
const materials = [];
function pushView(typed, target) {
  const buf = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
  const pad = (4 - (buf.length % 4)) % 4;
  views.push({ buffer: 0, byteOffset: offset, byteLength: buf.length, target });
  chunks.push(buf, Buffer.alloc(pad));
  offset += buf.length + pad;
  return views.length - 1;
}
/** Join vertices with the same position and normal (three's extrusions repeat every corner) */
function weld({ pos, nrm, idx }) {
  const seen = new Map();
  const out = { pos: [], nrm: [], idx: [] };
  const remap = [];
  for (let i = 0; i < pos.length; i += 3) {
    const key = [0, 1, 2].map((k) => `${Math.round(pos[i + k] * 1e4)},${Math.round(nrm[i + k] * 50)}`).join();
    if (!seen.has(key)) {
      seen.set(key, out.pos.length / 3);
      out.pos.push(pos[i], pos[i + 1], pos[i + 2]);
      out.nrm.push(nrm[i], nrm[i + 1], nrm[i + 2]);
    }
    remap.push(seen.get(key));
  }
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [remap[idx[t]], remap[idx[t + 1]], remap[idx[t + 2]]];
    if (a !== b && b !== c && c !== a) out.idx.push(a, b, c);
  }
  return out;
}
const box3 = new THREE.Box3();
let triangles = 0;
for (const [name, def] of Object.entries(MATERIALS)) {
  const { pos, nrm, idx } = weld(store[name]);
  if (!idx.length) continue;
  if (pos.some((v) => !Number.isFinite(v)) || nrm.some((v) => !Number.isFinite(v))) throw new Error(`NaN in ${name}`);
  const c = new THREE.Color(def.color);
  const alpha = def.alpha ?? 1;
  materials.push({
    name,
    pbrMetallicRoughness: { baseColorFactor: [c.r, c.g, c.b, alpha], roughnessFactor: def.rough, metallicFactor: def.metal },
    ...(alpha < 1 ? { alphaMode: 'BLEND' } : {}),
    ...(def.double ? { doubleSided: true } : {}),
  });
  const count = pos.length / 3;
  const b = new THREE.Box3().setFromArray(pos);
  box3.union(b);
  triangles += idx.length / 3;
  accessors.push({ bufferView: pushView(new Float32Array(pos), 34962), componentType: 5126, count, type: 'VEC3', min: b.min.toArray(), max: b.max.toArray() });
  accessors.push({ bufferView: pushView(new Float32Array(nrm), 34962), componentType: 5126, count, type: 'VEC3' });
  const big = count > 65535;
  accessors.push({ bufferView: pushView(big ? new Uint32Array(idx) : new Uint16Array(idx), 34963), componentType: big ? 5125 : 5123, count: idx.length, type: 'SCALAR' });
  const a = accessors.length;
  meshes.push({ name, primitives: [{ attributes: { POSITION: a - 3, NORMAL: a - 2 }, indices: a - 1, material: materials.length - 1 }] });
  nodes.push({ name, mesh: meshes.length - 1 });
}
const json = Buffer.from(JSON.stringify({
  asset: { version: '2.0', generator: 'hala-planer-3d/scripts/build-range-rover-p38.mjs' },
  scene: 0,
  scenes: [{ nodes: nodes.map((_, i) => i) }],
  nodes, meshes, materials, accessors, bufferViews: views,
  buffers: [{ byteLength: offset }],
}));
const jsonPad = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
const bin = Buffer.concat(chunks);
const head = Buffer.alloc(12);
head.write('glTF', 0);
head.writeUInt32LE(2, 4);
head.writeUInt32LE(12 + 8 + jsonPad.length + 8 + bin.length, 8);
const chunkHead = (len, type) => {
  const h = Buffer.alloc(8);
  h.writeUInt32LE(len, 0);
  h.write(type, 4, 'latin1');
  return h;
};
const glb = await compressGlb(Buffer.concat([head, chunkHead(jsonPad.length, 'JSON'), jsonPad, chunkHead(bin.length, 'BIN\0'), bin]));
writeFileSync(OUT, glb);

/* ------------------------------------------------------------------ numbers for bodyKit.ts */

const r3 = (v) => Math.round(v * 1000) / 1000;
const size = box3.getSize(new THREE.Vector3());
console.log(`size ${size.toArray().map(r3)}  min ${box3.min.toArray().map(r3)}  triangles ${triangles}  ${Math.round(glb.length / 1024)} kB`);
const line = (ss, off, y) => JSON.stringify(ss.map((s) => { const p = skin(off)(s, y); return [r3(p[0]), r3(p[2])]; }));
console.log('front', line([S_MID_F, sFrontX(0.3), sFrontX(0.55), S_FRONT_FLAT, zF + 0.21, zF + 0.12, zF + 0.05, zF], 0.08, 0.4));
console.log('rear', line([S_MID_R, sRearX(0.35), sRearX(0.65), S_REAR_FLAT, zR - 0.12, zR - 0.06, zR], 0.087, 0.46));
console.log('sill', line([AXLE_R + 0.5, 0.2, AXLE_F - 0.5], 0.0, 0.44));
console.log('tail', JSON.stringify([0, 0.2, 0.4, 0.55, 0.62].map((x) => { const u = x / roofX(ROOF_END); const a = roofAt(ROOF_END, u); const b = roofAt(ROOF_END + 0.13, x / roofX(ROOF_END + 0.13)); return [x, r3(a[1]), r3(a[2]), r3(b[1])]; })));
{
  // Least squares of the bonnet: y = a + b q + c q^2 + d x^2 + e x^2 q
  const z0 = 1.55;
  const A = Array.from({ length: 5 }, () => Array(6).fill(0));
  for (const x of range(0, 0.5, 10)) for (const z of range(1.1, 2.1, 18)) {
    const q = z - z0;
    const row = [1, q, q * q, x * x, x * x * q];
    const y = deckY(x, z);
    for (let i = 0; i < 5; i++) { for (let j = 0; j < 5; j++) A[i][j] += row[i] * row[j]; A[i][5] += row[i] * y; }
  }
  for (let i = 0; i < 5; i++) {
    const p = A[i][i];
    for (let j = i; j < 6; j++) A[i][j] /= p;
    for (let k = 0; k < 5; k++) if (k !== i) { const f = A[k][i]; for (let j = i; j < 6; j++) A[k][j] -= f * A[i][j]; }
  }
  console.log('hood z0', z0, JSON.stringify(A.map((r) => Math.round(r[5] * 1e4) / 1e4)));
}
