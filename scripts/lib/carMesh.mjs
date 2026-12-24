/**
 * Building blocks for cars modelled in code (see build-rx7-fc.mjs and friends): a mesh store that
 * writes a GLB, surface patches and sweeps, and `coupeBody`, a coupe body described by a few curves.
 *
 * Car space: +Z front, +X left, y = 0 on the ground, metres.
 *
 * Material names matter to the game (wheelRig.ts, carDamageParts.ts, cockpitShell.ts): "tire" = road
 * wheels only, "glass" = see-through, "interior" = cabin, and no other name may contain "rim",
 * "wheel" or "bolt". Equal-looking materials get merged, so every one looks different.
 * Meshes of the group "popup_l" / "popup_r" become pop-up headlights (see popupLights.ts).
 */
import { writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { compressGlb } from './dracoGlb.mjs';

/* ------------------------------------------------------------------ maths */

export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const unit = (a) => {
  const l = Math.hypot(...a);
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
};
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const smooth = (x, a, b) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => lerp(a, b, i / n));

/** Catmull-Rom through [t, value] points (any order), clamped at the ends */
export function curve(points) {
  points = [...points].sort((a, b) => a[0] - b[0]);
  const n = points.length - 1;
  const slope = (j) => {
    const p = points[Math.max(0, j - 1)];
    const q = points[Math.min(n, j + 1)];
    return (q[1] - p[1]) / (q[0] - p[0]);
  };
  return (t) => {
    if (t <= points[0][0]) return points[0][1];
    if (t >= points[n][0]) return points[n][1];
    let i = 0;
    while (t > points[i + 1][0]) i++;
    const h = points[i + 1][0] - points[i][0];
    const u = (t - points[i][0]) / h;
    const u2 = u * u;
    const u3 = u2 * u;
    return points[i][1] * (2 * u3 - 3 * u2 + 1) + slope(i) * h * (u3 - 2 * u2 + u) + points[i + 1][1] * (3 * u2 - 2 * u3) + slope(i + 1) * h * (u3 - u2);
  };
}

/** Points along a polyline of param pairs, `n` per segment */
export const along = (pts, n = 6) => pts.slice(1).reduce((out, p, i) => [...out, ...range(0, 1, n).slice(1).map((t) => [lerp(pts[i][0], p[0], t), lerp(pts[i][1], p[1], t)])], [pts[0]]);
/** Push every corner of a (roughly convex) outline away from its middle */
export const grow = (poly, d, dv = d) => {
  const cx = poly.reduce((a, p) => a + p[0], 0) / poly.length;
  const cy = poly.reduce((a, p) => a + p[1], 0) / poly.length;
  return poly.map(([x, y]) => [x + Math.sign(x - cx) * d, y + Math.sign(y - cy) * dv]);
};
export const strip = (u0, u1, v0, v1) => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];

export const at = (g, x, y, z) => g.translate(x, y, z);
export const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
export const tubeX = (r, len, seg = 14) => new THREE.CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2);
export const tubeZ = (r, len, seg = 10) => new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2);
/** Box with slightly rounded edges, centred */
export function softBox(w, h, d, r = 0.02) {
  const q = Math.min(r, w / 2.2, h / 2.2, d / 2.2);
  const s = new THREE.Shape();
  const x = w / 2 - q;
  const y = h / 2 - q;
  s.moveTo(-x, -y).lineTo(x, -y).lineTo(x, y).lineTo(-x, y).closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * q, bevelEnabled: true, bevelSize: q, bevelThickness: q, bevelSegments: 2 });
  return g.translate(0, 0, -(d - 2 * q) / 2);
}

