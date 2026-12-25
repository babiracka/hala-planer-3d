import { packTable, type ConvertedCarKind, type PackCar } from '../data/packCar';
import { PACK_DIALS } from '../data/packDials';
import * as THREE from 'three';
import type { ObjectKind } from '../types';
import { AtlasRegion, BakedParts, CockpitKit, DashShape, Vec3 } from './cockpitKit';
import type { CockpitArt } from './cockpitTextures';

/**
 * Per-car interiors. Dimensions are measured on each GLB body (windscreen base, door cards, seats),
 * in car-local metres: +X = driver side (LHD), +Z = front, Y = 0 on the ground.
 * The cabin itself (door cards, seats, headliner) comes from the car's own model, see cockpitShell.ts;
 * the parts below replace its low-poly dashboard, steering wheel and console.
 */

/** Axis-aligned box in car space: [xMin, xMax, yMin, yMax, zMin, zMax] */
export type CutBox = [number, number, number, number, number, number];

export interface ShellSpec {
  /** Triangles of the car model removed in cockpit view (old dash, wheel, console, mirrors) */
  cut: CutBox[];
  /** The model's door mirror on the driver's side, removed on both sides (painted parts too) */
  doorMirror: CutBox;
  /** Painted body removed as well (folded roof of the convertible) */
  cutPaint?: CutBox[];
  /** Materials of the car model that make up the cabin trim and get the colours below */
  trim: RegExp;
  /** Materials left out in cockpit view: a detailed model's own steering wheel, mirror glass */
  drop?: RegExp;
  /** The model has no cabin of its own: line the inside of the painted body instead */
  lineBody?: boolean;
  /** Other body materials to line, when a livery is not the game's paint */
  lineAlso?: RegExp;
  /** Everything of the trim above this height is roof lining / pillars */
  beltY: number;
  floorY: number;
  liner: string;
  door: string;
  doorInsert: string;
  carpet: string;
  /** Zone |x| < seatX between floor and belt is seat fabric */
  seatX: number;
  seat: string;
  seatInsert: string;
}

export interface WheelSpec {
  pos: Vec3;
  /** Backwards lean of the wheel plane (rad) */
  tilt: number;
  radius: number;
  tube: number;
  rim: string;
  /** Spoke angles seen in the wheel plane (deg, 0 = driver's left, -90 = down), width at hub / rim */
  spokes: [number, number, number][];
  spokeColor: string;
  metalSpokes?: boolean;
  hub: { w: number; h: number; r: number; color: string };
  badgeR: number;
}

export interface MirrorPlane {
  pos: Vec3;
  w: number;
  h: number;
  /** Turn towards the driver (rad) */
  yaw: number;
}

export interface NeedlePose {
  matrix: THREE.Matrix4;
  length: number;
}

export interface CockpitSpec {
  /** Driver's eye in car space */
  eye: Vec3;
  /** Scale of the authored parts, for a body that reuses another car's model at a different size */
  scale: Vec3;
  wheel: WheelSpec;
  dash: DashShape;
  /** Bulkhead under the bonnet's rear edge: z, y at the centre, dz / dy lost at the doors */
  scuttle: { z: number; y: number; dz: number; dy: number };
  art: CockpitArt;
  shell: ShellSpec;
  mirrors: { center: MirrorPlane; left: MirrorPlane; right: MirrorPlane; color: string };
  needle: string;
  /** The model's own dashboard is good enough: no dash or mirror housings are built, `dash` stays unused */
  ownDash?: boolean;
  /** The model's own steering wheel (material `interior_steer`) turns instead of a built one */
  ownWheel?: boolean;
  /** Go-karts: nothing to look back with */
  noMirrors?: boolean;
  /** How far the wheel turns at full lock (rad, missing = 4.2) */
  steerTurn?: number;
  /** Adds dials, vents, console, doors and seats specific to this car */
  build: (k: CockpitKit, dials: DialRig, spec: CockpitSpec) => void;
}

/** Collects the live needle positions while the dials are being placed */
class DialRig {
  speed: NeedlePose | null = null;
  rpm: NeedlePose | null = null;

  constructor(private readonly k: CockpitKit) {}

  /** Dial face of radius r at the current frame; `speed` / `rpm` faces get a live needle */
  dial(region: AtlasRegion, x: number, y: number, r: number, bezel?: string, metal = true): void {
    const { k } = this;
    k.decal(region, r * 2, r * 2, [x, y, -0.002], true);
    if (bezel) k.ring(r, r * 0.05, [x, y, -0.004], bezel, metal);
    if (region === 'speed' || region === 'rpm') {
      k.disc(r * 0.09, 0.006, [x, y, -0.008], '#0c0d0f');
      k.at([x, y, -0.006], [0, 0, 0], () => {
        this[region as 'speed' | 'rpm'] = { matrix: k.matrix(), length: r * 0.82 };
      });
    }
  }
}

/* ------------------------------------------------------------------ shared assemblies */

/** Footwell, front bulkhead and centre tunnel, hiding the hole left by the cut-out dashboard */
function footwell(k: CockpitKit, d: DashShape, floorY: number, seatZ: number, tunnel: { w: number; y: number; color: string } | null, carpet: string): void {
  const cowl = d.points[0].z - d.cowlBend;
  const len = cowl - seatZ;
  k.box([d.halfWidth * 2, 0.02, len], [0, floorY, seatZ + len / 2], carpet);
  k.box([d.halfWidth * 2, d.points[0].y - floorY - 0.05, 0.02], [0, (d.points[0].y + floorY) / 2 - 0.03, cowl], '#0c0d0f');
  for (const s of [1, -1]) {
    const top = d.points[d.points.length - 1].y + 0.04;
    k.box([0.02, top - floorY, len * 0.55], [s * (d.halfWidth - 0.05), (top + floorY) / 2, cowl - len * 0.275], '#131416');
  }
  if (tunnel) {
    const back = seatZ - 0.42;
    const tl = d.points[d.points.length - 1].z + 0.02 - back;
    k.slab(tunnel.w, tl, tunnel.y - floorY, 0.03, [0, (tunnel.y + floorY) / 2, back + tl / 2], tunnel.color, [Math.PI / 2, 0, 0]);
  }
  // Pedals
  for (const [px, pw] of [[0.02, 0.05], [-0.09, 0.07], [0.13, 0.06]]) {
    k.slab(pw, 0.075, 0.012, 0.008, [0.36 + px, floorY + 0.17, cowl - 0.13], '#2b2d31', [0.5, 0, 0]);
  }
}

/** Armrest, pull handle and speaker on both door cards; x = inner surface at armrest height */
function doors(k: CockpitKit, x: number, y: number, z: number, armrest: string, handle: string, metalHandle = true): void {
  for (const s of [1, -1]) {
    k.slab(0.05, 0.05, 0.42, 0.02, [s * (x - 0.018), y, z - 0.08], armrest);
    k.slab(0.1, 0.022, 0.014, 0.01, [s * (x - 0.008), y + 0.11, z + 0.13], handle, [0, (s * Math.PI) / 2, 0], metalHandle);
    k.at([s * (x - 0.004), y - 0.17, z + 0.2], [0, (s * Math.PI) / 2, 0], () => {
      k.ring(0.075, 0.006, [0, 0, 0], '#26282c', false);
      k.disc(0.07, 0.006, [0, 0, 0], '#0f1012');
    });
  }
}

/** Radio + three-knob climate panel stacked in the current frame, `w` wide, top edge at y */
function radioAndClimate(k: CockpitKit, w: number, y: number, knob: string, ring: string | undefined, gap = 0.012, knobR = 0.02): void {
  const rh = w * 0.36;
  const ch = w * 0.38;
  k.decal('radio', w, rh, [0, y - rh / 2, -0.004]);
  k.decal('climate', w, ch, [0, y - rh - gap - ch / 2, -0.004]);
  for (const s of [-1, 0, 1]) {
    k.at([(s * w) / 3, y - rh - gap - ch / 2, -0.004], [0, 0, 0], () => k.knob(knobR, knob, ring));
  }
}

/** Padded tube along `path`; `mirror` repeats it on the passenger side. Covers ragged pillars and seals. */
function trimTube(k: CockpitKit, path: Vec3[], r: number, color: string, mirror = false): void {
  for (const s of mirror ? [1, -1] : [1]) {
    const pts = path.map(([x, y, z]): Vec3 => [x * s, y, z]);
    pts.forEach((p, i) => {
      if (i > 0) k.bar(pts[i - 1], p, r, r, color);
      k.ball(r, p, color);
    });
  }
}

function buildWheel(k: CockpitKit, w: WheelSpec): void {
  const r = w.radius;
  k.ring(r, w.tube, [0, 0, -0.012], w.rim, false, Math.PI * 2, 44);
  for (const [deg, w0, w1] of w.spokes) {
    const a = (deg * Math.PI) / 180;
    k.at([0, 0, 0], [0, 0, a], () => {
      const len = r - w.hub.r * 0.4;
      k.slab(len, (w0 + w1) / 2, 0.014, 0.006, [w.hub.r * 0.4 + len / 2, 0, -0.004], w.spokeColor, [0, 0.05, 0], w.metalSpokes);
    });
  }
  k.slab(w.hub.w, w.hub.h, 0.04, w.hub.r, [0, -0.004, -0.004], w.hub.color);
  k.ring(w.badgeR * 1.04, w.badgeR * 0.07, [0, 0, -0.025], '#c3c8ce');
  k.decal('badge', w.badgeR * 2, w.badgeR * 2, [0, 0, -0.0265], true);
}

function column(k: CockpitKit, w: WheelSpec, color: string, stalks = true): void {
  k.at(w.pos, [w.tilt, 0, 0], () => {
    k.disc(0.038, 0.2, [0, -0.012, 0.115], color, false, 0.055);
    if (!stalks) return;
    k.bar([0.03, 0.01, 0.05], [0.15, 0.035, 0.045], 0.006, 0.008, '#17181b');
    k.bar([-0.03, 0.01, 0.05], [-0.15, 0.035, 0.045], 0.006, 0.008, '#17181b');
  });
}

function mirrorHousings(k: CockpitKit, spec: CockpitSpec): void {
  const { center, left, right, color } = spec.mirrors;
  k.at(center.pos, [0, center.yaw, 0], () => {
    k.slab(center.w + 0.018, center.h + 0.016, 0.022, 0.016, [0, 0, 0.013], '#121315');
    k.bar([0, 0.01, 0.02], [0, 0.075, 0.05], 0.006, 0.008, '#17181b');
  });
  for (const [m, s] of [[left, 1], [right, -1]] as const) {
    k.at(m.pos, [0, m.yaw, 0], () => {
      k.slab(m.w + 0.024, m.h + 0.024, 0.05, 0.03, [0, 0, 0.027], color);
      k.bar([-s * m.w * 0.42, -m.h * 0.3, 0.03], [-s * (m.w * 0.5 + 0.07), -m.h * 0.5 - 0.02, 0.03], 0.014, 0.018, color);
    });
  }
}

/* ------------------------------------------------------------------ cars */

const BLACK = '#2a2b2f';
const DARK = '#1f2023';

