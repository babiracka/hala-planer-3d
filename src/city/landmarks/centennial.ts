import { Kit, lerp, resample, ring, type Openings, type P2, type P3, type Paint } from './kit';
import type { Model } from './model';
import { band, circle, edges, helm, scale, up } from './parts';
import { NEEDLE } from './plans';
import { GLOW } from '../../utils/palette';

/**
 * Centennial Hall: four drums of glass and concrete one above the other, four apses, the low ring of foyers around
 * them and the oval entrance hall. The Needle, 96 m of steel on three legs, stands in front of it.
 */
const G = -11.8;
const X = -8588;
const Z = -102;
const CONCRETE: Paint = { color: '#d2c4a2', glow: '#1d160b' };
const GLASS: Paint = { color: '#58513c', glow: GLOW.amber, gloss: 0.5 };
const FRAME: Paint = { color: '#b7a67e' };
const ROOF: Paint = { color: '#8a857a' };
const DOOR: Paint = { color: '#7c3b26', glow: GLOW.amber, gloss: 0.3 };
const COPPER: Paint = { color: '#93614f' };
const STEEL: Paint = { color: '#aab3ba', glow: '#1a222c', gloss: 0.4 };

/** Drums from below: radius, foot, top, foot and head of the windows */
const DRUMS = [[29.7, 0, 31.4, 24.6, 30], [24.6, 31, 35, 32, 34.2], [19, 34.6, 38, 35.6, 37.2], [13, 37.6, 40.6, 38.5, 39.9]];
const APSES: P2[] = [[-8601.6, -77.8], [-8614.7, -115.9], [-8564.5, -90.6], [-8575.3, -128.1]];
/** Foyers around the hall; the entrance hall covers the straight bit in the north-west */
const FOYER = ring('-8604.2,-38.5 -8629.5,-51 -8635.4,-62.5 -8638.1,-70.9 -8639.1,-80.9 -8642.1,-86.3 -8647.1,-97.4 -8650.2,-105.5 -8651.2,-114.3 -8650.7,-118.6 -8658.3,-122.4 -8653,-142.4 -8649.4,-140.8 -8646.9,-145.8 -8639.2,-142.2 -8628.6,-149.8 -8620.1,-152.5 -8610.2,-153.6 -8604.9,-156.6 -8593.8,-161.5 -8585.7,-164.5 -8572.5,-165.2 -8568.8,-172.8 -8549,-167.3 -8550.4,-163.9 -8545.4,-161.4 -8549.1,-153.7 -8541.6,-143.1 -8538.7,-134.1 -8537.6,-126.2 -8534.7,-119.3 -8529.7,-108.3 -8526.7,-100 -8525.7,-91.2 -8526.1,-87.1 -8518.5,-83.3 -8516.1,-75.6 -8522.5,-62.3 -8527.5,-64.7 -8530,-59.8 -8537.5,-63.5 -8548.2,-55.8 -8556.6,-53.1 -8565.5,-52 -8574.2,-49.4 -8583.4,-43.9 -8591.1,-41.1 -8600.6,-40');
const PAVILIONS = [ring('-8540.3,-71.3 -8534.1,-84.1 -8520.1,-77.2 -8526.3,-64.5'), ring('-8657.2,-128.5 -8650.9,-141.2 -8637,-134.4 -8643.2,-121.6'), ring('-8570.6,-157.8 -8564.4,-170.5 -8550.4,-163.7 -8556.6,-151')];
const OVAL = ring('-8610.9,-38.1 -8606.6,-47.7 -8606.3,-50.2 -8607,-53 -8610.1,-56.1 -8612.1,-57.2 -8613.9,-57.9 -8616.1,-57.8 -8617.6,-57.6 -8619.6,-56.6 -8620.6,-54.9 -8625.4,-45.2 -8625.6,-43.3 -8625.4,-41.3 -8624.7,-39.3 -8623.4,-37.5 -8621.7,-36 -8619.7,-35.1 -8617.8,-34.7 -8615.9,-34.7 -8614.4,-35.2 -8613.1,-35.9 -8611.9,-36.9');
const LINK = ring('-8607,-37.6 -8629,-46.4 -8628.3,-48 -8620,-65.9 -8603,-60 -8599,-55.3');
/** Outer edge of the portico, from its western end round to the eastern one */
const PORTICO = ring('-8629,-46.4 -8629.6,-43.7 -8629.5,-40.7 -8628.5,-37.6 -8626.7,-34.8 -8624.1,-32.6 -8621.2,-31.3 -8618.2,-30.8 -8615.5,-31 -8613.3,-31.6 -8611.1,-32.7 -8609.2,-34.2 -8607.7,-36');

