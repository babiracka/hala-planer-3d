/** Mesh work: into the game's space, welding, thinning out. Game space: +Z front, +X left, y = 0 on the ground, metres */
import * as THREE from 'three';
import { MeshoptSimplifier } from 'meshoptimizer';

const WHEELS = ['LF', 'RF', 'LR', 'RR'];

/**
 * World matrix of every node. kn5 keeps the translation in elements 12-14 (row vectors), which is the order
 * THREE.Matrix4 has in memory. A file with it in 3, 7, 11 is transposed.
 */
export function placeNodes(root) {
  let [normal, transposed] = [0, 0];
  const scan = (n) => {
    if (n.matrix) {
      const m = n.matrix;
      if (Math.hypot(m[12], m[13], m[14]) > 1e-6) normal++;
      if (Math.hypot(m[3], m[7], m[11]) > 1e-6) transposed++;
    }
    n.children.forEach(scan);
  };
  scan(root);
  if (normal && transposed) throw new Error('Macierze węzłów mają nieznany układ: plik uszkodzony lub zabezpieczony.');
  const walk = (n, parent) => {
    n.world = parent;
    if (n.matrix) {
      const local = new THREE.Matrix4().fromArray(n.matrix);
      if (transposed) local.transpose();
      n.world = parent.clone().multiply(local);
    }
    n.children.forEach((c) => walk(c, n.world));
  };
  walk(root, new THREE.Matrix4());
}

/** Turns and scales the model so that its front looks to +Z. Goes by the WHEEL_xx nodes */
export function orientation(root, { yaw, scale = 1, mirror = false }) {
  const hubs = {};
  const scan = (n) => {
    const m = /^WHEEL_(LF|RF|LR|RR)$/i.exec(n.name);
    if (m && n.world) hubs[m[1].toUpperCase()] ??= new THREE.Vector3().setFromMatrixPosition(n.world);
    n.children.forEach(scan);
  };
  scan(root);
  const notes = [];
  const all = WHEELS.every((w) => hubs[w]);
  let turn = yaw ?? 0;
  if (yaw === undefined && all) {
    const d = hubs.LF.clone().add(hubs.RF).sub(hubs.LR).sub(hubs.RR);
    turn = (Math.round(-Math.atan2(d.x, d.z) / (Math.PI / 2)) * 90 + 360) % 360;
    if (turn) notes.push(`Model obrócony o ${turn}°, żeby przód był z przodu.`);
  } else if (!all) notes.push('Brak kompletu węzłów WHEEL_LF/RF/LR/RR: sprawdź, czy przód auta jest z przodu (opcja --obrot).');
  const matrix = new THREE.Matrix4()
    .makeScale(mirror ? -scale : scale, scale, scale)
    .multiply(new THREE.Matrix4().makeRotationY((turn * Math.PI) / 180));
  if (all && hubs.LF.clone().applyMatrix4(matrix).x < 0) {
    notes.push('UWAGA: lewe koła wypadają po prawej. Jeśli napisy na aucie są odwrócone, użyj --lustro.');
  }
  return { matrix, notes, hasWheelNodes: all };
}

