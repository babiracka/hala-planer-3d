import { Kit, noise, ring, type P2, type Paint } from './kit';
import { letters } from './facade';
import type { Model } from './model';
import { axis, edges, up } from './parts';
import { GLOW } from '../../utils/palette';

/**
 * Renoma: the department store of 1930 with its bands of pale ceramics, dark window strips and gilded heads, two set-back
 * floors on top, and the wing of 2009 behind copper-brown louvres on a glass shop floor.
 */
const G = -10.08;
const CERAMIC: Paint = { color: '#b9b09c', glow: '#211d16' };
const LEDGE: Paint = { color: '#4a3a2c', glow: '#120d08' };
const PIER: Paint = { color: '#35302d', glow: '#0c0a09' };
const GOLD: Paint = { color: '#d8a93c', glow: '#5c4210', gloss: 0.4 };
const GLASS: Paint = { color: '#43535f', glow: GLOW.warm, gloss: 0.7 };
const SHOP: Paint = { color: '#5a7078', glow: GLOW.bright, gloss: 0.8 };
const FRAME: Paint = { color: '#4b3a30' };
const LOUVRE: Paint = { color: '#7b5844', glow: '#1e120b', gloss: 0.3 };
const BACK: Paint = { color: '#2a2422', glow: '#0e0a08' };
const ROOF: Paint = { color: '#77797a' };

/** Street sides of the old house, outside on the right: from the yard over both round corners to the new wing */
const OLD = ring('-8118.5,3058.2 -8115.2,3127.9 -8115.1,3129 -8114.5,3131 -8113.4,3132.8 -8111.8,3134.2 -8109.8,3135.1 -8058.9,3147.5 -8056.3,3148.1 -8053.7,3147.9 -8051.9,3147.3 -8050.1,3146 -8048.8,3144.4 -8048.2,3143 -8035.2,3091');
const OLD_ALL: P2[] = [...OLD, [-8036.1, 3090.8], [-8102.3, 3075.6], [-8102.5, 3060.4], [-8110.7, 3059.1]];
const TERRACE = ring('-8115.4,3061.6 -8112.2,3127.7 -8111.8,3129.7 -8110.1,3131.6 -8109,3132.2 -8058.2,3144.4 -8055.7,3144.7 -8053.7,3144.1 -8052.3,3142.9 -8051.2,3139.7 -8039.2,3092.9 -8104.7,3077.6 -8105.3,3062.7');
const UPPER = ring('-8112.7,3064.4 -8109.7,3127.6 -8109.1,3129.2 -8108.6,3129.6 -8057.7,3141.9 -8055.4,3142.1 -8054.3,3141.4 -8053.6,3139.1 -8042.2,3094.8 -8097.1,3081.9 -8107.1,3079.6 -8107.6,3064.9');
const NEW = ring('-8036.1,3090.8 -8022.6,2994 -8082.8,2985.7 -8091.2,3047.8 -8102.9,3047.3 -8102.1,3060.3');

/** Rounds off the inner points of an open line */
function rounded(line: readonly P2[], r: number): P2[] {
  const out: P2[] = [line[0]];
  for (let i = 1; i + 1 < line.length; i++) {
    const [p, a, b] = [line[i], axis(line[i], line[i - 1]), axis(line[i], line[i + 1])];
    const d = Math.min(r, a.length / 2.2, b.length / 2.2);
    const [u, v] = [a.at(d), b.at(d)];
    for (let j = 0; j <= 5; j++) { const t = j / 5; out.push([0, 1].map((c) => u[c] * (1 - t) ** 2 + 2 * p[c] * t * (1 - t) + v[c] * t * t) as unknown as P2); }
  }
  return [...out, line[line.length - 1]];
}

/** Which way round a line has its outside on the right */
const outer = (line: readonly P2[], inner: P2): P2[] => (axis(line[0], line[1]).of(inner)[1] < 0 ? [...line] : [...line].reverse());

