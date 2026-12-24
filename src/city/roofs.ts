import type { Builder, RGB } from './tileMesh';
import { BUILDING, type Ring } from './tileFormat';

/**
 * What stands on the roofs: chimneys, lift housings, vents, skylights, dormers. The map knows none of it, so it is
 * made up from the outline and the kind of the building, always the same for the same building. For the eye only.
 */
const BRICK: RGB = [138, 88, 72];
const PLASTER: RGB = [186, 178, 164];
const CAP: RGB = [98, 95, 91];
const SHED: RGB = [172, 168, 160];
const DUCT: RGB = [168, 172, 175];
const PANE: RGB = [150, 168, 178];
/** Things per tile: enough for the old town, a bound for the worst case */
const MAX_THINGS = 1600;
let things = 0;
export const resetRoofs = (): void => { things = 0; };

/** Upright box, `hu` and `hv` = half its size along the direction ux, uz and across it. Its underside is not drawn */
export function boxAt(b: Builder, x: number, z: number, ux: number, uz: number, hu: number, hv: number, y0: number, y1: number, c: RGB, top: RGB = c): void {
  const p = [[-hu, -hv], [hu, -hv], [hu, hv], [-hu, hv]].map(([u, v]) => [x + ux * u - uz * v, z + uz * u + ux * v]);
  const normals = [[uz, -ux], [ux, uz], [-uz, ux], [-ux, -uz]];
  for (let k = 0; k < 4; k++) {
    const [[ax, az], [bx, bz], [nx, nz]] = [p[k], p[(k + 1) % 4], normals[k]];
    const i = b.vert(ax, y0, az, nx, 0, nz, c, 0.85);
    b.vert(ax, y1, az, nx, 0, nz, c, 1);
    b.vert(bx, y1, bz, nx, 0, nz, c, 1);
    b.vert(bx, y0, bz, nx, 0, nz, c, 0.85);
    b.quad(i, i + 1, i + 2, i + 3);
  }
  const i = b.n;
  for (let k = 3; k >= 0; k--) b.vert(p[k][0], y1, p[k][1], 0, 1, 0, top, 1);
  b.quad(i, i + 1, i + 2, i + 3);
}

const inRing = (x: number, z: number, r: Ring): boolean => {
  let c = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c;
  return c;
};

/** `eaves`: top of the walls, `top`: of the roof; the same for a flat one */
export function drawRoofThings(b: Builder, kind: number, rings: Ring[], eaves: number, top: number, height: number, variant: number): void {
  const r = rings[0];
  let [long, ux, uz] = [0, 1, 0];
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const [dx, dz] = [r[i] - r[j], r[i + 1] - r[j + 1]];
    const l = Math.hypot(dx, dz);
    if (l > long) [long, ux, uz] = [l, dx / l, dz / l];
  }
  let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < r.length; i += 2) {
    const [u, v] = [r[i] * ux + r[i + 1] * uz, r[i + 1] * ux - r[i] * uz];
    u0 = Math.min(u0, u); u1 = Math.max(u1, u);
    v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  const [length, depth] = [u1 - u0, v1 - v0];
  /** Boxes in a row along the building, `step` apart, `at` = where across it (0..1), only where the roof is under all of it */
  const row = (step: number, at: number, hu: number, hv: number, h: number, c: RGB, lid: RGB, shift = 0.5): void => {
    const n = Math.max(1, Math.round(length / step));
    for (let k = 0; k < n && things < MAX_THINGS; k++) {
      const [u, v] = [u0 + ((k + shift) / n) * length, v0 + at * depth];
      const [x, z] = [u * ux - v * uz, u * uz + v * ux];
      const on = [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([p, q]) => {
        const [du, dv] = [p * (hu + 0.4), q * (hv + 0.4)];
        const [cx, cz] = [x + ux * du - uz * dv, z + uz * du + ux * dv];
        return inRing(cx, cz, r) && !rings.slice(1).some((o) => inRing(cx, cz, o));
      });
      if (!on) continue;
      things++;
      boxAt(b, x, z, ux, uz, hu, hv, eaves - 0.1, top + h, c, lid);
    }
  };
  const pitched = top > eaves + 0.1;
  const flip = variant % 2 ? 0.36 : 0.64;
  if (kind === BUILDING.house) { if (depth > 5) row(1e3, pitched ? 0.5 + (flip - 0.5) * 0.4 : flip, 0.32, 0.26, pitched ? 0.7 : 1, variant % 3 ? BRICK : PLASTER, CAP, flip); return; }
  if (kind === BUILDING.tenement) {
    if (depth < 6) return;
    row(12, pitched ? 0.5 : flip, 0.3, 0.75, 1.1, variant % 3 ? BRICK : PLASTER, CAP, 0.3);
    if (!pitched) row(17, 1 - flip, 0.5, 0.5, 0.35, PANE, PANE);
    return;
  }
  if (kind === BUILDING.block) {
    if (pitched) { row(16, 0.5, 0.35, 0.6, 1, PLASTER, CAP); return; }
    if (height > 17) row(24, 0.5, 1.6, Math.min(2.4, depth * 0.28), 2.4, SHED, CAP);
    row(9, flip, 0.3, 0.55, 1, PLASTER, CAP, 0.2);
    return;
  }
  if (pitched || depth < 7) return;
  if (kind === BUILDING.industrial) {
    if (depth > 12) for (let at = 6; at < depth; at += 12) row(9, at / depth, 2.8, 0.7, 0.4, PANE, PANE);
    row(19, flip, 0.45, 0.45, 0.8, DUCT, CAP, 0.35);
  } else if (kind === BUILDING.office || kind === BUILDING.public) {
    row(15, flip, 1.3, 0.8, 1.2, DUCT, CAP, 0.35);
    if (depth > 12) row(23, 1 - flip, 0.8, 1.6, 1.7, DUCT, CAP, 0.7);
  }
}