const MAZDA: CockpitSpec = {
  eye: [0.34, 1.04, -0.32],
  scale: [1, 1, 1],
  wheel: {
    pos: [0.34, 0.735, 0.1], tilt: 0.36, radius: 0.178, tube: 0.0155, rim: '#151618',
    spokes: [[0, 0.05, 0.04], [180, 0.05, 0.04], [-90, 0.06, 0.05]], spokeColor: '#1b1c1f',
    hub: { w: 0.15, h: 0.12, r: 0.045, color: '#1d1e21' }, badgeR: 0.024,
  },
  dash: {
    halfWidth: 0.635, faceFrom: 3, cowlBend: 0.17, faceBend: 0.03,
    points: [
      { z: 0.66, y: 0.79, color: BLACK },
      { z: 0.52, y: 0.815, color: BLACK },
      { z: 0.36, y: 0.81, color: BLACK },
      { z: 0.32, y: 0.785, color: '#232428' },
      { z: 0.335, y: 0.665, color: DARK },
      { z: 0.3, y: 0.62, color: DARK },
      { z: 0.36, y: 0.5, color: DARK },
    ],
  },
  scuttle: { z: 0.76, y: 0.845, dz: 0.12, dy: 0.025 },
  art: {
    // NB signature: cream dials
    dial: { face: '#e9e4d2', ink: '#1b1c1e', red: '#c4281f' },
    maxSpeed: 240, speedStep: 20, maxRpm: 8, redFrom: 7,
    radio: { face: '#1a1b1e', lcd: '#0a1410', text: '#ffb347', lines: ['FM 96.0', 'TAPE  CD'] },
    climate: { face: '#1c1d20', ink: '#e8eaed' },
    badge: 'mazda',
  },
  shell: {
    cut: [
      [-0.6, 0.6, 0.55, 1.0, 0.0, 0.75],
      [-0.6, 0.6, 0.3, 0.56, 0.2, 0.75],
      [-0.13, 0.13, 0.3, 0.8, -0.35, 0.4],
      [-0.3, 0.3, 1.0, 1.3, 0.0, 0.3],
      // Tangled quarter-light frames, replaced by plain pillars
      [0.5, 0.8, 0.815, 1.25, -0.15, 0.2],
      [-0.8, -0.5, 0.815, 1.25, -0.15, 0.2],
      [0.5, 0.74, 0.85, 1.25, -0.15, 0.45],
      [-0.74, -0.5, 0.85, 1.25, -0.15, 0.45],
      // Open top: roof, rear window and the side glass frames
      [-0.8, 0.8, 0.93, 1.4, -1.4, 0.02],
      [-0.72, 0.72, 1.09, 1.4, -1.4, 0.2],
      [-0.8, 0.8, 0.86, 1.4, -1.4, -0.48],
    ],
    doorMirror: [0.72, 1.1, 0.8, 1.0, -0.12, 0.3],
    cutPaint: [
      [-0.72, 0.72, 1.0, 1.4, -1.5, 0.25],
      [-0.72, 0.72, 0.86, 1.4, -1.4, -0.48],
    ],
    trim: /^interior/i,
    beltY: 0.88, floorY: 0.33, liner: '#26272a', door: '#1c1d20', doorInsert: '#2a2b2f', carpet: '#111214',
    seatX: 0.6, seat: '#1b1c1f', seatInsert: '#2c2e33',
  },
  mirrors: {
    center: { pos: [0.0, 1.035, 0.2], w: 0.2, h: 0.055, yaw: -0.3 },
    left: { pos: [0.8, 0.915, 0.36], w: 0.15, h: 0.095, yaw: 0.3 },
    right: { pos: [-0.79, 0.93, 0.56], w: 0.15, h: 0.095, yaw: -0.4 },
    color: '#1a1b1d',
  },
  needle: '#d8421f',
  build: (k, dials, s) => {
    footwell(k, s.dash, 0.31, -0.25, { w: 0.22, y: 0.56, color: '#1a1b1e' }, '#111214');
    column(k, s.wheel, DARK);
    // Low arched hood over the cream cluster
    k.at([0.34, 0.778, 0.295], [0.36, 0, 0], () => {
      k.slab(0.31, 0.13, 0.01, 0.05, [0, 0, 0.006], '#0e0f11');
      dials.dial('rpm', 0.062, 0.006, 0.052, '#b9bec5');
      dials.dial('speed', -0.05, 0.006, 0.052, '#b9bec5');
      dials.dial('auxB', 0.128, -0.018, 0.022, '#8f959c');
      dials.dial('auxA', -0.118, -0.018, 0.022, '#8f959c');
      k.hood(0.31, 0.12, 0.13, 0.014, BLACK);
    });
    // Twin eyeball vents above the narrow centre stack, one more at each door
    k.onDash(s.dash, 0, 0.745, 0, () => {
      k.slab(0.2, 0.09, 0.03, 0.04, [0, 0, 0], '#26272b');
      for (const x of [0.048, -0.048]) k.at([x, 0, -0.018], [0, 0, 0], () => k.roundVent(0.036, '#aeb4bb'));
    });
    for (const x of [0.57, -0.56]) k.onDash(s.dash, x, 0.745, 0, () => k.at([0, 0, -0.008], [0, 0, 0], () => k.roundVent(0.036, '#aeb4bb')));
    k.at([0, 0.61, 0.262], [0.34, 0, 0], () => {
      k.slab(0.205, 0.2, 0.09, 0.02, [0, 0, 0.04], '#222327');
      k.at([0, 0, -0.006], [0, 0, 0], () => radioAndClimate(k, 0.175, 0.078, '#1a1b1e', '#c0c5cb'));
    });
    // Passenger airbag seam and grab line
    k.onDash(s.dash, -0.33, 0.73, 0, () => k.slab(0.28, 0.07, 0.008, 0.02, [0, 0, 0], '#27282c'));
    k.at([0, 0.56, 0.02], [0, 0, 0], () => k.shifter(0.12, '#1a1b1e', false));
    k.at([0.075, 0.57, -0.12], [0, 0, 0], () => k.handbrake(0.2, '#1a1b1e'));
    // Open roof: just the windscreen header with its two latches
    trimTube(k, [
      [0.59, 1.06, 0.1], [0.5, 1.135, 0.085], [0.28, 1.165, 0.095], [0, 1.175, 0.1],
      [-0.28, 1.165, 0.095], [-0.5, 1.135, 0.085], [-0.59, 1.06, 0.1],
    ], 0.021, '#26272a');
    trimTube(k, [[0.625, 0.84, 0.44], [0.59, 1.06, 0.1]], 0.021, '#26272a', true);
    for (const x of [0.4, -0.4]) k.slab(0.05, 0.022, 0.03, 0.006, [x, 1.13, 0.07], '#17181a');
    doors(k, 0.64, 0.66, 0.02, '#232428', '#b9bec5');
  },
};

/** The older roadster: thin-rimmed wheel, plain black dials in chrome rings, one block of a dash */
const MAZDA_NA: CockpitSpec = {
  ...MAZDA,
  wheel: {
    ...MAZDA.wheel,
    radius: 0.182, tube: 0.0135, spokes: [[0, 0.032, 0.026], [180, 0.032, 0.026], [-90, 0.034, 0.028]], spokeColor: '#1a1b1d',
    hub: { w: 0.1, h: 0.1, r: 0.048, color: '#1a1b1d' }, badgeR: 0.022,
  },
  art: {
    ...MAZDA.art,
    dial: { face: '#0e0f11', ink: '#eceae2', red: '#e0452c' },
    maxSpeed: 220,
    radio: { face: '#141517', lcd: '#0a1410', text: '#7fe07a', lines: ['AM 819', 'TAPE'] },
  },
  shell: {
    ...MAZDA.shell,
    // The windscreen pane goes with its frame: this model has it in an ordinary material
    cut: [
      ...MAZDA.shell.cut, [-0.76, 0.76, 0.825, 1.3, -0.2, 0.72],
      [0.55, 0.78, 0.785, 1.3, 0.1, 0.75], [-0.78, -0.55, 0.785, 1.3, 0.1, 0.75],
    ],
    doorMirror: [0.745, 1.1, 0.725, 1.0, -0.05, 0.25],
    cutPaint: [
      [-0.76, 0.76, 0.93, 1.4, -1.5, 0.36],
      [-0.72, 0.72, 0.86, 1.4, -1.4, -0.48],
      // Feet of the windscreen frame, replaced by plain pillars
      [-0.76, 0.76, 0.8, 1.4, 0, 0.72],
    ],
    // The sticker on the quarter-light would hang in the air without its glass
    drop: /^decal_slow/i,
  },
  needle: '#f0642c',
  build: (k, dials, s) => {
    footwell(k, s.dash, 0.31, -0.25, { w: 0.22, y: 0.56, color: '#1a1b1e' }, '#111214');
    column(k, s.wheel, DARK);
    // Two big dials, the small ones in the corner between them and beside
    k.at([0.34, 0.782, 0.295], [0.36, 0, 0], () => {
      k.slab(0.31, 0.135, 0.01, 0.03, [0, 0, 0.006], '#0a0b0c');
      dials.dial('rpm', 0.066, 0.002, 0.055, '#d3d7dc');
      dials.dial('speed', -0.054, 0.002, 0.055, '#d3d7dc');
      dials.dial('auxB', 0.006, 0.043, 0.018, '#d3d7dc');
      dials.dial('auxA', -0.13, -0.01, 0.02, '#d3d7dc');
      k.hood(0.32, 0.13, 0.13, 0.016, BLACK);
    });
    // Eyeball vents in chrome rings straight in the dash
    for (const x of [0.052, -0.052, 0.57, -0.56]) {
      k.onDash(s.dash, x, 0.745, 0, () => k.at([0, 0, -0.008], [0, 0, 0], () => k.roundVent(0.04, '#d3d7dc')));
    }
    k.at([0, 0.61, 0.262], [0.34, 0, 0], () => {
      k.slab(0.2, 0.2, 0.09, 0.01, [0, 0, 0.04], '#1c1d20');
      k.at([0, 0, -0.006], [0, 0, 0], () => radioAndClimate(k, 0.175, 0.078, '#1a1b1e', undefined));
    });
    // Glovebox lid with its lock
    k.onDash(s.dash, -0.34, 0.71, 0, () => {
      k.slab(0.28, 0.1, 0.008, 0.008, [0, 0, 0], '#202124');
      k.disc(0.009, 0.006, [0, 0.03, -0.007], '#b9bec5', true);
    });
    k.at([0, 0.56, 0.02], [0, 0, 0], () => k.shifter(0.1, '#1a1b1e', false));
    k.at([0.075, 0.57, -0.12], [0, 0, 0], () => k.handbrake(0.2, '#1a1b1e'));
    // Open roof: windscreen frame with its two latches
    trimTube(k, [
      [0.585, 1.15, 0.07], [0.5, 1.185, 0.07], [0.28, 1.205, 0.08], [0, 1.21, 0.085],
      [-0.28, 1.205, 0.08], [-0.5, 1.185, 0.07], [-0.585, 1.15, 0.07],
    ], 0.021, '#26272a');
    trimTube(k, [[0.7, 0.83, 0.43], [0.645, 1.0, 0.24], [0.585, 1.15, 0.07]], 0.021, '#26272a', true);
    for (const x of [0.4, -0.4]) k.slab(0.05, 0.022, 0.03, 0.006, [x, 1.17, 0.05], '#17181a');
    doors(k, 0.64, 0.66, 0.02, '#1c1d20', '#d3d7dc');
  },
};

const E46: CockpitSpec = {
  eye: [0.36, 1.12, -0.36],
  scale: [1, 1, 1],
  wheel: {
    pos: [0.36, 0.805, 0.17], tilt: 0.38, radius: 0.182, tube: 0.0175, rim: '#141517',
    spokes: [[8, 0.045, 0.035], [172, 0.045, 0.035], [-90, 0.05, 0.045]], spokeColor: '#a9aeb5', metalSpokes: true,
    hub: { w: 0.135, h: 0.125, r: 0.055, color: '#1a1b1e' }, badgeR: 0.027,
  },
  dash: {
    halfWidth: 0.775, faceFrom: 3, cowlBend: 0.21, faceBend: 0.05,
    points: [
      { z: 0.92, y: 0.875, color: BLACK },
      { z: 0.7, y: 0.9, color: BLACK },
      { z: 0.5, y: 0.89, color: BLACK },
      { z: 0.455, y: 0.865, color: '#222327' },
      { z: 0.44, y: 0.79, color: '#9ea3aa' },
      { z: 0.435, y: 0.765, color: '#1b1c1f' },
      { z: 0.44, y: 0.67, color: '#1b1c1f' },
      { z: 0.52, y: 0.52, color: '#1b1c1f' },
    ],
  },
  scuttle: { z: 1.04, y: 0.9, dz: 0.1, dy: 0.02 },
  art: {
    dial: { face: '#0b0c0e', ink: '#f2f3f5', red: '#e23a2a' },
    maxSpeed: 240, speedStep: 20, maxRpm: 7, redFrom: 6.5,
    radio: { face: '#141517', lcd: '#1b0d05', text: '#ff8a1f', lines: ['BMW', 'FM  TP  91.0'] },
    climate: { face: '#17181a', ink: '#ff9a3c' },
    badge: 'bmw',
  },
  shell: {
    cut: [
      [-0.7, 0.7, 0.6, 1.02, 0.12, 0.98],
      [-0.7, 0.7, 0.3, 0.62, 0.36, 0.98],
      [-0.14, 0.14, 0.45, 0.85, -0.2, 0.5],
      [-0.2, 0.2, 1.08, 1.27, 0.1, 0.4],
    ],
    doorMirror: [0.79, 1.1, 0.86, 1.05, 0.3, 0.62],
    trim: /interior_panel/i,
    beltY: 0.915, floorY: 0.42, liner: '#8f9296', door: '#1f2023', doorInsert: '#33353a', carpet: '#121315',
    seatX: 0, seat: '#1f2023', seatInsert: '#1f2023',
  },
  mirrors: {
    center: { pos: [0.0, 1.2, 0.23], w: 0.22, h: 0.058, yaw: -0.3 },
    left: { pos: [0.89, 0.965, 0.43], w: 0.16, h: 0.1, yaw: 0.3 },
    right: { pos: [-0.87, 0.975, 0.62], w: 0.16, h: 0.1, yaw: -0.4 },
    color: '#1a1b1d',
  },
  needle: '#ff5a2a',
  build: (k, dials, s) => {
    footwell(k, s.dash, 0.42, -0.1, { w: 0.24, y: 0.6, color: '#1a1b1e' }, '#121315');
    column(k, s.wheel, DARK);
    // Wide hood that flows into the driver-facing centre stack
    k.at([0.36, 0.832, 0.425], [0.34, 0, 0], () => {
      k.slab(0.37, 0.135, 0.01, 0.05, [0, 0, 0.006], '#0b0c0e');
      dials.dial('speed', 0.062, 0.006, 0.06, '#9ea3aa');
      dials.dial('rpm', -0.062, 0.006, 0.06, '#9ea3aa');
      dials.dial('auxA', 0.15, -0.012, 0.027, '#9ea3aa');
      dials.dial('auxB', -0.15, -0.012, 0.027, '#9ea3aa');
      k.hood(0.375, 0.125, 0.15, 0.016, BLACK);
    });
    // The stack leans about 14 degrees towards the driver
    k.at([0.0, 0.755, 0.42], [0.1, -0.25, 0], () => {
      k.slab(0.27, 0.27, 0.12, 0.03, [0, 0, 0.055], '#1e1f22');
      for (const x of [0.06, -0.06]) k.at([x, 0.092, -0.008], [0, 0, 0], () => k.slotVent(0.1, 0.055, '#141517'));
      k.at([0, 0, -0.008], [0, 0, 0], () => radioAndClimate(k, 0.215, 0.05, '#1c1d20', '#80868d'));
    });
    // Outer slot vents, trim-coloured glovebox handle, light switch by the driver's door
    for (const x of [0.68, -0.66]) k.onDash(s.dash, x, 0.835, 0, () => k.slotVent(0.12, 0.05, '#141517'));
    k.onDash(s.dash, 0.63, 0.735, 0, () => k.knob(0.02, '#1a1b1e', '#80868d'));
    k.onDash(s.dash, -0.42, 0.715, 0, () => {
      k.slab(0.42, 0.095, 0.008, 0.015, [0, -0.005, 0], '#212226');
      k.slab(0.09, 0.016, 0.01, 0.006, [0.1, 0.028, -0.006], '#2d2f34');
    });
    k.at([0, 0.6, 0.14], [0, 0, 0], () => k.shifter(0.13, '#b9bec5', true));
    k.at([0.0, 0.61, -0.1], [0, 0, 0], () => k.handbrake(0.2, '#1a1b1e'));
    doors(k, 0.77, 0.73, 0.1, '#26272b', '#b2b7be');
  },
};

