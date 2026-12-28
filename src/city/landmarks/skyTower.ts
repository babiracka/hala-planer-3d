import { area, clamp01, Kit, lerp, noise, resample, ring, type P2, type Paint } from './kit';
import type { Model } from './model';
import { GLOW } from '../../utils/palette';

/**
 * Sky Tower: an elliptical tower of 212 m with a slanting top, the "sail" that swings up to it from the street and
 * the shopping centre underneath. Outlines from OpenStreetMap, proportions from photographs.
 */
const G = -8.9;
const TOWER = ring('-7062.6,3921.2 -7061.3,3925.9 -7055.8,3930.9 -7049.2,3933.9 -7041.6,3934.8 -7033.5,3933.6 -7026.3,3930.8 -7020.5,3926.5 -7014.7,3919.5 -7013.6,3913.1 -7015.2,3907.9 -7019.1,3903.8 -7025.5,3900.1 -7035,3899.2 -7043.3,3900.6 -7050.2,3902.8 -7057.3,3908 -7062.1,3913.8 -7063,3918.9');
/** The sail from the street to the tower: the hollow side and the round one */
const INNER = ring('-7041,3814.3 -7047.7,3822.7 -7053.7,3833.6 -7058.3,3847.3 -7060.1,3859.9 -7059.9,3872.3 -7057.2,3887.9 -7051.6,3903.6');
const OUTER = ring('-7050.8,3801.9 -7061.3,3814.4 -7069.1,3829.2 -7074.4,3844.9 -7076.8,3861.6 -7076.5,3875 -7073.8,3891 -7069.1,3906.1');
const MALL = ring('-7059.4,3928.5 -7076.8,3917.9 -7093.1,3908 -7105,3900.1 -7108.9,3896.2 -7110.9,3891.8 -7111.3,3887.5 -7110.5,3883.4 -7108.5,3880.4 -7110.4,3879.2 -7101.4,3865.2 -7065,3808.3 -7060.3,3801 -7046.8,3780 -7045.1,3788.8 -7034.6,3786.4 -7034,3789.2 -7024,3787.1 -7009.1,3796.7 -6948.4,3836 -6931.5,3847 -6928,3851 -6926.8,3855.2 -6927.1,3859.4 -6963.9,3963 -6969.5,3979.2 -6973.8,3984.4 -6979.4,3987.1 -6984,3987.6 -6990,3986.2 -6998.9,3978 -7006.1,3973.5 -7017.5,3923.4 -7026.3,3930.8 -7033.5,3933.6 -7041.6,3934.8 -7049.2,3933.9 -7055.8,3930.9');

const GLASS: Paint = { color: '#40566b', glow: GLOW.warm, gloss: 0.9 };
const BAND: Paint = { color: '#a3b0ba', gloss: 0.3 };
const DARK: Paint = { color: '#262d36', gloss: 0.35 };
const FIN: Paint = { color: '#7f8d99' };
const STONE: Paint = { color: '#d8cdb6' };
const FLOOR = 3.9;
const PODIUM = 9.6;

