import type { BodyKitMount, KitPartId, ShopShape } from './bodyKit';
import type { BodyScan } from './bodyScan';
import { bumperPanel, Column, fenderArches, floor, lerpLine, mirrorSpec, PanelSpec, PLAIN, skirtPanels, SkirtSpec, smooth, splitter } from './driftKitGeometry';
import type { ExhaustTip } from './exhaustTips';
import { aerofoil, canards, hoodY } from './kitParts';
import { clamp01, edgePoints, FINISH_MATTE, FINISH_PAINT, fullEdge, lipProfile, Mesher, mix, P2, PathPoint, taper, toPath, V3 } from './kitMesher';
import { cornerPanels, CornerSpec } from './nbKitGeometry';

/**
 * Copies of real aftermarket parts, drawn from the shops' photos: KBD, RS Active, Destroy or Die, Garage Vary,
 * CarbonMiata and BOME for the MX-5, and the ByBa Kits range for the cars that are in the game.
 */

interface Job {
  k: Mesher;
  m: BodyKitMount;
  finish: number;
  scan: BodyScan;
  /** Factory tailpipes */
  tips: readonly ExhaustTip[];
}
type Build = (job: Job) => void;

// ---------------------------------------------------------------------------
// Front bumpers and lips. u = 0..1 from the centre line to the wheel arch
// ---------------------------------------------------------------------------

type HalfSpec = Parameters<typeof mirrorSpec>[0];

function front(half: HalfSpec, edge = false, extra?: Build): Build {
  const spec = mirrorSpec(half);
  return (job) => {
    const panel = bumperPanel(job.k, job.scan, job.m, 'front', job.finish, spec);
    if (!panel) return;
    panel.build();
    const path = panel.bottomPath(0.005, 0.995, 60);
    floor(job.k, path, spec.lip ? 0.06 : 0.32);
    if (edge) splitter(job.k, path, 0.012, job.finish);
    extra?.(job);
  };
}

const lip = (half: Partial<HalfSpec> & Pick<HalfSpec, 'out'>): HalfSpec => ({
  columns: PLAIN,
  low: [[0, 0.5], [1, 0.5]],
  high: [[0, 0.88], [1, 0.88]],
  depth: 0.03,
  lip: 0.07,
  ...half,
});

