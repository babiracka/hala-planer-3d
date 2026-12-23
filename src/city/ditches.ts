import { TILE_SIZE } from './tileFormat.ts';

/**
 * Ditches beside ordinary roads (those of the mountain road are part of its strip, see mountainRoad.ts).
 *
 * public/ditches-city.bin, written by scripts/city/build-ditches.mjs, holds their axes for all regions; the tiles know
 * nothing of them. Little endian: u16 magic, u16 lines; per line u16 points, the first one as x, z (int32, cm), the
 * others as steps from the one before (int16, 2 cm). The tile worker sinks the ground along them, and the wheels feel
 * the very same shape (`ditchDepth`). Only erasable TypeScript: Node runs this file as is.
 */
export const DITCH_DEPTH = 0.4;
/** From the axis to the lip, and half of the flat bottom (m) */
export const DITCH_HALF = 1.2;
export const DITCH_BOTTOM = 0.3;
/** Both ends run out to a point over this distance (m) */
const TAPER = 2;
const HALF = TILE_SIZE / 2;
const MAGIC = 0x4944; // "DI"
const STEP = 0.02;

/**
 * Numbers per piece: both ends of the axis (m from the tile centre), the cuts there (mitred, reaching 1 m off the
 * axis), and how much of the full width and depth there is at each: 0 at the end of a ditch, else 1
 */
export const DITCH_SIZE = 10;
/** Cells along a tile's side to find them by: those of the 20 m terrain grid */
export const DITCH_CELLS = 25;

/** How deep the piece at `i` is at a point (m), 0 beside it */
export function ditchDepth(d: Float32Array, i: number, x: number, z: number): number {
  const ax = x - d[i];
  const az = z - d[i + 1];
  // Off the cut at either end, positive inside
  if (d[i + 4] * -az + d[i + 5] * ax < -0.005 || d[i + 6] * (z - d[i + 3]) - d[i + 7] * (x - d[i + 2]) < -0.005) return 0;
  const dx = d[i + 2] - d[i];
  const dz = d[i + 3] - d[i + 1];
  const l2 = dx * dx + dz * dz;
  const t = Math.max(0, Math.min(1, (ax * dx + az * dz) / l2));
  const s = d[i + 8] + (d[i + 9] - d[i + 8]) * t;
  const off = Math.abs(ax * dz - az * dx) / Math.sqrt(l2);
  return DITCH_DEPTH * Math.max(0, Math.min(s, (DITCH_HALF * s - off) / (DITCH_HALF - DITCH_BOTTOM)));
}

/** Depth of the ditch at a point of a tile (m); `start`, `items`: DITCH_CELLS² lists of pieces */
export function ditchAt(d: Float32Array, start: Uint32Array, items: Uint16Array, x: number, z: number): number {
  if (!d.length) return 0;
  const u = Math.max(0, Math.min(DITCH_CELLS - 1, Math.floor(((x + HALF) * DITCH_CELLS) / TILE_SIZE)));
  const v = Math.max(0, Math.min(DITCH_CELLS - 1, Math.floor(((z + HALF) * DITCH_CELLS) / TILE_SIZE)));
  const c = v * DITCH_CELLS + u;
  let deep = 0;
  for (let i = start[c]; i < start[c + 1]; i++) deep = Math.max(deep, ditchDepth(d, items[i] * DITCH_SIZE, x, z));
  return deep;
}

/** Lines of x, z in world coordinates */
export function encodeDitches(lines: number[][]): Uint8Array {
  const buf = new DataView(new ArrayBuffer(4 + lines.reduce((n, l) => n + 6 + l.length * 2, 0)));
  buf.setUint16(0, MAGIC, true);
  buf.setUint16(2, lines.length, true);
  let o = 4;
  for (const l of lines) {
    buf.setUint16(o, l.length / 2, true);
    const at = [Math.round(l[0] * 100), Math.round(l[1] * 100)];
    buf.setInt32(o + 2, at[0], true);
    buf.setInt32(o + 6, at[1], true);
    o += 10;
    for (let i = 2; i < l.length; i++, o += 2) {
      const step = Math.round((l[i] * 100 - at[i % 2]) / 2);
      if (Math.abs(step) > 32767) throw new Error('ditch: points too far apart');
      buf.setInt16(o, step, true);
      at[i % 2] += step * 2;
    }
  }
  return new Uint8Array(buf.buffer);
}

/** Pieces by tile, "ix_iz"; one that reaches over the edge is in both */
export function decodeDitches(data: ArrayBuffer): Map<string, number[]> {
  const buf = new DataView(data);
  if (buf.getUint16(0, true) !== MAGIC) throw new Error('not a list of ditches');
  const out = new Map<string, number[]>();
  let o = 4;
  for (let n = buf.getUint16(2, true); n > 0; n--) {
    const count = buf.getUint16(o, true);
    let p = [buf.getInt32(o + 2, true) / 100, buf.getInt32(o + 6, true) / 100];
    o += 10;
    for (let i = 2; i < count * 2; i++, o += 2) p.push(p[i - 2] + buf.getInt16(o, true) * STEP);
    // The points where the full depth is reached
    for (let end = 0; end < 2; end++) {
      const len = Math.hypot(p[2] - p[0], p[3] - p[1]);
      if (len > TAPER * 1.5) p.splice(2, 0, p[0] + ((p[2] - p[0]) * TAPER) / len, p[1] + ((p[3] - p[1]) * TAPER) / len);
      const back: number[] = [];
      for (let i = p.length - 2; i >= 0; i -= 2) back.push(p[i], p[i + 1]);
      p = back;
    }
    const last = p.length - 2;
    const cut = (i: number): [number, number] => {
      let [dx, dz, k] = [0, 0, 1];
      for (const [a, b] of [[i - 2, i], [i, i + 2]]) {
        if (a < 0 || b > last) continue;
        const l = Math.hypot(p[b] - p[a], p[b + 1] - p[a + 1]);
        const [ex, ez] = [(p[b] - p[a]) / l, (p[b + 1] - p[a + 1]) / l];
        if (dx || dz) {
          const m = Math.hypot(dx + ex, dz + ez);
          k = 2 / m; // 1 / cos of half the bend
          dx = (dx + ex) / m;
          dz = (dz + ez) / m;
        } else [dx, dz] = [ex, ez];
      }
      return [-dz * k, dx * k];
    };
    for (let i = 0; i < last; i += 2) {
      const [ax, az, bx, bz] = [p[i], p[i + 1], p[i + 2], p[i + 3]];
      const [m, q] = [cut(i), cut(i + 2)];
      const reach = DITCH_HALF * 1.5;
      for (let u = Math.floor((Math.min(ax, bx) - reach) / TILE_SIZE); u <= Math.floor((Math.max(ax, bx) + reach) / TILE_SIZE); u++) {
        for (let v = Math.floor((Math.min(az, bz) - reach) / TILE_SIZE); v <= Math.floor((Math.max(az, bz) + reach) / TILE_SIZE); v++) {
          const key = `${u}_${v}`;
          const [cx, cz] = [(u + 0.5) * TILE_SIZE, (v + 0.5) * TILE_SIZE];
          let list = out.get(key);
          if (!list) out.set(key, (list = []));
          list.push(ax - cx, az - cz, bx - cx, bz - cz, m[0], m[1], q[0], q[1], i ? 1 : 0, i + 2 < last ? 1 : 0);
        }
      }
    }
  }
  return out;
}
