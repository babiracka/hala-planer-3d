import { clamp01, Kit, lerp, noise, outward, type P2, type P3, type Paint } from './kit';
import type { Model } from './model';
import { ARENA, arenaStairs, arenaWells, rayHit } from './plans';
import type { Ring } from '../tileFormat';
import { GLOW } from '../../utils/palette';

/**
 * Tarczyński Arena: an oval lantern of glass-fibre mesh on steel rings, standing on a raised esplanade; green stands
 * around the pitch inside, which a car reaches through the service gate. Outlines from OpenStreetMap.
 */
const { x: X, z: Z, ground: G, deck: E, top: TOP } = ARENA;
const GRID = 96;
const CONCRETE: Paint = { color: '#b3b1aa' };
const GREY: Paint = { color: '#8d8f8f' };
const SHADE: Paint = { color: '#5b5d5e' };
const STEEL: Paint = { color: '#d7dadb' };

const pairs = (r: Ring): P2[] => Array.from({ length: r.length / 2 }, (_, i) => [r[i * 2], r[i * 2 + 1]] as const);

export function arena(): Model {
  const k = new Kit(X, Z);
  const angle = (i: number, n = GRID) => (i / n) * 2 * Math.PI;
  const outer = (a: number) => rayHit(X, Z, a, ARENA.outline);
  const inner = (a: number) => rayHit(X, Z, a, ARENA.inner);
  const O = Array.from({ length: GRID + 1 }, (_, i) => outer(angle(i)));
  const I = Array.from({ length: GRID + 1 }, (_, i) => inner(angle(i)));
  /** Between the pitch (0) and the outline (1) */
  const at = (i: number, t: number, y: number): P3 => [lerp(I[i][0], O[i][0], t), y, lerp(I[i][1], O[i][1], t)];

  // --- the gate: distance of a point from its axis
  const [gx, gz, hx, hz] = ARENA.gate.pts;
  const gl = Math.hypot(hx - gx, hz - gz);
  const [ux, uz] = [(hx - gx) / gl, (hz - gz) / gl];
  const offGate = (x: number, z: number) => { const s = (x - gx) * ux + (z - gz) * uz; return s < 0 || s > gl + 5 ? Infinity : Math.abs((x - gx) * uz - (z - gz) * ux); };
  const wide = ARENA.gate.half + 0.3;
  const roof = G + ARENA.gate.height;

  // --- stands: two tiers of steps with a glazed gallery in between
  const tiers = [
    { t0: 0, t1: 0.42, y0: G + 1.1, y1: G + 11.6, rows: 13 },
    { t0: 0.4, t1: 0.86, y0: G + 15.2, y1: G + 32.5, rows: 17 },
  ];
  for (let i = 0; i < GRID; i++) {
    const mid = angle(i + 0.5);
    const to: P3 = [-Math.cos(mid), 0, -Math.sin(mid)];
    tiers.forEach((tier, n) => {
      for (let r = 0; r < tier.rows; r++) {
        const [a, b] = [lerp(tier.t0, tier.t1, r / tier.rows), lerp(tier.t0, tier.t1, (r + 1) / tier.rows)];
        const [y, below] = [lerp(tier.y0, tier.y1, r / tier.rows), r ? lerp(tier.y0, tier.y1, (r - 1) / tier.rows) : tier.y0 - 1.3];
        if (y < roof + 0.4) { const m = at(i, (a + b) / 2, 0); const e = at(i + 1, (a + b) / 2, 0); if (Math.min(offGate(m[0], m[2]), offGate(e[0], e[2]), offGate((m[0] + e[0]) / 2, (m[2] + e[2]) / 2)) < wide) continue; }
        // Aisles every eight sectors, a few white seats among the green
        const aisle = i % 6 === 0;
        k.paint(aisle ? CONCRETE : { color: noise(i * 3.3, r + n * 40) < 0.05 ? '#dfe6dc' : r % 2 ? '#1f7a45' : '#24864d' }, aisle ? 0.85 : 0.94 + 0.12 * noise(i, r));
        k.face([at(i, a, y), at(i + 1, a, y), at(i + 1, b, y), at(i, b, y)], [0, 1, 0]);
        k.paint(aisle ? CONCRETE : { color: '#1a5f37' }, 0.8);
        k.face([at(i, a, below), at(i + 1, a, below), at(i + 1, a, y), at(i, a, y)], to);
      }
    });
    // Boxes behind glass, and the wall above the upper tier
    k.paint(i % 2 ? { color: '#33414a', glow: GLOW.warm, gloss: 0.6 } : { color: '#2b3942', glow: GLOW.warm, gloss: 0.6 }, 1, 0.7);
    k.face([at(i, 0.42, G + 11.2), at(i + 1, 0.42, G + 11.2), at(i + 1, 0.41, G + 14.2), at(i, 0.41, G + 14.2)], to);
    k.paint(CONCRETE, 0.8);
    k.face([at(i, 0.4, G + 13.9), at(i + 1, 0.4, G + 13.9), at(i + 1, 0.42, G + 13.9), at(i, 0.42, G + 13.9)], [0, -1, 0]);
    k.paint(SHADE);
    k.face([at(i, 0.86, G + 31), at(i + 1, 0.86, G + 31), at(i + 1, 0.86, TOP - 1.5), at(i, 0.86, TOP - 1.5)], to);

    // --- the wall under the membrane: glass between concrete fins, seen from the esplanade
    const out: P3 = [-to[0], 0, -to[2]];
    k.paint({ color: '#46525a', glow: GLOW.bright, gloss: 0.5 }, 0.9 + 0.2 * noise(i), 0.5);
    k.face([at(i, 0.9, E), at(i + 1, 0.9, E), at(i + 1, 0.9, E + 6.2), at(i, 0.9, E + 6.2)], out);
    k.paint(CONCRETE, 0.7);
    k.face([at(i, 0.9, E + 6.2), at(i + 1, 0.9, E + 6.2), at(i + 1, 0.9, TOP - 2), at(i, 0.9, TOP - 2)], out);
    k.paint(SHADE);
    k.face([at(i, 0.9, E + 6.2), at(i + 1, 0.9, E + 6.2), at(i + 1, 1, E + 5), at(i, 1, E + 5)], [0, -1, 0]);
    if (i % 2 === 0) { k.paint(STEEL); const [p, q] = [at(i, 0.985, E), at(i, 0.985, E + 5)]; k.bar(p, q, 0.55); }
  }

  // --- roof: mesh over the stands, a ring of glass over the edge of the pitch
  const crest = (a: number) => TOP + 0.8 * Math.cos(2 * a);
  const ringRoof: Array<[number, number, Paint, Paint]> = [
    [1.0, 0.36, { color: '#d9d8d2' }, { color: '#a9aaa7', glow: '#3f5a66' }],
    [0.36, 0.12, { color: '#8ea3ae', gloss: 0.5 }, { color: '#a7bac4', glow: '#4c6a78' }],
  ];
  for (let i = 0; i < GRID; i++) {
    const [a, b] = [angle(i), angle(i + 1)];
    const h = (t: number, q: number) => crest(q) - (1 - t) * 3.4;
    for (const [t1, t0, top, under] of ringRoof) {
      const quad = [at(i, t1, h(t1, a)), at(i + 1, t1, h(t1, b)), at(i + 1, t0, h(t0, b)), at(i, t0, h(t0, a))];
      k.paint(top, 0.97 + 0.06 * (i % 2));
      k.face(quad, [0, 1, 0]);
      k.paint(under);
      k.face(quad.map((p) => [p[0], p[1] - 0.35, p[2]] as const), [0, -1, 0]);
    }
    // Lights along the inner edge
    k.paint({ color: '#e8ecee', glow: GLOW.bright });
    k.face([at(i, 0.12, h(0.12, a) - 0.9), at(i + 1, 0.12, h(0.12, b) - 0.9), at(i + 1, 0.12, h(0.12, b)), at(i, 0.12, h(0.12, a))], [-Math.cos(a), 0, -Math.sin(a)]);
    k.face([at(i, 0.13, h(0.12, a) - 0.9), at(i + 1, 0.13, h(0.12, b) - 0.9), at(i + 1, 0.12, h(0.12, b) - 0.9), at(i, 0.12, h(0.12, a) - 0.9)], [0, -1, 0]);
    if (i % 2 === 0) {
      k.paint(STEEL);
      k.bar(at(i, 0.98, h(1, a) - 1.4), at(i, 0.13, h(0.12, a) - 0.7), 0.35);
      k.bar(at(i, 0.98, h(1, a) - 3.6), at(i, 0.5, h(0.5, a) - 1), 0.3);
    }
  }

  // --- membrane: four belts between steel rings, wider towards the top, ribbed from top to bottom
  const n = 192;
  const belts = [E + 4.6, E + 11.6, E + 18.8, E + 26.2, TOP];
  const swell = [0.985, 1.0, 1.012, 1.02, 1.024];
  // Green over blue at night
  const LIGHT = ['#1c49ff', '#1470f0', '#10a08a', '#17c456'];
  const skin = (a: number, j: number): P3 => {
    const p = outer(a);
    const y = j === 4 ? crest(a) : belts[j] + 0.5 * Math.cos(2 * a) * (j / 4);
    return [X + (p[0] - X) * swell[j], y, Z + (p[1] - Z) * swell[j]];
  };
  const S = Array.from({ length: n + 1 }, (_, i) => belts.map((_b, j) => skin(angle(i, n), j)));
  for (let i = 0; i < n; i++) {
    const m = angle(i + 0.5, n);
    const out: P3 = [Math.cos(m), 0, Math.sin(m)];
    for (let j = 0; j < 4; j++) {
      const p = [S[i][j], S[i + 1][j], S[i + 1][j + 1], S[i][j + 1]].map((q, c) => [q[0], q[1] + (c < 2 ? 0.25 : -0.25), q[2]] as const);
      // Panels bulge a little: light and dark stripes
      k.paint({ color: '#d3ccc0', glow: LIGHT[j] }, (i % 2 ? 0.9 : 1.02) * (0.97 + 0.06 * noise(i, j)), i % 2 ? 0.75 : 1);
      k.face(p, out);
      k.paint({ color: '#8f8d88', glow: LIGHT[j] }, 1, 0.25);
      k.face(p, [-out[0], 0, -out[2]]);
    }
    k.paint(STEEL);
    for (let j = 0; j <= 4; j++) k.bar(S[i][j], S[i + 1][j], j === 4 ? 0.7 : 0.5);
  }

  // --- esplanade
  const edge = outward(pairs(ARENA.esplanade));
  const wells = arenaWells().map(pairs);
  k.paint({ color: '#a7a49c' });
  k.slab(edge, E, true, [pairs(ARENA.outline), ...wells]);
  // Under the stands, so that nothing shows below
  for (let i = 0; i < GRID; i++) { k.paint(GREY); k.face([at(i, 0.88, E), at(i + 1, 0.88, E), at(i + 1, 1.003, E), at(i, 1.003, E)], [0, 1, 0]); }
  const rim = (a: P2, b: P2) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.1) return;
    k.paint(CONCRETE);
    k.wall(a, b, E - 0.9, E + 0.02);
    const [dx, dz] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    // Dark undercroft behind pillars
    k.paint({ color: '#4d5052', glow: '#5a4a30' }, 1, 0.4);
    k.wall([a[0] - dz * 0.6, a[1] + dx * 0.6], [b[0] - dz * 0.6, b[1] + dx * 0.6], G - 1, E - 0.9);
    k.paint(CONCRETE, 0.92);
    const c = Math.max(1, Math.round(len / 6));
    for (let i = 0; i < c; i++) { const s = ((i + 0.5) / c) * len; k.box(a[0] + dx * s - dz * 0.3, a[1] + dz * s + dx * 0.3, dx, dz, 0.6, 0.55, G - 1, E - 0.9); }
    // Railing
    k.paint(STEEL, 0.9);
    const [p, q]: P3[] = [[a[0], E + 1.1, a[1]], [b[0], E + 1.1, b[1]]];
    k.bar(p, q, 0.08);
    for (let i = 0; i <= c * 2; i++) k.bar([lerp(p[0], q[0], i / (c * 2)), E, lerp(p[2], q[2], i / (c * 2))], [lerp(p[0], q[0], i / (c * 2)), E + 1.1, lerp(p[2], q[2], i / (c * 2))], 0.06);
  };
  edge.forEach((a, i) => {
    const b = edge[(i + 1) % edge.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const s = [0.1, 0.3, 0.5, 0.7, 0.9].map((t) => offGate(lerp(a[0], b[0], t), lerp(a[1], b[1], t)));
    if (Math.min(...s) > wide || len < 6) { rim(a, b); return; }
    // The gate: wall left and right of it and above
    const [dx, dz] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const det = ux * dz - uz * dx;
    const m = ((a[0] - gx) * uz - (a[1] - gz) * ux) / det;
    const w = wide / Math.abs(det);
    const p = (t: number): P2 => [a[0] + dx * t, a[1] + dz * t];
    rim(a, p(clamp01((m - w) / len) * len));
    rim(p(clamp01((m + w) / len) * len), b);
    k.paint({ color: '#2f8a52' });
    k.wall(p(m - w), p(m + w), roof, E + 0.02);
  });
  // Way in: walls, ceiling with lamps, as far as the stands reach over it
  const along = (s: number, side: number): P2 => [gx + ux * s - uz * side, gz + uz * s + ux * side];
  const steps = 30;
  const cover = (s: number) => { // height of the stands above the way
    const [px, pz] = along(s, 0);
    const a = Math.atan2(pz - Z, px - X);
    const [i, o] = [inner(a), outer(a)];
    const t = (Math.hypot(px - X, pz - Z) - Math.hypot(i[0] - X, i[1] - Z)) / (Math.hypot(o[0] - X, o[1] - Z) - Math.hypot(i[0] - X, i[1] - Z));
    return lerp(tiers[0].y0, tiers[0].y1, t / tiers[0].t1) + 0.9;
  };
  for (let i = 0; i < steps; i++) {
    const [s0, s1] = [7.4 + ((gl - 12.9) * i) / steps, 7.4 + ((gl - 12.9) * (i + 1)) / steps];
    const [h0, h1] = [Math.min(roof, cover(s0)), Math.min(roof, cover(s1))];
    if (h0 < G + 0.6) break;
    for (const side of [-1, 1]) {
      const [a, b] = [along(s0, side * wide), along(s1, side * wide)];
      k.paint(CONCRETE, 0.75 + 0.1 * (i % 2));
      k.sheet([[a[0], G - 0.5, a[1]], [b[0], G - 0.5, b[1]], [b[0], Math.max(G + 1, h1), b[1]], [a[0], Math.max(G + 1, h0), a[1]]], [uz * side, 0, -ux * side]);
    }
    if (h1 < roof) continue;
    const [a, b, c, d] = [along(s0, -wide), along(s1, -wide), along(s1, wide), along(s0, wide)];
    k.paint(SHADE);
    k.face([a, b, c, d].map((p) => [p[0], roof, p[1]] as const), [0, -1, 0]);
    if (i % 3 === 1) { k.paint({ color: '#ffffff', glow: GLOW.bright }); const m = along((s0 + s1) / 2, 0); k.box(m[0], m[1], ux, uz, 1.6, 0.4, roof - 0.12, roof - 0.02, true); }
  }
  for (const w of wells) {
    // Seen from above: the far wall of the round openings
    k.paint(CONCRETE, 0.7);
    const o = outward(w);
    o.forEach((a, i) => { const b = o[(i + 1) % o.length]; k.wall(b, a, G - 0.5, E); k.paint(STEEL, 0.9); k.bar([a[0], E + 1.1, a[1]], [b[0], E + 1.1, b[1]], 0.08); k.paint(CONCRETE, 0.7); });
  }
  for (const [x, z, r] of ARENA.pavilions) {
    k.paint({ color: '#5c6b72', glow: GLOW.warm, gloss: 0.6 }, 1, 0.6);
    k.column(x, z, r - 0.6, r - 0.6, E, E + 3.6, 20, false);
    k.paint({ color: '#e4e3dd' });
    k.column(x, z, r, r, E + 3.4, E + 4.4, 20);
  }
  for (const [ax, az, bx, bz, cx, cz, dx, dz] of arenaStairs()) {
    const c = 16;
    k.paint(CONCRETE);
    const len = Math.hypot(cx - bx, cz - bz);
    for (let i = 0; i < c; i++) {
      const t = (i + 0.5) / c;
      const [mx, mz] = [(lerp(ax, dx, t) + lerp(bx, cx, t)) / 2, (lerp(az, dz, t) + lerp(bz, cz, t)) / 2];
      k.box(mx, mz, cx - bx, cz - bz, len / c, Math.hypot(bx - ax, bz - az), G - 0.5, lerp(G + 0.35, E, (i + 1) / c));
    }
  }
  return {
    near: k.arrays(), ground: G,
    signs: [
      { text: 'ŚLĄSK WROCŁAW', ...onStand(at, 24, 0.63, G + 24.4), height: 7, color: '#ffffff', glow: 0.25 },
      { text: 'WROCŁAW', ...onStand(at, 72, 0.63, G + 24.4), height: 7, color: '#ffffff', glow: 0.25 },
      { text: 'TARCZYŃSKI ARENA', at: [...outerSign(48)] as unknown as P3, along: [0.05, 1], height: 3.4, color: '#f4f6f6', glow: 1 },
    ],
  };
}

/** Lettering lying on the seats of the upper tier */
function onStand(at: (i: number, t: number, y: number) => P3, i: number, t: number, y: number): { at: P3; along: P2; tilt: number } {
  const [p, q, m] = [at(i - 2, t, y), at(i + 2, t, y), at(i, t, y + 1.1)];
  const l = Math.hypot(q[0] - p[0], q[2] - p[2]);
  // Read from the pitch: from its middle the angles run to the right
  return { at: m, along: [(q[0] - p[0]) / l, (q[2] - p[2]) / l], tilt: 0.96 };
}

function outerSign(i: number): P3 {
  const a = (i / GRID) * 2 * Math.PI;
  const [x, z] = rayHit(X, Z, a, ARENA.outline);
  return [X + (x - X) * 1.03, E + 22.6, Z + (z - Z) * 1.03];
}