const FRONT: Partial<Record<ShopShape, Build>> = {
  // One big trapezium, a square hole on each side, a wide leaning band with a crisp upper line
  deuce: front({
    columns: [{ u: [0, 0], open: 'grille' }, { u: [0.29, 0.34] }, { u: [0.41, 0.42], open: 'void' }, { u: [0.56, 0.58] }, { u: [1, 1] }],
    low: [[0, 0.42], [1, 0.42]],
    high: [[0, 0.8], [0.34, 0.8], [0.41, 0.72], [1, 0.72]],
    out: () => [0.11, 0.028, 0.026],
    depth: 0.11,
  }, true),
  // A smile across the middle and a deep pocket with a fin on each side
  rsActive: front({
    columns: [{ u: [0, 0], open: 'grille' }, { u: [0.34, 0.31] }, { u: [0.4, 0.37], open: 'void' }, { u: [0.52, 0.5] }, { u: [0.545, 0.53], open: 'void' }, { u: [0.68, 0.7] }, { u: [1, 1] }],
    low: [[0, 0.27], [0.2, 0.29], [0.34, 0.4], [0.4, 0.34], [0.55, 0.36], [0.68, 0.56], [1, 0.6]],
    high: [[0, 0.66], [0.3, 0.68], [0.37, 0.72], [0.5, 0.8], [0.6, 0.79], [0.7, 0.66], [1, 0.72]],
    out: (u) => [0.075 + 0.02 * smooth((u - 0.3) / 0.3), 0.045, 0.035],
    depth: 0.12,
  }),
  // Round all over: a low narrow mouth and a small duct on each corner
  destroy: front({
    columns: [{ u: [0, 0], open: 'grille' }, { u: [0.38, 0.36] }, { u: [0.47, 0.47], open: 'void' }, { u: [0.63, 0.63] }, { u: [1, 1] }],
    low: [[0, 0.3], [0.22, 0.32], [0.37, 0.5], [0.47, 0.5], [0.52, 0.42], [0.63, 0.5], [1, 0.5]],
    high: [[0, 0.62], [0.3, 0.63], [0.37, 0.6], [0.47, 0.53], [0.53, 0.63], [0.6, 0.62], [0.63, 0.53], [1, 0.62]],
    out: () => [0.045, 0.05, 0.03],
    depth: 0.1,
  }),
  // Wide mouth, letterbox ducts, the lower edge flicked up into the corners
  vary: front({
    columns: [{ u: [0, 0], open: 'grille' }, { u: [0.33, 0.37] }, { u: [0.43, 0.44], open: 'void' }, { u: [0.6, 0.59] }, { u: [1, 1] }],
    low: [[0, 0.3], [0.33, 0.3], [0.42, 0.45], [0.6, 0.47], [0.78, 0.45], [1, 0.72]],
    high: [[0, 0.76], [0.37, 0.74], [0.44, 0.75], [0.6, 0.73], [0.78, 0.68], [1, 0.88]],
    out: (u) => [0.09 + 0.035 * smooth((u - 0.4) / 0.3), 0.034, 0.03],
    depth: 0.11,
  }, true),
  // Huge mouth and ducts divided by fins, a shovel of a lower lip, blades on the corners
  reGt: front({
    columns: [{ u: [0, 0], open: 'grille' }, { u: [0.35, 0.33] }, { u: [0.385, 0.365], open: 'void' }, { u: [0.5, 0.48] }, { u: [0.525, 0.505], open: 'void' }, { u: [0.64, 0.68] }, { u: [1, 1] }],
    low: [[0, 0.22], [0.35, 0.22], [0.52, 0.3], [0.66, 0.48], [1, 0.62]],
    high: [[0, 0.7], [0.35, 0.68], [0.52, 0.66], [0.68, 0.56], [1, 0.76]],
    out: (u) => [0.13 + 0.04 * smooth((u - 0.35) / 0.3), 0.05, 0.03],
    depth: 0.14,
  }, true, ({ k, m, finish }) => {
    k.use(finish);
    canards(k, m, fullEdge(edgePoints(m.front), 1), [0.075]);
  }),
  // Oval mouth, teardrop ducts, a small ledge along the bottom
  bome: front({
    columns: [{ u: [0, 0], open: 'grille' }, { u: [0.37, 0.37] }, { u: [0.44, 0.44], open: 'void' }, { u: [0.67, 0.67] }, { u: [1, 1] }],
    low: [[0, 0.3], [0.26, 0.31], [0.34, 0.37], [0.37, 0.44], [0.44, 0.4], [0.5, 0.33], [0.67, 0.37], [1, 0.4]],
    high: [[0, 0.68], [0.28, 0.67], [0.35, 0.6], [0.37, 0.52], [0.44, 0.45], [0.5, 0.57], [0.58, 0.53], [0.67, 0.4], [1, 0.5]],
    out: () => [0.07, 0.038, 0.03],
    depth: 0.11,
  }, true),
  is200: front({
    columns: [{ u: [0, 0], open: 'grille' }, { u: [0.36, 0.39] }, { u: [0.47, 0.47], open: 'void' }, { u: [0.62, 0.62] }, { u: [1, 1] }],
    low: [[0, 0.3], [0.36, 0.32], [0.47, 0.44], [0.62, 0.46], [1, 0.42]],
    high: [[0, 0.68], [0.39, 0.68], [0.47, 0.68], [0.62, 0.65], [1, 0.66]],
    out: () => [0.07, 0.03, 0.028],
    depth: 0.1,
  }, true),
  // --- Lips under the factory bumper
  rb: front(lip({
    low: [[0, 0.3], [1, 0.3]],
    high: [[0, 0.84], [1, 0.9]],
    out: (u) => [0.075 + 0.05 * smooth((u - 0.35) / 0.35), 0.035 + 0.02 * smooth((u - 0.4) / 0.3), 0.018],
    lip: 0.085,
  }), true),
  gv: front(lip({
    low: [[0, 0.62], [1, 0.62]],
    out: () => [0.055, 0.02, 0.012],
    lip: 0.04,
    raise: () => 0.035,
  }), true),
  ap1: front(lip({
    low: [[0, 0.42], [1, 0.42]],
    out: (u) => [0.03 + 0.025 * smooth((u - 0.3) / 0.4), 0.032 + 0.012 * u, 0.016],
    lip: 0.08,
    raise: (u) => 0.045 * (1 - smooth((u - 0.28) / 0.25)),
  })),
  mazdaspeed: front(lip({ out: () => [0.028, 0.038, 0.018], lip: 0.06, raise: () => 0.03 })),
  trd: front(lip({
    low: [[0, 0.34], [1, 0.34]],
    high: [[0, 0.8], [1, 0.8]],
    out: () => [0.045, 0.034, 0.018],
    lip: 0.1,
  })),
  sportcross: front(lip({ out: () => [0.03, 0.024, 0.012], lip: 0.045, raise: () => 0.045 })),
  greddy: front(lip({
    low: [[0, 0.5], [1, 0.38]],
    out: (u) => [0.05 + 0.02 * smooth((u - 0.3) / 0.2), 0.03, 0.016],
    lip: 0.085,
    raise: (u) => 0.05 * (1 - smooth((u - 0.24) / 0.1)),
  }), true),
  canards: ({ k, m, finish }) => {
    k.use(finish);
    canards(k, m, fullEdge(edgePoints(m.front), 1), [0.03, 0.12]);
  },
};