/** Bakes a mesh into car space. Triangles facing the wrong way for their normals are turned round */
export function bake(mesh, orient) {
  const { node } = mesh;
  const m = orient.clone().multiply(node.world);
  const pos = new THREE.BufferAttribute(node.pos.slice(), 3).applyMatrix4(m).array;
  const nrm = new THREE.BufferAttribute(node.nrm.slice(), 3).applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(m)).array;
  const idx = node.idx.slice();
  const [a, b, c, n, v] = Array.from({ length: 5 }, () => new THREE.Vector3());
  let area = 0;
  let agree = 0;
  for (let t = 0; t < idx.length; t += 3) {
    a.fromArray(pos, idx[t] * 3);
    b.fromArray(pos, idx[t + 1] * 3).sub(a);
    c.fromArray(pos, idx[t + 2] * 3).sub(a);
    b.cross(c);
    n.set(0, 0, 0);
    for (let k = 0; k < 3; k++) n.add(v.fromArray(nrm, idx[t + k] * 3));
    area += b.length() / 2;
    const d = b.dot(n);
    if (Number.isFinite(d)) agree += Math.sign(d) * b.length();
  }
  if (agree < 0) for (let t = 0; t < idx.length; t += 3) [idx[t + 1], idx[t + 2]] = [idx[t + 2], idx[t + 1]];
  for (let i = 0; i < nrm.length; i += 3) {
    const len = Math.hypot(nrm[i], nrm[i + 1], nrm[i + 2]);
    if (len > 0.5 && len < 2) for (let k = 0; k < 3; k++) nrm[i + k] /= len;
    else nrm.set([0, 1, 0], i);
  }
  const box = new THREE.Box3().setFromArray(pos);
  return { pos, nrm, uv: node.uv, idx, area, box, center: box.getCenter(new THREE.Vector3()).toArray(), size: box.getSize(new THREE.Vector3()).toArray(), flipped: agree < 0 };
}

export function boundsOf(geometries) {
  return geometries.reduce((box, g) => box.union(new THREE.Box3().setFromArray(g.pos)), new THREE.Box3());
}

export function translate(g, [x, y, z]) {
  for (let i = 0; i < g.pos.length; i += 3) {
    g.pos[i] += x;
    g.pos[i + 1] += y;
    g.pos[i + 2] += z;
  }
}

/** One geometry out of many, equal vertices shared and flat triangles dropped. UVs only when they are needed */
export function mergeAndWeld(list, withUv) {
  const seen = new Map();
  const [pos, nrm, uv, idx] = [[], [], [], []];
  for (const g of list) {
    const remap = new Int32Array(g.pos.length / 3).fill(-1);
    const add = (i) => {
      if (remap[i] >= 0) return remap[i];
      const p = [g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2]];
      const n = [g.nrm[i * 3], g.nrm[i * 3 + 1], g.nrm[i * 3 + 2]];
      const t = withUv ? [g.uv[i * 2], g.uv[i * 2 + 1]].map((v) => (Number.isFinite(v) ? v : 0)) : [];
      const key = `${p.map((v) => Math.round(v * 1e4))}|${n.map((v) => Math.round(v * 50))}|${t.map((v) => Math.round(v * 4096))}`;
      let at = seen.get(key);
      if (at === undefined) {
        at = pos.length / 3;
        seen.set(key, at);
        pos.push(...p);
        nrm.push(...n);
        uv.push(...t);
      }
      return (remap[i] = at);
    };
    for (let t = 0; t < g.idx.length; t += 3) {
      const [a, b, c] = [add(g.idx[t]), add(g.idx[t + 1]), add(g.idx[t + 2])];
      if (a !== b && b !== c && c !== a) idx.push(a, b, c);
    }
  }
  return { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), uv: withUv ? Float32Array.from(uv) : null, idx: Uint32Array.from(idx) };
}

/** Leaves out vertices no triangle uses any more */
function compact(g) {
  const remap = new Int32Array(g.pos.length / 3).fill(-1);
  const used = [];
  const idx = g.idx.map((i) => (remap[i] < 0 ? (remap[i] = used.push(i) - 1) : remap[i]));
  const pick = (src, n) => {
    const out = new Float32Array(used.length * n);
    used.forEach((v, i) => { for (let k = 0; k < n; k++) out[i * n + k] = src[v * n + k]; });
    return out;
  };
  return { pos: pick(g.pos, 3), nrm: pick(g.nrm, 3), uv: g.uv && pick(g.uv, 2), idx };
}

