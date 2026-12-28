import { centre, Kit, lerp, outward, ring, type Openings, type P2, type P3, type Paint } from './kit';
import type { Model } from './model';
import { SHED_BAY, SHED_LENGTH, SHED_ROWS, shedPoint } from './plans';
import { GLOW } from '../../utils/palette';

/**
 * Wrocław Główny: the orange neo-Gothic castle of 1857 with its battlements, clock towers and arcades, and the
 * arched train shed behind it. Outlines and heights from OpenStreetMap, the rest from photographs.
 */
const G = -9.3;
/** Track level */
const T = -5;
const BODY = ring('-7557.7,2646.7 -7562.2,2646 -7561.7,2642.6 -7575.1,2640.6 -7572,2619.7 -7558.6,2621.7 -7560,2630.5 -7552.6,2631.5 -7551.9,2627.8 -7541.2,2629.5 -7564.5,2789.4 -7576.1,2787.7 -7575.5,2784.3 -7582.8,2783.1 -7583.7,2789.5 -7597,2787.6 -7595.6,2777.9 -7594,2766.7 -7580.6,2768.6 -7580.1,2765 -7575.4,2765.8 -7569.1,2724 -7573.6,2723.3 -7573,2719.3 -7578.2,2717.4 -7582.4,2716.8 -7582.6,2718 -7587.6,2717.2 -7589,2715.4 -7588.3,2711.2 -7582.9,2712.1 -7580.4,2696.2 -7586.1,2695.3 -7585.4,2691.2 -7583.5,2689.8 -7578.5,2690.5 -7578.7,2691.9 -7569.1,2693.3 -7568.3,2688.1 -7564,2688.7');
const WEST = ring('-7568.5,2796.2 -7582.5,2794 -7582.8,2796.5 -7584.9,2798 -7587.5,2797.7 -7589,2795.6 -7588.6,2792.9 -7586.6,2791.4 -7584.1,2791.8 -7582.8,2783.1 -7575.5,2784.3 -7576.1,2787.7 -7564.5,2789.4 -7565.5,2796.5');
const EAST = ring('-7558.6,2621.7 -7558.2,2619.3 -7560.9,2619 -7562.2,2616.9 -7561.8,2614.4 -7559.9,2612.8 -7557.4,2613.2 -7555.8,2615.3 -7556.6,2620.3 -7540.1,2622.7 -7541.2,2629.5 -7551.9,2627.8 -7552.6,2631.5 -7560,2630.5');
const ARCADES = [ring('-7575.4,2765.8 -7578.2,2765.3 -7575.1,2744.2 -7572,2723.5 -7569.1,2724'), ring('-7566.7,2688.3 -7560.5,2646.3 -7557.7,2646.7 -7564,2688.7')];
const CENTRE = ring('-7594.3,2710.4 -7591.8,2694.5 -7580.4,2696.2 -7582.9,2712.1');
const PORTICO = ring('-7594,2708.3 -7598.9,2707.5 -7597.1,2696 -7592.2,2696.7');
const PORCHES = [ring('-7596.1,2781.3 -7600.9,2780.6 -7599.8,2772.4 -7594.9,2772.9'), ring('-7578.9,2633.6 -7577.7,2625.2 -7572.9,2626 -7574.2,2634.3')];
const TOWERS: P2[] = [[-7585.4, 2689.4], [-7589.6, 2717.3]];
const REAR = ring('-7549.4,2800.8 -7562.4,2798.4 -7540.4,2653.1 -7535.3,2619.2 -7522.6,2621.1');
const FRONT: P2 = [-0.989, -0.147];

const OCHRE: Paint = { color: '#e39a22' };
const CREAM: Paint = { color: '#f0dfb4' };
const ROOF: Paint = { color: '#6f7072' };
const STEEL: Paint = { color: '#4c5a63' };
const WINDOW: Paint = { color: '#2e3a44', glow: GLOW.warm, gloss: 0.7 };
const FRAME: Paint = CREAM;

