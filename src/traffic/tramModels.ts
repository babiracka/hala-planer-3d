import * as THREE from 'three';
import { painted } from './trafficModels';
import { box, DARK, GLASS, GREY, lit, span, wheels, type Geo } from './railShapes';

/**
 * The trams of MPK Wrocław. A body is a stack of outlines seen from above, so the nose narrows towards the front
 * and leans back; what each band between two outlines is made of is in the tables below. Cars stand as in
 * transitModels.ts, which makes -X the right-hand side, the one with the doors.
 */
export const TRAM_PARTS = [
  'gammaCab', 'gammaMid', 'gammaEnd', 'twistCab', 'twistMid', 'twistEnd', 'betaCab', 'betaMid', 'betaEnd',
  'skoda16Cab', 'skoda16Mid', 'skoda16Door', 'skoda16End', 'skoda19Cab', 'skoda19Mid', 'skoda19Door', 'k105Front', 'k105Rear',
] as const;
export type TramPart = (typeof TRAM_PARTS)[number];

const W = 2.4;
const H = W / 2;
/** Behind this the sides are straight (m from the front) */
const CAB = 2.7;
const BLACK = '#15181b';
const AMBER = '#ff9a1f';
const GOLD = '#e9c93a';
const WHITE = '#e8ecee';
/** Lit from the inside: windows of the passengers, and the darker cab */
const PANE = 'pane';
const SCREEN = 'screen';

/** Height, half the width, how far the nose is set back, then the colours from here up: face, its edge, side of the cab, sides */
type Row = [y: number, half: number, inset: number, face: string, edge: string, cab: string, side: string];
interface Look {
  rows: Row[];
  /** Window band, as boxes on top of the paint, or false where the whole band is glass */
  windows: [number, number] | false;
  glassFrom: number;
  doorFrame: string;
  /** Doors on both sides */
  both?: boolean;
  /** Height of the destination board and of the number on the face */
  board: number;
  plate: number;
  number: string;
  roof: string;
  mirror: string;
  /** Share of the slope of the nose left at the blind end */
  tail: number;
}

const GAMMA = '#1a6cc2';
const SILVER = '#c3c9ce';
const TWIST = '#1786cf';
const NAVY = '#25256e';
const SKODA = '#1a5fb0';
const STEEL = '#aeadaa';
const PANEL = '#2b6cb0';
const PROTRAM = '#0f70d0';

