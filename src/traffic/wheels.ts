/**
 * Finds the wheels in a car of the pack, where every part of the car is mixed into one mesh: they are separate round
 * pieces that stand on the road. Returns per vertex: x, height and z of the middle of its wheel, and 0 = not a
 * wheel, 1 = rear, 2 = front, which steers.
 */
interface Piece { lo: number[]; hi: number[] }

/** Nothing of a wheel is higher than this (mm) */
const TOP = 1150;

export function findWheels(pos: Int16Array, idx: Uint16Array): Float32Array {
  const count = pos.length / 3;
  const parent = Uint32Array.from({ length: count }, (_, i) => i);
  const find = (i: number): number => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  // The same place counts as the same vertex: seams of the texture split the wheel otherwise
  const places = new Map<number, number>();
  for (let i = 0; i < count; i++) {
    if (pos[i * 3 + 1] > TOP) continue;
    const key = ((Math.round(pos[i * 3] / 3) + 16384) * 32768 + Math.round(pos[i * 3 + 1] / 3) + 16384) * 32768 + Math.round(pos[i * 3 + 2] / 3) + 16384;
    const other = places.get(key);
    if (other === undefined) places.set(key, i);
    else parent[find(i)] = find(other);
  }
  for (let i = 0; i < idx.length; i += 3) {
    parent[find(idx[i])] = find(idx[i + 1]);
    parent[find(idx[i + 1])] = find(idx[i + 2]);
  }
  const pieces = new Map<number, Piece>();
  for (let i = 0; i < count; i++) {
    const root = find(i);
    let p = pieces.get(root);
    if (!p) pieces.set(root, p = { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] });
    for (let c = 0; c < 3; c++) {
      p.lo[c] = Math.min(p.lo[c], pos[i * 3 + c]);
      p.hi[c] = Math.max(p.hi[c], pos[i * 3 + c]);
    }
  }
  const all = Array.from(pieces.values());
  const wheels = all.filter(({ lo, hi }) => {
    const [w, h, l] = [0, 1, 2].map((c) => hi[c] - lo[c]);
    return lo[1] < 60 && h > 400 && h < TOP && Math.abs(h - l) < h * 0.12 && w < 800 && lo[0] * hi[0] > 0;
  }).map(({ lo, hi }) => ({ lo, hi, x: (lo[0] + hi[0]) / 2, y: (lo[1] + hi[1]) / 2, z: (lo[2] + hi[2]) / 2 }))
    // A rim that reaches as far down as its tyre comes after it
    .sort((a, b) => a.lo[1] - b.lo[1]);
  const front = Math.max(...wheels.map((w) => w.z)) - 300;

  // Rims, hubs and discs are often pieces of their own, right inside the tyre
  const of = new Map<Piece, (typeof wheels)[number]>();
  for (const p of all) {
    const w = wheels.find((t) => [60, 15, 15].every((spare, c) => p.lo[c] > t.lo[c] - spare && p.hi[c] < t.hi[c] + spare));
    if (w) of.set(p, w);
  }
  const out = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const w = of.get(pieces.get(find(i))!);
    if (w) out.set([w.x / 1000, w.y / 1000, w.z / 1000, w.z > front ? 2 : 1], i * 4);
  }
  return out;
}