const LOW: Openings = { bay: 3.5, w: 1.7, y0: G + 1.2, y1: G + 4.6, rise: 1.1, pointed: true, deep: 0.35, glass: WINDOW, lit: 0.8, frame: FRAME, bars: [2, 3] };
const HIGH: Openings = { bay: 3.5, w: 1.6, y0: G + 6.2, y1: G + 9.3, rise: 1, pointed: true, deep: 0.3, glass: WINDOW, lit: 0.6, frame: FRAME, bars: [2, 3] };
const TOP: Openings = { ...HIGH, y0: G + 10.9, y1: G + 13.4, w: 1.3, rise: 0.7 };

export function station(): Model {
  const k = new Kit(-7560, 2700);

  /** Cream cornice with a row of merlons on top */
  const battlement = (r: readonly P2[], y: number, h = 1.1) => {
    const o = outward(r);
    o.forEach((a, i) => {
      const b = o[(i + 1) % o.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.5) return;
      const [dx, dz] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      const [mx, mz] = [(a[0] + b[0]) / 2 + dz * 0.05, (a[1] + b[1]) / 2 - dx * 0.05];
      k.paint(CREAM);
      k.box(mx, mz, dx, dz, len + 0.3, 0.55, y - 0.45, y - 0.1, true);
      k.paint(OCHRE);
      k.box(mx, mz, dx, dz, len + 0.2, 0.4, y - 0.1, y + 0.45);
      const n = Math.max(1, Math.round(len / 1.7));
      for (let j = 0; j < n; j++) {
        const s = ((j + 0.5) / n - 0.5) * len;
        k.paint(OCHRE);
        k.box(mx + dx * s, mz + dz * s, dx, dz, 0.95, 0.4, y + 0.45, y + 0.45 + h);
        k.paint(CREAM);
        k.box(mx + dx * s, mz + dz * s, dx, dz, 1.1, 0.55, y + 0.45 + h, y + 0.6 + h);
      }
    });
  };
  const walls = (r: readonly P2[], top: number, rows: Openings[]) => {
    const o = outward(r);
    o.forEach((a, i) => {
      const b = o[(i + 1) % o.length];
      k.paint({ color: '#a8895c' });
      k.wall(a, b, G - 1.2, G + 0.5);
      let y = G + 0.5;
      rows.forEach((row, j) => {
        const next = j + 1 < rows.length ? (row.y1 + rows[j + 1].y0) / 2 : top;
        k.windows(a, b, y, next, OCHRE, row, i * 3 + j);
        y = next;
      });
      if (!rows.length) { k.paint(OCHRE); k.wall(a, b, y, top); }
    });
    k.paint(ROOF);
    k.slab(o, top - 0.05);
  };
  const pinnacle = (x: number, z: number, y0: number, y1: number, r = 0.42) => {
    k.paint(OCHRE);
    k.column(x, z, r, r, y0, y1 - 1.6, 8, false);
    k.paint(CREAM);
    k.column(x, z, r * 1.35, r * 1.35, y1 - 1.6, y1 - 1.3, 8);
    k.column(x, z, r * 0.95, 0.02, y1 - 1.3, y1, 8, false);
  };

  walls(BODY, G + 11, [LOW, HIGH]);
  battlement(BODY, G + 11);
  for (const r of [WEST, EAST]) { walls(r, G + 15, [LOW, HIGH, TOP]); battlement(r, G + 15); }
  for (const r of ARCADES) {
    walls(r, G + 6.2, [{ ...LOW, w: 2.5, y0: G + 0.6, y1: G + 5, rise: 1.4, deep: 0.8, bars: [3, 2] }]);
    battlement(r, G + 6.2, 0.6);
  }
  // Buttresses with pinnacles between the arcades' bays, against the wall behind
  for (const [a, b, n] of [[[-7558, 2646.5], [-7563.6, 2682.4], 6], [[-7568.9, 2727], [-7575.2, 2765.4], 6]] as Array<[P2, P2, number]>) {
    for (let i = 0; i < n; i++) pinnacle(lerp(a[0], b[0], i / (n - 1)) - 0.3, lerp(a[1], b[1], i / (n - 1)), G + 6, G + 14.5);
  }

  // The middle: three doors, three great windows, the name across the top
  walls(CENTRE, G + 17.2, [LOW, HIGH]);
  battlement(CENTRE, G + 17.2, 1.3);
  walls(PORTICO, G + 13.2, [
    { bay: 3.6, w: 2.6, y0: G + 0.5, y1: G + 5, rise: 1.7, pointed: true, deep: 0.9, glass: { color: '#33261c', glow: GLOW.warm, gloss: 0.6 }, lit: 1, frame: FRAME, bars: [2, 2] },
    { bay: 3.6, w: 2.5, y0: G + 6.6, y1: G + 12, rise: 2, pointed: true, deep: 0.5, glass: WINDOW, lit: 1, frame: FRAME, bars: [3, 4] },
  ]);
  battlement(PORTICO, G + 13.2, 0.8);
  for (const [x, z] of [[-7599.1, 2707.7], [-7598.6, 2703.8], [-7598, 2700], [-7597.3, 2695.9]]) pinnacle(x, z, G - 1, G + 17, 0.55);
  for (const [x, z] of [[-7594.4, 2710.6], [-7591.7, 2694.3]]) pinnacle(x, z, G - 1, G + 21, 0.7);
  PORCHES.forEach((r) => {
    walls(r, G + 6.3, [{ ...LOW, bay: 2.7, w: 1.9, y0: G + 0.5, y1: G + 4.6, rise: 1.3, bars: [2, 2] }]);
    battlement(r, G + 6.3, 0.6);
    const [cx, cz] = centre(r);
    for (const s of [-4.2, 4.2]) pinnacle(cx + FRONT[0] * 2.4 - FRONT[1] * s, cz + FRONT[1] * 2.4 + FRONT[0] * s, G, G + 9, 0.4);
    // Stepped gable over the porch, on the wall behind it
    for (const [w, h] of [[7.6, 12.6], [5.2, 13.6], [2.6, 14.6]]) { k.paint(OCHRE); k.box(cx - FRONT[0] * 2, cz - FRONT[1] * 2, -FRONT[1], FRONT[0], w, 0.7, G + 10.5, G + h); k.paint(CREAM); k.box(cx - FRONT[0] * 2, cz - FRONT[1] * 2, -FRONT[1], FRONT[0], w + 0.2, 0.9, G + h, G + h + 0.2, true); }
  });

  // Clock towers beside the middle
  for (const [x, z] of TOWERS) {
    k.paint(OCHRE);
    k.column(x, z, 2.1, 2.1, G - 1, G + 15.2, 8, false);
    for (const y of [G + 5.4, G + 10.4, G + 15.2]) { k.paint(CREAM); k.column(x, z, 2.35, 2.35, y, y + 0.35, 8); }
    k.column(x, z, 2.7, 2.7, G + 15.4, G + 15.7, 8);
    k.paint(OCHRE);
    k.column(x, z, 1.75, 1.75, G + 15.5, G + 21.2, 8);
    k.column(x, z, 2, 2, G + 21, G + 21.7, 8);
    for (let i = 0; i < 8; i++) { const a = ((i + 0.5) / 8) * 2 * Math.PI; k.box(x + Math.cos(a) * 1.75, z + Math.sin(a) * 1.75, -Math.sin(a), Math.cos(a), 0.75, 0.35, G + 21.7, G + 22.6); }
    k.paint({ color: '#6a5a48' });
    k.column(x, z, 0.06, 0.04, G + 21.7, G + 27, 5);
    k.paint({ color: '#d8262c' });
    k.sheet([[x, G + 25.3, z], [x + 0.3, G + 25.4, z + 2], [x + 0.3, G + 26, z + 2], [x, G + 25.9, z]], FRONT_UP);
    k.paint({ color: '#ffffff' });
    k.sheet([[x, G + 25.9, z], [x + 0.3, G + 26, z + 2], [x + 0.3, G + 26.6, z + 2], [x, G + 26.5, z]], FRONT_UP);
    // Dials towards the square and to both sides
    for (const q of [0, 2, 6]) {
      const a = Math.PI + 0.148 + (q / 8) * 2 * Math.PI;
      dial(k, [x + Math.cos(a) * 2.13, G + 13, z + Math.sin(a) * 2.13], [Math.cos(a), Math.sin(a)], 1.15);
      const [px, pz] = [Math.cos(a), Math.sin(a)];
      for (const [r, y0, y1] of [[2.12, G + 6.6, G + 9.4], [2.12, G + 1.4, G + 4.4], [1.77, G + 16.6, G + 19.6]]) {
        k.paint(WINDOW, 1, 0.8);
        const s = 0.38;
        k.face([[x + px * r - pz * s, y0, z + pz * r + px * s], [x + px * r + pz * s, y0, z + pz * r - px * s], [x + px * r + pz * s, y1 - 0.5, z + pz * r - px * s], [x + px * r, y1, z + pz * r], [x + px * r - pz * s, y1 - 0.5, z + pz * r + px * s]], [px, 0, pz]);
      }
    }
  }
  // Gables of the corner pavilions towards the square
  for (const r of [WEST, EAST]) { const [x, z] = r[4]; pinnacle(x + 1.2, z, G + 15, G + 20, 0.7); }

  // Long hall behind, open to the tracks through glass
  const rear = outward(REAR);
  rear.forEach((a, i) => {
    const b = rear[(i + 1) % rear.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 100) { walls1(k, a, b); return; }
    k.windows(a, b, T - 1, T + 6.8, { color: '#d9cfae' }, { bay: 5.2, w: 4.2, y0: T + 0.9, y1: T + 5.2, rise: 1.5, deep: 0.3, glass: WINDOW, lit: 0.9, frame: STEEL, bars: [4, 3] }, i);
  });
  k.paint({ color: '#536878' });
  k.slab(rear, T + 6.8);

  shed(k);
  return {
    near: k.arrays(), ground: G,
    signs: [{ text: 'WROCŁAW GŁÓWNY', at: [-7593.35 + FRONT[0] * 5.95, G + 14.05, 2702.6 + FRONT[1] * 5.95], along: [-0.153, 0.988], height: 1.35, color: '#ff4a2e', glow: 1.3 }],
  };
}