const LOOKS: Record<'gamma' | 'twist' | 'beta' | 'skoda16' | 'skoda19' | 'k105', Look> = {
  gamma: {
    rows: [
      [0.2, H, 0.12, BLACK, GAMMA, GAMMA, GAMMA], [0.62, H, 0, GAMMA, GAMMA, GAMMA, GAMMA], [1.1, H, 0.1, GAMMA, GAMMA, PANE, PANE],
      [1.24, H, 0.17, SCREEN, SILVER, PANE, PANE], [2.62, H, 0.98, BLACK, SILVER, SILVER, SILVER], [2.69, H - 0.01, 1.03, BLACK, GAMMA, GAMMA, GAMMA],
      [3.05, H - 0.13, 1.36, BLACK, GAMMA, GAMMA, GAMMA], [3.28, H - 0.34, 1.72, '', '', '', ''],
    ],
    windows: false, glassFrom: 1.1, doorFrame: BLACK, board: 2.4, plate: 2.86, number: '3320', roof: '#3a4046', mirror: BLACK, tail: 0.45,
  },
  twist: {
    rows: [
      [0.2, H, 0.16, BLACK, SILVER, TWIST, TWIST], [0.5, H, 0, BLACK, SILVER, TWIST, TWIST], [1.1, H, 0.06, BLACK, SILVER, PANE, PANE],
      [1.3, H, 0.12, SCREEN, SILVER, PANE, PANE], [2.62, H, 0.66, SCREEN, SILVER, TWIST, TWIST], [3.1, H - 0.08, 0.98, SILVER, SILVER, TWIST, TWIST],
      [3.34, H - 0.3, 1.3, '', '', '', ''],
    ],
    windows: false, glassFrom: 1.1, doorFrame: BLACK, board: 2.72, plate: 1.14, number: '3401', roof: TWIST, mirror: '#4a5056', tail: 0.5,
  },
  beta: {
    rows: [
      [0.2, H, 0.14, NAVY, NAVY, NAVY, NAVY], [0.56, H, 0, BLACK, SILVER, NAVY, NAVY], [0.82, H, 0.03, NAVY, NAVY, NAVY, NAVY],
      [1.05, H, 0.1, '#3c4148', BLACK, PANE, PANE], [1.45, H, 0.24, SCREEN, BLACK, PANE, PANE], [2.66, H, 0.62, BLACK, BLACK, BLACK, BLACK],
      [3.05, H - 0.06, 0.8, BLACK, BLACK, '#33363b', '#33363b'], [3.3, H - 0.28, 1.05, '', '', '', ''],
    ],
    windows: false, glassFrom: 1.05, doorFrame: BLACK, board: 2.42, plate: 0.3, number: '2919', roof: '#3a4046', mirror: BLACK, tail: 0.5,
  },
  skoda16: {
    rows: [
      [0.2, H, 0.14, SKODA, SKODA, SKODA, SKODA], [0.5, H, 0, SILVER, SILVER, SKODA, SKODA], [0.55, H, 0, BLACK, SKODA, SKODA, SKODA],
      [1.15, H, 0.08, BLACK, SKODA, PANE, PANE], [1.4, H, 0.16, SCREEN, BLACK, PANE, PANE], [2.66, H, 0.6, SKODA, SKODA, SKODA, SKODA],
      [3.05, H - 0.07, 0.86, SKODA, SKODA, SKODA, SKODA], [3.24, H - 0.3, 1.2, '', '', '', ''],
    ],
    windows: false, glassFrom: 1.15, doorFrame: BLACK, board: 2.38, plate: 0.72, number: '3010', roof: '#596068', mirror: BLACK, tail: 0.6,
  },
  skoda19: {
    rows: [
      [0.2, H, 0.16, STEEL, STEEL, STEEL, STEEL], [0.52, H, 0.02, PANEL, PANEL, STEEL, PANEL], [0.68, H, 0, WHITE, WHITE, STEEL, PANEL],
      [1.16, H, 0.1, PANEL, PANEL, STEEL, PANEL], [1.3, H, 0.16, SCREEN, BLACK, PANE, PANEL], [2.6, H, 0.84, SCREEN, BLACK, STEEL, STEEL],
      [2.74, H - 0.01, 0.93, STEEL, STEEL, STEEL, STEEL], [3.05, H - 0.1, 1.2, STEEL, STEEL, STEEL, STEEL], [3.26, H - 0.32, 1.6, '', '', '', ''],
    ],
    windows: [1.3, 2.48], glassFrom: 1.3, doorFrame: PANEL, both: true, board: 2.36, plate: 0.3, number: '3120', roof: '#85888a', mirror: BLACK, tail: 1,
  },
  k105: {
    rows: [
      [0.32, H - 0.04, 0.12, PROTRAM, PROTRAM, PROTRAM, PROTRAM], [0.68, H, 0.02, '#33383c', WHITE, WHITE, WHITE], [0.86, H, 0, PROTRAM, PROTRAM, PROTRAM, PROTRAM],
      [1.38, H, 0.06, PROTRAM, WHITE, WHITE, WHITE], [1.5, H, 0.08, SCREEN, BLACK, WHITE, WHITE], [2.78, H - 0.05, 0.3, WHITE, WHITE, WHITE, WHITE],
      [3.0, H - 0.14, 0.38, WHITE, WHITE, WHITE, WHITE], [3.1, H - 0.34, 0.55, '', '', '', ''],
    ],
    windows: [1.54, 2.62], glassFrom: 1.54, doorFrame: '#3b4650', board: 2.5, plate: 1.16, number: '2344', roof: WHITE, mirror: '#9aa3a9', tail: 1,
  },
};