// ---------------------------------------------------------------------------
// Rear bumpers, lips and corners
// ---------------------------------------------------------------------------

/** Where the first tailpipe leaves the bumper: u over the whole width, and height. Null = no pipe there */
function pipeAt(job: Job, spec: PanelSpec): { u: number; v: number } | null {
  const tip = job.tips[0];
  const probe = tip && bumperPanel(job.k, job.scan, job.m, 'rear', job.finish, spec);
  if (!probe) return null;
  let u = 0.5;
  let best = Infinity;
  for (let i = 10; i <= 90; i++) {
    const p = probe.point(i / 100, 0.1);
    const d = Math.abs(p[0] - tip[0]);
    if (d < best) [best, u] = [d, i / 100];
  }
  return { u, v: (tip[1] - probe.height(u, 0)) / (probe.height(u, 1) - probe.height(u, 0)) };
}

/** Whole bumper with one cut-out for the factory pipe */
function rearWithCut(low: number, high: number, out: PanelSpec['out'], half = 0.055): Build {
  const plain: PanelSpec = { columns: [{ u: [0, 0] }, { u: [0.1, 0.1] }, { u: [0.9, 0.9] }, { u: [1, 1] }], low: [[0, low], [1, low]], high: [[0, high], [1, high]], out, depth: 0.1 };
  return (job) => {
    const at = pipeAt(job, plain);
    let spec = plain;
    if (at) {
      const [a, b] = [at.u - half, at.u + half];
      const top = Math.max(0.2, at.v + 0.17);
      const columns: Column[] = [{ u: [0, 0] }, { u: [0.1, 0.1] }, { u: [a, a + 0.01], open: 'void' }, { u: [b, b - 0.01] }, { u: [0.9, 0.9] }, { u: [1, 1] }];
      const notch = (edge: number, inside: number): P2[] => [[0, edge], [a - 0.03, edge], [a, inside], [b, inside], [b + 0.03, edge], [1, edge]];
      spec = { ...plain, columns, low: notch(low, 0), high: notch(high, top) };
    }
    const panel = bumperPanel(job.k, job.scan, job.m, 'rear', job.finish, spec);
    if (!panel) return;
    panel.build();
    floor(job.k, panel.bottomPath(0.005, 0.995, 80), 0.3);
  };
}

/** Add-on under the factory bumper; `arch` lifts it over the pipe */
function rearLip(half: HalfSpec, arch: number): Build {
  const base = mirrorSpec(half);
  return (job) => {
    const at = arch > 0 ? pipeAt(job, base) : null;
    const spec: PanelSpec = at
      ? { ...base, raise: (u) => (base.raise?.(u) ?? 0) + arch * Math.sqrt(Math.max(0, 1 - ((u - at.u) / 0.06) ** 2)) }
      : base;
    const panel = bumperPanel(job.k, job.scan, job.m, 'rear', job.finish, spec);
    if (!panel) return;
    panel.build();
    floor(job.k, panel.bottomPath(0.005, 0.995, 80), 0.06);
  };
}

const corners = (spec: CornerSpec): Build => ({ k, scan, m, finish }) => cornerPanels(k, scan, m, finish, spec);