export function renoma(): Model {
  const k = new Kit(-8070, 3067);
  const old = outer(OLD, [-8080, 3110]);
  const fresh = outer(rounded(NEW, 6), [-8055, 3040]);
  oldHouse(k, old);
  k.paint(ROOF); k.slab(OLD_ALL, G + 22.3);
  for (const [r, y0, y1] of [[TERRACE, 22.3, 25.3], [UPPER, 25.3, 28.3]] as const) {
    for (const [a, b] of edges(r)) {
      k.windows(a, b, G + y0, G + y1 - 0.5, FRAME, { bay: 2.4, w: 2, y0: G + y0 + 0.7, y1: G + y1 - 0.7, glass: GLASS, frame: FRAME, lit: 0.4, deep: 0.15 }, y0);
      k.paint(CERAMIC); k.wall(a, b, G + y1 - 0.5, G + y1);
    }
    k.paint(ROOF, y0 > 23 ? 1.1 : 0.95); k.slab(r, G + y1);
  }
  // Glass roofs over both courts
  k.paint({ color: '#8fb0bc', glow: '#5a4a30', gloss: 0.8 });
  for (const r of [ring('-8106.4,3119 -8100,3094 -8083,3098 -8089,3122.6'), ring('-8079.6,3123 -8074.5,3102.5 -8056.2,3106.8 -8061.2,3127.2')]) k.block(r, G + 28.3, G + 29.6);
  newWing(k, fresh);
  // Roller shutter of the car park, where the driveway reaches the wall
  const lane = axis([-8082.8, 2985.7], [-8022.6, 2994]);
  const gate = lane.at(lane.of([-8060.8, 2988.8])[0], 0);
  k.paint(PIER); k.box(gate[0], gate[1], 60.2, 8.3, 6.4, 0.9, G - 0.6, G + 4.4);
  for (let i = 0; i < 9; i++) { k.paint({ color: '#7b8186' }, i % 2 ? 0.8 : 1); k.box(gate[0], gate[1], 60.2, 8.3, 5.4, 1.1, G - 0.5 + i * 0.5, G + i * 0.5); }
  k.paint(ROOF); k.slab(fresh, G + 28);
  k.paint({ color: '#8d8f90' });
  for (const [x, z, l, w, h] of [[-8052, 3012, 16, 9, 3], [-8060, 3052, 22, 10, 3.4], [-8074, 3028, 8, 6, 2.2]]) k.box(x, z, -8.4, -62, l, w, G + 28, G + 28 + h);
  const west = longest(fresh, (a, b) => Math.abs(a[1] - b[1]) < 20);
  const corner = longest(old, (a, b) => Math.abs(a[1] - b[1]) < 20);
  return {
    near: k.arrays(), ground: G,
    signs: [
      letters(west[0], west[1], axis(...west).length * 0.6, G + 18.4, 'renoma', 5, '#f1e6d2', 1, 1),
      letters(corner[0], corner[1], axis(...corner).length * 0.5, G + 5.95, 'RENOMA', 1.1, '#e2b84c', 1, 0.7),
    ],
  };
}

function longest(line: readonly P2[], fits: (a: P2, b: P2) => boolean): readonly [P2, P2] {
  let best: readonly [P2, P2] = [line[0], line[1]];
  let most = 0;
  for (let i = 0; i + 1 < line.length; i++) { const l = axis(line[i], line[i + 1]).length; if (l > most && fits(line[i], line[i + 1])) { most = l; best = [line[i], line[i + 1]]; } }
  return best;
}

