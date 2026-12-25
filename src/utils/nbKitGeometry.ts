import type { BodyKitMount } from './bodyKit';
import type { BodyScan } from './bodyScan';
import { archEdge, archReach, bumperPanel, floor, Guide, mirrorSpec, nearestBottom, Panel, pipe, PLAIN, SkinField, skirtPanels, SkirtSpec, smooth } from './driftKitGeometry';
import { FINISH_MATTE, Mesher, mix, P2 } from './kitMesher';

/**
 * Parts made for the Mazda MX-5 NB only: the factory "tupperware" (small from the NB1, large from the NB2)
 * and a bumper and skirt kit in the style of the Garage Vary Type-N.
 */

const FRONT_SPECS = [
  // NB2 factory lip: rounded, follows the bumper, deeper on the corners
  mirrorSpec({
    columns: PLAIN,
    low: [[0, 0.42], [1, 0.42]],
    high: [[0, 0.86], [1, 0.86]],
    out: (u) => [0.034 + 0.012 * u, 0.044 + 0.01 * u, 0.02],
    depth: 0.03,
    lip: 0.07,
    raise: (u) => 0.03 * (1 - smooth((u - 0.3) / 0.35)),
  }),
  // Whole bumper: one wide mouth with pointed corners, a flicked lower edge that climbs towards the arch
  mirrorSpec({
    columns: [{ u: [0, 0], open: 'grille' }, { u: [0.42, 0.56] }, { u: [0.72, 0.72] }, { u: [1, 1] }],
    low: [[0, 0.2], [0.42, 0.2], [0.6, 0.2], [0.8, 0.36], [1, 0.66]],
    high: [[0, 0.7], [0.34, 0.68], [0.56, 0.52], [0.72, 0.6], [1, 0.86]],
    out: (u) => [0.09 + 0.02 * smooth((u - 0.4) / 0.3), 0.036, 0.03],
    depth: 0.1,
  }),
];

export function buildNbFront(k: Mesher, scan: BodyScan, m: BodyKitMount, variant: number, finish: number): void {
  const panel = bumperPanel(k, scan, m, 'front', finish, FRONT_SPECS[variant]);
  if (!panel) return;
  panel.build();
  floor(k, panel.bottomPath(0.005, 0.995, 60), variant === 0 ? 0.06 : 0.32);
}

/** Whole bumper: deep corners, a tall opening between them */
const VARY_REAR = mirrorSpec({
  columns: [{ u: [0, 0], open: 'void' }, { u: [0.54, 0.44] }, { u: [0.68, 0.68] }, { u: [1, 1] }],
  low: [[0, 0], [0.55, 0], [0.66, 0.3], [1, 0.55]],
  high: [[0, 0.46], [0.44, 0.46], [0.62, 0.66], [1, 0.8]],
  out: (u) => [0.05 + 0.06 * smooth((u - 0.45) / 0.25), 0.032, 0.03],
  depth: 0.1,
});

export function buildNbRear(k: Mesher, scan: BodyScan, m: BodyKitMount, finish: number): void {
  const panel = bumperPanel(k, scan, m, 'rear', finish, VARY_REAR);
  if (!panel) return;
  panel.build();
  const path = panel.bottomPath(0.005, 0.995, 80);
  floor(k, path, 0.3);
  // Diffuser fins standing in the opening
  k.use(FINISH_MATTE);
  const backs = path.filter(({ p }) => p[2] < 0);
  for (const x of [-0.4, -0.13, 0, 0.13, 0.4]) {
    const at = backs.reduce((a, b) => (Math.abs(b.p[0] - x) < Math.abs(a.p[0] - x) ? b : a));
    k.plate({ ...at, n: [0, -1] }, [[-0.13, 0.004], [-0.012, 0.004], [-0.03, 0.075], [-0.13, 0.12]], 0.008);
  }
  const side = Math.sign(m.exhaustX ?? -0.45);
  const x = side * 0.265;
  pipe(k, x, panel.height(0.5, 0) + 0.08, Math.min(nearestBottom(path, x - 0.05)[2], nearestBottom(path, x + 0.05)[2]) - 0.045, 0.056, 0.3);
}

const BOARD: SkirtSpec['columns'] = [{ u: [0, 0] }, { u: [0.1, 0.1] }, { u: [0.9, 0.9] }, { u: [1, 1] }];