const VARY_REAR = mirrorSpec({
  columns: [{ u: [0, 0], open: 'void' }, { u: [0.5, 0.42] }, { u: [0.64, 0.64] }, { u: [1, 1] }],
  low: [[0, 0], [0.51, 0], [0.62, 0.34], [0.8, 0.34], [1, 0.62]],
  high: [[0, 0.42], [0.42, 0.42], [0.6, 0.6], [0.8, 0.58], [1, 0.84]],
  out: (u) => [0.05 + 0.075 * smooth((u - 0.42) / 0.25), 0.03, 0.028],
  depth: 0.12,
});

const REAR: Partial<Record<ShopShape, Build>> = {
  deuce: rearWithCut(0.4, 0.74, (u) => [0.1 + 0.02 * Math.abs(u * 2 - 1), 0.03, 0.028]),
  destroy: rearWithCut(0.46, 0.64, () => [0.035, 0.05, 0.036]),
  vary: ({ k, scan, m, finish }) => {
    const panel = bumperPanel(k, scan, m, 'rear', finish, VARY_REAR);
    if (!panel) return;
    panel.build();
    floor(k, panel.bottomPath(0.005, 0.995, 80), 0.3);
  },
  spats: corners({ length: 0.42, bottom: 0.2, top: (u) => mix(0.06, 0.03, smooth(u)), out: [0.035, 0.024, 0.014] }),
  bome: corners({ length: 0.5, bottom: 0.18, top: (u) => mix(0.2, 0.03, smooth(u * 1.05)), out: [0.055, 0.04, 0.016] }),
  ap1: corners({ length: 0.52, bottom: 0.17, top: (u) => mix(0.1, 0.045, u), out: [0.045, 0.03, 0.016] }),
  trd: rearLip(lip({
    low: [[0, 0.36], [1, 0.36]],
    high: [[0, 0.82], [1, 0.82]],
    out: () => [0.045, 0.036, 0.018],
    lip: 0.11,
  }), 0.09),
  vertex: rearLip(lip({ low: [[0, 0.8], [1, 0.8]], high: [[0, 0.95], [1, 0.95]], out: () => [0.05, 0.026, 0.014], lip: 0.08 }), 0.1),
  tte: rearLip(lip({ low: [[0, 0.45], [1, 0.45]], high: [[0, 0.62], [1, 0.62]], out: () => [0.022, 0.042, 0.016], lip: 0.07, raise: () => 0.035 }), 0.06),
};

// ---------------------------------------------------------------------------
// Side skirts. u runs from the front wheel to the rear one
// ---------------------------------------------------------------------------

const BOARD: Column[] = [{ u: [0, 0] }, { u: [0.1, 0.1] }, { u: [0.9, 0.9] }, { u: [1, 1] }];

function skirts(spec: Omit<SkirtSpec, 'columns' | 'depth'> & { columns?: Column[] }, edge = false): Build {
  return ({ k, scan, m, finish }) => {
    const paths = skirtPanels(k, scan, m, { columns: BOARD, depth: 0.045, ...spec }, finish);
    if (edge) for (const path of paths) splitter(k, path, 0.012, finish);
  };
}

/** Flat boards under the sills; `reach` by u (0 = front) */
const boards = (reach: (u: number) => number): Build => ({ k, m, finish }) => {
  k.use(finish);
  const left = edgePoints(m.sill).reverse();
  const right = edgePoints(m.sill).map(([x, y, z]): V3 => [-x, y, z]);
  for (const [side, pts] of [left, right].entries()) {
    const path = toPath(pts, 0.1);
    const total = path[path.length - 1].s;
    const ends = taper(path, 0.1, 0.4);
    k.sweep(path, (s) => lipProfile(0.03, reach(side ? 1 - s / total : s / total) * ends(s), 0.034, 0.011, 0.06));
  }
};