export function centennial(far: boolean): Model {
  const k = new Kit(X, Z);
  const glazed = (a: P2, b: P2, y0: number, y1: number, o: Openings, seed: number) => {
    if (!far) { k.windows(a, b, G + y0, G + y1, CONCRETE, { ...o, y0: G + o.y0, y1: G + o.y1 }, seed); return; }
    k.paint(CONCRETE); k.wall(a, b, G + y0, G + o.y0);
    k.paint(GLASS, 1, 0.4); k.wall(a, b, G + o.y0, G + o.y1);
    k.paint(CONCRETE); k.wall(a, b, G + o.y1, G + y1);
  };
  /** Ring of roof between two circles */
  const terrace = (x: number, z: number, r0: number, r1: number, y0: number, y1: number, n: number) => {
    const [o, i] = [circle(x, z, r0, n), circle(x, z, r1, n)];
    k.paint(ROOF);
    o.forEach((p, j) => { const j1 = (j + 1) % n; k.face([up(p, G + y0), up(o[j1], G + y0), up(i[j1], G + y1), up(i[j], G + y1)], [0, 1, 0]); });
  };
  const cornice = (x: number, z: number, r: number, y: number, n: number, skip?: (p: P2) => boolean) => {
    const [o, i] = [circle(x, z, r + 0.7, n), circle(x, z, r, n)];
    o.forEach((p, j) => {
      const q = o[(j + 1) % n];
      if (skip?.([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2])) return;
      k.paint(CONCRETE, 1.06);
      k.wall(p, q, G + y - 0.8, G + y);
      k.paint(CONCRETE, 0.7);
      k.face([up(p, G + y - 0.8), up(q, G + y - 0.8), up(i[(j + 1) % n], G + y - 0.8), up(i[j], G + y - 0.8)], [0, -1, 0]);
    });
  };

  const N = far ? 24 : 48;
  DRUMS.forEach(([r, y0, y1, w0, w1], d) => {
    const c = circle(X, Z, r, N);
    const w = (2 * Math.PI * r) / N;
    c.forEach((a, i) => glazed(a, c[(i + 1) % N], y0, y1, { bay: w, max: 1, w: w * 0.84, y0: w0, y1: w1, deep: 0.4, glass: GLASS, frame: FRAME, lit: 0.8, bars: [d ? 2 : 3, d ? 2 : 4] }, i + d * 50));
    if (!far) cornice(X, Z, r, y1, N);
    const next = DRUMS[d + 1];
    terrace(X, Z, r + (far ? 0 : 0.7), next ? next[0] - 0.1 : 3, y1, next ? next[1] + 0.3 : 42, N);
  });
  k.paint(GLASS);
  k.column(X, Z, 3, 3, G + 41.5, G + 42.8, 12, false);
  k.paint(ROOF);
  k.column(X, Z, 3.4, 0, G + 42.8, G + 43.8, 12);

  APSES.forEach(([x, z], q) => {
    const n = far ? 16 : 36;
    [[21.9, 5, 15.4, 9.6, 14.2], [15.4, 15, 19.5, 16.2, 18.6]].forEach(([r, y0, y1, w0, w1], level) => {
      const c = circle(x, z, r, n);
      const w = (2 * Math.PI * r) / n;
      const hidden = (p: P2) => Math.hypot(p[0] - X, p[1] - Z) < 29.4 || APSES.some((o, i) => i !== q && Math.hypot(p[0] - o[0], p[1] - o[1]) < r - 0.2);
      c.forEach((a, i) => {
        const b = c[(i + 1) % n];
        if (hidden([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])) return;
        glazed(a, b, y0, y1, { bay: w, max: 1, w: w * 0.8, y0: w0, y1: w1, deep: 0.35, glass: GLASS, frame: FRAME, lit: 0.7, bars: [3, level ? 2 : 4] }, i + q * 40);
      });
      if (!far) cornice(x, z, r, y1, n, hidden);
      terrace(x, z, r + (far ? 0 : 0.7), level ? 0.1 : 15.3, y1, y1 + (level ? 1 : 0.4), n);
    });
  });

  k.paint(ROOF);
  k.slab(FOYER, G + 5.5);
  edges(FOYER).forEach(([a, b], i) => glazed(a, b, 0, 6, { bay: 3.1, w: 2.1, y0: 1.1, y1: 4.3, glass: GLASS, frame: FRAME, lit: 0.55, bars: [3, 3] }, i));
  if (!far) {
    for (const p of PAVILIONS) {
      for (const [a, b] of edges(p)) k.windows(a, b, G, G + 7, CONCRETE, { bay: 3.4, w: 2.2, y0: G + 0.2, y1: G + 5, deep: 0.9, glass: DOOR, lit: 0.8, bars: [2, 3] });
      k.paint(CONCRETE, 1.05); band(k, p, G + 7, G + 7.8, 1.06);
      k.paint(ROOF); helm(k, scale(p, 0.75), G + 7.8, G + 9.4, 1);
    }
    entrance(k);
  }
  needle(k, far);
  return { near: k.arrays(), ground: G };
}