const FORESTER: CockpitSpec = {
  eye: [0.36, 1.28, -0.02],
  scale: [1, 1, 1],
  wheel: {
    pos: [0.36, 0.98, 0.42], tilt: 0.36, radius: 0.186, tube: 0.0165, rim: '#1a1b1d',
    spokes: [[14, 0.045, 0.035], [166, 0.045, 0.035], [-60, 0.035, 0.03], [-120, 0.035, 0.03]], spokeColor: '#232427',
    hub: { w: 0.16, h: 0.125, r: 0.05, color: '#242528' }, badgeR: 0.026,
  },
  dash: {
    halfWidth: 0.7, faceFrom: 3, cowlBend: 0.1, faceBend: 0.03,
    points: [
      { z: 0.98, y: 1.02, color: '#2b2d30' },
      { z: 0.85, y: 1.05, color: '#2b2d30' },
      { z: 0.7, y: 1.05, color: '#2b2d30' },
      { z: 0.655, y: 1.02, color: '#303235' },
      { z: 0.65, y: 0.95, color: '#b9b3a4' },
      { z: 0.62, y: 0.9, color: '#b9b3a4' },
      { z: 0.64, y: 0.8, color: '#a8a294' },
      { z: 0.7, y: 0.68, color: '#a8a294' },
    ],
  },
  scuttle: { z: 1.2, y: 1.02, dz: 0.1, dy: 0.015 },
  art: {
    dial: { face: '#101215', ink: '#f2f3f5', red: '#e5322d' },
    maxSpeed: 240, speedStep: 20, maxRpm: 8, redFrom: 6.5,
    radio: { face: '#8d9196', lcd: '#0c1a14', text: '#7dffb0', lines: ['FM 102.4', '6CD  IN-DASH'] },
    climate: { face: '#8d9196', ink: '#f4f5f7' },
    badge: 'subaru',
  },
  shell: {
    cut: [
      [-0.66, 0.66, 0.78, 1.27, 0.3, 1.02],
      [-0.57, 0.57, 0.5, 0.8, 0.42, 1.02],
      [-0.15, 0.15, 0.5, 1.0, -0.05, 0.6],
      // Lower column shroud and the tunnel sides
      [0.14, 0.56, 0.84, 1.2, 0.05, 0.32],
      [-0.21, 0.21, 0.5, 1.0, -0.05, 0.45],
      [-0.3, 0.3, 1.27, 1.47, 0.2, 0.6],
    ],
    doorMirror: [0.8, 1.1, 0.98, 1.25, 0.35, 0.72],
    trim: /^interior/i,
    beltY: 1.05, floorY: 0.58, liner: '#c5c1b6', door: '#a8a294', doorInsert: '#5d6670', carpet: '#2a2b2d',
    seatX: 0.56, seat: '#5d6670', seatInsert: '#48515c',
  },
  mirrors: {
    center: { pos: [0.0, 1.31, 0.52], w: 0.22, h: 0.06, yaw: -0.3 },
    left: { pos: [0.92, 1.12, 0.62], w: 0.17, h: 0.115, yaw: 0.3 },
    right: { pos: [-0.87, 1.12, 0.86], w: 0.17, h: 0.115, yaw: -0.4 },
    color: '#1d1e20',
  },
  needle: '#ff5230',
  build: (k, dials, s) => {
    footwell(k, s.dash, 0.57, 0.2, { w: 0.22, y: 0.74, color: '#a8a294' }, '#2a2b2d');
    column(k, s.wheel, '#26272a');
    k.at([0.36, 1.012, 0.62], [0.34, 0, 0], () => {
      k.slab(0.36, 0.13, 0.01, 0.05, [0, 0, 0.006], '#101215');
      dials.dial('rpm', 0.107, 0, 0.045, '#8f959c');
      dials.dial('speed', 0, 0.006, 0.06, '#8f959c');
      dials.dial('auxA', -0.107, 0, 0.04, '#8f959c');
      k.hood(0.365, 0.12, 0.14, 0.016, '#2b2d30');
    });
    // Silver upright stack: two tall vents, radio, three big heater knobs
    k.at([0, 0.915, 0.605], [0.12, 0, 0], () => {
      k.slab(0.25, 0.32, 0.1, 0.03, [0, 0, 0.045], '#9a9ea3', [0, 0, 0], true);
      for (const x of [0.055, -0.055]) k.at([x, 0.108, -0.01], [0, 0, 0], () => k.slotVent(0.092, 0.062, '#2b2d30'));
      k.at([0, 0, -0.008], [0, 0, 0], () => radioAndClimate(k, 0.215, 0.06, '#26272a', '#d0d4d9', 0.014, 0.027));
    });
    for (const x of [0.6, -0.6]) k.onDash(s.dash, x, 0.985, 0, () => k.slotVent(0.12, 0.055, '#26272a'));
    k.onDash(s.dash, -0.37, 0.85, 0, () => {
      k.slab(0.36, 0.1, 0.01, 0.015, [0, 0, 0], '#b3ad9e');
      k.slab(0.08, 0.02, 0.01, 0.008, [0, 0.03, -0.007], '#8d887b');
    });
    k.at([0, 0.74, 0.36], [0, 0, 0], () => k.shifter(0.13, '#1c1d1f', false));
    k.at([0.06, 0.75, 0.18], [0, 0, 0], () => k.handbrake(0.2, '#2b2d30'));
    // Backs the front of the door cards, opened up together with the old dash
    for (const sx of [1, -1]) k.box([0.01, 0.46, 1.1], [sx * 0.72, 0.82, 0.45], '#a8a294');
    doors(k, 0.6, 0.85, 0.3, '#8f8a7d', '#c3c8ce');
  },
};

const CUBE: CockpitSpec = {
  eye: [0.36, 1.28, -0.1],
  scale: [1, 1, 1],
  wheel: {
    pos: [0.36, 0.965, 0.36], tilt: 0.36, radius: 0.184, tube: 0.017, rim: '#17181a',
    spokes: [[4, 0.05, 0.04], [176, 0.05, 0.04], [-90, 0.055, 0.045]], spokeColor: '#a7acb3', metalSpokes: true,
    hub: { w: 0.14, h: 0.13, r: 0.06, color: '#1d1e21' }, badgeR: 0.027,
  },
  dash: {
    // Wavy, lounge-like dash: the face swells in the middle
    halfWidth: 0.755, faceFrom: 3, cowlBend: 0.09, faceBend: -0.05,
    points: [
      { z: 1.03, y: 1.03, color: BLACK },
      { z: 0.85, y: 1.055, color: BLACK },
      { z: 0.68, y: 1.045, color: BLACK },
      { z: 0.63, y: 1.01, color: '#26272b' },
      { z: 0.6, y: 0.93, color: '#1b1c1f' },
      { z: 0.545, y: 0.87, color: '#1b1c1f' },
      { z: 0.56, y: 0.77, color: '#1b1c1f' },
      { z: 0.66, y: 0.6, color: '#1b1c1f' },
    ],
  },
  scuttle: { z: 1.2, y: 1.075, dz: 0.12, dy: 0.015 },
  art: {
    // Blue-ringed dials
    dial: { face: '#0a0d14', ink: '#eaf4ff', accent: '#2f8dff', red: '#ff4a3a' },
    maxSpeed: 200, speedStep: 20, maxRpm: 8, redFrom: 6.5,
    radio: { face: '#1b1c1f', lcd: '#1d0b06', text: '#ff7a3a', lines: ['CUBE FM', '98.7  AUX'] },
    climate: { face: '#232428', ink: '#ff7a3a' },
    badge: 'nissan',
  },
  shell: {
    cut: [
      [-0.735, 0.735, 0.72, 1.24, 0.22, 1.08],
      [0.72, 0.8, 0.6, 1.06, 0.42, 1.08],
      [-0.8, -0.72, 0.6, 1.06, 0.42, 1.08],
      [-0.71, 0.71, 0.3, 0.74, 0.5, 1.08],
      [-0.14, 0.14, 0.4, 1.0, 0.0, 0.6],
      [-0.3, 0.3, 1.27, 1.52, 0.3, 0.85],
    ],
    doorMirror: [0.79, 1.1, 1.0, 1.32, 0.4, 0.78],
    trim: /^interior/i,
    beltY: 1.08, floorY: 0.36, liner: '#a9aaa8', door: '#26272b', doorInsert: '#3a3c42', carpet: '#141517',
    seatX: 0.62, seat: '#2b2d31', seatInsert: '#41444b',
  },
  mirrors: {
    center: { pos: [0.0, 1.36, 0.56], w: 0.22, h: 0.06, yaw: -0.3 },
    left: { pos: [0.92, 1.16, 0.6], w: 0.17, h: 0.13, yaw: 0.3 },
    right: { pos: [-0.89, 1.16, 0.82], w: 0.17, h: 0.13, yaw: -0.4 },
    color: '#1a1b1d',
  },
  needle: '#ff6a2a',
  build: (k, dials, s) => {
    footwell(k, s.dash, 0.36, 0.05, null, '#141517');
    column(k, s.wheel, DARK);
    // Eyebrow-shaped twin cluster
    k.at([0.36, 1.0, 0.59], [0.34, 0, 0], () => {
      k.slab(0.33, 0.14, 0.01, 0.06, [0, 0, 0.006], '#0c0d10');
      dials.dial('rpm', 0.075, 0, 0.062, '#c3c8ce');
      dials.dial('speed', -0.07, 0, 0.062, '#c3c8ce');
      k.hood(0.33, 0.13, 0.14, 0.018, '#26272b');
    });
    // Ripple on the dash top: concentric "water drop" rings, the Cube's running theme
    k.at([-0.02, 1.057, 0.8], [Math.PI / 2, 0, 0], () => {
      for (const r of [0.03, 0.055, 0.08]) k.ring(r, 0.003, [0, 0, 0], '#34363b', false);
    });
    // Upright pod: vents on the sides, radio, round climate dial with an orange centre
    k.at([0, 0.93, 0.555], [0.14, 0, 0], () => {
      k.slab(0.31, 0.2, 0.09, 0.06, [0, 0.02, 0.04], '#a7acb3', [0, 0, 0], true);
      k.slab(0.29, 0.18, 0.09, 0.055, [0, 0.02, 0.034], '#1d1e21');
      k.decal('radio', 0.24, 0.094, [0, 0.052, -0.013]);
      k.slab(0.2, 0.17, 0.1, 0.07, [0, -0.115, 0.045], '#1d1e21');
      k.at([0, -0.115, -0.006], [0, 0, 0], () => {
        k.disc(0.062, 0.012, [0, 0, -0.004], '#a7acb3', true);
        k.disc(0.054, 0.014, [0, 0, -0.008], '#17181a');
        k.disc(0.026, 0.016, [0, 0, -0.014], '#f06a2a');
      });
      k.at([0, -0.025, -0.012], [0, 0, 0], () => k.buttons(5, 0.028, 0.014, 0.012, '#3a3c42'));
    });
    for (const x of [0.6, 0.22, -0.24, -0.62]) {
      if (x === 0.22) continue;
      k.onDash(s.dash, x, 0.975, 0, () => k.at([0, 0, -0.006], [0, 0, 0], () => k.roundVent(0.042, '#a7acb3')));
    }
    k.onDash(s.dash, -0.45, 0.82, 0, () => k.slab(0.42, 0.085, 0.008, 0.03, [0, 0, 0], '#26272b'));
    // Walk-through cabin: short lever on the lower dash instead of a floor console
    k.at([0, 0.74, 0.5], [0, 0, 0], () => {
      k.slab(0.15, 0.13, 0.09, 0.03, [0, -0.02, 0.02], '#1d1e21', [Math.PI / 2 - 0.5, 0, 0]);
      k.shifter(0.13, '#a7acb3', true);
    });
    // Backs the front of the door cards, opened up together with the old dash
    for (const sx of [1, -1]) k.box([0.01, 0.62, 1.2], [sx * 0.8, 0.74, 0.45], '#26272b');
    doors(k, 0.775, 0.86, 0.25, '#34363b', '#c3c8ce');
  },
};