const SKIRT_SPECS: SkirtSpec[] = [
  // Small: a low rounded strip
  {
    columns: BOARD,
    low: [[0, 0.35], [1, 0.35]],
    high: [[0, 0.8], [1, 0.8]],
    out: () => [0.018, 0.026, 0.014],
    depth: 0.03,
    rise: () => 0.062,
    drop: 0.03,
  },
  // Large: twice as tall, climbing up the body before the rear wheel
  {
    columns: BOARD,
    low: [[0, 0.3], [0.7, 0.3], [1, 0.16]],
    high: [[0, 0.82], [1, 0.9]],
    out: (u) => [0.045 + 0.03 * u, 0.052 + 0.035 * u, 0.022],
    depth: 0.03,
    rise: (u) => 0.105 + 0.03 * (1 - smooth(u / 0.16)) + 0.15 * smooth((u - 0.66) / 0.34),
    drop: 0.06,
  },
  // Vary: a flicked lower edge, both ends swept up
  {
    columns: BOARD,
    low: [[0, 0.78], [0.14, 0.4], [0.8, 0.4], [1, 0.74]],
    high: [[0, 0.92], [0.14, 0.66], [0.8, 0.66], [1, 0.9]],
    out: (u) => [0.105 + 0.05 * smooth((u - 0.7) / 0.3), 0.03, 0.018],
    depth: 0.03,
    rise: (u) => 0.115 + 0.05 * (1 - smooth(u / 0.18)) + 0.08 * smooth((u - 0.76) / 0.24),
    drop: 0.075,
  },
];

export function buildNbSkirts(k: Mesher, scan: BodyScan, m: BodyKitMount, variant: number, finish: number, wholeRear: boolean): void {
  skirtPanels(k, scan, m, SKIRT_SPECS[variant], finish);
  // A replacement rear bumper already covers the corner the flaps are screwed to
  if (variant < 2 && !wholeRear) buildFlaps(k, scan, m, variant === 1, finish);
}

/** Mud flaps behind the rear wheels, along the corner of the rear bumper */
function buildFlaps(k: Mesher, scan: BodyScan, m: BodyKitMount, large: boolean, finish: number): void {
  cornerPanels(k, scan, m, finish, {
    length: large ? 0.4 : 0.22,
    bottom: large ? 0.17 : 0.205,
    top: (u) => (large ? mix(0.13, 0.035, smooth(u)) : mix(0.05, 0.022, u)),
    out: large ? [0.035, 0.03, 0.016] : [0.022, 0.02, 0.012],
  });
}

export interface CornerSpec {
  /** From the arch along the bumper (m) */
  length: number;
  /** Height of the lower edge at the wheel */
  bottom: number;
  /** Upper edge above the bumper's lower edge, by u (0 = at the wheel) */
  top: (u: number) => number;
  out: readonly [number, number, number];
}

/** Add-ons behind the rear wheels, one on each corner of the factory bumper */
export function cornerPanels(k: Mesher, scan: BodyScan, m: BodyKitMount, finish: number, spec: CornerSpec): void {
  const wheel = scan.wheels[1];
  if (!wheel) return;
  const radius = archEdge(scan, wheel, -1);
  const z0 = wheel.cz - radius;
  const corner = [...m.rear.line].reverse();
  // From the arch backwards; the first stretch runs on straight past the arch line
  const line: P2[] = [[corner[0][0] + 0.004, z0 + 0.2], ...corner.map(([x, z]): P2 => [x, z])];
  const guide = new Guide(line);
  const s0 = guide.arcAtZ(z0);
  const shifted: Guide = Object.assign(Object.create(Guide.prototype) as Guide, guide, { s: guide.s.map((s) => s - s0) });
  const { length, bottom: yb } = spec;
  const top = (u: number) => m.rear.y + spec.top(u);
  const bottom = (u: number) => mix(yb, m.rear.y - 0.012, smooth((u - 0.12) / 0.88));
  for (const side of [1, -1] as const) {
    const panel = new Panel(k, {
      columns: BOARD,
      low: [[0, 0.3], [1, 0.3]],
      high: [[0, 0.75], [1, 0.75]],
      out: () => spec.out,
      depth: 0.03,
    }, {
      guide: shifted,
      field: new SkinField(scan, shifted, -0.15, length + 0.05, yb, m.rear.y + Math.max(0.15, spec.top(0) + 0.01), 40, 20, 1),
      start: (y) => shifted.arcAtZ(wheel.cz - archReach(radius, wheel.cy, y)),
      end: () => length,
      length,
      bottom,
      bodyEdge: m.rear.y + 0.03,
      top,
      place: (x, y, z) => [x * side, y, z],
      facing: [side, 0, -0.4],
      finish,
    });
    panel.build();
    // It hangs below the body, so its back is seen from the wheel's side
    k.use(FINISH_MATTE);
    k.grid([0, 0.25, 0.5, 0.75, 1].map((v) => Array.from({ length: 13 }, (_, i) => panel.point(i / 12, v, 0.012))), [-side, 0, 0.4]);
    k.grid([0, 0.012].map((inset) => Array.from({ length: 13 }, (_, i) => panel.point(i / 12, 0, inset))), [0, -1, 0]);
  }
}