const SKIRTS: Partial<Record<ShopShape, Build>> = {
  deuce: skirts({
    low: [[0, 0.62], [1, 0.62]],
    high: [[0, 0.93], [1, 0.93]],
    out: (u) => [0.1 + 0.03 * u, 0.024, 0.014],
    rise: (u) => 0.14 + 0.04 * smooth((u - 0.85) / 0.15),
    drop: 0.06,
  }, true),
  destroy: skirts({
    low: [[0, 0.4], [1, 0.4]],
    high: [[0, 0.75], [1, 0.75]],
    out: () => [0.045, 0.05, 0.02],
    rise: (u) => 0.1 + 0.13 * (1 - smooth((u - 0.06) / 0.14)) + 0.13 * smooth((u - 0.78) / 0.16),
    drop: 0.055,
  }),
  vary: skirts({
    low: [[0, 0.5], [0.7, 0.42], [1, 0.7]],
    high: [[0, 0.76], [0.7, 0.68], [1, 0.9]],
    out: (u) => [0.07 + 0.06 * smooth((u - 0.6) / 0.4), 0.028, 0.016],
    rise: (u) => 0.12 + 0.05 * smooth((u - 0.75) / 0.25),
    drop: 0.06,
  }),
  rb: boards(() => 0.075),
  gv: boards((u) => mix(0.02, 0.085, u)),
  reGt: skirts({
    low: [[0, 0.7], [0.2, 0.42], [1, 0.5]],
    high: [[0, 0.92], [0.2, 0.72], [1, 0.8]],
    out: (u) => [0.09 + 0.03 * smooth((u - 0.6) / 0.4), 0.04, 0.018],
    rise: (u) => 0.13 + 0.12 * (1 - smooth(u / 0.22)) + 0.05 * smooth((u - 0.8) / 0.2),
    drop: 0.07,
  }, true),
  // Tall ends, and a duct in front of the rear wheel
  bome: skirts({
    columns: [{ u: [0, 0] }, { u: [0.1, 0.1] }, { u: [0.68, 0.76], open: 'void' }, { u: [0.9, 0.9] }, { u: [1, 1] }],
    low: [[0, 0.42], [0.68, 0.4], [0.9, 0.42], [1, 0.42]],
    high: [[0, 0.6], [0.68, 0.46], [0.76, 0.52], [0.9, 0.66], [1, 0.62]],
    out: (u) => [0.05, 0.036 + 0.02 * smooth((u - 0.6) / 0.25), 0.03 + 0.01 * smooth((u - 0.6) / 0.25)],
    rise: (u) => 0.1 + 0.11 * (1 - smooth((u - 0.08) / 0.12)) + 0.14 * smooth((u - 0.76) / 0.16),
    drop: 0.06,
  }),
  ap1: skirts({
    low: [[0, 0.4], [1, 0.3]],
    high: [[0, 0.82], [1, 0.86]],
    out: (u) => [0.03 + 0.045 * u, 0.034 + 0.03 * u, 0.018],
    rise: (u) => 0.075 + 0.05 * u + 0.09 * smooth((u - 0.72) / 0.28),
    drop: 0.05,
  }),
  mazdaspeed: skirts({
    low: [[0, 0.36], [0.6, 0.32], [1, 0.15]],
    high: [[0, 0.8], [1, 0.92]],
    out: (u) => [0.04 + 0.02 * u, 0.044 + 0.022 * u, 0.018],
    rise: (u) => 0.085 + 0.21 * smooth((u - 0.6) / 0.38) ** 1.4,
    drop: 0.05,
  }),
  trd: skirts({
    low: [[0, 0.36], [1, 0.36]],
    high: [[0, 0.8], [1, 0.8]],
    out: () => [0.045, 0.036, 0.018],
    rise: (u) => 0.12 + 0.05 * (1 - smooth(u / 0.12)) + 0.05 * smooth((u - 0.88) / 0.12),
    drop: 0.055,
  }),
};

// ---------------------------------------------------------------------------
// Bonnets
// ---------------------------------------------------------------------------

/** Three louvres on each side: a dark slot under a lip that falls away to the back */
const hoodVents: Build = ({ k, m, finish }) => {
  const halfW = 0.085;
  const step = 0.115;
  const z0 = m.hood.z - 0.12;
  for (const side of [1, -1]) {
    for (let i = 0; i < 3; i++) {
      const z = z0 - i * step;
      const cx = side * (m.hood.nostrilX - 0.03 + i * 0.012);
      const us = Array.from({ length: 9 }, (_, q) => mix(-1, 1, q / 8));
      const at = (u: number, dz: number, h: number): V3 => {
        const x = cx + u * halfW;
        return [x, hoodY(m, x, z + dz) + h, z + dz];
      };
      const lift = (u: number) => 0.026 * Math.sqrt(1 - Math.abs(u) ** 8);
      k.use(finish);
      k.sheet([0.05, 0.02, -0.015, -0.04].map((dz, r) => us.map((u) => at(u, dz, mix(-0.004, lift(u), [0, 0.45, 0.85, 1][r])))), [0, 1, 0]);
      k.use(finish, true);
      k.sheet([us.map((u) => at(u, -0.04, lift(u) - 0.001)), us.map((u) => at(u, -0.036, -0.01))], [0, 0, -1]);
      k.sheet([us.map((u) => at(u, -0.036, 0.005)), us.map((u) => at(u, -0.058, 0.005))], [0, 1, 0]);
    }
  }
};