/** Piece number of every vertex. Vertices in one spot belong together, also when their normals differ */
function piecesOf(g) {
  const up = Int32Array.from({ length: g.pos.length / 3 }, (_, i) => i);
  const find = (i) => {
    while (up[i] !== i) i = up[i] = up[up[i]];
    return i;
  };
  const spots = new Map();
  for (let i = 0; i < up.length; i++) {
    const key = [0, 1, 2].map((k) => Math.round(g.pos[i * 3 + k] * 1e4)).join();
    if (spots.has(key)) up[find(i)] = find(spots.get(key));
    else spots.set(key, i);
  }
  for (let t = 0; t < g.idx.length; t += 3) {
    up[find(g.idx[t + 1])] = find(g.idx[t]);
    up[find(g.idx[t + 2])] = find(g.idx[t]);
  }
  return up.map((_, i) => find(i));
}

/**
 * Thin flat strips (window seals) cost nothing to collapse in their own plane and end up as one big triangle
 * across the glass. A piece that gained area from the thinning goes back to its original triangles.
 */
function undoSpread(g, piece, thin) {
  const [a, b, c] = Array.from({ length: 3 }, () => new THREE.Vector3());
  const areas = (idx) => {
    const sum = new Map();
    for (let t = 0; t < idx.length; t += 3) {
      a.fromArray(g.pos, idx[t] * 3);
      b.fromArray(g.pos, idx[t + 1] * 3).sub(a);
      c.fromArray(g.pos, idx[t + 2] * 3).sub(a);
      sum.set(piece[idx[t]], (sum.get(piece[idx[t]]) ?? 0) + b.cross(c).length() / 2);
    }
    return sum;
  };
  const [was, now] = [areas(g.idx), areas(thin)];
  const spread = (v) => (now.get(piece[v]) ?? 0) > was.get(piece[v]) * 1.1 + 1e-5;
  const pick = (idx, want) => idx.filter((_, i) => spread(idx[i - (i % 3)]) === want);
  return Uint32Array.from([...pick(thin, false), ...pick(g.idx, true)]);
}

const triangles = (parts) => parts.reduce((s, p) => s + p.idx.length / 3, 0);

/**
 * Thins the whole car out to `limit` triangles with one error in metres for all parts, so detail goes first
 * where nobody sees it. `tolerance` of a part multiplies that error.
 */
export async function simplifyAll(parts, limit) {
  await MeshoptSimplifier.ready;
  const before = triangles(parts);
  if (before <= limit) return { before, after: before, error: 0 };
  const pieces = parts.map(piecesOf);
  const thin = (p, i, error, flags) => {
    const scale = MeshoptSimplifier.getScale(p.pos, 3);
    if (!(scale > 0)) return p.idx;
    return undoSpread(p, pieces[i], MeshoptSimplifier.simplify(p.idx, p.pos, 3, 0, Math.min(1, (error * p.tolerance) / scale), flags)[0]);
  };
  const run = (error, flags) => parts.map((p, i) => {
    let best = thin(p, i, error, flags);
    // Pushed too far, small pieces spread and come back whole: a smaller error may leave fewer triangles
    for (let e = error / 3; e > 0.0005 && best.length > Math.max(15000, p.idx.length * 0.3); e /= 3) {
      const r = thin(p, i, e, flags);
      if (r.length < best.length) best = r;
    }
    return best;
  });
  const count = (r) => r.reduce((s, i) => s + i.length / 3, 0);
  // Open edges stay put as long as possible: moved ones open gaps between body panels
  for (const flags of [['LockBorder'], []]) {
    let [lo, hi] = [0.0001, 0.04];
    let best = run(hi, flags);
    if (count(best) > limit && flags.length) continue;
    for (let i = 0; i < 8 && count(best) <= limit; i++) {
      const mid = Math.sqrt(lo * hi);
      const r = run(mid, flags);
      if (count(r) <= limit) [hi, best] = [mid, r];
      else lo = mid;
    }
    parts.forEach((p, i) => Object.assign(p, compact({ ...p, idx: best[i] })));
    return { before, after: triangles(parts), error: hi };
  }
}