const paint = (g: Geo, color: string): Geo => (color === PANE ? lit(painted(g, GLASS), 1) : color === SCREEN ? lit(painted(g, '#232d35'), 0.3) : painted(g, color));

/** Rounded corner of the nose: share of the half width, metres behind the middle of the face */
const CORNER = [[0, 0], [0.55, 0.05], [0.83, 0.2], [1, 0.62]] as const;

/** Flat faces, gathered by colour and turned outwards */
class Shell {
  private bands = new Map<string, number[]>();
  constructor(private reach: number) {}
  quad(color: string, ...p: THREE.Vector3[]): void {
    const [a, b, c, d] = p;
    const middle = a.clone().add(b).add(c).add(d).multiplyScalar(0.25);
    const n = c.clone().sub(a).cross(d.clone().sub(b));
    const out = middle.clone().sub(new THREE.Vector3(0, 1.7, Math.max(-this.reach, Math.min(this.reach, middle.z))));
    const order = n.dot(out) > 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
    let to = this.bands.get(color);
    if (!to) this.bands.set(color, (to = []));
    for (const v of order) to.push(v.x, v.y, v.z);
  }
  parts(): Geo[] {
    return [...this.bands].map(([color, at]) => {
      const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
      g.computeVertexNormals();
      return paint(g, color);
    });
  }
}

function shell(look: Look, front: number, rear: number, cab: boolean, slope: number): Geo[] {
  const s = new Shell(front - CAB);
  // Seen from above, from the middle of the face round to the rear end
  const outline = ([y, half, inset]: Row, side: number): THREE.Vector3[] => [
    ...(cab ? CORNER.map(([x, back]) => new THREE.Vector3(side * half * x, y, front - inset * slope - back)) : []),
    new THREE.Vector3(side * half, y, cab ? front - CAB : front), new THREE.Vector3(side * half, y, rear),
  ];
  const { rows } = look;
  for (let i = 0; i < rows.length; i++) {
    const [, , , face, edge, side, rest] = rows[i];
    const colors = cab ? [face, face, edge, side, rest] : [rest];
    const [l, r] = [outline(rows[i], 1), outline(rows[i], -1)];
    if (i === rows.length - 1) { for (let k = 0; k + 1 < l.length; k++) s.quad(look.roof === WHITE ? WHITE : rows[i - 1][6], l[k], l[k + 1], r[k + 1], r[k]); break; }
    for (const [at, sign] of [[l, 1], [r, -1]] as const) {
      const up = outline(rows[i + 1], sign);
      colors.forEach((c, k) => s.quad(c, at[k], at[k + 1], up[k + 1], up[k]));
    }
  }
  return s.parts();
}

/** Where the face is, this far from the middle */
function faceAt(look: Look, front: number, slope: number, x: number, y: number): number {
  const i = Math.max(0, look.rows.findIndex((r, k) => k === look.rows.length - 2 || look.rows[k + 1][0] > y));
  const [a, b] = [look.rows[i], look.rows[i + 1]];
  const u = Math.abs(x) / H;
  const k = u < 0.55 ? 0 : 1;
  const back = CORNER[k][1] + ((CORNER[k + 1][1] - CORNER[k][1]) * (u - CORNER[k][0])) / (CORNER[k + 1][0] - CORNER[k][0]);
  return front - (a[2] + ((b[2] - a[2]) * (y - a[0])) / (b[0] - a[0])) * slope - back;
}