const TRABANT: CockpitSpec = {
  eye: [0.32, 1.1, -0.16],
  scale: [1, 1, 1],
  wheel: {
    // Big, thin, two-spoke wheel lying fairly flat
    pos: [0.32, 0.8, 0.22], tilt: 0.46, radius: 0.2, tube: 0.0105, rim: '#1a1a1a',
    spokes: [[-12, 0.04, 0.03], [192, 0.04, 0.03]], spokeColor: '#202020',
    hub: { w: 0.1, h: 0.08, r: 0.038, color: '#232323' }, badgeR: 0.026,
  },
  dash: {
    halfWidth: 0.665, faceFrom: 2, cowlBend: 0.13, faceBend: 0.04,
    points: [
      { z: 0.74, y: 0.875, color: '#1f2021' },
      { z: 0.6, y: 0.895, color: '#1f2021' },
      { z: 0.52, y: 0.885, color: '#1f2021' },
      // Bare painted sheet-metal face, folded under into an open parcel shelf
      { z: 0.505, y: 0.86, color: '#a9ada3' },
      { z: 0.495, y: 0.765, color: '#8b8f86' },
      { z: 0.52, y: 0.75, color: '#141414' },
      { z: 0.6, y: 0.745, color: '#101010' },
    ],
  },
  scuttle: { z: 0.82, y: 0.895, dz: 0.15, dy: 0.045 },
  art: {
    dial: { face: '#121312', ink: '#e8e6da', red: '#d33a2c' },
    maxSpeed: 120, speedStep: 20,
    radio: { face: '#2a2a28', lcd: '#cfc9a8', text: '#3a3a30', lines: ['STERN', 'UKW  MW  LW'] },
    climate: { face: '#a9ada3', ink: '#a9ada3' },
    badge: 'trabant',
  },
  shell: {
    cut: [
      // The model's windows are opaque: open them all from inside
      [-0.672, 0.672, 0.862, 1.33, -1.75, 0.9],
      [-0.6, 0.6, 0.3, 0.9, 0.76, 1.2],
    ],
    doorMirror: [0.64, 1.0, 0.86, 1.06, 0.5, 0.68],
    trim: /^$/,
    lineBody: true,
    beltY: 0.875, floorY: 0.3, liner: '#cfccc0', door: '#7a4a2a', doorInsert: '#8f5a35', carpet: '#2a2826',
    seatX: 0, seat: '#8a6a48', seatInsert: '#a58a63',
  },
  mirrors: {
    center: { pos: [0.0, 1.17, 0.42], w: 0.18, h: 0.05, yaw: -0.3 },
    left: { pos: [0.76, 0.97, 0.56], w: 0.12, h: 0.09, yaw: 0.3 },
    right: { pos: [-0.75, 0.97, 0.68], w: 0.12, h: 0.09, yaw: -0.4 },
    color: '#2a2b2c',
  },
  needle: '#e8e6da',
  build: (k, dials, s) => {
    footwell(k, s.dash, 0.3, -0.1, null, '#2a2826');
    k.box([1.36, 0.02, 1.5], [0, 0.29, -0.8], '#2a2826');
    k.at(s.wheel.pos, [s.wheel.tilt, 0, 0], () => {
      k.disc(0.026, 0.34, [0, 0, 0.18], '#8b8f86', false, 0.03);
      // Column gear change ("Krueckstock") sticking out to the right, thin indicator stalk to the left
      k.bar([-0.02, -0.01, 0.1], [-0.2, -0.03, 0.07], 0.007, 0.006, '#c3c7c2', true);
      k.ball(0.017, [-0.21, -0.03, 0.068], '#151515');
      k.bar([0.02, 0.01, 0.07], [0.15, 0.03, 0.06], 0.004, 0.004, '#c3c7c2', true);
    });
    // One single round speedometer in a small black pod; no rev counter
    k.at([0.32, 0.868, 0.468], [0.32, 0, 0], () => {
      k.slab(0.22, 0.12, 0.04, 0.035, [0, 0, 0.024], '#1c1d1d');
      dials.dial('speed', 0.035, 0, 0.05, '#c3c7c2');
      dials.dial('auxA', -0.065, 0, 0.026, '#c3c7c2');
      k.hood(0.21, 0.105, 0.06, 0.01, '#1c1d1d');
    });
    // Switches, radio, ashtray on the flat metal face
    k.onDash(s.dash, 0.14, 0.81, 0, () => {
      for (const x of [0.03, 0, -0.03]) k.disc(0.008, 0.022, [x, 0, -0.01], '#1a1a1a');
    });
    k.onDash(s.dash, -0.04, 0.812, 0, () => {
      k.slab(0.21, 0.076, 0.012, 0.004, [0, 0, 0], '#c3c7c2', [0, 0, 0], true);
      k.decal('radio', 0.196, 0.066, [0, 0, -0.008]);
    });
    k.onDash(s.dash, -0.4, 0.812, 0, () => {
      k.slab(0.36, 0.07, 0.006, 0.004, [0, 0, 0], '#b4b8ae');
      k.box([0.3, 0.005, 0.006], [0, 0.018, -0.004], '#8b8f86');
      k.box([0.3, 0.005, 0.006], [0, -0.018, -0.004], '#8b8f86');
    });
    // Parcel shelf under the dash
    k.box([1.37, 0.012, 0.2], [0, 0.63, 0.55], '#3a3836');
    k.box([1.37, 0.05, 0.01], [0, 0.65, 0.45], '#3a3836');
    for (const x of [0.33, -0.33]) k.at([x, 0.42, -0.2], [0, 0, 0], () => k.seat(0.48, '#8a6a48', '#a58a63', false));
    k.at([0, 0.42, -0.98], [0, 0, 0], () => k.seat(1.14, '#8a6a48', '#a58a63', false, 0.44));
    for (const sx of [1, -1]) {
      k.slab(0.8, 0.34, 0.012, 0.02, [sx * 0.695, 0.63, 0.02], '#8f5a35', [0, (sx * Math.PI) / 2, 0]);
      k.box([0.02, 0.012, 0.8], [sx * 0.69, 0.81, 0.02], '#c3c7c2', [0, 0, 0], true);
      k.bar([sx * 0.685, 0.6, 0.2], [sx * 0.655, 0.6, 0.2], 0.012, 0.012, '#c3c7c2', true);
      k.bar([sx * 0.655, 0.6, 0.2], [sx * 0.65, 0.66, 0.17], 0.006, 0.006, '#c3c7c2', true);
    }
  },
};

const MINI: CockpitSpec = {
  eye: [0.35, 1.13, -0.24],
  scale: [1, 1, 1],
  wheel: {
    pos: [0.35, 0.825, 0.22], tilt: 0.38, radius: 0.18, tube: 0.0175, rim: '#141517',
    spokes: [[2, 0.05, 0.035], [178, 0.05, 0.035], [-90, 0.05, 0.05]], spokeColor: '#c3c8ce', metalSpokes: true,
    hub: { w: 0.125, h: 0.12, r: 0.058, color: '#17181a' }, badgeR: 0.03,
  },
  dash: {
    halfWidth: 0.675, faceFrom: 3, cowlBend: 0.2, faceBend: 0.05,
    points: [
      { z: 0.86, y: 0.89, color: '#1b1c1f' },
      { z: 0.68, y: 0.915, color: '#1b1c1f' },
      { z: 0.55, y: 0.91, color: '#1b1c1f' },
      { z: 0.515, y: 0.885, color: '#c0c5cb' },
      { z: 0.505, y: 0.79, color: '#1b1c1f' },
      { z: 0.5, y: 0.7, color: '#17181a' },
      { z: 0.58, y: 0.56, color: '#17181a' },
    ],
  },
  scuttle: { z: 0.98, y: 0.875, dz: 0.16, dy: 0.015 },
  art: {
    dial: { face: '#e6e3d8', ink: '#17181a', red: '#d0281e' },
    maxSpeed: 240, speedStep: 20, maxRpm: 8, redFrom: 6.5,
    radio: { face: '#17181a', lcd: '#1d0c05', text: '#ff8a2a', lines: ['BOOST CD', 'FM  99.3'] },
    climate: { face: '#1b1c1f', ink: '#d7dbe0' },
    badge: 'mini',
  },
  shell: {
    cut: [
      [-0.63, 0.63, 0.62, 1.12, 0.02, 0.93],
      [-0.63, 0.63, 0.25, 0.64, 0.3, 0.8],
      [-0.16, 0.16, 0.3, 0.9, -0.2, 0.6],
      [-0.2, 0.2, 1.06, 1.33, 0.15, 0.6],
    ],
    doorMirror: [0.7, 1.1, 0.84, 1.03, 0.2, 0.45],
    trim: /cor_007|int_rieur|^interior|carrosserie_plas/i,
    beltY: 0.95, floorY: 0.36, liner: '#b9b7b0', door: '#1f2023', doorInsert: '#8d9298', carpet: '#121315',
    seatX: 0.56, seat: '#1b1c1f', seatInsert: '#7d1f1b',
  },
  mirrors: {
    center: { pos: [0.0, 1.17, 0.34], w: 0.2, h: 0.055, yaw: -0.3 },
    left: { pos: [0.84, 0.95, 0.38], w: 0.15, h: 0.1, yaw: 0.3 },
    right: { pos: [-0.82, 0.965, 0.64], w: 0.15, h: 0.1, yaw: -0.4 },
    color: '#17181a',
  },
  needle: '#d0281e',
  build: (k, dials, s) => {
    footwell(k, s.dash, 0.36, -0.1, { w: 0.2, y: 0.52, color: '#17181a' }, '#121315');
    column(k, s.wheel, '#17181a');
    // The Mini's centrepiece: a dinner-plate speedometer in the middle of the dash
    k.at([0, 0.885, 0.49], [0.16, 0, 0], () => {
      k.disc(0.128, 0.09, [0, 0, 0.045], '#1b1c1f', false, 0.132, 32);
      k.ring(0.118, 0.011, [0, 0, -0.004], '#d3d7dc', true, Math.PI * 2, 40);
      dials.dial('speed', 0, 0, 0.11);
      dials.dial('auxA', 0.04, -0.045, 0.019);
      dials.dial('auxB', -0.04, -0.045, 0.019);
    });
    // Rev counter alone on the steering column
    k.at([0.35, 0.885, 0.385], [0.36, 0, 0], () => {
      k.disc(0.056, 0.06, [0, 0, 0.032], '#1b1c1f', false, 0.05);
      k.ring(0.053, 0.006, [0, 0, -0.002], '#d3d7dc');
      dials.dial('rpm', 0, 0, 0.049);
    });
    k.bar([0.35, 0.85, 0.43], [0.35, 0.8, 0.38], 0.02, 0.026, '#17181a');
    // Slim stack between two exposed silver struts, toggle switches with guards at the bottom
    k.at([0, 0.665, 0.47], [0.06, 0, 0], () => {
      k.slab(0.2, 0.21, 0.08, 0.015, [0, 0, 0.045], '#17181a');
      k.at([0, 0, -0.0], [0, 0, 0], () => radioAndClimate(k, 0.175, 0.098, '#1c1d20', '#c3c8ce', 0.008, 0.017));
      for (let i = -2; i <= 2; i++) {
        k.bar([i * 0.032, -0.082, 0], [i * 0.032, -0.088, -0.022], 0.005, 0.004, '#d3d7dc', true);
        k.ring(0.013, 0.0022, [i * 0.032 + 0.016, -0.084, -0.008], '#d3d7dc', true, Math.PI, 10);
      }
    });
    for (const x of [0.125, -0.125]) k.bar([x, 0.79, 0.49], [x * 0.9, 0.5, 0.4], 0.013, 0.013, '#c3c8ce', true);
    for (const x of [0.59, -0.59]) k.onDash(s.dash, x, 0.838, 0, () => k.at([0, 0, -0.01], [0, 0, 0], () => k.roundVent(0.044, '#d3d7dc')));
    k.at([0, 0.52, 0.16], [0, 0, 0], () => k.shifter(0.15, '#c3c8ce', true));
    k.at([0.0, 0.53, -0.08], [0, 0, 0], () => k.handbrake(0.2, '#17181a'));
    doors(k, 0.655, 0.7, 0.14, '#c3c8ce', '#d3d7dc');
  },
};