const FRONT_UP: P3 = [-1, 0, 0];

function walls1(k: Kit, a: P2, b: P2): void {
  k.windows(a, b, G - 1, T + 6.8, OCHRE, { ...HIGH, y0: T + 1, y1: T + 4.6 });
}

function dial(k: Kit, at: P3, n: P2, r: number): void {
  const p = (a: number, q: number, out: number): P3 => [at[0] + n[0] * out - n[1] * Math.sin(a) * q, at[1] + Math.cos(a) * q, at[2] + n[1] * out + n[0] * Math.sin(a) * q];
  const disc = (q: number, out: number) => k.face(Array.from({ length: 16 }, (_, i) => p((i / 16) * 2 * Math.PI, q, out)), [n[0], 0, n[1]]);
  k.paint({ color: '#3a3028' });
  disc(r * 1.12, 0.04);
  k.paint({ color: '#f6f2e6', glow: GLOW.bright });
  disc(r, 0.12);
  k.paint({ color: '#1c1c1c' });
  // Ten past ten
  for (const [a, l] of [[-0.9, 0.55], [1.05, 0.82]]) k.face([p(a - 1.57, 0.05, 0.18), p(a, r * l, 0.18), p(a + 1.57, 0.05, 0.18)], [n[0], 0, n[1]]);
}

