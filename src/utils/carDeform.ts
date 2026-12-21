import { DENT_STRIDE, MAX_TOTAL_DENT } from './carDamage';

/**
 * Sheet-metal dents on car-space vertex positions (no three.js, testable).
 *
 * Each dent pushes vertices inside a squashed sphere around its centre inwards along the
 * contact direction, with a smooth falloff and a deterministic "crumple" ripple so panels
 * look buckled rather than scaled. Overlapping dents add up, capped per vertex.
 * Runs on impact (not per frame): one pass over the vertices with a cheap sphere reject.
 */

/** Vertical radius relative to the horizontal one (dents are wider than tall) */
const DENT_Y_SCALE = 0.72;

/**
 * Write deformed positions of `orig` into `out` (both xyz triplets, `count` vertices).
 * Sets affected[i] = 1 for displaced vertices. Vertices with frozen[i] = 1 (pieces lying on
 * the ground) keep whatever `out` holds and are reported as not affected.
 * Returns how many vertices moved.
 */
export function deformPositions(
  orig: ArrayLike<number>,
  out: Float32Array,
  count: number,
  dents: Float32Array,
  dentCount: number,
  affected: Uint8Array,
  frozen: Uint8Array | null = null
): number {
  let moved = 0;
  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    if (frozen && frozen[i]) {
      affected[i] = 0;
      continue;
    }
    const x = orig[i3];
    const y = orig[i3 + 1];
    const z = orig[i3 + 2];
    let ox = 0;
    let oy = 0;
    let oz = 0;
    for (let d = 0; d < dentCount; d++) {
      const o = d * DENT_STRIDE;
      const r = dents[o + 5];
      const ex = x - dents[o];
      const ez = z - dents[o + 2];
      const horiz = ex * ex + ez * ez;
      const r2 = r * r;
      if (horiz >= r2) continue;
      const ey = (y - dents[o + 1]) / DENT_Y_SCALE;
      const dist2 = horiz + ey * ey;
      if (dist2 >= r2) continue;
      const f = 1 - dist2 / r2;
      const w = f * f;
      const seed = dents[o + 7] * 6.2832;
      // Buckling ripple: 0.55..1.0 of the depth, varies over a few centimetres
      const ripple =
        0.78 + 0.22 * Math.sin(x * 13.1 + seed) * Math.sin(y * 11.7 + seed * 1.7) * Math.sin(z * 12.3 + seed * 0.6);
      const push = dents[o + 6] * w * ripple;
      const dx = dents[o + 3];
      const dz = dents[o + 4];
      // Inwards along the contact direction, a little sag, and a sideways wrinkle
      const wrinkle = dents[o + 6] * w * 0.22 * Math.sin((x * dz - z * dx) * 9.0 + seed);
      ox += -dx * push + dz * wrinkle;
      oz += -dz * push - dx * wrinkle;
      oy += -push * 0.18;
    }
    if (ox === 0 && oy === 0 && oz === 0) {
      out[i3] = x;
      out[i3 + 1] = y;
      out[i3 + 2] = z;
      affected[i] = 0;
      continue;
    }
    const len = Math.sqrt(ox * ox + oy * oy + oz * oz);
    if (len > MAX_TOTAL_DENT) {
      const k = MAX_TOTAL_DENT / len;
      ox *= k;
      oy *= k;
      oz *= k;
    }
    out[i3] = x + ox;
    out[i3 + 1] = y + oy;
    out[i3 + 2] = z + oz;
    affected[i] = 1;
    moved++;
  }
  return moved;
}

/**
 * Recompute normals of the affected vertices only (others keep the authored normals, so
 * hard edges and custom shading elsewhere stay untouched; frozen ones keep their current
 * normals). `index` null = non-indexed.
 */
export function recomputeAffectedNormals(
  pos: Float32Array,
  normals: Float32Array,
  origNormals: ArrayLike<number>,
  index: ArrayLike<number> | null,
  vertexCount: number,
  affected: Uint8Array,
  frozen: Uint8Array | null = null
): void {
  for (let i = 0; i < vertexCount; i++) {
    const i3 = i * 3;
    if (frozen && frozen[i]) continue;
    if (affected[i]) {
      normals[i3] = 0;
      normals[i3 + 1] = 0;
      normals[i3 + 2] = 0;
    } else {
      normals[i3] = origNormals[i3];
      normals[i3 + 1] = origNormals[i3 + 1];
      normals[i3 + 2] = origNormals[i3 + 2];
    }
  }
  const triCount = Math.floor((index ? index.length : vertexCount) / 3);
  for (let t = 0; t < triCount; t++) {
    const a = index ? index[t * 3] : t * 3;
    const b = index ? index[t * 3 + 1] : t * 3 + 1;
    const c = index ? index[t * 3 + 2] : t * 3 + 2;
    if (!affected[a] && !affected[b] && !affected[c]) continue;
    const a3 = a * 3;
    const b3 = b * 3;
    const c3 = c * 3;
    const e1x = pos[b3] - pos[a3];
    const e1y = pos[b3 + 1] - pos[a3 + 1];
    const e1z = pos[b3 + 2] - pos[a3 + 2];
    const e2x = pos[c3] - pos[a3];
    const e2y = pos[c3 + 1] - pos[a3 + 1];
    const e2z = pos[c3 + 2] - pos[a3 + 2];
    // Area-weighted face normal
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    if (affected[a]) {
      normals[a3] += nx;
      normals[a3 + 1] += ny;
      normals[a3 + 2] += nz;
    }
    if (affected[b]) {
      normals[b3] += nx;
      normals[b3 + 1] += ny;
      normals[b3 + 2] += nz;
    }
    if (affected[c]) {
      normals[c3] += nx;
      normals[c3 + 1] += ny;
      normals[c3 + 2] += nz;
    }
  }
  for (let i = 0; i < vertexCount; i++) {
    if (!affected[i]) continue;
    const i3 = i * 3;
    const l = Math.hypot(normals[i3], normals[i3 + 1], normals[i3 + 2]);
    if (l > 1e-12) {
      normals[i3] /= l;
      normals[i3 + 1] /= l;
      normals[i3 + 2] /= l;
    } else {
      normals[i3] = origNormals[i3];
      normals[i3 + 1] = origNormals[i3 + 1];
      normals[i3 + 2] = origNormals[i3 + 2];
    }
  }
}