const F11: CockpitSpec = {
  eye: [0.38, 1.21, -0.1],
  scale: [1, 1, 1],
  wheel: {
    pos: [0.38, 0.9, 0.38], tilt: 0.38, radius: 0.186, tube: 0.019, rim: '#141517',
    spokes: [[6, 0.055, 0.04], [174, 0.055, 0.04], [-90, 0.06, 0.05]], spokeColor: '#1d1e21',
    hub: { w: 0.145, h: 0.13, r: 0.06, color: '#1a1b1e' }, badgeR: 0.028,
  },
  dash: {
    halfWidth: 0.75, faceFrom: 3, cowlBend: 0.1, faceBend: 0.05,
    points: [
      { z: 1.01, y: 0.985, color: BLACK },
      { z: 0.85, y: 1.005, color: BLACK },
      { z: 0.69, y: 1.0, color: BLACK },
      { z: 0.645, y: 0.97, color: '#222327' },
      { z: 0.63, y: 0.9, color: '#6b4a2f' },
      { z: 0.615, y: 0.86, color: '#aeb3ba' },
      { z: 0.613, y: 0.852, color: '#1d1e21' },
      { z: 0.61, y: 0.74, color: '#b6ab97' },
      { z: 0.7, y: 0.58, color: '#b6ab97' },
    ],
  },
  scuttle: { z: 1.16, y: 1.02, dz: 0.06, dy: 0.01 },
  art: {
    dial: { face: '#08090b', ink: '#f2f3f5', accent: '#3a3d42', red: '#e23a2a' },
    maxSpeed: 260, speedStep: 20, maxRpm: 6, redFrom: 5,
    radio: { face: '#141517', lcd: '#160b05', text: '#ff8a1f', lines: ['BOGDAN FM', 'DISCO  POLO'] },
    climate: { face: '#17181a', ink: '#ff9a3c' },
    badge: 'bmw',
    screen: { bg: '#12304f', ink: '#ffb04a', text: 'Tor Krzywa 98 km' },
  },
  shell: {
    cut: [
      [-0.7, 0.7, 0.68, 1.18, 0.24, 1.05],
      [-0.7, 0.7, 0.3, 0.7, 0.5, 1.05],
      [-0.17, 0.17, 0.4, 0.95, -0.1, 0.7],
      // Torn headliner edge, pillar seals and door hinges, covered by plain trim in build()
      [-0.86, 0.86, 1.17, 1.425, 0.0, 0.8],
      [0.55, 0.86, 1.03, 1.3, 0.3, 0.95],
      [-0.86, -0.55, 1.03, 1.3, 0.3, 0.95],
      [0.6, 0.86, 0.36, 1.0, 0.45, 1.0],
      [-0.86, -0.6, 0.36, 1.0, 0.45, 1.0],
    ],
    doorMirror: [0.86, 1.2, 0.95, 1.2, 0.38, 0.8],
    trim: /interior_second|interior_third|bmw_gray|bmw_white/i,
    beltY: 1.03, floorY: 0.38, liner: '#c9c4b8', door: '#b6ab97', doorInsert: '#1f2023', carpet: '#1a1b1d',
    seatX: 0.62, seat: '#b6ab97', seatInsert: '#a3977f',
  },
  mirrors: {
    center: { pos: [0.0, 1.245, 0.47], w: 0.23, h: 0.06, yaw: -0.3 },
    left: { pos: [0.96, 1.06, 0.58], w: 0.17, h: 0.11, yaw: 0.3 },
    right: { pos: [-0.92, 1.075, 0.88], w: 0.17, h: 0.11, yaw: -0.4 },
    color: '#141517',
  },
  needle: '#ff5a2a',
  build: (k, dials, s) => {
    footwell(k, s.dash, 0.37, 0.05, { w: 0.28, y: 0.7, color: '#1a1b1e' }, '#1a1b1d');
    column(k, s.wheel, DARK);
    k.at([0.38, 0.945, 0.605], [0.34, 0, 0], () => {
      k.slab(0.37, 0.13, 0.01, 0.04, [0, 0, 0.006], '#08090b');
      dials.dial('speed', 0.068, 0.002, 0.058, '#7f858c');
      dials.dial('rpm', -0.068, 0.002, 0.058, '#7f858c');
      dials.dial('auxA', 0.155, -0.012, 0.024, '#7f858c');
      dials.dial('auxB', -0.155, -0.012, 0.024, '#7f858c');
      k.hood(0.375, 0.118, 0.15, 0.016, BLACK);
    });
    // Wide navigation screen under its own brow, on a stack turned slightly to the driver
    k.at([-0.02, 1.04, 0.665], [0.12, -0.12, 0], () => {
      k.slab(0.3, 0.115, 0.05, 0.02, [0, 0, 0.026], '#141517');
      k.decal('screen', 0.27, 0.094, [0, 0, -0.002]);
    });
    k.at([0, 0.8, 0.585], [0.1, -0.12, 0], () => {
      k.slab(0.3, 0.24, 0.1, 0.02, [0, 0, 0.045], '#1b1c1f');
      for (const x of [0.068, -0.068]) k.at([x, 0.09, -0.008], [0, 0, 0], () => k.slotVent(0.115, 0.045, '#101113'));
      k.at([0, 0, -0.008], [0, 0, 0], () => radioAndClimate(k, 0.23, 0.052, '#1c1d20', '#aeb3ba'));
    });
    for (const x of [0.66, -0.65]) k.onDash(s.dash, x, 0.94, 0, () => k.slotVent(0.12, 0.045, '#101113'));
    k.onDash(s.dash, -0.42, 0.79, 0, () => k.slab(0.4, 0.085, 0.008, 0.012, [0, 0, 0], '#222327'));
    // Joystick-style selector and the iDrive knob
    k.at([0.045, 0.7, 0.3], [0, 0, 0], () => {
      k.bar([0, 0, 0], [0, 0.07, 0.01], 0.014, 0.018, '#141517');
      k.ball(0.024, [0, 0.09, 0.01], '#141517', false, [0.9, 1.3, 1.1]);
    });
    k.at([-0.05, 0.705, 0.22], [-Math.PI / 2, 0, 0], () => k.disc(0.03, 0.03, [0, 0, 0], '#aeb3ba', true));
    k.slab(0.24, 0.3, 0.1, 0.04, [0, 0.73, -0.16], '#b6ab97', [Math.PI / 2, 0, 0]);
    // The model ships without seats or a floor: two armchairs, a bench, carpet and the load cover
    const leather = '#b6ab97';
    k.box([1.5, 0.02, 1.3], [0, 0.37, -0.58], '#1a1b1d');
    for (const sx of [1, -1]) {
      k.slab(0.5, 0.52, 0.15, 0.08, [sx * 0.41, 0.52, -0.02], leather, [Math.PI / 2 - 0.1, 0, 0]);
      k.slab(0.5, 0.66, 0.13, 0.1, [sx * 0.41, 0.84, -0.4], leather, [-0.24, 0, 0]);
      k.slab(0.27, 0.17, 0.09, 0.05, [sx * 0.41, 1.21, -0.49], leather, [-0.15, 0, 0]);
    }
    k.slab(1.36, 0.46, 0.16, 0.06, [0, 0.52, -0.92], leather, [Math.PI / 2 - 0.1, 0, 0]);
    k.slab(1.36, 0.6, 0.12, 0.08, [0, 0.8, -1.2], leather, [-0.3, 0, 0]);
    k.box([1.3, 0.02, 0.85], [0, 0.98, -1.7], '#1f2023');
    // The model's own headliner, seals and door cards are torn: cover them
    trimTube(k, [
      [0.725, 0.99, 0.87], [0.7, 1.15, 0.57], [0.655, 1.28, 0.34], [0.615, 1.36, 0.12], [0.59, 1.385, -0.2], [0.585, 1.385, -1.05],
    ], 0.04, '#a9a498', true);
    trimTube(k, [[0.655, 1.285, 0.34], [0.4, 1.35, 0.35], [0, 1.37, 0.36], [-0.4, 1.35, 0.35], [-0.655, 1.285, 0.34]], 0.03, '#a9a498');
    k.box([1.22, 0.02, 1.32], [0, 1.4, -0.47], '#c9c4b8');
    k.box([1.24, 0.02, 0.24], [0, 1.39, 0.27], '#c9c4b8', [0.09, 0, 0]);
    trimTube(k, [[0.765, 1.0, 0.86], [0.775, 1.03, -0.24]], 0.032, '#1f2023', true);
    for (const sx of [1, -1]) {
      k.slab(1.1, 0.3, 0.02, 0.02, [sx * 0.752, 0.86, 0.3], '#26272b', [0, (sx * Math.PI) / 2, 0]);
      k.slab(1.1, 0.34, 0.02, 0.02, [sx * 0.75, 0.56, 0.3], '#b6ab97', [0, (sx * Math.PI) / 2, 0]);
      k.slab(1.0, 0.022, 0.01, 0.006, [sx * 0.74, 0.935, 0.3], '#6b4a2f', [0, (sx * Math.PI) / 2, 0]);
    }
    doors(k, 0.735, 0.84, 0.25, '#1f2023', '#c3c8ce');
  },
};