function entrance(k: Kit): void {
  for (const [a, b] of edges(LINK)) k.windows(a, b, G, G + 9.4, CONCRETE, { bay: 3, w: 1.6, y0: G + 1, y1: G + 4.6, glass: GLASS, lit: 0.6, bars: [2, 3] });
  k.paint(ROOF); k.slab(LINK, G + 9.4);
  const o = resample(OVAL, 22, true);
  for (const [a, b] of edges(o)) {
    k.windows(a, b, G, G + 4.4, CONCRETE, { bay: 3.4, max: 1, w: 1.9, y0: G + 0.2, y1: G + 3.6, glass: DOOR, lit: 1, bars: [2, 2] });
    k.windows(a, b, G + 4.4, G + 7.5, CONCRETE, { bay: 3.4, max: 1, w: 1.9, y0: G + 5, y1: G + 6.8, glass: GLASS, lit: 1, bars: [2, 2] });
  }
  // Portico: a heavy ring on slender columns
  const line = resample(PORTICO, 27, false);
  const c: P2 = [-8617.5, -44];
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b] = [line[i], line[i + 1]];
    const out: P3 = [(a[0] + b[0]) / 2 - c[0], 0, (a[1] + b[1]) / 2 - c[1]];
    const quad = (p: P2, q: P2, y0: number, y1: number) => k.face([up(p, G + y0), up(q, G + y0), up(q, G + y1), up(p, G + y1)], out);
    k.paint(CONCRETE); quad(a, b, 7.4, 9.9);
    const [e, f] = [far1(a, c, 1.03), far1(b, c, 1.03)];
    k.paint(CONCRETE, 1.08); quad(e, f, 9.9, 10.5);
    k.paint(CONCRETE, 0.75); k.face([up(a, G + 9.9), up(b, G + 9.9), up(f, G + 9.9), up(e, G + 9.9)], [0, -1, 0]);
    k.face([up(a, G + 7.4), up(b, G + 7.4), up(c, G + 7.4)], [0, -1, 0]);
    k.paint(ROOF); k.face([up(e, G + 10.5), up(f, G + 10.5), up(c, G + 10.5)], [0, 1, 0]);
  }
  resample(PORTICO, 10, false).forEach((p) => { const [x, z] = far1(p, c, 0.94); k.paint(CONCRETE, 1.08); k.column(x, z, 0.62, 0.52, G, G + 7.5, 10, false); });
  k.paint(CONCRETE); k.block(scale(o, 0.95), G + 10.4, G + 11.8, ROOF);
  // Shallow dome with the reddish roof
  k.paint(COPPER);
  const [r0, r1] = [scale(o, 0.9), scale(o, 0.5)];
  r0.forEach((p, i) => { const j = (i + 1) % r0.length; k.face([up(p, G + 11.8), up(r0[j], G + 11.8), up(r1[j], G + 13.6), up(r1[i], G + 13.6)], [0, 1, 0]); });
  helm(k, r1, G + 13.6, G + 14.1, 1);
}
const far1 = (p: P2, c: P2, f: number): P2 => [lerp(c[0], p[0], f), lerp(c[1], p[1], f)];

function needle(k: Kit, far: boolean): void {
  const { x, z, ground: g, height, feet } = NEEDLE;
  for (const [fx, fz] of feet) {
    let last: P3 = [fx, g - 0.5, fz];
    const n = far ? 2 : 7;
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const p: P3 = [lerp(fx, x, 1 - (1 - t) ** 2.4), g + 9 * t ** 1.5, lerp(fz, z, 1 - (1 - t) ** 2.4)];
      k.paint(STEEL, i % 2 ? 1 : 0.92);
      k.bar(last, p, lerp(1.1, 1.7, t));
      last = p;
    }
  }
  const r = (y: number) => 1.35 * (1 - y / height) ** 0.8 + 0.05;
  const n = far ? 4 : 26;
  for (let i = 0; i < n; i++) {
    const [y0, y1] = [lerp(4, height, i / n), lerp(4, height, (i + 1) / n)];
    k.paint(STEEL, i % 2 ? 1 : 0.9);
    k.column(x, z, r(y0), r(y1), g + y0, g + y1, far ? 5 : 10, false);
    if (!far && i) { k.paint(STEEL, 0.6); k.column(x, z, r(y0) + 0.1, r(y0) + 0.1, g + y0 - 0.12, g + y0 + 0.12, 10); }
  }
  k.paint({ color: '#c04030', glow: GLOW.red });
  k.column(x, z, 0.22, 0, g + height - 0.4, g + height + 0.8, 5);
}