/** Every surface point has a side facing out of the car: away from the spine inside it */
const outward = (n, p) => (dot(n, sub(p, [0, 0.52, clamp(p[2], -1.6, 1.6) * 0.85])) < 0 ? n.map((k) => -k) : n);
function normalAt(fn, u, v) {
  if (fn.normal) return fn.normal(u, v);
  const e = 1e-4;
  return outward(unit(cross(sub(fn(u + e, v), fn(u - e, v)), sub(fn(u, v + e), fn(u, v - e)))), fn(u, v));
}
/** The same surface moved out (or in, d < 0) along its normal */
export function offset(fn, d) {
  const normal = (u, v) => normalAt(fn, u, v);
  const moved = (u, v) => {
    const p = fn(u, v);
    const n = normal(u, v);
    return [p[0] + n[0] * d, p[1] + n[1] * d, p[2] + n[2] * d];
  };
  moved.normal = normal;
  return moved;
}

/* ------------------------------------------------------------------ mesh store */

export function createMesh(MATERIALS) {
  const store = new Map();
  let groupName = '';
  const bucket = (mat) => {
    if (!MATERIALS[mat]) throw new Error(`no material ${mat}`);
    const key = `${groupName}|${mat}`;
    if (!store.has(key)) store.set(key, { group: groupName, mat, pos: [], nrm: [], idx: [] });
    return store.get(key);
  };
  /** Everything added inside fn lands in separate meshes called <name>_<material> */
  const group = (name, fn) => {
    groupName = name;
    fn();
    groupName = '';
  };

  /** verts: [x,y,z][], normals: same length, tris: flat index list. `mirror` adds the right-hand twin */
  function add(mat, verts, normals, tris, mirror = false) {
    const m = bucket(mat);
    for (const sx of mirror ? [1, -1] : [1]) {
      const base = m.pos.length / 3;
      verts.forEach((p, i) => {
        m.pos.push(p[0] * sx, p[1], p[2]);
        m.nrm.push(normals[i][0] * sx, normals[i][1], normals[i][2]);
      });
      for (let t = 0; t < tris.length; t += 3) {
        const [b, c] = sx > 0 ? [tris[t + 1], tris[t + 2]] : [tris[t + 2], tris[t + 1]];
        m.idx.push(base + tris[t], base + b, base + c);
      }
    }
  }

  function addGeometry(mat, g, mirror = false) {
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const verts = [];
    const normals = [];
    for (let i = 0; i < p.count; i++) {
      verts.push([p.getX(i), p.getY(i), p.getZ(i)]);
      normals.push([n.getX(i), n.getY(i), n.getZ(i)]);
    }
    add(mat, verts, normals, g.index ? [...g.index.array] : verts.map((_, i) => i), mirror);
  }

  /** Make the winding of every triangle agree with its normals */
  function orient(verts, normals, tris) {
    for (let t = 0; t < tris.length; t += 3) {
      const [a, b, c] = [tris[t], tris[t + 1], tris[t + 2]];
      const face = cross(sub(verts[b], verts[a]), sub(verts[c], verts[a]));
      const n = [0, 1, 2].map((k) => normals[a][k] + normals[b][k] + normals[c][k]);
      if (dot(face, n) < 0) [tris[t + 1], tris[t + 2]] = [c, b];
    }
  }

  /**
   * Flat 2D polygon with holes mapped through fn(u, v) -> [x, y, z]. Edges are halved while they are
   * longer than `max` or the surface bows away from them by more than `tol`: flat areas stay cheap.
   */
  function patch(mat, outline, fn, { holes = [], mirror = true, max = 0.22, tol = 0.0016, flip = false } = {}) {
    const contour = outline.map((p) => new THREE.Vector2(p[0], p[1]));
    const holeV = holes.map((h) => h.map((p) => new THREE.Vector2(p[0], p[1])));
    if (THREE.ShapeUtils.isClockWise(contour)) contour.reverse();
    for (const h of holeV) if (!THREE.ShapeUtils.isClockWise(h)) h.reverse();
    let tris = THREE.ShapeUtils.triangulateShape(contour, holeV).flat();
    const pts = [...contour, ...holeV.flat()].map((p) => [p.x, p.y]);
    const verts = pts.map(([u, v]) => fn(u, v));
    // Decided per edge, so neighbours always agree and no cracks appear
    const mids = new Map();
    const mid = (a, b) => {
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      if (!mids.has(key)) {
        const len = Math.hypot(...sub(verts[a], verts[b]));
        const uv = [(pts[a][0] + pts[b][0]) / 2, (pts[a][1] + pts[b][1]) / 2];
        const p = fn(...uv);
        const bow = Math.hypot(...[0, 1, 2].map((k) => p[k] - (verts[a][k] + verts[b][k]) / 2));
        if (len > max || (len > 0.012 && bow > tol)) {
          mids.set(key, pts.length);
          pts.push(uv);
          verts.push(p);
        } else mids.set(key, -1);
      }
      return mids.get(key);
    };
    for (let pass = 0; pass < 9; pass++) {
      const next = [];
      let split = false;
      for (let t = 0; t < tris.length; t += 3) {
        let [a, b, c] = [tris[t], tris[t + 1], tris[t + 2]];
        let m = [mid(a, b), mid(b, c), mid(c, a)];
        const count = m.filter((x) => x >= 0).length;
        if (count > 0) split = true;
        if (count === 0) next.push(a, b, c);
        else if (count === 3) next.push(a, m[0], m[2], m[0], b, m[1], m[2], m[1], c, m[0], m[1], m[2]);
        else {
          // Rotate so that the first edge is split and (for two) the last one is not
          while (!(m[0] >= 0 && m[2] < 0)) {
            [a, b, c] = [b, c, a];
            m = [m[1], m[2], m[0]];
          }
          if (count === 1) next.push(a, m[0], c, m[0], b, c);
          else next.push(a, m[0], c, m[0], m[1], c, m[0], b, m[1]);
        }
      }
      tris = next;
      if (!split) break;
    }
    const normals = pts.map(([u, v]) => normalAt(fn, u, v).map((k) => (flip ? -k : k)));
    // A surface can pinch to a point: borrow the normal of a neighbour there
    for (let t = 0; t < tris.length; t += 3) {
      for (const i of [0, 1, 2]) if (!normals[tris[t + i]].some(Boolean)) normals[tris[t + i]] = normals[tris[t + ((i + 1) % 3)]];
    }
    orient(verts, normals, tris);
    add(mat, verts, normals, tris, mirror);
  }

  /** Grid of points (rows x cols) with smooth normals; `out` points roughly away from the surface */
  function grid(mat, rows, out, mirror = false) {
    const nc = rows[0].length;
    const verts = rows.flat();
    const tris = [];
    for (let r = 0; r < rows.length - 1; r++) {
      for (let c = 0; c < nc - 1; c++) {
        const a = r * nc + c;
        tris.push(a, a + 1, a + nc, a + 1, a + nc + 1, a + nc);
      }
    }
    const sum = verts.map(() => [0, 0, 0]);
    for (let t = 0; t < tris.length; t += 3) {
      const [a, b, c] = [tris[t], tris[t + 1], tris[t + 2]];
      const n = cross(sub(verts[b], verts[a]), sub(verts[c], verts[a]));
      for (const i of [a, b, c]) for (let k = 0; k < 3; k++) sum[i][k] += n[k];
    }
    let agree = 0;
    verts.forEach((p, i) => (agree += Math.sign(dot(sum[i], out(p)))));
    const normals = sum.map((n) => unit(n).map((k) => (agree < 0 ? -k : k)));
    orient(verts, normals, tris);
    add(mat, verts, normals, tris, mirror);
  }

  /**
   * Drag a profile along a path drawn on a surface. path: [u, v][], profile: [out, across][] in metres.
   * Shut lines, rubbing strips, bumper lips, window rubbers and arch lips are all made of this.
   */
  function sweep(mat, fn, path, profile, mirror = true) {
    const pts = path.map(([u, v]) => fn(u, v));
    const rows = pts.map((p, i) => {
      const n = normalAt(fn, ...path[i]);
      const t = unit(sub(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]));
      const side = unit(cross(n, t));
      return profile.map(([o, a]) => [0, 1, 2].map((k) => p[k] + n[k] * o + side[k] * a));
    });
    const mids = pts.map((p, i) => normalAt(fn, ...path[i]));
    grid(mat, rows, (q) => {
      let best = 0;
      for (let i = 1; i < pts.length; i++) if (Math.hypot(...sub(q, pts[i])) < Math.hypot(...sub(q, pts[best]))) best = i;
      return mids[best];
    }, mirror);
  }
  /** Dark hairline between two panels */
  const seam = (fn, path, width = 0.007, mat = 'seam_black') => sweep(mat, fn, path, [[0.0025, -width / 2], [0.0025, width / 2]]);

  /* ---------------------------------------------------------------- GLB */

  /** Join vertices with the same position and normal */
  function weld({ pos, nrm, idx }) {
    const seen = new Map();
    const out = { pos: [], nrm: [], idx: [] };
    const remap = [];
    for (let i = 0; i < pos.length; i += 3) {
      const key = [0, 1, 2].map((k) => `${Math.round(pos[i + k] * 1e4)},${Math.round(nrm[i + k] * 50)}`).join();
      if (!seen.has(key)) {
        seen.set(key, out.pos.length / 3);
        out.pos.push(pos[i], pos[i + 1], pos[i + 2]);
        out.nrm.push(nrm[i], nrm[i + 1], nrm[i + 2]);
      }
      remap.push(seen.get(key));
    }
    for (let t = 0; t < idx.length; t += 3) {
      const [a, b, c] = [remap[idx[t]], remap[idx[t + 1]], remap[idx[t + 2]]];
      if (a !== b && b !== c && c !== a) out.idx.push(a, b, c);
    }
    return out;
  }

  async function write(url, generator) {
    const chunks = [];
    let bytes = 0;
    const [views, accessors, meshes, nodes, materials] = [[], [], [], [], []];
    const pushView = (typed, target) => {
      const buf = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
      const pad = (4 - (buf.length % 4)) % 4;
      views.push({ buffer: 0, byteOffset: bytes, byteLength: buf.length, target });
      chunks.push(buf, Buffer.alloc(pad));
      bytes += buf.length + pad;
      return views.length - 1;
    };
    const bounds = new THREE.Box3();
    let triangles = 0;
    for (const { group: g, mat, ...raw } of store.values()) {
      const { pos, nrm, idx } = weld(raw);
      if (!idx.length) continue;
      const name = g ? `${g}_${mat}` : mat;
      if (pos.some((v) => !Number.isFinite(v)) || nrm.some((v) => !Number.isFinite(v))) throw new Error(`NaN in ${name}`);
      let material = materials.findIndex((m) => m.name === mat);
      if (material < 0) {
        const def = MATERIALS[mat];
        const c = new THREE.Color(def.color);
        const alpha = def.alpha ?? 1;
        material = materials.push({
          name: mat,
          pbrMetallicRoughness: { baseColorFactor: [c.r, c.g, c.b, alpha], roughnessFactor: def.rough, metallicFactor: def.metal },
          ...(alpha < 1 ? { alphaMode: 'BLEND' } : {}),
          ...(def.double ? { doubleSided: true } : {}),
        }) - 1;
      }
      const b = new THREE.Box3().setFromArray(pos);
      bounds.union(b);
      triangles += idx.length / 3;
      const count = pos.length / 3;
      const big = count > 65535;
      const POSITION = accessors.push({ bufferView: pushView(new Float32Array(pos), 34962), componentType: 5126, count, type: 'VEC3', min: b.min.toArray(), max: b.max.toArray() }) - 1;
      const NORMAL = accessors.push({ bufferView: pushView(new Float32Array(nrm), 34962), componentType: 5126, count, type: 'VEC3' }) - 1;
      const indices = accessors.push({ bufferView: pushView(big ? new Uint32Array(idx) : new Uint16Array(idx), 34963), componentType: big ? 5125 : 5123, count: idx.length, type: 'SCALAR' }) - 1;
      nodes.push({ name, mesh: meshes.push({ name, primitives: [{ attributes: { POSITION, NORMAL }, indices, material }] }) - 1 });
    }
    const json = Buffer.from(JSON.stringify({
      asset: { version: '2.0', generator },
      scene: 0,
      scenes: [{ nodes: nodes.map((_, i) => i) }],
      nodes, meshes, materials, accessors, bufferViews: views,
      buffers: [{ byteLength: bytes }],
    }));
    const jsonPad = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
    const bin = Buffer.concat(chunks);
    const head = Buffer.alloc(12);
    head.write('glTF', 0);
    head.writeUInt32LE(2, 4);
    head.writeUInt32LE(28 + jsonPad.length + bin.length, 8);
    const chunkHead = (len, type) => {
      const h = Buffer.alloc(8);
      h.writeUInt32LE(len, 0);
      h.write(type, 4, 'latin1');
      return h;
    };
    const glb = await compressGlb(Buffer.concat([head, chunkHead(jsonPad.length, 'JSON'), jsonPad, chunkHead(bin.length, 'BIN\0'), bin]));
    writeFileSync(url, glb);
    const r3 = (v) => Math.round(v * 1000) / 1000;
    console.log(`size ${bounds.getSize(new THREE.Vector3()).toArray().map(r3)}  min ${bounds.min.toArray().map(r3)}  max ${bounds.max.toArray().map(r3)}`);
    console.log(`triangles ${triangles}  meshes ${nodes.length}  ${Math.round(glb.length / 1024)} kB`);
  }

  return { add, addGeometry, patch, grid, sweep, seam, group, write };
}