/** Sits high over a wide, straight dash with a walnut strip; the cabin around it is our own model (scripts/build-range-rover-p38.mjs) */
const P38: CockpitSpec = {
  eye: [0.39, 1.5, -0.08],
  scale: [1, 1, 1],
  wheel: {
    pos: [0.39, 1.17, 0.38], tilt: 0.42, radius: 0.195, tube: 0.0165, rim: '#18191b',
    spokes: [[12, 0.05, 0.04], [168, 0.05, 0.04], [-62, 0.04, 0.034], [-118, 0.04, 0.034]], spokeColor: '#222326',
    hub: { w: 0.17, h: 0.13, r: 0.045, color: '#232427' }, badgeR: 0.03,
  },
  dash: {
    halfWidth: 0.84, faceFrom: 3, cowlBend: 0.07, faceBend: 0.02,
    points: [
      { z: 0.9, y: 1.13, color: '#2a2928' },
      { z: 0.8, y: 1.16, color: '#2a2928' },
      { z: 0.64, y: 1.16, color: '#2a2928' },
      { z: 0.6, y: 1.13, color: '#2f2e2d' },
      { z: 0.595, y: 1.07, color: '#2f2e2d' },
      { z: 0.57, y: 1.0, color: '#a39779' },
      { z: 0.58, y: 0.9, color: '#a39779' },
      { z: 0.64, y: 0.78, color: '#8d8268' },
    ],
  },
  scuttle: { z: 0.97, y: 1.145, dz: 0.08, dy: 0.02 },
  art: {
    dial: { face: '#0e0f11', ink: '#eef0ee', red: '#e2402c' },
    maxSpeed: 220, speedStep: 20, maxRpm: 6, redFrom: 4.8,
    radio: { face: '#1b1c1f', lcd: '#10200f', text: '#8dff7a', lines: ['FM 98.8', 'RDS  TAPE'] },
    climate: { face: '#1d1e21', ink: '#dfe6df' },
    badge: 'landrover',
  },
  shell: {
    // Only the simple dash and steering wheel seen from outside
    cut: [
      [-0.842, 0.842, 0.66, 1.15, 0.5, 0.93],
      [0.16, 0.62, 1.0, 1.4, 0.2, 0.62],
      [-0.14, 0.14, 0.61, 0.88, -0.3, 0.8],
    ],
    doorMirror: [0.905, 1.14, 1.15, 1.34, 0.55, 0.77],
    trim: /^interior/i,
    beltY: 1.16, floorY: 0.63, liner: '#d3cbb8', door: '#b8ad98', doorInsert: '#9c9075', carpet: '#232426',
    seatX: 0.7, seat: '#c2b498', seatInsert: '#b5a688',
  },
  mirrors: {
    center: { pos: [0.0, 1.62, 0.36], w: 0.23, h: 0.065, yaw: -0.3 },
    left: { pos: [1.0, 1.25, 0.63], w: 0.17, h: 0.18, yaw: 0.3 },
    right: { pos: [-1.0, 1.25, 0.66], w: 0.17, h: 0.18, yaw: -0.4 },
    color: '#17181a',
  },
  needle: '#ff5a36',
  build: (k, dials, s) => {
    footwell(k, s.dash, 0.62, 0.1, { w: 0.26, y: 0.86, color: '#2b2c30' }, '#232426');
    column(k, s.wheel, '#222326');
    // Walnut strip across the passenger side and around the lever
    k.onDash(s.dash, -0.48, 1.035, 0, () => k.slab(0.62, 0.034, 0.012, 0.012, [0, 0, -0.002], '#5b3219'));
    k.at([0.01, 0.862, 0.2], [0, 0, 0], () => k.slab(0.2, 0.012, 0.36, 0.005, [0, 0, 0], '#5b3219'));
    // Square binnacle: speed and revs side by side, fuel and temperature between the doors
    k.at([0.39, 1.165, 0.575], [0.3, 0, 0], () => {
      k.slab(0.38, 0.135, 0.01, 0.02, [0, 0, 0.006], '#0e0f11');
      dials.dial('rpm', 0.062, 0.004, 0.054, '#6f757b');
      dials.dial('speed', -0.062, 0.004, 0.054, '#6f757b');
      dials.dial('auxA', 0.152, -0.012, 0.026, '#6f757b');
      dials.dial('auxB', -0.152, -0.012, 0.026, '#6f757b');
      k.hood(0.385, 0.125, 0.13, 0.016, '#26272a');
    });
    // Upright stack with square vents, radio and three knobs
    k.at([0, 0.995, 0.55], [0.08, 0, 0], () => {
      k.slab(0.27, 0.33, 0.1, 0.012, [0, 0, 0.045], '#1c1d20');
      for (const x of [0.063, -0.063]) k.at([x, 0.115, -0.01], [0, 0, 0], () => k.slotVent(0.11, 0.06, '#26272a'));
      k.at([0, 0, -0.008], [0, 0, 0], () => radioAndClimate(k, 0.23, 0.066, '#26272a', '#8f959c', 0.014, 0.026));
    });
    for (const x of [0.72, -0.72]) k.onDash(s.dash, x, 1.1, 0, () => k.slotVent(0.13, 0.055, '#26272a'));
    // Passenger grab handle across the flat dash, glovebox below
    k.onDash(s.dash, -0.42, 1.09, 0, () => {
      k.slab(0.36, 0.03, 0.02, 0.01, [0, 0, -0.03], '#17181a');
      for (const x of [0.17, -0.17]) k.slab(0.024, 0.03, 0.04, 0.006, [x, 0, -0.015], '#17181a');
    });
    k.onDash(s.dash, -0.42, 0.94, 0, () => {
      k.slab(0.42, 0.1, 0.01, 0.01, [0, 0, 0], '#38393d');
      k.slab(0.08, 0.02, 0.01, 0.006, [0, 0.03, -0.007], '#17181a');
    });
    // Main lever and the short transfer-box lever next to it
    k.at([0, 0.86, 0.3], [0, 0, 0], () => k.shifter(0.17, '#1c1d1f', false));
    k.at([0.07, 0.86, 0.16], [0, 0, 0], () => k.shifter(0.09, '#1c1d1f', false));
    k.at([-0.06, 0.86, 0.04], [0, 0, 0], () => k.handbrake(0.2, '#26272a'));
    // Round off the joint between windscreen and door lining
    trimTube(k, [[0.86, 1.09, 0.88], [0.71, 1.75, 0.27]], 0.02, '#d3cbb8', true);
    doors(k, 0.86, 1.0, 0.25, '#5b3219', '#c3c8ce');
  },
};

/** Square-cut black dash of the FC: rev counter in the middle, everything turned to the driver */
const RX7_FC: CockpitSpec = {
  eye: [0.37, 1.06, -0.25],
  scale: [1, 1, 1],
  wheel: {
    pos: [0.37, 0.765, 0.18], tilt: 0.34, radius: 0.182, tube: 0.0165, rim: '#151618',
    spokes: [[-14, 0.05, 0.042], [194, 0.05, 0.042], [-90, 0.05, 0.045]], spokeColor: '#1b1c1f',
    hub: { w: 0.15, h: 0.11, r: 0.03, color: '#1d1e21' }, badgeR: 0.022,
  },
  dash: {
    halfWidth: 0.73, faceFrom: 3, cowlBend: 0.14, faceBend: 0.03,
    points: [
      { z: 0.7, y: 0.85, color: BLACK },
      { z: 0.54, y: 0.868, color: BLACK },
      { z: 0.4, y: 0.862, color: BLACK },
      { z: 0.36, y: 0.838, color: '#232428' },
      { z: 0.37, y: 0.72, color: DARK },
      { z: 0.33, y: 0.67, color: '#26272b' },
      { z: 0.36, y: 0.56, color: DARK },
      { z: 0.42, y: 0.46, color: DARK },
    ],
  },
  scuttle: { z: 0.8, y: 0.885, dz: 0.13, dy: 0.02 },
  art: {
    dial: { face: '#0c0d0f', ink: '#f0ede2', red: '#e23a2a' },
    maxSpeed: 260, speedStep: 20, maxRpm: 9, redFrom: 7.5,
    radio: { face: '#17181a', lcd: '#0b1a12', text: '#7dffb0', lines: ['FM 91.0', 'TAPE  EQ'] },
    climate: { face: '#191a1d', ink: '#e8eaed' },
    badge: 'mazda',
  },
  shell: {
    cut: [
      [-0.735, 0.735, 0.42, 0.86, 0.13, 0.76],
      [0.15, 0.6, 0.5, 0.96, 0.13, 0.5],
      [-0.125, 0.125, 0.25, 0.6, -0.52, 0.52],
    ],
    doorMirror: [0.76, 1.03, 0.86, 1.03, 0.33, 0.5],
    trim: /^interior/i,
    beltY: 0.88, floorY: 0.25, liner: '#33343a', door: '#1f2023', doorInsert: '#2d2e33', carpet: '#111214',
    seatX: 0.64, seat: '#1f2023', seatInsert: '#33353b',
  },
  mirrors: {
    center: { pos: [0, 1.125, 0.1], w: 0.21, h: 0.055, yaw: -0.3 },
    left: { pos: [0.89, 0.935, 0.38], w: 0.16, h: 0.095, yaw: 0.3 },
    right: { pos: [-0.87, 0.935, 0.46], w: 0.16, h: 0.095, yaw: -0.4 },
    color: '#1a1b1d',
  },
  needle: '#ff5a2a',
  build: (k, dials, s) => {
    footwell(k, s.dash, 0.25, -0.2, { w: 0.24, y: 0.52, color: '#1c1d20' }, '#111214');
    column(k, s.wheel, DARK);
    // Boxy binnacle: large rev counter in the centre, speed beside it, small gauges on the other side
    k.at([0.37, 0.845, 0.345], [0.3, 0, 0], () => {
      k.slab(0.37, 0.14, 0.01, 0.02, [0, 0, 0.006], '#0e0f11');
      dials.dial('rpm', 0, 0.006, 0.06, '#5e646b');
      dials.dial('speed', -0.112, 0.002, 0.048, '#5e646b');
      dials.dial('auxA', 0.094, 0.028, 0.025, '#5e646b');
      dials.dial('auxB', 0.1, -0.03, 0.025, '#5e646b');
      dials.dial('auxB', 0.152, 0.004, 0.022, '#5e646b');
      k.hood(0.38, 0.125, 0.14, 0.02, BLACK);
      // Switch pods on both sides of the binnacle
      for (const x of [0.215, -0.215]) k.slab(0.045, 0.075, 0.09, 0.012, [x, -0.012, 0.01], '#26272b');
    });
    // Upright centre stack: two square vents, clock, radio and climate
    k.at([0, 0.7, 0.325], [0.12, 0, 0], () => {
      k.slab(0.24, 0.3, 0.09, 0.012, [0, -0.02, 0.04], '#1d1e21');
      for (const x of [0.055, -0.055]) k.at([x, 0.094, -0.008], [0, 0, 0], () => k.slotVent(0.095, 0.05, '#26272b'));
      k.at([0, 0, -0.008], [0, 0, 0], () => radioAndClimate(k, 0.205, 0.052, '#1a1b1e', undefined, 0.01, 0.018));
    });
    for (const x of [0.655, -0.655]) k.onDash(s.dash, x, 0.785, 0, () => k.slotVent(0.09, 0.05, '#26272b'));
    // Glovebox and the seam above it
    k.onDash(s.dash, -0.4, 0.62, 0, () => {
      k.slab(0.42, 0.1, 0.01, 0.012, [0, 0, 0], '#2b2c30');
      k.slab(0.09, 0.02, 0.012, 0.006, [0, 0.03, -0.006], '#141517');
    });
    k.onDash(s.dash, -0.4, 0.79, 0, () => k.box([0.44, 0.006, 0.01], [0, 0, 0], '#141517'));
    k.at([0, 0.52, 0.1], [0, 0, 0], () => k.shifter(0.13, '#1a1b1e', false));
    k.at([0.07, 0.53, -0.08], [0, 0, 0], () => k.handbrake(0.2, '#1a1b1e'));
    doors(k, 0.755, 0.68, 0, '#26272b', '#8f959c', false);
  },
};

/** Wide, low cabin of the Z32: the dash flows into the doors, switch pods stand on both sides of the dials */
const Z32: CockpitSpec = {
  eye: [0.385, 1.045, -0.24],
  scale: [1, 1, 1],
  wheel: {
    pos: [0.385, 0.755, 0.2], tilt: 0.36, radius: 0.184, tube: 0.017, rim: '#17181b',
    spokes: [[2, 0.05, 0.045], [178, 0.05, 0.045], [-62, 0.05, 0.034], [-118, 0.05, 0.034]], spokeColor: '#1d1e22',
    hub: { w: 0.17, h: 0.12, r: 0.045, color: '#202125' }, badgeR: 0.02,
  },
  dash: {
    halfWidth: 0.76, faceFrom: 3, cowlBend: 0.17, faceBend: 0.09,
    points: [
      { z: 0.78, y: 0.83, color: BLACK },
      { z: 0.6, y: 0.85, color: BLACK },
      { z: 0.45, y: 0.835, color: BLACK },
      { z: 0.385, y: 0.795, color: '#26272b' },
      { z: 0.37, y: 0.7, color: '#2b2c31' },
      { z: 0.35, y: 0.63, color: '#2b2c31' },
      { z: 0.39, y: 0.53, color: DARK },
      { z: 0.46, y: 0.44, color: DARK },
    ],
  },
  scuttle: { z: 0.88, y: 0.868, dz: 0.16, dy: 0.02 },
  art: {
    dial: { face: '#0b0c0e', ink: '#f2f3f4', red: '#e2362c' },
    maxSpeed: 280, speedStep: 20, maxRpm: 9, redFrom: 7,
    radio: { face: '#17181b', lcd: '#1b0f05', text: '#ffb04a', lines: ['BOSE FM', '101.4'] },
    climate: { face: '#1a1b1e', ink: '#e8eaed' },
    badge: 'nissan',
  },
  shell: {
    cut: [
      [-0.72, 0.72, 0.4, 0.86, 0.17, 0.8],
      [0.16, 0.61, 0.5, 0.95, 0.15, 0.52],
      [-0.125, 0.125, 0.25, 0.62, -0.52, 0.54],
    ],
    doorMirror: [0.8, 1.06, 0.85, 1.02, 0.38, 0.55],
    trim: /^interior/i,
    beltY: 0.86, floorY: 0.25, liner: '#3a3b41', door: '#222327', doorInsert: '#3a3b42', carpet: '#121315',
    seatX: 0.66, seat: '#222327', seatInsert: '#3b3c43',
  },
  mirrors: {
    center: { pos: [0, 1.11, 0.12], w: 0.21, h: 0.055, yaw: -0.3 },
    left: { pos: [0.93, 0.925, 0.43], w: 0.155, h: 0.09, yaw: 0.3 },
    right: { pos: [-0.91, 0.925, 0.5], w: 0.155, h: 0.09, yaw: -0.4 },
    color: '#1a1b1d',
  },
  needle: '#ff7a2a',
  build: (k, dials, s) => {
    footwell(k, s.dash, 0.25, -0.2, { w: 0.24, y: 0.52, color: '#1d1e22' }, '#121315');
    column(k, s.wheel, DARK);
    // Oval binnacle: two equal dials, small gauges outside, the famous switch pods beside it
    k.at([0.385, 0.828, 0.36], [0.32, 0, 0], () => {
      k.slab(0.36, 0.13, 0.01, 0.045, [0, 0, 0.006], '#0d0e10');
      dials.dial('speed', 0.06, 0.004, 0.056, '#4c5157');
      dials.dial('rpm', -0.06, 0.004, 0.056, '#4c5157');
      dials.dial('auxA', 0.147, 0.002, 0.026, '#4c5157');
      dials.dial('auxB', -0.147, 0.002, 0.026, '#4c5157');
      k.hood(0.38, 0.125, 0.13, 0.05, BLACK);
      for (const x of [0.222, -0.222]) {
        k.slab(0.055, 0.085, 0.1, 0.018, [x, -0.02, -0.01], '#2b2c31');
        for (const y of [0.002, -0.022, -0.046]) k.slab(0.036, 0.014, 0.008, 0.004, [x, y, -0.064], '#17181b');
      }
    });
    // Centre console leans to the driver: vents on top, climate, radio
    k.at([0, 0.685, 0.33], [0.2, 0, 0], () => {
      k.slab(0.25, 0.31, 0.09, 0.03, [0, -0.02, 0.045], '#1f2024');
      for (const x of [0.057, -0.057]) k.at([x, 0.09, -0.006], [0, 0, 0], () => k.slotVent(0.1, 0.045, '#26272b'));
      k.at([0, 0, -0.006], [0, 0, 0], () => radioAndClimate(k, 0.205, 0.05, '#1b1c20', undefined, 0.008, 0.02));
    });
    for (const x of [0.67, -0.67]) k.onDash(s.dash, x, 0.755, 0, () => k.slotVent(0.1, 0.045, '#26272b'));
    k.onDash(s.dash, -0.42, 0.6, 0, () => {
      k.slab(0.42, 0.09, 0.01, 0.02, [0, 0, 0], '#303137');
      k.slab(0.08, 0.018, 0.012, 0.006, [0, 0.026, -0.006], '#141517');
    });
    k.at([0, 0.53, 0.1], [0, 0, 0], () => k.shifter(0.12, '#1a1b1e', false));
    k.at([0.07, 0.54, -0.1], [0, 0, 0], () => k.handbrake(0.2, '#1a1b1e'));
    doors(k, 0.785, 0.67, 0, '#2b2c31', '#8f959c', false);
  },
};