const GLYPHS: Record<string, string> = {
  0: '111 101 101 101 111', 1: '010 110 010 010 111', 2: '111 001 111 100 111', 3: '111 001 111 001 111', 4: '101 101 111 001 001', 9: '111 101 111 001 111',
  W: '10001 10001 10101 10101 01010', R: '110 101 110 101 101', O: '111 101 101 101 111', C: '111 100 100 100 111', Ł: '100 101 110 100 111', A: '010 101 111 101 101', M: '10001 11011 10101 10001 10001', P: '111 101 111 100 100', K: '101 101 110 101 101',
};
/** Runs of dots: middle from the left end, height above the foot, width, all in dots */
function dots(text: string): { runs: number[][]; width: number } {
  const runs: number[][] = [];
  let x = 0;
  for (const ch of text) {
    const rows = GLYPHS[ch].split(' ');
    rows.forEach((row, j) => { for (const m of row.matchAll(/1+/g)) runs.push([x + m.index + m[0].length / 2, 4.5 - j, m[0].length]); });
    x += rows[0].length + 1;
  }
  return { runs, width: x - 1 };
}

/** A thin plate on the side: -1 = the right-hand one */
const plate = (side: number, y0: number, y1: number, z0: number, z1: number, color: string, out = 0.015): Geo =>
  paint(new THREE.BoxGeometry(0.04, y1 - y0, z1 - z0).translate(side * (H + out - 0.02), (y0 + y1) / 2, (z0 + z1) / 2), color);
const sideText = (text: string, side: number, y: number, z: number, dot: number, color: string): Geo[] => {
  const { runs, width } = dots(text);
  return runs.map(([x, up, w]) => { const at = z - side * (x - width / 2) * dot; return plate(side, y + (up - 0.5) * dot, y + (up + 0.5) * dot, at - (w * dot) / 2, at + (w * dot) / 2, color, 0.02); });
};

/** From one point to another, in the plane of the car's length */
function bar(t: number, x: number, y0: number, z0: number, y1: number, z1: number): Geo {
  return painted(new THREE.BoxGeometry(t, t, Math.hypot(y1 - y0, z1 - z0)).rotateX(-Math.atan2(y1 - y0, z1 - z0)).translate(x, (y0 + y1) / 2, (z0 + z1) / 2), DARK);
}
/** One arm and a fork; up, it just reaches the wire (catenary.ts) */
function pantograph(z: number, roof: number, up: boolean): Geo[] {
  const [knee, head] = up ? [roof + 0.85, 5.1] : [roof + 0.22, roof + 0.36];
  const back = z - (up ? 0.75 : 1.3);
  return [
    box(0.9, 0.1, 0.9, 0, roof, z, DARK), bar(0.1, 0, roof + 0.08, z + 0.2, knee, back),
    ...[1, -1].map((s) => bar(0.05, s * 0.28, knee, back, head - 0.04, z + 0.05)), box(0.62, 0.05, 0.05, 0, knee, back, DARK),
    ...[0.12, -0.12].map((d) => box(1.25, 0.05, 0.06, 0, head - 0.03, z + 0.05 + d, DARK)),
    ...[1, -1].map((s) => painted(new THREE.BoxGeometry(0.3, 0.04, 0.3).rotateZ(-s * 0.5).translate(s * 0.75, head - 0.07, z + 0.05), DARK)),
  ];
}

interface Car {
  length: number;
  /** A driver's cab, the blind end of the tram, or a car in between */
  nose?: 'cab' | 'tail';
  /** Middles of the doors, of the bogies and of the boxes on the roof with their lengths, along z */
  doors: number[];
  bogies: number[];
  roof: [number, number][];
  pantograph?: number;
  /** Turned round in the train, so that its doors are on the other side */
  turned?: boolean;
  /** Cars on a coupling rather than a bellows */
  coupled?: boolean;
  folded?: boolean;
}