/** Two long swellings running back to the windscreen */
const hoodHumps: Build = ({ k, m, finish }) => {
  k.use(finish);
  for (const side of [1, -1]) {
    const us = Array.from({ length: 17 }, (_, q) => mix(-1, 1, q / 16));
    k.sheet(
      Array.from({ length: 21 }, (_, r) => {
        const f = r / 20;
        const z = mix(m.hood.z + 0.12, m.hood.z - 0.55, f);
        return us.map((u): V3 => {
          const x = side * mix(0.24, 0.3, f) + u * mix(0.06, 0.1, f);
          return [x, hoodY(m, x, z) - 0.006 + 0.05 * Math.sin(Math.PI * clamp01(f * 0.93 + 0.035)) ** 0.7 * (1 - u * u) ** 1.5, z];
        });
      }),
      [0, 1, 0]
    );
  }
};

// ---------------------------------------------------------------------------
// Boot spoilers and wings
// ---------------------------------------------------------------------------

/** Rise of the boot lid from its trailing edge to `tailDepth` in front of it */
const tailRise = (m: BodyKitMount, x: number) => lerpLine(m.tail.map(([tx, y, , front]): P2 => [tx, front - y]), Math.abs(x));
const tailPath = (m: BodyKitMount): PathPoint[] => fullEdge(m.tail.map(([x, y, z]): V3 => [x, y, z]), -1);

interface Duck {
  up: number;
  reach: number;
  /** Height left at the ends (0..1), and how far from them it is full (m) */
  end: number;
  fade: number;
  /** 0 = straight ramp, 1 = lies on the lid and turns up late */
  late: number;
  bolts?: boolean;
  /** Opening for the third brake light */
  slot?: boolean;
}

const duck = (d: Duck): Build => ({ k, m, finish }) => {
  const path = tailPath(m);
  const total = path[path.length - 1].s;
  const depth = m.tailDepth;
  const size = (s: number) => mix(d.end, 1, Math.sqrt(clamp01(Math.min(s, total - s) / d.fade)));
  k.use(finish);
  k.sweep(path, (s, i) => {
    const f = size(s);
    const r = tailRise(m, path[i].p[0]);
    return [
      [-depth, r - 0.02],
      [-depth, r + 0.002],
      [-depth * 0.45, r * 0.45 + 0.006 + d.up * mix(0.4, 0.12, d.late) * f],
      [d.reach * 0.35 * f, d.up * mix(0.78, 0.55, d.late) * f + 0.004],
      [d.reach * f, d.up * f + 0.004],
      [d.reach * f + 0.002, d.up * f - 0.008],
      [d.reach * 0.2 * f, -0.004],
      [0.004, -0.022],
      [-0.03, -0.03],
    ];
  });
  if (d.slot) {
    // On the face that looks back
    k.use(FINISH_MATTE, true);
    const mid = path.filter((q) => Math.abs(q.p[0]) < 0.1);
    const face = (q: PathPoint, t: number): V3 => {
      const n = mix(d.reach * 0.2, d.reach, t) + 0.004;
      return [q.p[0] + q.n[0] * n, q.p[1] + mix(-0.004, d.up - 0.008, t) - 0.001, q.p[2] + q.n[1] * n];
    };
    k.sheet([0.3, 0.75].map((t) => mid.map((q) => face(q, t))), [0, -0.2, -1]);
  }
  if (!d.bolts) return;
  k.metal();
  for (const x of [-0.45, -0.27, -0.09, 0.09, 0.27, 0.45]) {
    const q = path.reduce((a, b) => (Math.abs(b.p[0] - x) < Math.abs(a.p[0] - x) ? b : a));
    const [y, z] = [q.p[1] + tailRise(m, x) * 0.8 + d.up * 0.1 + 0.004, q.p[2] - q.n[1] * depth * 0.75];
    k.sweep([-0.007, 0.007].map((dx, i): PathPoint => ({ p: [x + dx, y, z], n: [0, -1], s: i * 0.014 })), () => [[-0.007, 0], [-0.004, 0.006], [0.004, 0.006], [0.007, 0]]);
  }
};