/** Early-eighties cabin of the 929: a tall slab of a dash, square hooded dials, brown trim */
const HB929: CockpitSpec = {
  eye: [0.37, 1.13, -0.2],
  scale: [1, 1, 1],
  wheel: {
    pos: [0.37, 0.81, 0.26], tilt: 0.38, radius: 0.19, tube: 0.0145, rim: '#241d19',
    spokes: [[-8, 0.06, 0.05], [188, 0.06, 0.05]], spokeColor: '#2c2420',
    hub: { w: 0.2, h: 0.085, r: 0.014, color: '#2f2621' }, badgeR: 0.02,
  },
  dash: {
    halfWidth: 0.735, faceFrom: 3, cowlBend: 0.08, faceBend: 0.03,
    points: [
      { z: 0.83, y: 0.86, color: '#2a211c' },
      { z: 0.66, y: 0.88, color: '#2a211c' },
      { z: 0.52, y: 0.875, color: '#2a211c' },
      { z: 0.475, y: 0.85, color: '#3a2e27' },
      { z: 0.465, y: 0.76, color: '#46382f' },
      { z: 0.46, y: 0.67, color: '#46382f' },
      { z: 0.49, y: 0.56, color: '#2f2621' },
      { z: 0.55, y: 0.47, color: '#2f2621' },
    ],
  },
  scuttle: { z: 0.9, y: 0.893, dz: 0.13, dy: 0.02 },
  art: {
    dial: { face: '#0d0c0b', ink: '#f1ead8', red: '#e2502a' },
    maxSpeed: 220, speedStep: 20, maxRpm: 8, redFrom: 6,
    radio: { face: '#1a1715', lcd: '#1c1206', text: '#ffbf5a', lines: ['FM 88.4', 'STEREO'] },
    climate: { face: '#1d1916', ink: '#e8e2d4' },
    badge: 'mazda',
  },
  shell: {
    cut: [
      [-0.7, 0.7, 0.45, 0.9, 0.24, 0.84],
      [0.15, 0.6, 0.55, 1.0, 0.2, 0.6],
      [-0.125, 0.125, 0.25, 0.6, -0.52, 0.62],
    ],
    doorMirror: [0.76, 1.03, 0.9, 1.08, 0.46, 0.64],
    trim: /^interior/i,
    beltY: 0.9, floorY: 0.26, liner: '#8d8272', door: '#3a2e27', doorInsert: '#6b5646', carpet: '#231b17',
    seatX: 0.64, seat: '#4c3c32', seatInsert: '#7a6350',
  },
  mirrors: {
    center: { pos: [0, 1.2, 0.2], w: 0.21, h: 0.055, yaw: -0.3 },
    left: { pos: [0.89, 0.985, 0.52], w: 0.155, h: 0.095, yaw: 0.3 },
    right: { pos: [-0.87, 0.985, 0.59], w: 0.155, h: 0.095, yaw: -0.4 },
    color: '#1a1b1d',
  },
  needle: '#ff6a2a',
  build: (k, dials, s) => {
    footwell(k, s.dash, 0.26, -0.15, { w: 0.24, y: 0.5, color: '#2f2621' }, '#231b17');
    column(k, s.wheel, '#2f2621');
    // One long square hood over the dials
    k.at([0.37, 0.868, 0.435], [0.24, 0, 0], () => {
      k.slab(0.4, 0.13, 0.01, 0.012, [0, 0, 0.006], '#12100f');
      dials.dial('speed', 0.072, 0.002, 0.055, '#5c5348');
      dials.dial('rpm', -0.058, 0.002, 0.055, '#5c5348');
      dials.dial('auxA', 0.163, 0.002, 0.026, '#5c5348');
      dials.dial('auxB', -0.153, 0.002, 0.026, '#5c5348');
      k.hood(0.42, 0.13, 0.12, 0.014, '#2a211c');
    });
    k.at([0, 0.73, 0.44], [0.1, 0, 0], () => {
      k.slab(0.24, 0.31, 0.09, 0.012, [0, -0.03, 0.045], '#2c2420');
      for (const x of [0.056, -0.056]) k.at([x, 0.085, -0.006], [0, 0, 0], () => k.slotVent(0.1, 0.05, '#2f2621'));
      k.at([0, -0.01, -0.006], [0, 0, 0], () => radioAndClimate(k, 0.2, 0.05, '#1f1a17', undefined, 0.008, 0.02));
    });
    for (const x of [0.655, -0.655]) k.onDash(s.dash, x, 0.8, 0, () => k.slotVent(0.1, 0.05, '#2f2621'));
    k.onDash(s.dash, -0.4, 0.65, 0, () => {
      k.slab(0.4, 0.13, 0.01, 0.008, [0, 0, 0], '#54443a');
      k.slab(0.07, 0.02, 0.012, 0.004, [0, 0.04, -0.006], '#14110f');
    });
    k.at([0, 0.5, 0.16], [0, 0, 0], () => k.shifter(0.17, '#241d19', false));
    k.at([0.07, 0.5, -0.08], [0, 0, 0], () => k.handbrake(0.21, '#241d19'));
    doors(k, 0.745, 0.7, 0, '#3a2e27', '#a59c8c', true);
  },
};
/** Low saloon with a chronograph for a speedometer and a bare metal gear knob; the cabin is our own model (scripts/build-lexus-is200.mjs) */
const IS200: CockpitSpec = {
  eye: [0.36, 1.14, -0.24],
  scale: [1, 1, 1],
  wheel: {
    pos: [0.36, 0.835, 0.27], tilt: 0.36, radius: 0.184, tube: 0.0175, rim: '#17181a',
    spokes: [[8, 0.05, 0.04], [172, 0.05, 0.04], [-90, 0.05, 0.045]], spokeColor: '#222327',
    hub: { w: 0.15, h: 0.13, r: 0.055, color: '#1c1d20' }, badgeR: 0.03,
  },
  dash: {
    halfWidth: 0.775, faceFrom: 3, cowlBend: 0.14, faceBend: 0.05,
    points: [
      { z: 0.95, y: 0.93, color: BLACK },
      { z: 0.78, y: 0.95, color: BLACK },
      { z: 0.6, y: 0.94, color: BLACK },
      { z: 0.545, y: 0.91, color: '#222327' },
      { z: 0.53, y: 0.83, color: '#222327' },
      { z: 0.525, y: 0.74, color: '#1b1c1f' },
      { z: 0.54, y: 0.66, color: '#1b1c1f' },
      { z: 0.62, y: 0.54, color: '#1b1c1f' },
    ],
  },
  scuttle: { z: 1.07, y: 0.945, dz: 0.15, dy: 0.015 },
  art: {
    dial: { face: '#d5d9de', ink: '#15171a', accent: '#8d949c', red: '#d3261c' },
    maxSpeed: 240, speedStep: 20, maxRpm: 8, redFrom: 6.6,
    radio: { face: '#1a1b1e', lcd: '#1b0d05', text: '#ff9a3c', lines: ['CD  TRACK 07', 'FM 107.9'] },
    climate: { face: '#1c1d20', ink: '#e8eaed' },
    badge: 'lexus',
  },
  shell: {
    // Only the simple dash, wheel and tunnel seen from outside
    cut: [
      [-0.76, 0.76, 0.54, 0.94, 0.4, 0.86],
      [0.16, 0.56, 0.66, 1.07, 0.24, 0.6],
      [-0.12, 0.12, 0.23, 0.52, -0.62, 0.67],
    ],
    doorMirror: [0.82, 1.1, 0.935, 1.1, 0.48, 0.66],
    trim: /^interior/i,
    beltY: 0.95, floorY: 0.27, liner: '#8d9095', door: '#26272b', doorInsert: '#34363b', carpet: '#141517',
    seatX: 0.64, seat: '#1f2023', seatInsert: '#2f3136',
  },
  mirrors: {
    center: { pos: [0.0, 1.265, 0.3], w: 0.22, h: 0.06, yaw: -0.3 },
    left: { pos: [0.915, 1.0, 0.53], w: 0.165, h: 0.1, yaw: 0.3 },
    right: { pos: [-0.915, 1.0, 0.56], w: 0.165, h: 0.1, yaw: -0.4 },
    color: '#17181a',
  },
  needle: '#e0301c',
  build: (k, dials, s) => {
    footwell(k, s.dash, 0.265, -0.1, { w: 0.23, y: 0.53, color: '#1a1b1e' }, '#141517');
    column(k, s.wheel, DARK);
    // The chronograph: one large watch face with small gauges set into it, rev counter beside it
    k.at([0.36, 0.89, 0.47], [0.32, 0, 0], () => {
      k.slab(0.32, 0.15, 0.01, 0.06, [0, 0, 0.006], '#0c0d0f');
      dials.dial('speed', 0.035, 0.002, 0.066, '#c9ced4');
      dials.dial('rpm', -0.085, -0.008, 0.046, '#c9ced4');
      k.at([0, 0, -0.0015], [0, 0, 0], () => {
        dials.dial('auxA', 0.055, -0.03, 0.015, '#8d949c');
        dials.dial('auxB', 0.015, -0.03, 0.015, '#8d949c');
      });
      k.hood(0.33, 0.14, 0.15, 0.015, BLACK);
    });
    // Upright stack: lidded box on top, vents, radio, three big round knobs
    k.at([0, 0.82, 0.5], [0.14, 0, 0], () => {
      k.slab(0.25, 0.28, 0.1, 0.02, [0, 0, 0.045], '#202125');
      for (const x of [0.058, -0.058]) k.at([x, 0.095, -0.01], [0, 0, 0], () => k.slotVent(0.1, 0.055, '#17181a'));
      k.at([0, 0, -0.008], [0, 0, 0], () => radioAndClimate(k, 0.215, 0.055, '#1a1b1e', '#c9ced4', 0.012, 0.024));
    });
    for (const x of [0.66, -0.66]) k.onDash(s.dash, x, 0.87, 0, () => k.at([0, 0, -0.008], [0, 0, 0], () => k.roundVent(0.036, '#aeb4bb')));
    k.onDash(s.dash, -0.38, 0.71, 0, () => k.slab(0.38, 0.1, 0.008, 0.014, [0, 0, 0], '#25262a'));
    // Drilled metal pedals and the famous metal ball of a gear knob
    for (const [px, pw] of [[0.38, 0.05], [0.27, 0.07], [0.49, 0.06]]) k.slab(pw, 0.075, 0.006, 0.008, [px, 0.445, 0.67], '#b9bfc6', [0.5, 0, 0], true);
    k.ring(0.052, 0.006, [0, 0.535, 0.24], '#b9bfc6');
    k.at([0, 0.53, 0.24], [0, 0, 0], () => k.shifter(0.13, '#d2d7dc', true));
    k.at([0.07, 0.54, 0.06], [0, 0, 0], () => k.handbrake(0.2, '#1a1b1e'));
    doors(k, 0.79, 0.72, 0.1, '#1b1c1f', '#c3c8ce');
  },
};