function car(look: Look, c: Car): Geo[] {
  const half = c.length / 2;
  const nose = c.nose !== undefined;
  const front = nose ? (c.coupled ? half - 0.2 : half) : half - 0.24;
  const rear = -half + (c.coupled ? 0.2 : 0.24);
  const slope = c.nose === 'tail' ? look.tail : 1;
  const top = look.rows[look.rows.length - 1][0];
  const right = c.turned ? 1 : -1;
  const out = [...shell(look, front, rear, nose, slope), box(W - 0.3, 0.2, front - rear - (nose ? 1.1 : 0.1), 0, 0.14, (front + rear) / 2 - (nose ? 0.5 : 0), BLACK)];
  const ends = nose ? [-1] : [1, -1];
  // End walls, in steps that follow the curve of the roof: without them one looks right through the hollow body
  for (const e of ends) {
    const z = e > 0 ? front - 0.03 : rear + 0.03;
    look.rows.slice(0, -1).forEach(([y, half], i) => out.push(box(Math.min(half, look.rows[i + 1][1]) * 2 - 0.01, look.rows[i + 1][0] - y, 0.04, 0, y, z, c.coupled ? look.rows[i][6] : '#17181a')));
  }
  if (!c.coupled) for (const e of ends) out.push(box(W - 0.3, top - 0.45, 0.42, 0, 0.35, e * (half - 0.19), '#17181a'));
  else out.push(lit(box(1.5, 1, 0.06, 0, 1.55, rear, GLASS), 1), box(0.14, 0.14, 0.5, 0, 0.45, rear - 0.1, DARK), box(1.6, 0.16, 0.14, 0, 0.3, front, DARK));

  // Sides: doors, then windows wherever there is no door
  const from = rear + 0.12;
  const to = nose ? front - CAB : front - 0.12;
  const wide = c.coupled ? 0.6 : 0.68;
  for (const side of [1, -1]) {
    const doors = look.both || side === right ? c.doors : [];
    const free = (z: number, r: number): boolean => doors.every((d) => Math.abs(z - d) > wide + r);
    for (const d of doors) {
      const [low, high] = [c.coupled ? 0.5 : 0.34, look.windows ? look.windows[1] + 0.06 : 2.6];
      out.push(plate(side, low, high, d - wide, d + wide, look.doorFrame));
      for (const s of [1, -1]) out.push(plate(side, low + (look.windows ? 0.35 : 0.08), high - 0.07, d + s * (wide / 2) - wide / 2 + 0.07, d + s * (wide / 2) + wide / 2 - 0.07, PANE, 0.025));
    }
    if (look.windows) {
      const [low, high] = look.windows;
      const at = span(from, to, c.coupled ? 1.3 : 1.15);
      for (let i = 0; i + 1 < at.length; i++) {
        const [m, r] = [(at[i] + at[i + 1]) / 2, (at[i + 1] - at[i]) / 2];
        if (!free(m, r * 0.55)) continue;
        // Cut off at a door
        const a = Math.max(at[i] + 0.06, ...doors.filter((d) => d < m).map((d) => d + wide + 0.05));
        const b = Math.min(at[i + 1] - 0.06, ...doors.filter((d) => d > m).map((d) => d - wide - 0.05));
        out.push(plate(side, low, high, a, b, PANE));
        if (c.coupled) out.push(plate(side, high - 0.42, high - 0.38, a, b, BLACK, 0.02));
      }
      if (c.coupled) out.push(plate(side, low, high, front - 2.5, front - 0.95, PANE));
    } else for (const z of span(from, to, 1.5)) if (free(z, 0.03)) out.push(plate(side, look.glassFrom, 2.6, z - 0.03, z + 0.03, '#07090b', 0.008));
    for (const b of c.bogies) out.push(plate(side, 0.16, c.coupled ? 0.66 : 0.46, b - (c.coupled ? 1.15 : 0.95), b + (c.coupled ? 1.15 : 0.95), BLACK, 0.01));
  }
  for (const b of c.bogies) out.push(...wheels(0.32, c.coupled ? W + 0.03 : W + 0.01, [b - (c.coupled ? 0.75 : 0.6), b + (c.coupled ? 0.75 : 0.6)]));

  for (const [z, l] of c.roof) out.push(box(1.5, 0.2, l, 0, top - 0.02, z, look.roof === WHITE ? '#c9ced1' : look.roof), box(1.2, 0.05, l - 0.3, 0, top + 0.18, z, GREY));
  if (c.pantograph !== undefined) out.push(...pantograph(c.pantograph, top, !c.folded));

  if (nose) {
    const z = (x: number, y: number): number => faceAt(look, front, slope, x, y);
    const write = (text: string, y: number, dot: number, color: string, glow: number): void => {
      const { runs, width } = dots(text);
      for (const [x, up, w] of runs) { const [px, py] = [(x - width / 2) * dot, y + up * dot]; out.push(lit(box(w * dot, dot, 0.03, px, py - dot / 2, z(px, py), color), glow)); }
    };
    write(look.number, look.plate, 0.026, GOLD, 0.15);
    if (c.nose === 'cab') {
      write('WROCŁAW', look.board, 0.036, AMBER, 1.2);
      for (const s of [1, -1]) out.push(box(0.14, 0.5, 0.16, s * (H + 0.14), 1.95, z(0.9, 2.2) - 0.35, look.mirror), box(0.3, 0.06, 0.07, s * (H + 0.02), 2.45, z(0.9, 2.45) - 0.35, look.mirror));
      // Wiper
      out.push(painted(new THREE.BoxGeometry(0.03, 0.75, 0.03).rotateX(-Math.atan2(z(0, 1.5) - z(0, 2.2), 0.7)).rotateZ(-0.5).translate(0.25, 1.8, z(0.25, 1.8) + 0.03), BLACK));
    }
    // The city's coat of arms, its fields reduced to colours
    const arms = look.plate > 2 || look.plate < 0.5 ? 0.92 : look.plate + 0.16;
    const x0 = look === LOOKS.k105 ? -0.4 : 0;
    [['#d8b62c', -1, 1], [WHITE, 1, 1], ['#b3261e', -1, 0], ['#d8b62c', 1, 0]].forEach(([color, sx, up]) => {
      const [x, y] = [x0 + Number(sx) * 0.045, arms + Number(up) * 0.1];
      out.push(box(0.09, 0.1, 0.03, x, y, z(x, y + 0.05), String(color)));
    });
  }
  // The operator's name on the skirt
  if (nose && !c.coupled) {
    const at = front - CAB - 0.75;
    for (const side of [1, -1]) if (look !== LOOKS.skoda19) out.push(...sideText('MPK', side, 0.66, at - 1.9, 0.05, WHITE));
    // Confetti of the 19T
    if (look === LOOKS.skoda19) for (const side of [1, -1]) [['#c0392f', 0, 0.9, 0.75], ['#d8b62c', 0.9, 1.05, 0.3], ['#e8ecee', 1.3, 0.8, 0.25], ['#c0392f', 1.7, 1.1, 0.18], ['#8fb9dd', 0.55, 0.7, 0.3], ['#d8b62c', 2.1, 0.75, 0.16]].forEach(([color, d, y, l]) =>
      out.push(painted(new THREE.BoxGeometry(0.04, 0.07, Number(l)).rotateX(0.6).translate(side * (H + 0.008), Number(y), at - 1.25 - Number(d) * 0.55), String(color))));
  }
  return out;
}