/** Four arched naves side by side on columns, with a skylight along each ridge */
function shed(k: Kit): void {
  const [spring, rise, seg] = [T + 6.6, 5.2, 10];
  const at = (across: number, along: number, y: number): P3 => { const [x, z] = shedPoint(across, along); return [x, y, z]; };
  const along: P3 = [0.153, 0, -0.98823];
  for (let nave = 0; nave < 4; nave++) {
    const [c0, c1] = [SHED_ROWS[nave], SHED_ROWS[nave + 1]];
    const arc = (i: number): [number, number] => { const t = (i / seg) * 2 - 1; return [lerp(c0, c1, i / seg), spring + rise * (1 - t * t)]; };
    for (let i = 0; i < seg; i++) {
      const [[a, ya], [b, yb]] = [arc(i), arc(i + 1)];
      const light = i >= 3 && i < 7;
      const lift = light ? 0.5 : 0;
      const up: P3 = [(b - a) * 0 - (yb - ya) * 0.98823, b - a, -(yb - ya) * 0.153];
      const quad = [at(a, -1, ya + lift), at(b, -1, yb + lift), at(b, SHED_LENGTH + 1, yb + lift), at(a, SHED_LENGTH + 1, ya + lift)];
      k.paint(light ? { color: '#a9bcc6', glow: '#8a7a58', gloss: 0.5 } : { color: '#5b6d79' });
      k.face(quad, up);
      k.paint(light ? { color: '#cfdde3', glow: '#b39a68' } : { color: '#8b979e', glow: '#6b5a3c' }, 1, 0.5);
      k.face(quad, [-up[0], -up[1], -up[2]]);
    }
    for (let r = 0; r <= 18; r++) {
      k.paint(STEEL);
      for (let i = 0; i < seg; i++) { const [[a, ya], [b, yb]] = [arc(i), arc(i + 1)]; k.bar(at(a, r * SHED_BAY, ya - 0.3), at(b, r * SHED_BAY, yb - 0.3), 0.28); }
      if (r % 2 === 0) k.bar(at(c0, r * SHED_BAY, spring + 0.1), at(c1, r * SHED_BAY, spring + 0.1), 0.1);
    }
    // Glazed ends, open for the trains below the springing
    for (const [end, dir] of [[-0.6, -1], [SHED_LENGTH + 0.6, 1]]) {
      const to: P3 = [along[0] * dir, 0, along[2] * dir];
      for (let i = 0; i < seg; i++) {
        const [[a, ya], [b, yb]] = [arc(i), arc(i + 1)];
        k.paint({ color: '#8fa6b2', glow: '#c9a868', gloss: 0.7 }, 0.9 + (i % 2) * 0.12, 0.6);
        k.sheet([at(a, end, spring), at(b, end, spring), at(b, end, yb - 0.1), at(a, end, ya - 0.1)], to);
        k.paint(STEEL);
        k.bar(at(b, end + dir * 0.1, spring), at(b, end + dir * 0.1, yb), 0.12);
      }
      k.bar(at(c0, end, spring), at(c1, end, spring), 0.4);
      for (let i = 0; i < seg; i++) { const [[a, ya], [b, yb]] = [arc(i), arc(i + 1)]; k.bar(at(a, end, ya), at(b, end, yb), 0.4); }
    }
  }
  for (const row of SHED_ROWS) {
    k.paint(STEEL);
    k.bar(at(row, -1, spring - 0.1), at(row, SHED_LENGTH + 1, spring - 0.1), 0.45);
    for (let r = 0; r <= 18; r++) {
      const [x, z] = shedPoint(row, r * SHED_BAY);
      k.paint({ color: '#c9c4b4' });
      k.column(x, z, 0.42, 0.38, T - 0.6, T + 1.4, 6, false);
      k.paint(STEEL);
      k.column(x, z, 0.2, 0.17, T + 1.4, spring, 6, false);
      if (r < 18) for (const s of [1, -1]) k.bar(at(row, r * SHED_BAY + (s > 0 ? 0 : SHED_BAY), spring - 1.6), at(row, r * SHED_BAY + (s > 0 ? 2 : SHED_BAY - 2), spring - 0.2), 0.12);
    }
  }
}