/** Low, airy cabin with the dash and seats of the mod itself; only the wheel, live dials and mirrors are ours */
const NSX: CockpitSpec = {
  eye: [0.337, 0.985, -0.2],
  scale: [1, 1, 1],
  wheel: {
    pos: [0.337, 0.7, 0.332], tilt: 0.33, radius: 0.175, tube: 0.0165, rim: '#141517',
    spokes: [[14, 0.05, 0.04], [166, 0.05, 0.04], [-55, 0.045, 0.034], [-125, 0.045, 0.034]], spokeColor: '#1a1b1e',
    hub: { w: 0.16, h: 0.13, r: 0.045, color: '#1c1d20' }, badgeR: 0.02,
  },
  ownDash: true,
  dash: { halfWidth: 0.72, faceFrom: 1, cowlBend: 0.1, faceBend: 0.05, points: [{ z: 0.9, y: 0.75, color: BLACK }, { z: 0.6, y: 0.6, color: BLACK }] },
  scuttle: { z: 1.0, y: 0.79, dz: 0.14, dy: 0.02 },
  art: {
    dial: { face: '#0b0c0e', ink: '#f2f3f4', red: '#e2362c' },
    maxSpeed: 300, speedStep: 20, maxRpm: 10, redFrom: 8,
    radio: { face: '#17181b', lcd: '#0a1410', text: '#7be3a0', lines: ['FM 98.8', 'BOSE'] },
    climate: { face: '#1a1b1e', ink: '#e8eaed' },
    badge: 'honda',
  },
  shell: {
    cut: [],
    // Live reflections lie right on the model's own mirrors
    doorMirror: [9, 9, 9, 9, 9, 9],
    // Keeps its own textures
    trim: /^$/,
    drop: /^(interior_steer|mirror_face)/i,
    beltY: 0.8, floorY: 0.22, liner: '#26272a', door: '#1c1d20', doorInsert: '#2a2b2f', carpet: '#111214',
    seatX: 0.62, seat: '#1b1c1f', seatInsert: '#2c2e33',
  },
  mirrors: {
    center: { pos: [0.003, 1.02, 0.3], w: 0.198, h: 0.047, yaw: -0.25 },
    left: { pos: [0.858, 0.808, 0.469], w: 0.168, h: 0.092, yaw: 0.356 },
    right: { pos: [-0.858, 0.808, 0.469], w: 0.168, h: 0.092, yaw: -0.356 },
    color: '#1a1b1d',
  },
  needle: '#ff5a2a',
  build: (k, dials) => {
    // Over the painted dials of the mod: its needles stand still and the speed is in mph
    k.at([0.337, 0.698, 0.6885], [0.04, 0, 0], () => {
      dials.dial('rpm', 0.0535, 0, 0.0475);
      dials.dial('speed', -0.0545, 0, 0.0475);
    });
  },
};

/** Factory NA: the mod's own cabin, dash included */
const MAZDA_NA_STOCK: CockpitSpec = {
  ...MAZDA_NA,
  eye: [0.35, 1.0, -0.3],
  wheel: {
    ...MAZDA_NA.wheel,
    pos: [0.35, 0.747, 0.098], tilt: 0.316, radius: 0.168, tube: 0.0145,
    spokes: [[8, 0.05, 0.04], [172, 0.05, 0.04], [-55, 0.045, 0.034], [-125, 0.045, 0.034]],
    hub: { w: 0.17, h: 0.13, r: 0.03, color: '#1a1b1d' },
  },
  ownDash: true,
  shell: {
    ...MAZDA_NA.shell,
    cut: [],
    cutPaint: undefined,
    // Live reflections lie right on the model's own mirrors
    doorMirror: [9, 9, 9, 9, 9, 9],
    // Keeps its own colours
    trim: /^$/,
    drop: /^(interior_steer|mirror_face)/i,
  },
  mirrors: {
    center: { pos: [0.0015, 1.07, 0.088], w: 0.22, h: 0.044, yaw: -0.17 },
    left: { pos: [0.822, 0.857, 0.046], w: 0.165, h: 0.1, yaw: 0.37 },
    right: { pos: [-0.822, 0.857, 0.046], w: 0.165, h: 0.1, yaw: -0.37 },
    color: '#1a1b1d',
  },
  build: (k, dials) => {
    // Over the blank dials of the mod: its needles stand still
    k.at([0.35, 0.776, 0.331], [0.2, 0, 0], () => {
      dials.dial('rpm', 0.0695, 0, 0.0455);
      dials.dial('speed', -0.0695, 0, 0.0455);
      dials.dial('auxB', 0, 0.034, 0.02);
      dials.dial('auxA', 0.142, -0.03, 0.02);
    });
  },
};

/** The car's own cabin and steering wheel, seen from where its driver sits. Only the live mirrors and dials are ours */
function ownCabin(kind: ConvertedCarKind, { mirror, livery, width, hp, rpm, dials: measured }: PackCar, [x, y, z, tilt]: [number, number, number, number]): CockpitSpec {
  const eye: Vec3 = [x, y + 0.27, z - 0.5];
  const box: CutBox = mirror ? [...mirror] : [width / 2 - 0.05, width / 2 + 0.3, y, y + 0.45, z + 0.1, z + 0.6];
  const glass = (side: 1 | -1, plane: MirrorPlane): MirrorPlane =>
    ({ ...plane, pos: [side * ((box[0] + box[1]) / 2 + 0.03), (box[2] + box[3]) / 2, box[4] + 0.05] });
  return {
    ...E46,
    eye,
    wheel: { ...E46.wheel, pos: [x, y, z], tilt },
    ownDash: true,
    ownWheel: true,
    dash: { ...E46.dash, points: E46.dash.points.map((p) => ({ ...p, z: p.z + z - E46.wheel.pos[2] })) },
    shell: {
      ...E46.shell, trim: /^$/, lineBody: true, lineAlso: livery ? /^part/ : undefined, doorMirror: box,
      // A piece of its bodywork stands in front of the instruments
      cutPaint: kind === 'dodge_charger_policja' ? [[-0.65, 0.65, 0.45, 1.02, 0.6, 0.8]] : undefined,
      // The model's own inside mirror
      cut: [[-0.17, 0.17, eye[1] - 0.02, eye[1] + 0.24, eye[2] + 0.35, eye[2] + 0.95]],
      beltY: y + 0.1, floorY: y - 0.5,
    },
    mirrors: {
      ...E46.mirrors,
      center: { ...E46.mirrors.center, pos: [0, eye[1] + 0.1, eye[2] + 0.62] }, left: glass(1, E46.mirrors.left), right: glass(-1, E46.mirrors.right),
    },
    art: {
      ...E46.art,
      dial: { face: '#0b0c0f', ink: '#eef2f6', accent: '#59616b' },
      maxSpeed: hp < 200 ? 220 : hp < 450 ? 280 : 340, speedStep: 20,
      maxRpm: Math.ceil(rpm / 1000 + 0.3), redFrom: Math.floor(rpm / 500) / 2,
    },
    needle: '#ff4a2a',
    build: (k, dials, spec) => {
      mirrorHousings(k, spec);
      const own = measured ?? PACK_DIALS[kind];
      if (!own) return;
      // The pack put a picture of an engine bay on the instruments of the A4
      if (kind === 'audi_a4_2019') k.at([0.363, 0.876, 0.604], [PACK_DIALS[kind]!.speed[3], 0, 0], () => k.slab(0.33, 0.125, 0.004, 0.02, [0, 0, 0], '#0b0c0f'));
      for (const region of ['speed', 'rpm'] as const) {
        const d = own[region];
        if (d) k.at([d[0], d[1], d[2]], [d[3], 0, 0], () => dials.dial(region, 0, 0, d[4]));
      }
    },
  };
}

/** The E46 cockpit moved to where this car's driver sits. The car's own simple cabin gives way to it */
function borrowedE46({ cockpit: [dx, dy, dz], mirror }: PackCar): CockpitSpec {
  const at = ([x, y, z]: Vec3): Vec3 => [x + Math.sign(x) * dx, y + dy, z + dz];
  const { dash, scuttle, shell, mirrors, wheel } = E46;
  // The live mirrors stand where the model has its own
  const box: CutBox = mirror ? [...mirror] : [0.79 + dx, 1.2 + dx, 0.8 + dy, 1.17 + dy, 0.25 + dz, 0.87 + dz];
  const glass = (side: 1 | -1, plane: MirrorPlane): MirrorPlane =>
    ({ ...plane, pos: mirror ? [side * ((mirror[0] + mirror[1]) / 2 + 0.03), (mirror[2] + mirror[3]) / 2, mirror[4] + 0.05] : at(plane.pos) });
  return {
    ...E46,
    eye: at(E46.eye),
    wheel: { ...wheel, pos: at(wheel.pos), metalSpokes: false, spokeColor: '#1d1e21' },
    dash: { ...dash, halfWidth: dash.halfWidth + dx, points: dash.points.map((p) => ({ ...p, y: p.y + dy, z: p.z + dz })) },
    scuttle: { ...scuttle, y: scuttle.y + dy, z: scuttle.z + dz },
    art: { ...E46.art, maxSpeed: 280, badge: 'none', radio: { ...E46.art.radio, lines: ['RADIO', 'FM  TP  91.0'] } },
    shell: {
      ...shell, cut: [[-0.66, 0.66, 0.3, 1.02 + dy, -1.6 + dz, 0.95 + dz]], trim: /^$/, drop: /^interior/i, lineBody: true,
      doorMirror: box,
      beltY: shell.beltY + dy, floorY: shell.floorY + dy,
    },
    mirrors: {
      ...mirrors,
      center: { ...mirrors.center, pos: at(mirrors.center.pos) }, left: glass(1, mirrors.left), right: glass(-1, mirrors.right),
    },
    // Built in the E46's own coordinates, moved as a whole
    build: (k, dials) => k.at([dx, dy, dz], [0, 0, 0], () => E46.build(k, dials, E46)),
  };
}

/** Sitting in the open: everything there is to see is the car's own model (scripts/build-karts.mjs) */
const KART: CockpitSpec = {
  ...E46,
  eye: [0, 0.79, -0.42],
  wheel: { ...E46.wheel, pos: [0, 0.52, 0.12], tilt: 0.75, radius: 0.155 },
  ownDash: true,
  ownWheel: true,
  noMirrors: true,
  steerTurn: 1.7,
  shell: { ...E46.shell, cut: [], doorMirror: [9, 9, 9, 9, 9, 9], trim: /^$/, drop: undefined, floorY: 0.06, beltY: 0.5 },
  build: () => {},
};

const SPECS: Partial<Record<ObjectKind, CockpitSpec>> = {
  mazda_mx5_nb: MAZDA,
  mazda_mx5_na: MAZDA_NA,
  mazda_mx5_na_stock: MAZDA_NA_STOCK,
  bmw_e46_compact: E46,
  // Same GLB as the compact, stretched to the coupe's length and height (see GLB_CAR_CONFIGS)
  bmw_e46_coupe: { ...E46, scale: [4.49 / 4.26, 1.37 / 1.41, 4.49 / 4.26] },
  subaru_forester_mk2: FORESTER,
  nissan_cube: CUBE,
  bmw_f11_laweta: F11,
  trabant: TRABANT,
  mini_cooper_2000: MINI,
  range_rover_p38: P38,
  mazda_rx7_fc: RX7_FC,
  nissan_300zx: Z32,
  mazda_929_hb: HB929,
  lexus_is200: IS200,
  honda_nsx: NSX,
  gokart_rental: KART,
  gokart_racing: KART,
  ...packTable((c, kind) => (c.wheel ? ownCabin(kind, c, c.wheel) : borrowedE46(c))),
};

export function getCockpitSpec(kind: ObjectKind | null | undefined): CockpitSpec {
  return (kind && SPECS[kind]) || E46;
}

/** Driver's eye in car space, scale applied */
export function getDriverEye(kind: ObjectKind, out: THREE.Vector3): THREE.Vector3 {
  const s = getCockpitSpec(kind);
  return out.set(s.eye[0] * s.scale[0], s.eye[1] * s.scale[1], s.eye[2] * s.scale[2]);
}

export interface BuiltInterior {
  fixed: BakedParts;
  wheel: BakedParts;
  speed: NeedlePose | null;
  rpm: NeedlePose | null;
}

export function buildInterior(spec: CockpitSpec): BuiltInterior {
  const k = new CockpitKit();
  const dials = new DialRig(k);
  const { z, y, dz, dy } = spec.scuttle;
  if (!spec.ownDash) k.dash(spec.dash);
  if (!spec.ownDash) k.dash({
    halfWidth: spec.dash.halfWidth, faceFrom: 0, cowlBend: dz, faceBend: dz, dropY: dy,
    points: [{ z, y, color: '#0b0c0e' }, { z: z - 0.01, y: y - 0.3, color: '#0b0c0e' }],
  });
  spec.build(k, dials, spec);
  if (!spec.ownDash) mirrorHousings(k, spec);
  const fixed = k.bake();
  const w = new CockpitKit();
  if (!spec.ownWheel) buildWheel(w, spec.wheel);
  return { fixed, wheel: w.bake(), speed: dials.speed, rpm: dials.rpm };
}