interface Blade {
  height: number;
  /** Behind the trailing edge */
  back: number;
  chord: number;
  tilt: number;
}

/** A blade over the edge of the boot whose ends come down onto it */
const blade = (b: Blade): Build => ({ k, m, finish }) => {
  const path = tailPath(m);
  const total = path[path.length - 1].s;
  k.use(finish);
  k.sweep(path, (s) => {
    const u = Math.abs((s / total) * 2 - 1);
    const lift = b.height * Math.sqrt(Math.max(0, 1 - u ** 10)) + 0.004;
    return aerofoil(b.chord, b.tilt).map(([n, y]): P2 => [n + b.back, y + lift]);
  });
};

/** 326 Power: a wide flat blade on plates; V1 sits low and droops at the ends, V2 stands higher between end plates */
const power = (v2: boolean): Build => ({ k, m, finish }) => {
  const w = m.wing;
  const half = (w.span * (v2 ? 0.98 : 1.04)) / 2;
  const height = w.height * (v2 ? 0.85 : 0.6);
  const y = w.y + height;
  const z = w.z - w.back - 0.04;
  const chord = v2 ? 0.24 : 0.27;
  const droop = (x: number) => (v2 ? 0 : 0.075 * smooth((Math.abs(x) / half - 0.72) / 0.28));
  const line = Array.from({ length: 33 }, (_, i): V3 => {
    const x = mix(half, -half, i / 32);
    return [x, y - droop(x), z];
  });
  k.use(finish);
  k.sweep(toPath(line, 0.2), () => aerofoil(chord, 0.1));
  // Turned-up trailing edge
  k.sweep(toPath(line, 0.2), () => [[chord * 0.42, 0.012], [chord * 0.5, 0.012], [chord * 0.56, 0.045], [chord * 0.53, 0.045]]);
  const plate: P2[] = v2
    ? [[-0.15, 0.02], [-0.1, 0.05], [0.13, 0.085], [0.17, 0.06], [0.15, -0.07], [0.02, -0.11], [-0.13, -0.05]]
    : [[-0.15, 0.015], [0.14, 0.05], [0.15, -0.03], [0.02, -0.055], [-0.14, -0.03]];
  for (const side of [1, -1]) k.plate({ p: [side * half, y - droop(half), z], n: [0, -1], s: 0 }, plate, 0.01);
  k.use(finish === FINISH_PAINT ? FINISH_MATTE : finish);
  const foot = -height;
  const b = w.z - z;
  for (const x of v2 ? [w.x, -w.x] : [w.x, 0, -w.x]) {
    k.plate({ p: [x, y, z], n: [0, -1], s: 0 }, [[-b - 0.075 + 2 * b, foot - 0.02], [b + 0.075, foot - 0.02], [0.07, -0.012], [-0.08, -0.012]], 0.012);
  }
};

const SPOILERS: Partial<Record<ShopShape, Build>> = {
  rPack: blade({ height: 0.03, back: -0.02, chord: 0.15, tilt: 0.16 }),
  rb: duck({ up: 0.135, reach: 0.075, end: 0.72, fade: 0.1, late: 0.15, bolts: true }),
  type2: duck({ up: 0.045, reach: 0.035, end: 0.1, fade: 0.3, late: 0.9 }),
  type3: duck({ up: 0.065, reach: 0.06, end: 0.45, fade: 0.16, late: 0.7, slot: true }),
  kgWorks: blade({ height: 0.065, back: -0.02, chord: 0.18, tilt: 0.1 }),
  custom: duck({ up: 0.08, reach: 0.07, end: 0.3, fade: 0.22, late: 0.75, slot: true }),
};

// ---------------------------------------------------------------------------
// Fenders and trim
// ---------------------------------------------------------------------------