/** Tower in full detail or as a shape for the horizon */
export function skyTower(far: boolean): Model {
  const k = new Kit(-7040, 3890);
  /** Bands of glass and panel up a wall whose top slants */
  const storeys = (line: P2[], closed: boolean, y0: number, top: (p: P2) => number, dark: (floor: number, i: number, a: P2) => boolean) => {
    const n = closed ? line.length : line.length - 1;
    const at = (i: number) => line[closed ? (i + line.length) % line.length : Math.max(0, Math.min(line.length - 1, i))];
    const normal = (i: number): P2 => { const [a, b] = [at(i - 1), at(i + 1)]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; };
    const high = Math.max(...line.map(top));
    const step = far ? FLOOR * 5 : FLOOR;
    for (let i = 0; i < n; i++) {
      const [a, b, na, nb] = [at(i), at(i + 1), normal(i), normal(i + 1)];
      const [ta, tb] = [top(a), top(b)];
      for (let y = y0, f = 0; y < high; y += step, f++) {
        const strip = (lo: number, hi: number) => k.round(a, b, na, nb, G + Math.min(lo, ta), G + Math.min(hi, ta), G + Math.min(lo, tb), G + Math.min(hi, tb));
        const floor = far ? f * 5 : f;
        if (dark(floor, i / n, a)) { k.paint(DARK); strip(y, y + step); continue; }
        k.paint(BAND, 0.94 + 0.12 * noise(floor));
        strip(y, y + step * 0.36);
        // A flat spans a few panes: they are lit together
        const home = noise(Math.floor(i / 3), floor);
        k.paint(GLASS, 0.8 + 0.4 * noise(i, floor), far ? 0.3 : home < 0.42 ? 0.55 + home : 0.02);
        strip(y + step * 0.36, y + step);
      }
      if (!far && i % 2 === 0) {
        k.paint(FIN);
        const [x, z] = [a[0] + na[0] * 0.08, a[1] + na[1] * 0.08];
        k.box(x, z, na[0], na[1], 0.3, 0.16, G + y0, G + ta);
      }
    }
  };

  // Highest over the west end, 22 m lower over the east
  const cut = (p: P2) => lerp(188, 212, clamp01((p[1] - 3899) / 36));
  const tower = resample(TOWER, far ? 24 : 72, true, true);
  if (area(tower) < 0) tower.reverse();
  const technical = (f: number) => f === 9 || f === 10 || f === 20 || f === 21 || f === 37;
  storeys(tower, true, PODIUM, cut, (f, _i, a) => (far ? f === 10 || f === 20 : technical(f)) || (a[0] < -7059 && a[1] > 3916 && a[1] < 3927));
  k.paint(DARK);
  k.slab(tower, (x, z) => G + cut([x, z]) - 1.2);
  if (!far) {
    // Parapet from inside
    k.paint(BAND, 0.8);
    tower.forEach((a, i) => { const b = tower[(i + 1) % tower.length]; k.face([[a[0], G + cut(a) - 1.2, a[1]], [b[0], G + cut(b) - 1.2, b[1]], [b[0], G + cut(b), b[1]], [a[0], G + cut(a), a[1]]], [a[1] - b[1], 0, b[0] - a[0]]); });
    k.paint({ color: '#8d959c' });
    k.box(-7038, 3921, 0, 1, 14, 9, G + 196, G + 206);
    k.paint({ color: '#c8ccd0', glow: GLOW.red });
    k.column(-7040, 3929, 0.25, 0.12, G + 205, G + 219, 5);
  }

  // The sail: 42 m by the street, twice that where it leans on the tower
  const sail = (p: P2) => { const t = clamp01((p[1] - 3802) / 104); return 40 + 43 * t * t * (0.55 + 0.45 * t); };
  const n = far ? 8 : 44;
  const [inner, outer] = [resample(INNER, n, false, true), resample(OUTER, n, false, true)];
  const roofDark = (f: number) => far ? false : f === 9;
  storeys([...outer].reverse(), false, PODIUM, sail, roofDark);
  storeys(inner, false, PODIUM, sail, roofDark);
  storeys(resample([outer[0], inner[0]].reverse(), far ? 2 : 9, false).reverse(), false, PODIUM, sail, roofDark);
  storeys(resample([inner[0], outer[0]], far ? 2 : 9, false), false, PODIUM, sail, roofDark);
  for (let i = 0; i + 1 < n; i++) {
    const [a, b, c, d] = [inner[i], inner[i + 1], outer[i + 1], outer[i]];
    k.paint(DARK);
    k.face([a, b, c, d].map((p) => [p[0], G + sail(p) - 0.6, p[1]] as const), [0, 1, 0]);
    // Louvres across the roof
    if (!far && i % 2) { k.paint(FIN); k.bar([a[0], G + sail(a), a[1]], [d[0], G + sail(d), d[1]], 0.35); }
  }
  if (far) return { near: k.arrays(), ground: G };

  // Shopping centre: shop windows, pale stone, one long band of glass, stone again
  const mall = area(MALL) > 0 ? MALL : [...MALL].reverse();
  mall.forEach((a, i) => {
    const b = mall[(i + 1) % mall.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const mz = (a[1] + b[1]) / 2;
    const mx = (a[0] + b[0]) / 2;
    k.paint(STONE, 0.55);
    k.wall(a, b, G - 1.5, G + 0.35);
    // The corner by the crossing is all greenish glass
    if (mz < 3796) {
      const m = Math.max(1, Math.round(len / 2.2));
      for (let j = 0; j < m; j++) for (let f = 0; f < 4; f++) {
        const [p, q]: P2[] = [[lerp(a[0], b[0], j / m), lerp(a[1], b[1], j / m)], [lerp(a[0], b[0], (j + 1) / m), lerp(a[1], b[1], (j + 1) / m)]];
        k.paint({ color: '#5d8178', glow: '#d8ffe0', gloss: 0.9 }, 0.85 + 0.3 * noise(i * 7 + j, f), 0.55);
        k.wall(p, q, G + 0.35 + f * 3, G + 0.35 + f * 3 + 2.8);
        k.paint(FIN, 0.7);
        k.wall(p, q, G + 0.35 + f * 3 + 2.8, G + 0.35 + (f + 1) * 3);
      }
      return;
    }
    const entrance = mx > -7000 && mz < 3850 && mz > 3800;
    k.windows(a, b, G + 0.35, G + 4.9, entrance ? DARK : STONE, { bay: 4.2, w: 3.7, y0: G + 0.5, y1: G + 4.3, deep: 0.5, glass: { color: '#2c3a42', glow: GLOW.bright, gloss: 0.8 }, lit: 0.9, frame: DARK, bars: [3, 1] }, i);
    k.windows(a, b, G + 4.9, G + 10.6, STONE, { bay: 2.1, w: 1.85, y0: G + 6.1, y1: G + 8.7, deep: 0.35, glass: { color: '#2b343c', glow: GLOW.bright, gloss: 0.8 }, lit: 0.45, frame: DARK }, i + 50);
  });
  k.paint({ color: '#8b8a84' });
  k.slab(mall, G + 10.4);
  return { near: k.arrays(), ground: G, signs: [{ text: 'SKY TOWER', at: [-7016.4, G + 9.7, 3791.7], along: [-0.84, -0.54], height: 1.7, color: '#ffffff', glow: 1 }] };
}