/* ------------------------------------------------------------------ coupe body */

/**
 * Three surfaces that share their edges:
 *  skin(s, y)  sides, nose and tail. s = z along the side and runs on around the corners to the centre line
 *  deck(x, z)  bonnet, wing tops and boot lid, rounded towards the skin
 *  dome(z, t)  glasshouse: t -1..0 shoulder, 0..1 side window, 1..2 cant rail, 2..3 screen / roof / hatch
 *
 * spec: length, axleF, axleR, wheelR, archR, front/rear { depth, n } (plan of the corners: superellipse),
 * width(z), base(z) shoulder height, crown(z) height of the deck centre above it, round = shoulder radius,
 * sideIn(y) / frontIn(y) / rearIn(y) insets, flare, cowl / tail (z of the glasshouse ends at the side),
 * sideH(z) height of the side glass, top(z) centre line height, lean, corner, bow(z) plan bow of the screens
 */
export function coupeBody(spec) {
  const F = spec.length / 2;
  const zF = F - spec.front.depth;
  const zR = -F + spec.rear.depth;

  // Plan outline from the front centre to the rear centre as a table over s
  const cornerTable = (z0, dir, { depth, n }) => {
    const w0 = spec.width(z0);
    const raw = range(0, 1, 400).map((k) => {
      const a = (k * Math.PI) / 2;
      return [w0 * Math.pow(Math.max(0, Math.cos(a)), 2 / n), z0 + dir * depth * Math.pow(Math.sin(a), 2 / n)];
    });
    let l = 0;
    return raw.map((p, i) => {
      if (i) l += Math.hypot(p[0] - raw[i - 1][0], p[1] - raw[i - 1][1]);
      return { l, x: p[0], z: p[1] };
    });
  };
  const nose = cornerTable(zF, 1, spec.front);
  const stern = cornerTable(zR, -1, spec.rear);
  const look = (table, l) => {
    // Past the centre line the outline goes on mirrored, so normals there stay straight
    const end = table[table.length - 1].l;
    const over = l > end;
    if (over) l = 2 * end - l;
    let lo = 0;
    let hi = table.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (table[m].l <= l) lo = m;
      else hi = m;
    }
    const t = (l - table[lo].l) / (table[hi].l - table[lo].l || 1);
    return [lerp(table[lo].x, table[hi].x, t) * (over ? -1 : 1), lerp(table[lo].z, table[hi].z, t)];
  };
  const plan = (s) => (s > zF ? look(nose, s - zF) : s < zR ? look(stern, zR - s) : [spec.width(s), s]);
  const S_FRONT = zF + nose[400].l;
  const S_REAR = zR - stern[400].l;
  const sFront = (x) => {
    let i = 0;
    while (i < 399 && nose[i + 1].x > x) i++;
    return zF + lerp(nose[i].l, nose[i + 1].l, clamp((nose[i].x - x) / (nose[i].x - nose[i + 1].x || 1), 0, 1));
  };
  const sRear = (x) => {
    let i = 0;
    while (i < 399 && stern[i + 1].x > x) i++;
    return zR - lerp(stern[i].l, stern[i + 1].l, clamp((stern[i].x - x) / (stern[i].x - stern[i + 1].x || 1), 0, 1));
  };
  const planNormal = (s) => {
    const e = 0.012;
    const a = plan(s - e);
    const b = plan(s + e);
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
  };

  const flareAt = (s, y) => {
    let f = 0;
    for (const [z, amount] of [[spec.axleF, spec.flare[0]], [spec.axleR, spec.flare[1]]]) {
      const r = Math.hypot(s - z, y - spec.wheelR);
      f += amount * (1 - smooth(r, spec.archR - 0.01, spec.archR + spec.flareReach));
    }
    return f;
  };
  const skin = (s, y) => {
    const [x, z] = plan(s);
    const [nx, nz] = planNormal(s);
    const side = nx * nx;
    const d = -(side * spec.sideIn(y, s) + (1 - side) * (nz > 0 ? spec.frontIn(y, Math.abs(x)) : spec.rearIn(y, Math.abs(x)))) + flareAt(s, y);
    return [x + nx * d, y, z + nz * d];
  };

  const R = spec.round;
  const wide = (z) => spec.width(clamp(z, zR, zF));
  const deckMid = (x, z) => spec.base(z) + spec.crown(z) * (1 - Math.min(1, (x / wide(z)) ** 2)) + (spec.relief ? spec.relief(Math.abs(x), z) : 0);
  /** Upper edge of the skin */
  const topY = (s) => {
    const [x, z] = plan(s);
    return deckMid(x, z) - (typeof R === 'function' ? R(z) : R);
  };
  const edge = range(S_REAR, S_FRONT, 420).map((s) => {
    const p = skin(s, topY(s));
    return [p[0], p[2]];
  });
  /** Index of the first edge point at or in front of z (the edge runs from the tail to the nose) */
  const edgeIndex = (z) => {
    let lo = 0;
    let hi = edge.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (edge[m][1] < z) lo = m + 1;
      else hi = m;
    }
    return lo;
  };
  /** Distance to the car's outline, at most `far` */
  const edgeDistance = (x, z, far) => {
    let best = far * far;
    const last = Math.min(edge.length - 1, edgeIndex(z + far) + 1);
    for (let i = Math.max(1, edgeIndex(z - far) - 1); i <= last; i++) {
      const [ax, az] = edge[i - 1];
      const [bx, bz] = edge[i];
      const len2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1e-9;
      const t = clamp(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / len2, 0, 1);
      best = Math.min(best, (x - ax - t * (bx - ax)) ** 2 + (z - az - t * (bz - az)) ** 2);
    }
    return Math.sqrt(best);
  };
  const edgeX = (z) => {
    const i = clamp(edgeIndex(z), 1, edge.length - 1);
    const [a, b] = [edge[i - 1], edge[i]];
    return lerp(a[0], b[0], clamp((z - a[1]) / (b[1] - a[1] || 1), 0, 1));
  };
  const deckY = (x, z) => {
    x = Math.abs(x);
    const r = typeof R === 'function' ? R(z) : R;
    const e = clamp(edgeDistance(x, z, r) / r, 0, 1);
    return deckMid(x, z) - r * (1 - Math.sqrt(1 - (1 - e) * (1 - e)));
  };
  const deck = (x, z) => [x, deckY(x, z), z];

  const dome = (z, t) => {
    const r = typeof R === 'function' ? R(z) : R;
    const ex = edgeX(z);
    if (t <= 0) {
      const a = (clamp(-t, 0, 1.05) * Math.PI) / 2;
      const x = ex - r + r * Math.sin(a);
      return [x, deckY(x, z), z];
    }
    const fx = ex - r;
    const fy = deckY(fx, z);
    const hs = Math.max(0.004, spec.sideH(z));
    const cx = fx - spec.lean * hs;
    const cy = fy + hs;
    const topAt = Math.max(spec.top(z), cy + 0.004);
    const top = (x) => topAt - (topAt - cy) * Math.pow(Math.abs(x) / cx, 2.3);
    const q = Math.min(spec.corner, hs * 0.6);
    const l = Math.hypot(cx - fx, hs);
    const pa = [lerp(cx, fx, q / l), lerp(cy, fy, q / l)];
    let p;
    if (t <= 1) {
      const bulge = 0.014 * Math.sin(Math.PI * t) * Math.min(1, hs / 0.3);
      p = [lerp(fx, pa[0], t) + bulge, lerp(fy, pa[1], t)];
    } else if (t < 2) {
      const pb = [cx - q, top(cx - q)];
      const k = t - 1;
      p = [0, 1].map((i) => (1 - k) * (1 - k) * pa[i] + 2 * k * (1 - k) * [cx, cy][i] + k * k * pb[i]);
    } else {
      const x = (cx - q) * (3 - t);
      p = [x, top(x)];
    }
    return [p[0], p[1], z + spec.bow(z) * (1 - (p[0] / fx) ** 2)];
  };

  /** Wheel arch as part of a skin outline, from angle a0 to a1 (deg, 0 = front, 90 = top) */
  const arch = (z, a0, a1, r = spec.archR, n = 18) =>
    range(a0, a1, n).map((d) => [z + r * Math.cos((d * Math.PI) / 180), spec.wheelR + r * Math.sin((d * Math.PI) / 180)]);
  const degAtY = (y, r = spec.archR) => (Math.asin(clamp((y - spec.wheelR) / r, -1, 1)) * 180) / Math.PI;
  const topEdge = (s0, s1, n) => range(s0, s1, n).map((s) => [s, topY(s) + 0.003]);
  /** Edge of the deck from s0 to s1, d inside the car's outline, as [x, z][] */
  const deckEdge = (s0, s1, n, d = 0) => range(s0, s1, n).map((s) => {
    const [x, , z] = skin(s, topY(s));
    const [nx, nz] = planNormal(s);
    return [Math.max(0, x - nx * d), z - nz * d];
  });
  /** Centre line and side ends of the screens: z at half width x for the row z of the dome */
  const bowZ = (z, x) => z + spec.bow(z) * (1 - (x / (edgeX(z) - (typeof R === 'function' ? R(z) : R))) ** 2);

  return { F, zF, zR, S_FRONT, S_REAR, plan, sFront, sRear, skin, topY, deck, deckY, edgeX, dome, arch, degAtY, topEdge, deckEdge, bowZ, spec };
}