/** Dark slot with a raised edge between a front arch and the door */
function fenderSlot({ k, scan, finish }: Job, y0: number, y1: number): void {
  const wheel = scan.wheels[3];
  if (!wheel) return;
  const z = wheel.cz - wheel.rz - 0.2;
  const ys = Array.from({ length: 9 }, (_, i) => mix(y0, y1, i / 8));
  const xs = ys.map((y) => Math.max(...[-0.03, 0, 0.03].map((d) => scan.side(y, z + d) ?? 0)));
  if (xs.some((x) => x === 0)) return;
  for (const side of [1, -1]) {
    const row = (dz: number, out: number) => ys.map((y, i): V3 => [side * (xs[i] + out), y, z + dz - (i / 8) * 0.03]);
    k.use(finish);
    k.sheet([row(0.09, -0.003), row(0.03, 0.016), row(0.012, 0.018)], [side, 0, 0]);
    k.use(finish, true);
    k.sheet([row(0.012, 0.018), row(0.01, 0.003), row(-0.012, 0.003)], [side, 0, -0.3]);
  }
}

const FENDERS: Partial<Record<ShopShape, Build>> = {
  vary: (job) => {
    fenderArches(job.k, job.scan, job.m, job.finish, { bolted: false, width: 0.15, swell: [0.06, 0.07] });
    fenderSlot(job, 0.42, 0.66);
  },
  rb: ({ k, scan, m, finish }) => fenderArches(k, scan, m, finish, { bolted: true, square: true, width: 0.11, swell: [0.07, 0.08] }),
  plus30: ({ k, scan, m, finish }) => fenderArches(k, scan, m, finish, { bolted: false, width: 0.13, swell: [0, 0.03] }),
  reGt: (job) => {
    fenderArches(job.k, job.scan, job.m, job.finish, { bolted: false, width: 0.14, swell: [0.03, 0.035] });
    fenderSlot(job, 0.4, 0.62);
  },
  arches: ({ k, scan, m, finish }) => fenderArches(k, scan, m, finish, { bolted: true, square: true, width: 0.06, swell: [0.04, 0.04] }),
  plus20: ({ k, scan, m, finish }) => fenderArches(k, scan, m, finish, { bolted: false, width: 0.13, swell: [0.02, 0] }),
};

/** Smooth panel between the tail lamps, open around the number plate */
const tailPanel: Build = ({ k, scan, finish }) => {
  const skin = (x: number, y: number): V3 => {
    const hit = scan.cast(y, Math.abs(x), -2.4, 0, 1, 0.9);
    return [x, y, (hit ? hit.t : 0.5) - 2.4 - 0.007];
  };
  const patch = (x0: number, x1: number, y0: number, y1: number) =>
    k.grid(
      Array.from({ length: 7 }, (_, r) => Array.from({ length: 13 }, (_, c) => skin(mix(x0, x1, c / 12), mix(y0, y1, r / 6)))),
      [0, 0, -1]
    );
  k.use(finish);
  patch(-0.31, -0.2, 0.56, 0.755);
  patch(0.2, 0.31, 0.56, 0.755);
  patch(-0.2, 0.2, 0.7, 0.755);
};

/** Brows over the upper edge of the headlights */
const eyelids: Build = ({ k, scan, finish }) => {
  k.use(finish);
  for (const side of [1, -1]) {
    const xs = Array.from({ length: 13 }, (_, i) => mix(0.38, 0.7, i / 12));
    const row = (drop: (u: number) => number, out: number) =>
      xs.map((x, i): V3 => {
        const y = mix(0.6, 0.645, i / 12) - drop(i / 12);
        const hit = scan.cast(y, x, 2.6, 0, -1, 1.2);
        return [side * x, y, 2.6 - (hit ? hit.t : 0.6) + out];
      });
    k.sheet([row(() => 0, 0.004), row((u) => mix(0.02, 0.012, u), 0.008), row((u) => mix(0.045, 0.024, u), 0.007)], [0, 0, 1]);
  }
};

export const SHOP_BUILDERS: Record<KitPartId, Partial<Record<ShopShape, Build>>> = {
  frontLip: FRONT,
  rearLip: REAR,
  sideSkirts: SKIRTS,
  hoodScoop: { vents: hoodVents, rsActive: hoodHumps },
  wing: { power1: power(false), power2: power(true) },
  spoiler: SPOILERS,
  fenders: FENDERS,
  trim: { tailPanel, eyelids },
};