const CARS: Record<TramPart, [keyof typeof LOOKS, Car]> = {
  gammaCab: ['gamma', { length: 11.6, nose: 'cab', doors: [2.2, -0.9, -4.3], bogies: [0.65, -2.6], roof: [[1.1, 2.4], [-3.4, 3]], pantograph: -0.9 }],
  gammaMid: ['gamma', { length: 8.4, doors: [1.3, -1.3], bogies: [2.9, -2.9], roof: [[2, 3], [-2, 3]] }],
  gammaEnd: ['gamma', { length: 11.2, nose: 'tail', doors: [1.6, -3.6], bogies: [-1], roof: [[0, 3], [-3.6, 2.4]], turned: true }],
  twistCab: ['twist', { length: 11.2, nose: 'cab', doors: [1.9, -1.2, -4.2], bogies: [0.4, -2.7], roof: [[1.2, 3], [-3.6, 2.6]] }],
  twistMid: ['twist', { length: 8.8, doors: [1.4, -1.4], bogies: [3, -3], roof: [[2.9, 2], [-2.6, 2.8]], pantograph: 0.7 }],
  twistEnd: ['twist', { length: 11.2, nose: 'tail', doors: [1.3, -3.6], bogies: [-1.2], roof: [[0, 3.4], [-3.6, 2.4]], turned: true }],
  betaCab: ['beta', { length: 11.2, nose: 'cab', doors: [2, -1.2, -4.2], bogies: [0.4, -2.7], roof: [[1.6, 2], [-3.6, 2.6]], pantograph: -0.7 }],
  betaMid: ['beta', { length: 8.8, doors: [1.4, -1.4], bogies: [3, -3], roof: [[2.2, 2.6], [-2.2, 2.6]] }],
  betaEnd: ['beta', { length: 11.2, nose: 'tail', doors: [1.3, -3.6], bogies: [-1.2], roof: [[0, 3], [-3.6, 2.4]], turned: true }],
  skoda16Cab: ['skoda16', { length: 7.2, nose: 'cab', doors: [0.1], bogies: [-1.8], roof: [[-0.6, 2.8]] }],
  skoda16Door: ['skoda16', { length: 5.4, doors: [1.2, -1.2], bogies: [], roof: [[0, 3.2]] }],
  skoda16Mid: ['skoda16', { length: 6, doors: [], bogies: [0], roof: [[1.9, 1.4], [-1.9, 1.4]], pantograph: 0.4 }],
  skoda16End: ['skoda16', { length: 7.2, nose: 'tail', doors: [0.1], bogies: [-1.8], roof: [[-0.6, 2.8]], turned: true }],
  skoda19Cab: ['skoda19', { length: 7.2, nose: 'cab', doors: [0.1], bogies: [-1.8], roof: [[-0.6, 2.8]] }],
  skoda19Door: ['skoda19', { length: 5.4, doors: [1.2, -1.2], bogies: [], roof: [[0, 3.2]] }],
  skoda19Mid: ['skoda19', { length: 6, doors: [], bogies: [0], roof: [[1.9, 1.4], [-1.9, 1.4]], pantograph: 0.4 }],
  k105Front: ['k105', { length: 13.9, nose: 'cab', doors: [3.7, 0.9, -2, -5.2], bogies: [3.1, -3.1], roof: [[5.3, 1.2], [-3.5, 1.6]], pantograph: 3, coupled: true }],
  k105Rear: ['k105', { length: 13.9, nose: 'cab', doors: [3.7, 0.9, -2, -5.2], bogies: [3.1, -3.1], roof: [[5.3, 1.2], [-3.5, 1.6]], pantograph: 3, coupled: true, folded: true }],
};
export const isTramPart = (part: string): part is TramPart => part in CARS;
export const tramLength = (part: TramPart): number => CARS[part][1].length;
export const tramCar = (part: TramPart): Geo[] => car(LOOKS[CARS[part][0]], CARS[part][1]);

/** Cars from the front on, `-` = turned round; lamps: height, distance from the middle, how far behind the front (m) */
export const TRAMS: { cars: (TramPart | `-${TramPart}`)[]; lamp: [number, number, number] }[] = [
  { cars: ['gammaCab', 'gammaMid', '-gammaEnd'], lamp: [0.98, 0.72, 0.17] },
  { cars: ['twistCab', 'twistMid', '-twistEnd'], lamp: [1.0, 0.82, 0.19] },
  { cars: ['betaCab', 'betaMid', '-betaEnd'], lamp: [1.0, 0.78, 0.2] },
  { cars: ['skoda16Cab', 'skoda16Door', 'skoda16Mid', 'skoda16Door', '-skoda16End'], lamp: [0.92, 0.74, 0.13] },
  { cars: ['skoda19Cab', 'skoda19Door', 'skoda19Mid', 'skoda19Door', '-skoda19Cab'], lamp: [0.92, 0.76, 0.14] },
  { cars: ['k105Front', 'k105Rear'], lamp: [1.02, 0.78, 0.35] },
];
/** Which tram is the n-th on the streets: about as often as MPK has them */
export const FLEET = [5, 0, 2, 4, 1, 5, 2, 0, 3, 5, 1, 2, 4] as const;