/** Dormers of a steep roof along one wall: from ax, az in the direction dx, dz, outside to the right. `slope` = rise per metre inwards */
export function drawDormers(b: Builder, ax: number, az: number, dx: number, dz: number, len: number, y: number, slope: number, module: number, wall: RGB, roof: RGB, facade: number, plain: number, cover: number): void {
  const [nx, nz] = [dz, -dx];
  const [front, half, high] = [0.5, 0.62, 2.3];
  const back = high / slope;
  const at = (s: number, o: number) => [ax + dx * s - nx * o, az + dz * s - nz * o];
  const n = Math.round(len / module);
  for (let q = 1; q < n - 1; q += 2) {
    const s = ((q + 0.5) * len) / n;
    if (s < 3.6 || s > len - 3.6 || things >= MAX_THINGS) continue;
    things++;
    const [l, r, bl, br] = [at(s - half, front), at(s + half, front), at(s - half, back), at(s + half, back)];
    const low = y + front * slope;
    // The middle of a module with a window
    b.style = facade;
    let i = b.vert(r[0], low, r[1], nx, 0, nz, wall, 1, 0.8, 1.2);
    b.vert(l[0], low, l[1], nx, 0, nz, wall, 1, 0.2, 1.2);
    b.vert(l[0], y + high, l[1], nx, 0, nz, wall, 1, 0.2, 1.8);
    b.vert(r[0], y + high, r[1], nx, 0, nz, wall, 1, 0.8, 1.8);
    b.quad(i, i + 1, i + 2, i + 3);
    b.style = plain;
    i = b.vert(l[0], low, l[1], -dx, 0, -dz, wall, 0.9);
    b.vert(bl[0], y + high, bl[1], -dx, 0, -dz, wall, 0.9);
    b.vert(l[0], y + high, l[1], -dx, 0, -dz, wall, 0.9);
    b.index.push(i, i + 1, i + 2);
    i = b.vert(r[0], low, r[1], dx, 0, dz, wall, 0.9);
    b.vert(r[0], y + high, r[1], dx, 0, dz, wall, 0.9);
    b.vert(br[0], y + high, br[1], dx, 0, dz, wall, 0.9);
    b.index.push(i, i + 1, i + 2);
    // A lid that hangs over a little
    const [tl, tr, tbl, tbr] = [at(s - half - 0.12, front - 0.15), at(s + half + 0.12, front - 0.15), at(s - half - 0.12, back + 0.25), at(s + half + 0.12, back + 0.25)];
    b.style = cover;
    i = b.vert(tr[0], y + high, tr[1], nx * 0.12, 0.99, nz * 0.12, roof, 0.95);
    b.vert(tl[0], y + high, tl[1], nx * 0.12, 0.99, nz * 0.12, roof, 0.95);
    b.vert(tbl[0], y + high + 0.28, tbl[1], nx * 0.12, 0.99, nz * 0.12, roof, 0.95);
    b.vert(tbr[0], y + high + 0.28, tbr[1], nx * 0.12, 0.99, nz * 0.12, roof, 0.95);
    b.quad(i, i + 1, i + 2, i + 3);
  }
  b.style = plain;
}
