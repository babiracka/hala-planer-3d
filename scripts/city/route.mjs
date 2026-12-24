/** Shortest drive between two points on the OSM road graph (used for the exit corridor and for checks) */
import { lonLatToHall } from '../../src/city/geo.ts';

const SPEED = { motorway: 1.6, trunk: 1.5, primary: 1.35, secondary: 1.25, tertiary: 1.1, residential: 0.75, unclassified: 0.8, living_street: 0.4, service: 0.3, pedestrian: 0.15 };

export function buildGraph(ways) {
  const ids = new Map(), P = [], E = [];
  const node = (lo, la) => {
    const k = `${lo.toFixed(7)},${la.toFixed(7)}`;
    let i = ids.get(k);
    if (i === undefined) { i = P.length; ids.set(k, i); P.push(lonLatToHall(lo, la)); E.push([]); }
    return i;
  };
  for (const w of ways) {
    const c = (w.tags.highway ?? '').replace('_link', '');
    if (!SPEED[c] || w.tags.area === 'yes' || w.tags.tunnel === 'yes' || w.tags.access === 'private') continue;
    const one = w.tags.oneway === 'yes' || w.tags.junction === 'roundabout' || c === 'motorway';
    for (let i = 2, a = node(w.ll[0], w.ll[1]); i < w.ll.length; i += 2) {
      const b = node(w.ll[i], w.ll[i + 1]);
      const d = Math.hypot(P[a][0] - P[b][0], P[a][1] - P[b][1]) / SPEED[c];
      E[a].push([b, d, w]);
      if (!one) E[b].push([a, d, w]);
      a = b;
    }
  }
  return { P, E };
}

export function route({ P, E }, from, to) {
  const near = (q) => { let b = 0, d = Infinity; P.forEach((p, i) => { const e = Math.hypot(p[0] - q[0], p[1] - q[1]); if (e < d && E[i].length) { d = e; b = i; } }); return b; };
  const s = near(from), t = near(to), dist = new Map([[s, 0]]), prev = new Map(), done = new Set(), heap = [[0, s]];
  const push = (x) => { let i = heap.push(x) - 1; while (i) { const j = (i - 1) >> 1; if (heap[j][0] <= heap[i][0]) break; [heap[i], heap[j]] = [heap[j], heap[i]]; i = j; } };
  const pop = () => { const top = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; for (let i = 0; ;) { let m = 2 * i + 1; if (m >= heap.length) break; if (m + 1 < heap.length && heap[m + 1][0] < heap[m][0]) m++; if (heap[i][0] <= heap[m][0]) break; [heap[i], heap[m]] = [heap[m], heap[i]]; i = m; } } return top; };
  while (heap.length) {
    const [d, n] = pop();
    if (done.has(n)) continue;
    done.add(n);
    if (n === t) break;
    for (const [m, w, way] of E[n]) if (d + w < (dist.get(m) ?? Infinity)) { dist.set(m, d + w); prev.set(m, [n, way]); push([d + w, m]); }
  }
  const out = [], names = [], used = new Set(), by = [];
  for (let n = t; n !== undefined;) { out.push(P[n]); const p = prev.get(n); by.push(p?.[1]); if (p) { used.add(p[1].id); const nm = p[1].tags.name ?? p[1].tags.ref ?? p[1].tags.highway; if (names[names.length - 1] !== nm) names.push(nm); } n = p?.[0]; }
  return { pts: out.reverse(), names: names.reverse(), ways: used, by: by.reverse() }; // by[i]: the way that leads to point i
}