/** Numbers for bodyKit.ts: edge lines of the body, boot lid heights and a fit of the bonnet */
export function printKitNumbers(b, { halfTrack, tireW, yFront, yRear, ySill, offFront = 0.01, offRear = 0.01, hoodZ, tailZ }) {
  const r3 = (v) => Math.round(v * 1000) / 1000;
  // ARCHES in wheelFitment.ts: fender edge above the wheel against the tyre's side and top (mm)
  const { wheelR, archR } = b.spec;
  console.log('arches', JSON.stringify([b.spec.axleF, b.spec.axleR].map((z) => [Math.round((b.skin(z, wheelR + archR)[0] - halfTrack - tireW / 2) * 1000), Math.round((archR - wheelR) * 1000)])));
  const at2 = (s, y, off) => { const p = offset(b.skin, off)(s, y); return [Math.max(0, r3(p[0])), r3(p[2])]; };
  const out = (name, ss, y, off) => console.log(name, y, JSON.stringify(ss.map((s) => at2(s, y, off))));
  out('front', [b.S_FRONT, b.sFront(0.25), b.sFront(0.5), b.sFront(0.65), b.sFront(0.75), b.zF + 0.12, b.zF], yFront, offFront);
  out('rear', [b.S_REAR, b.sRear(0.25), b.sRear(0.5), b.sRear(0.65), b.sRear(0.75), b.zR - 0.12, b.zR], yRear, offRear);
  out('sill', [b.spec.axleR + b.spec.archR + 0.04, 0, b.spec.axleF - b.spec.archR - 0.04], ySill, 0);
  console.log('tail', JSON.stringify([0, 0.2, 0.4, 0.55, 0.65].map((x) => [x, r3(b.deckY(x, tailZ)), r3(tailZ), r3(b.deckY(x, tailZ + 0.13))])));
  // Least squares of the bonnet: y = a + b q + c q^2 + d x^2 + e x^2 q
  const z0 = (hoodZ[0] + hoodZ[1]) / 2;
  const A = Array.from({ length: 5 }, () => Array(6).fill(0));
  for (const x of range(0, 0.5, 10)) for (const z of range(...hoodZ, 18)) {
    const q = z - z0;
    const row = [1, q, q * q, x * x, x * x * q];
    const y = b.deckY(x, z);
    for (let i = 0; i < 5; i++) { for (let j = 0; j < 5; j++) A[i][j] += row[i] * row[j]; A[i][5] += row[i] * y; }
  }
  for (let i = 0; i < 5; i++) {
    const p = A[i][i];
    for (let j = i; j < 6; j++) A[i][j] /= p;
    for (let k = 0; k < 5; k++) if (k !== i) { const f = A[k][i]; for (let j = i; j < 6; j++) A[k][j] -= f * A[i][j]; }
  }
  console.log('hood z0', r3(z0), JSON.stringify(A.map((r) => Math.round(r[5] * 1e4) / 1e4)));
}

