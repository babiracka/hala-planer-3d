/**
 * Heights of bridges, flyovers and their approaches.
 *
 * A bridge starts and ends at the height the terrain model has at its abutments and runs straight in between,
 * lifted where it would not clear the road, railway or water below. The lift, and whatever the bridge ends
 * stand above the coarse 20 m terrain, runs out along the joining roads as ramps of limited slope.
 */
import { L_BRIDGE, LINE } from '../../src/city/tileFormat.ts';

const slopeOf = (kind) => (kind === LINE.rail ? 0.03 : kind <= LINE.cycleway && kind >= LINE.path ? 0.16 : kind === LINE.tram ? 0.055 : 0.055);
const clearance = (kind) => (kind === LINE.rail ? 5.8 : kind === LINE.tram ? 5 : kind >= LINE.service ? 4.8 : 2.8);
const RAISED = 0.06;

/**
 * `ways`: [{ pts, kind, flags, layer, width }] in hall metres; those with `fixed` (heights of some or all points) keep to it.
 * Adds `y` (same length / 2) to the raised ones
 */
export function raiseBridges(ways, ground, fine, waterLevel) {
  const ids = new Map(), P = [], adj = [];
  const node = (x, z) => { const k = `${Math.round(x * 100)},${Math.round(z * 100)}`; let i = ids.get(k); if (i === undefined) { i = P.length; ids.set(k, i); P.push([x, z]); adj.push([]); } return i; };
  for (const w of ways) {
    if (w.kind === LINE.stream) continue;
    w.n = [];
    for (let i = 0; i < w.pts.length; i += 2) w.n.push(node(w.pts[i], w.pts[i + 1]));
    const s = slopeOf(w.kind);
    for (let i = 1; i < w.n.length; i++) {
      const [p, q] = [w.n[i - 1], w.n[i]], d = Math.hypot(P[p][0] - P[q][0], P[p][1] - P[q][1]);
      adj[p].push([q, d, s, w]); adj[q].push([p, d, s, w]);
    }
  }
  const G = P.map(([x, z]) => ground(x, z)), H = Float64Array.from(G);
  const F = [];
  const whole = (w) => w.fixed.filter((v) => v !== undefined).length / w.fixed.length; // these have the last word where the two kinds meet
  for (const w of ways.filter((q) => q.fixed && q.n).sort((p, q) => whole(p) - whole(q))) w.n.forEach((n, i) => { if (w.fixed[i] !== undefined) F[n] = H[n] = w.fixed[i]; });
  const banks = new Set();
  for (const w of ways) if (w.bank && w.n) for (const i of w.n) if (F[i] === undefined) { const f = fine(...P[i]); if (f - G[i] > 0.4) { H[i] = Math.max(H[i], f); banks.add(i); } }
  const bridges = ways.filter((w) => w.n && w.flags & L_BRIDGE);
  const onBridge = new Uint8Array(P.length);
  for (const w of bridges) for (const i of w.n) onBridge[i] = 1;

  // Heights between the abutments, for every group of connected bridge ways
  const seen = new Uint8Array(P.length);
  for (const w of bridges) for (const start of w.n) {
    if (seen[start]) continue;
    const group = [], stack = [start]; seen[start] = 1;
    while (stack.length) { const i = stack.pop(); group.push(i); for (const [j, , , v] of adj[i]) if (v.flags & L_BRIDGE && !seen[j]) { seen[j] = 1; stack.push(j); } }
    const ends = group.filter((i) => adj[i].some((q) => !(q[3].flags & L_BRIDGE)) || adj[i].length < 2);
    if (!ends.length) continue;
    const top = ends.map((i) => {
      let h = Math.max(G[i], fine(...P[i]));
      for (const [j, d, , v] of adj[i]) if (!(v.flags & L_BRIDGE) && d > 1) { const t = Math.min(1, 8 / d); h = Math.max(h, fine(P[i][0] + (P[j][0] - P[i][0]) * t, P[i][1] + (P[j][1] - P[i][1]) * t)); }
      return h;
    });
    // Along the deck: nearest two abutments weighted by distance give a straight line on a plain bridge
    const dist = new Map(group.map((i) => [i, []]));
    ends.forEach((end, k) => {
      const d = new Map([[end, 0]]), q = [end];
      while (q.length) { const i = q.shift(); for (const [j, l, , v] of adj[i]) if (v.flags & L_BRIDGE && d.get(i) + l < (d.get(j) ?? Infinity) - 1e-6) { d.set(j, d.get(i) + l); q.push(j); } }
      d.forEach((v, i) => dist.get(i)?.push([v, top[k]]));
    });
    for (const i of group) {
      const near = dist.get(i).sort((p, q) => p[0] - q[0]);
      if (!near.length || F[i] !== undefined) continue;
      const [p, q] = [near[0], near[1] ?? near[0]];
      H[i] = Math.max(p[0] + q[0] < 0.01 ? Math.max(p[1], q[1]) : (p[1] * q[0] + q[1] * p[0]) / (p[0] + q[0]), G[i]);
    }
  }

  // What runs underneath
  const C = 60, cells = new Map(), ck = (i, j) => i * 100003 + j;
  const each = (x0, z0, x1, z1, fn) => { for (let i = Math.floor(Math.min(x0, x1) / C); i <= Math.floor(Math.max(x0, x1) / C); i++) for (let j = Math.floor(Math.min(z0, z1) / C); j <= Math.floor(Math.max(z0, z1) / C); j++) fn(ck(i, j)); };
  for (const w of bridges) for (let i = 1; i < w.n.length; i++) each(...P[w.n[i - 1]], ...P[w.n[i]], (k) => { if (!cells.has(k)) cells.set(k, []); });
  for (const w of ways) if (w.n && w.kind !== LINE.path) for (let i = 1; i < w.n.length; i++) each(...P[w.n[i - 1]], ...P[w.n[i]], (k) => cells.get(k)?.push([w, i]));
  const spread = (sources) => { // highest first: h(next) = max(own, h - slope * distance)
    const heap = [];
    const push = (x) => { let i = heap.push(x) - 1; while (i) { const j = (i - 1) >> 1; if (heap[j][0] >= heap[i][0]) break; [heap[i], heap[j]] = [heap[j], heap[i]]; i = j; } };
    const pop = () => { const t = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; for (let i = 0; ;) { let m = 2 * i + 1; if (m >= heap.length) break; if (m + 1 < heap.length && heap[m + 1][0] > heap[m][0]) m++; if (heap[i][0] >= heap[m][0]) break; [heap[i], heap[m]] = [heap[m], heap[i]]; i = m; } } return t; };
    for (const i of sources) push([H[i], i]);
    while (heap.length) {
      const [h, i] = pop();
      if (h < H[i] - 1e-9) continue;
      for (const [j, d, s] of adj[i]) { const v = h - s * d; if (v > H[j] + 0.01 && F[j] === undefined) { H[j] = v; push([v, j]); } }
    }
  };
  const levels = [...new Set(bridges.map((w) => w.layer))].sort((p, q) => p - q);
  let lifted = 0;
  spread(banks); // over the dips between them and down to the streets that join
  for (const level of levels) {
    const mine = bridges.filter((w) => w.layer === level), sources = new Set(mine.flatMap((w) => w.n));
    spread(sources);
    for (const w of mine) for (let i = 1; i < w.n.length; i++) {
      const [p, q] = [w.n[i - 1], w.n[i]], [ax, az] = P[p], [bx, bz] = P[q];
      let need = -Infinity;
      const done = new Set();
      each(ax, az, bx, bz, (k) => { for (const [o, m] of cells.get(k)) {
        if (o === w || (o.flags & L_BRIDGE && o.layer >= level)) continue;
        const [r, s] = [o.n[m - 1], o.n[m]];
        if (r === p || r === q || s === p || s === q || done.has(o)) continue;
        const [cx, cz] = P[r], [dx, dz] = P[s], det = (bx - ax) * (dz - cz) - (bz - az) * (dx - cx);
        if (Math.abs(det) < 1e-6) continue;
        const t = ((cx - ax) * (dz - cz) - (cz - az) * (dx - cx)) / det, u = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / det;
        if (t < 0 || t > 1 || u < 0 || u > 1) continue;
        done.add(o);
        need = Math.max(need, H[r] + (H[s] - H[r]) * u + clearance(o.kind));
      } });
      const wl = waterLevel((ax + bx) / 2, (az + bz) / 2);
      if (wl !== null) need = Math.max(need, wl + 3);
      if (need > H[p] || need > H[q]) { lifted++; for (const e of [p, q]) if (F[e] === undefined) H[e] = Math.max(H[e], need); }
    }
    spread(sources);
  }
  let raised = 0;
  for (const w of ways) {
    if (!w.n) continue;
    if (w.fixed || w.flags & L_BRIDGE || w.n.some((i) => H[i] - G[i] > RAISED)) { w.y = w.n.map((i) => H[i]); raised++; }
    delete w.n;
  }
  return { bridges: bridges.length, raised, lifted };
}