function oldHouse(k: Kit, line: readonly P2[]): void {
  let since = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const l = axis(line[i], line[i + 1]);
    const n = Math.max(1, Math.round(l.length / 4.7));
    for (let j = 0; j < n; j++) {
      const w = l.length / n;
      const [a, b] = [l.at(j * w), l.at((j + 1) * w)];
      const pier = (since += w) > 3.6 || n > 1;
      if (pier) since = 0;
      const [c, d] = [l.at(j * w, -0.4), l.at((j + 1) * w, -0.4)];
      const [e, f] = [l.at(j * w, 0.35), l.at((j + 1) * w, 0.35)];
      // Shop floor
      k.paint(PIER); k.wall(a, b, G - 1, G + 0.5); k.face([up(a, G + 0.5), up(b, G + 0.5), up(d, G + 0.5), up(c, G + 0.5)], [0, 1, 0]);
      k.paint(SHOP, 0.9 + 0.2 * noise(j, i), 0.6 + 0.4 * noise(i, j)); k.wall(c, d, G + 0.5, G + 4.5);
      if (pier) { const p = l.at((j + 0.5) * w, -0.1); k.paint(PIER); k.box(p[0], p[1], b[0] - a[0], b[1] - a[1], 0.8, 0.7, G + 0.5, G + 4.5); }
      for (let s = 0; s < 5; s++) {
        const y = G + 4.5 + s * 4.1;
        // Ceramic band between two dark ledges, the last one is the parapet
        const h = s < 4 ? 1.5 : 1.4;
        k.paint(LEDGE); k.face([up(c, y), up(d, y), up(f, y), up(e, y)], [0, -1, 0]); k.wall(e, f, y, y + 0.22);
        k.paint(GOLD, 0.8); k.wall(e, f, y + 0.22, y + 0.3);
        k.paint(LEDGE, 0.8); k.face([up(e, y + 0.3), up(f, y + 0.3), up(b, y + 0.3), up(a, y + 0.3)], [0, 1, 0]);
        const m = 2;
        for (let u = 0; u < m; u++) for (let v = 0; v < 2; v++) { k.paint(CERAMIC, 0.86 + 0.26 * noise(i * 9 + j + u * 0.5, s * 3 + v)); k.wall(l.at((j + u / m) * w), l.at((j + (u + 1) / m) * w), y + 0.3 + ((h - 0.3) * v) / 2, y + 0.3 + ((h - 0.3) * (v + 1)) / 2); }
        if (s === 4) continue;
        k.paint(LEDGE); k.face([up(a, y + h), up(b, y + h), up(d, y + h), up(c, y + h)], [0, 1, 0]);
        const top = y + 4.1;
        k.paint(GLASS, 0.85 + 0.3 * noise(j, s + i), noise(i + j * 1.7, s) < 0.5 ? 0.8 : 0.04); k.wall(c, d, y + h, top);
        k.paint(FRAME);
        for (const t of w > 3 ? [0, 0.25, 0.75] : [0]) { const p = l.at((j + t) * w, -0.33); k.bar(up(p, y + h), up(p, top), 0.14); }
        k.bar(up(l.at(j * w, -0.35), y + h + 1.6), up(l.at((j + 1) * w, -0.35), y + h + 1.6), 0.1);
        if (!pier) continue;
        // Dark pier with gilded joints and a head on top
        const p = l.at((j + 0.5) * w, -0.1);
        k.paint(PIER); k.box(p[0], p[1], b[0] - a[0], b[1] - a[1], 0.7, 0.6, y + h, top);
        k.paint(GOLD);
        for (let g = 0; g < 4; g++) k.wall(l.at((j + 0.5) * w - 0.35, 0.22), l.at((j + 0.5) * w + 0.35, 0.22), y + h + 0.35 + g * 0.5, y + h + 0.42 + g * 0.5);
        const q = l.at((j + 0.5) * w, 0.4);
        k.column(q[0], q[1], 0.2, 0.26, top - 0.55, top - 0.1, 5);
      }
    }
  }
}

function newWing(k: Kit, line: readonly P2[]): void {
  const n = 17;
  const [y0, y1] = [G + 5.2, G + 28.3];
  const step = (y1 - y0) / n;
  /** The line, moved outwards at its points */
  const out = (d: number): P2[] => line.map((p, i) => {
    const s = [i > 0 ? axis(line[i - 1], p) : null, i + 1 < line.length ? axis(p, line[i + 1]) : null].filter((l) => l && l.length > 0.01);
    let [x, z] = [0, 0];
    for (const l of s) { const [o, q] = [l!.at(0), l!.at(0, 1)]; x += q[0] - o[0]; z += q[1] - o[1]; }
    const h = Math.hypot(x, z) || 1;
    return [p[0] + (x / h) * d, p[1] + (z / h) * d];
  });
  const [inner, edge] = [out(-0.1), out(0.75)];
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b, e, f] = [inner[i], inner[i + 1], edge[i], edge[i + 1]];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.02) continue;
    k.paint(BACK); k.wall(a, b, G - 1, G + 0.2);
    k.windows(a, b, G + 0.2, y0, BACK, { bay: 3, w: 2.8, y0: G + 0.3, y1: G + 4.8, glass: SHOP, frame: FRAME, lit: 0.9, deep: 0.1 }, i);
    k.paint(BACK); k.wall(a, b, y0, y1);
    for (let j = 0; j < n; j++) {
      const y = y0 + j * step;
      k.paint(LOUVRE, 0.92 + 0.14 * noise(j, 3));
      k.wall(e, f, y, y + 0.42);
      k.paint(LOUVRE, 0.6); k.face([up(a, y), up(b, y), up(f, y), up(e, y)], [0, -1, 0]);
      k.paint(LOUVRE, 1.15); k.face([up(a, y + 0.42), up(b, y + 0.42), up(f, y + 0.42), up(e, y + 0.42)], [0, 1, 0]);
    }
    k.paint(LOUVRE); k.wall(e, f, y1 - 0.4, y1); k.face([up(a, y1), up(b, y1), up(f, y1), up(e, y1)], [0, 1, 0]);
  }
}