/** Tyre, alloy and brake disc for all four corners. face(ri, w) returns the geometries of the wheel's face */
export function addWheels(mesh, { axleF, axleR, halfTrack, wheelR, tireW, wheelIn, face }) {
  const w = tireW / 2;
  const r = wheelR;
  const ri = wheelIn;
  // Lathe axis Y -> X
  const lathe = (pairs, seg) => new THREE.LatheGeometry(pairs.map(([rad, x]) => new THREE.Vector2(rad, x)), seg).rotateZ(-Math.PI / 2);
  const build = () => ({
    tire: lathe([[ri, -w * 0.82], [ri + 0.03, -w * 0.98], [r - 0.045, -w], [r - 0.014, -w * 0.9], [r - 0.002, -w * 0.72], [r, -w * 0.3], [r, w * 0.3], [r - 0.002, w * 0.72], [r - 0.014, w * 0.9], [r - 0.045, w], [ri + 0.03, w * 0.98], [ri, w * 0.82]], 36),
    alloy: [lathe([[ri - 0.01, -w * 0.8], [ri - 0.025, -w * 0.5], [ri - 0.025, w * 0.5], [ri - 0.01, w * 0.72], [ri + 0.004, w * 0.86], [ri + 0.004, w * 0.78]], 30), ...face(ri, w, lathe)],
    disc: tubeX(ri - 0.065, 0.022, 22).translate(-0.01, 0, 0),
  });
  for (const z of [axleF, axleR]) {
    const { tire, alloy, disc } = build();
    mesh.addGeometry('tire_rubber', at(tire, halfTrack, wheelR, z), true);
    for (const g of alloy) mesh.addGeometry('rim_alloy', at(g, halfTrack, wheelR, z), true);
    mesh.addGeometry('brake_disk', at(disc, halfTrack, wheelR, z), true);
  }
}
/** Disc with openings; holes(i) returns the outline of opening i as [radius, angle][] */
export function spokedFace(ri, w, { count, hole, depth = 0.02, x = 0.55 }) {
  const face = new THREE.Shape().absarc(0, 0, ri - 0.008, 0, Math.PI * 2, false);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const path = new THREE.Path();
    [...hole].reverse().forEach(([rad, da], k) => {
      const p = [Math.cos(a + da) * rad, Math.sin(a + da) * rad];
      if (k) path.lineTo(...p);
      else path.moveTo(...p);
    });
    face.holes.push(path);
  }
  return new THREE.ExtrudeGeometry(face, { depth, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.005, bevelSegments: 1, curveSegments: 18 })
    .rotateY(Math.PI / 2).translate(w * x, 0, 0);
}
