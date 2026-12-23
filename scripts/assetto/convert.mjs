/**
 * Assetto Corsa car mod -> light GLB for the game, a JSON with data and a report in Polish.
 * Run: node scripts/assetto/convert.mjs <mod folder> <output folder> [options]; see README.md next to this file.
 * Works on local files only, runs nothing from the mod and does not open protected files.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { Kn5Error, readKn5 } from './lib/kn5.mjs';
import { openMod } from './lib/mod.mjs';
import { CATEGORIES, classifyAll, collectMeshes, lampNodes, markPaint, markPopups, readOverrides } from './lib/parts.mjs';
import { bake, boundsOf, mergeAndWeld, orientation, placeNodes, simplifyAll, translate } from './lib/geometry.mjs';
import { Textures } from './lib/textures.mjs';
import { encodeParts, writeGlb } from './lib/glb.mjs';
import { bodyWidth, measureDials, measureExhaust, measureLamps, measureSteering, measureTilt, measureWheels, measureMirror } from './lib/measure.mjs';
import { checkExtra, readDrive, toGame } from './lib/drive.mjs';
import { writeReport } from './lib/report.mjs';

const MB = 1024 * 1024;
const r3 = (v) => Math.round(v * 1000) / 1000;

/** Look of every category: colour without a texture (sRGB), share of the thinning error, texture kept or not */
const LOOKS = {
  lakier: { color: [150, 155, 162], rough: 0.38, metal: 0.2, tolerance: 0.7, texture: false }, // painted by the game
  szyba: { color: [28, 34, 38], alpha: 0.42, rough: 0.12, metal: 0.1, texture: false },
  klosz_przod: { color: [236, 240, 243], alpha: 0.3, rough: 0.12, metal: 0.1, texture: false },
  klosz_tyl: { color: [178, 34, 30], alpha: 0.5, rough: 0.12, metal: 0.1, texture: false },
  opona: { color: [24, 24, 25], rough: 0.9, metal: 0 },
  felga: { color: [168, 172, 177], rough: 0.35, metal: 0.45 },
  tarcza: { color: [120, 122, 125], rough: 0.45, metal: 0.45 },
  zacisk: { color: [80, 83, 87], rough: 0.5, metal: 0.3 },
  zawieszenie: { color: [40, 41, 43], rough: 0.7, metal: 0.3, tolerance: 2 },
  lampa_biala: { color: [240, 242, 244], rough: 0.3, metal: 0.1 },
  lampa_czerwona: { color: [170, 22, 20], rough: 0.3, metal: 0.1 },
  lampa_pomaranczowa: { color: [222, 120, 24], rough: 0.3, metal: 0.1 },
  lusterko: { color: [190, 197, 204], rough: 0.35, metal: 0.45, texture: false },
  kierownica: { color: [30, 30, 32], rough: 0.7, metal: 0.05, half: true },
  wnetrze: { color: [38, 39, 42], rough: 0.8, metal: 0.05, tolerance: 2, half: true },
  inne: { color: [52, 54, 57], rough: 0.6, metal: 0.15 },
};

const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'auto';

/** Assetto Corsa darkens a texture with the light settings of its material; about 0.8 together is "as painted" */
function brightness({ props }) {
  const [d, a] = ['ksDiffuse', 'ksAmbient'].map((k) => props.get(k)?.value);
  return d >= 0 && a >= 0 ? Math.min(1, Math.max(0.2, (d + a) / 0.8)) : 1;
}

/** One painted material often covers black trim too: there the alpha of its texture hides the colour. Cuts that trim off */
async function splitBarePaint(meshes, textures) {
  const masks = new Map();
  const out = [];
  for (const m of meshes) {
    out.push(m);
    if (m.category !== 'lakier' || !m.material.paint || m.forced) continue;
    const file = m.material.maps.get('txDiffuse');
    if (!file) continue;
    if (!masks.has(file)) masks.set(file, await textures.alpha(file));
    const alpha = masks.get(file);
    if (!alpha) continue;
    const { idx, uv } = m.geometry;
    const [paint, bare] = [[], []];
    for (let t = 0; t < idx.length; t += 3) {
      const tri = [idx[t], idx[t + 1], idx[t + 2]];
      const [cu, cv] = [0, 1].map((k) => tri.reduce((s, i) => s + uv[i * 2 + k], 0) / 3);
      // Corners pulled in a little: they lie on the border of the mask
      const seen = [alpha(cu, cv), ...tri.map((i) => alpha(cu + (uv[i * 2] - cu) * 0.6, cv + (uv[i * 2 + 1] - cv) * 0.6))];
      (seen.reduce((s, v) => s + v, 0) > 2.2 ? bare : paint).push(...tri);
    }
    if (!bare.length) continue;
    out.push({ ...m, category: 'inne', bare: true, node: { ...m.node, idx: bare }, geometry: { ...m.geometry, idx: Uint32Array.from(bare) } });
    m.node = { ...m.node, idx: paint };
    m.geometry = { ...m.geometry, idx: Uint32Array.from(paint) };
  }
  return out.filter((m) => m.geometry.idx.length);
}

/** A copy of the mesh with other triangles and another category; vertices left without a triangle go away */
function cutOf(m, idx, category, more = {}) {
  const from = more.geometry ?? m.geometry;
  const fresh = new Map();
  const renumbered = Uint32Array.from(idx, (i) => fresh.get(i) ?? fresh.set(i, fresh.size).get(i));
  const old = [...fresh.keys()];
  const pick = (list, size) => list && Float32Array.from({ length: old.length * size }, (_, n) => list[old[Math.floor(n / size)] * size + (n % size)]);
  const geometry = { ...from, pos: pick(from.pos, 3), nrm: pick(from.nrm, 3), uv: pick(from.uv, 2), idx: renumbered };
  return { ...m, ...more, category, node: { ...m.node, idx: renumbered }, geometry };
}

/** Traffic cars: the steering wheel is part of the cabin. Loose pieces in front of the driver that lie in one leaning disc are it */
function splitSteering(meshes) {
  const pieces = [];
  for (const m of meshes) {
    if (m.category !== 'wnetrze') continue;
    const { pos, idx } = m.geometry;
    const [ids, parent] = [new Map(), []];
    const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
    const id = Array.from({ length: pos.length / 3 }, (_, i) => {
      const key = [0, 1, 2].map((k) => Math.round(pos[i * 3 + k] * 2000)).join();
      if (!ids.has(key)) { ids.set(key, parent.length); parent.push(parent.length); }
      return ids.get(key);
    });
    for (let t = 0; t < idx.length; t += 3) for (const k of [1, 2]) parent[find(id[idx[t + k]])] = find(id[idx[t]]);
    const own = new Map();
    for (let t = 0; t < idx.length; t += 3) {
      const root = find(id[idx[t]]);
      if (!own.has(root)) own.set(root, { m, tris: [], box: new THREE.Box3() });
      const piece = own.get(root);
      piece.tris.push(t);
      for (const k of [0, 1, 2]) piece.box.expandByPoint(new THREE.Vector3().fromArray(pos, idx[t + k] * 3));
    }
    pieces.push(...own.values());
  }
  const size = (p) => p.box.getSize(new THREE.Vector3());
  const mid = (p) => p.box.getCenter(new THREE.Vector3());
  // Leans towards the windscreen, as every steering wheel does
  const lean = ({ m: { geometry: { pos, idx } }, tris }) => measureTilt([{ geometry: { pos: tris.flatMap((t) => [0, 1, 2].flatMap((k) => [...pos.subarray(idx[t + k] * 3, idx[t + k] * 3 + 3)])) } }]);
  const rim = pieces.filter((p) => {
    const [s, c] = [size(p), mid(p)];
    return p.tris.length > 24 && c.x > 0.2 && c.x < 0.6 && s.x > 0.3 && s.x < 0.53 && s.y > 0.2 && s.y < 0.53 && s.z > 0.09 && s.z < 0.4 && c.z < 1.4 && lean(p) > 0.1 && lean(p) < 1.2;
  })
    .sort((a, b) => Math.abs(size(a).x - 0.38) - Math.abs(size(b).x - 0.38))[0];
  if (!rim && process.env.DEBUG_STEER) console.log('STEER', pieces.filter((p) => mid(p).x > 0.15 && mid(p).x < 0.65 && size(p).x > 0.15 && size(p).x < 0.7 && size(p).y > 0.1).map((p) => [...mid(p).toArray(), ...size(p).toArray(), p.tris.length].map(r3).join(' ')).join(' | '));
  if (!rim) return meshes;
  const zone = rim.box.clone().expandByScalar(0.03);
  const wheel = new Map();
  for (const p of pieces) if (zone.containsBox(p.box)) for (const t of p.tris) (wheel.get(p.m) ?? wheel.set(p.m, new Set()).get(p.m)).add(t);
  return meshes.flatMap((m) => {
    if (!wheel.has(m)) return [m];
    const [on, off] = [[], []];
    const { idx } = m.geometry;
    for (let t = 0; t < idx.length; t += 3) (wheel.get(m).has(t) ? on : off).push(idx[t], idx[t + 1], idx[t + 2]);
    return [cutOf(m, on, 'kierownica'), cutOf(m, off, 'wnetrze')].filter((p) => p.geometry.idx.length);
  });
}

/** Cuts triangles along a line drawn on the texture; `test(u, v)` says which side a place is on */
function cutAlong(geometry, test) {
  const [pos, nrm, uv] = [Array.from(geometry.pos), Array.from(geometry.nrm), Array.from(geometry.uv)];
  const [inside, outside] = [[], []];
  const made = new Map();
  const side = [];
  const sideOf = (i) => (side[i] ??= test(uv[i * 2], uv[i * 2 + 1]));
  const between = (a, b, t) => {
    if (a > b) [a, b, t] = [b, a, 1 - t];
    const key = `${a}|${b}|${t.toFixed(4)}`;
    if (!made.has(key)) {
      const mix = (list, size) => { for (let k = 0; k < size; k++) list.push(list[a * size + k] * (1 - t) + list[b * size + k] * t); };
      made.set(key, pos.length / 3);
      for (const [list, size] of [[pos, 3], [nrm, 3], [uv, 2]]) mix(list, size);
      const n = nrm.length - 3;
      const l = Math.hypot(nrm[n], nrm[n + 1], nrm[n + 2]) || 1;
      for (let k = 0; k < 3; k++) nrm[n + k] /= l;
    }
    return made.get(key);
  };
  /** Where the line crosses the edge from a to b, which lie on different sides */
  const crossing = (a, b) => {
    let [lo, hi] = [0, 1];
    for (let n = 0; n < 7; n++) {
      const t = (lo + hi) / 2;
      const here = test(uv[a * 2] + (uv[b * 2] - uv[a * 2]) * t, uv[a * 2 + 1] + (uv[b * 2 + 1] - uv[a * 2 + 1]) * t);
      if (here === sideOf(a)) lo = t; else hi = t;
    }
    return between(a, b, (lo + hi) / 2);
  };
  const long = (a, b) => Math.hypot(pos[a * 3] - pos[b * 3], pos[a * 3 + 1] - pos[b * 3 + 1], pos[a * 3 + 2] - pos[b * 3 + 2]);
  const plain = (a, b, c) => {
    for (let i = 0; i <= 5; i++) for (let j = 0; j <= 5 - i; j++) {
      const w = [i / 5, j / 5, 1 - (i + j) / 5];
      const [u, v] = [0, 1].map((k) => uv[a * 2 + k] * w[0] + uv[b * 2 + k] * w[1] + uv[c * 2 + k] * w[2]);
      if (test(u, v) !== sideOf(a)) return false;
    }
    return true;
  };
  const visit = (a, b, c, depth) => {
    const reach = Math.max(long(a, b), long(b, c), long(c, a));
    if (reach < 0.4 && plain(a, b, c)) return (sideOf(a) ? inside : outside).push(a, b, c);
    if (depth < 6 && reach > 0.05) {
      const [x, y, z] = [between(a, b, 0.5), between(b, c, 0.5), between(c, a, 0.5)];
      for (const tri of [[a, x, z], [x, b, y], [z, y, c], [x, y, z]]) visit(...tri, depth + 1);
      return undefined;
    }
    const [p, q, r] = [a, b, c].map(sideOf);
    if (p === q && q === r) return (p ? inside : outside).push(a, b, c);
    // The corner that is alone on its side comes first
    const [one, two, three] = p !== q && p !== r ? [a, b, c] : q !== p && q !== r ? [b, c, a] : [c, a, b];
    const [m, n] = [crossing(one, two), crossing(one, three)];
    (sideOf(one) ? inside : outside).push(one, m, n);
    return (sideOf(two) ? inside : outside).push(m, two, three, m, three, n);
  };
  for (let t = 0; t < geometry.idx.length; t += 3) visit(geometry.idx[t], geometry.idx[t + 1], geometry.idx[t + 2], 0);
  return { inside, outside, points: { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), uv: Float32Array.from(uv) } };
}

/** Traffic cars: windows and trim are only drawn on the painted material. What is not in the paint's colour comes off it */
async function splitDrawnOn(meshes, textures) {
  const files = new Map();
  for (const m of meshes) {
    const file = m.category === 'lakier' && m.material.maps.get('txDiffuse');
    if (!file) continue;
    if (!files.has(file)) files.set(file, { at: await textures.color(file), votes: new Map() });
    const { at, votes } = files.get(file);
    if (!at) continue;
    const { idx, uv, pos } = m.geometry;
    for (let t = 0; t < idx.length; t += 3) {
      const tri = [idx[t], idx[t + 1], idx[t + 2]];
      const c = [0, 1].map((k) => tri.reduce((s, i) => s + uv[i * 2 + k], 0) / 3);
      const seen = [at(...c), ...tri.map((i) => at(c[0] + (uv[i * 2] - c[0]) * 0.5, c[1] + (uv[i * 2 + 1] - c[1]) * 0.5))];
      const [p, q, r] = tri.map((i) => new THREE.Vector3().fromArray(pos, i * 3));
      const area = q.sub(p).cross(r.sub(p)).length();
      for (const v of seen) {
        if (Math.max(...v) < 70) continue;
        const key = v.map((x) => Math.round(x / 32)).join();
        votes.set(key, (votes.get(key) ?? 0) + area);
      }
    }
  }
  const out = [];
  for (const m of meshes) {
    const { at, votes } = (m.category === 'lakier' && files.get(m.material.maps.get('txDiffuse'))) || {};
    // The most common colour of all the painted meshes together: one of them may be nothing but grilles
    const paint = votes && [...votes].sort((x, y) => y[1] - x[1])[0]?.[0].split(',').map((x) => x * 32);
    if (!paint) { out.push(m); continue; }
    const norm = (v) => { const l = Math.max(1, Math.max(...v)); return v.map((x) => x / l); };
    const own = norm(paint);
    // Shaded paint is still paint when it has a colour of its own; next to white or grey, dark means trim
    const dark = Math.max(...paint) * (Math.min(...own) < 0.6 ? 0.2 : 0.42);
    const isPaint = (c) => Math.max(...c) > dark && Math.hypot(...norm(c).map((x, n) => x - own[n])) < 0.36;
    const cut = cutAlong(m.geometry, (u, v) => isPaint(at(u, v)));
    if (cut.inside.length) out.push(cutOf(m, cut.inside, 'lakier', { geometry: { ...m.geometry, ...cut.points } }));
    if (cut.outside.length) out.push(cutOf(m, cut.outside, 'inne', { bare: true, isPaint, geometry: { ...m.geometry, ...cut.points } }));
  }
  return out;
}

/** Lamps and trim drawn on the paint of a plain body, big triangles and all: cuts along the alpha that hides the colour */
async function splitByAlpha(meshes, textures) {
  const out = [];
  for (const m of meshes) {
    const alpha = m.category === 'lakier' && m.material.maps.has('txDiffuse') ? await textures.alpha(m.material.maps.get('txDiffuse')) : null;
    if (!alpha) { out.push(m); continue; }
    const cut = cutAlong(m.geometry, (u, v) => alpha(u, v) < 0.5);
    const geometry = { ...m.geometry, ...cut.points };
    if (cut.inside.length) out.push(cutOf(m, cut.inside, 'lakier', { geometry }));
    if (cut.outside.length) out.push(cutOf(m, cut.outside, 'inne', { bare: true, geometry }));
  }
  return out;
}

/** Lamps that are only a dark patch of the bodywork's texture: cuts what lies inside the boxes (car space, left side, m) out as red lenses */
function cutTailLamps(meshes, boxes) {
  const planes = (b) => b.map((at, i) => ({ axis: i >> 1, at, sign: i % 2 ? -1 : 1 }));
  const all = boxes.flatMap((b) => [b, [-b[1], -b[0], ...b.slice(2)]]).map(planes);
  return meshes.flatMap((m) => {
    if (!/^(lakier|inne)$/.test(m.category)) return [m];
    const { idx, uv } = m.geometry;
    const lists = [[m.geometry.pos, 3], [m.geometry.nrm, 3], ...(uv ? [[uv, 2]] : [])].map(([list, size]) => [Array.from(list), size]);
    const pos = lists[0][0];
    const [lamp, rest] = [[], []];
    const mix = (a, b, t) => {
      for (const [list, size] of lists) for (let k = 0, [p, q] = [a * size, b * size]; k < size; k++) list.push(list[p + k] * (1 - t) + list[q + k] * t);
      return pos.length / 3 - 1;
    };
    const fan = (poly, to) => { for (let k = 1; k + 1 < poly.length; k++) to.push(poly[0], poly[k], poly[k + 1]); };
    for (let t = 0; t < idx.length; t += 3) {
      const tri = [idx[t], idx[t + 1], idx[t + 2]];
      const box = all.find((ps) => ps.every(({ axis, at, sign }) => tri.some((i) => (pos[i * 3 + axis] - at) * sign > 0)));
      let poly = tri;
      const off = [];
      for (const { axis, at, sign } of box ?? []) {
        const [on, out] = [[], []];
        poly.forEach((a, n) => {
          const b = poly[(n + 1) % poly.length];
          const [da, db] = [a, b].map((i) => (pos[i * 3 + axis] - at) * sign);
          (da >= 0 ? on : out).push(a);
          if (da >= 0 !== db >= 0) { const c = mix(a, b, da / (da - db)); on.push(c); out.push(c); }
        });
        off.push(out);
        poly = on;
        if (poly.length < 3) break;
      }
      if (box && poly.length >= 3) { fan(poly, lamp); for (const p of off) fan(p, rest); } else rest.push(...tri);
    }
    if (!lamp.length) return [m];
    const [p, n, u] = lists.map(([list]) => Float32Array.from(list));
    const geometry = { ...m.geometry, pos: p, nrm: n, ...(u ? { uv: u } : {}) };
    return [cutOf(m, rest, m.category, { geometry }), cutOf(m, lamp, 'lampa_czerwona', { geometry, material: { ...m.material, maps: new Map() } })].filter((x) => x.geometry.idx.length);
  });
}

/** Traffic cars: tyre and rim are one mesh. The outer ring of every wheel is the tyre */
function splitTyres(meshes, wheelOf) {
  const boxes = new Map();
  for (const m of meshes) {
    const at = m.path[wheelOf(m)];
    if (!at) continue;
    if (!boxes.has(at)) boxes.set(at, new THREE.Box3());
    boxes.get(at).union(new THREE.Box3().setFromArray(m.geometry.pos));
  }
  return meshes.flatMap((m) => {
    const box = boxes.get(m.path[wheelOf(m)]);
    if (!box) return [m];
    const c = box.getCenter(new THREE.Vector3());
    const reach = (box.max.y - box.min.y) / 2;
    const { idx, pos } = m.geometry;
    const [tyre, rim] = [[], []];
    for (let t = 0; t < idx.length; t += 3) {
      const tri = [idx[t], idx[t + 1], idx[t + 2]];
      const r = Math.min(...tri.map((i) => Math.hypot(pos[i * 3 + 1] - c.y, pos[i * 3 + 2] - c.z)));
      (r > reach * 0.68 ? tyre : rim).push(...tri);
    }
    return [cutOf(m, tyre, 'opona'), cutOf(m, rim, 'felga')].filter((p) => p.geometry.idx.length);
  });
}

/** Groups meshes that end up with the same material, and works out how each group looks */
async function buildParts(meshes, textures, side, sharpCabin = false) {
  const groups = new Map();
  const detailOf = async ({ maps, props }) => (props.get('useDetail')?.value > 0 && maps.get('txDetail') ? (await textures.get(maps.get('txDetail'), 128, false))?.mean : null);
  let paintColor = null;
  for (const m of meshes) {
    const look = LOOKS[m.category];
    const { maps, blend, alphaTested } = m.material;
    const file = maps.get('txDiffuse');
    const cutOut = alphaTested || blend === 2;
    const wanted = look.half && !m.isPaint && !(sharpCabin && /^(wnetrze|kierownica)$/.test(m.category)) ? side / 2 : side;
    const picture = file && look.texture !== false ? await textures.get(file, wanted, cutOut, m.bare ? null : await detailOf(m.material), m.isPaint) : null;
    const light = brightness(m.material);
    if (m.category === 'lakier' && !paintColor && file) {
      paintColor = (await detailOf(m.material)) ?? (await textures.get(file, 128, false))?.mean ?? null;
    }
    const textured = picture && !picture.flat;
    // Plain colours that nearly match become one material: fewer draw calls
    const color = textured ? [255, 255, 255].map((v) => Math.round((v * light) / 5) * 5) : picture ? picture.mean.map((v) => Math.min(255, Math.round((v * light) / 12) * 12)) : look.color;
    const key = `${m.category}|${textured ? `${picture.key}|${color}` : color}|${m.popup ? 'popup' : ''}`;
    if (!groups.has(key)) groups.set(key, { category: m.category, popup: m.popup, look, color, picture: textured ? picture : null, side: wanted, meshes: [] });
    groups.get(key).meshes.push(m);
  }
  const counts = {};
  const colors = new Set();
  const parts = [...groups.values()].map((g) => {
    const n = (counts[g.category] = (counts[g.category] ?? 0) + 1);
    // The game merges materials that look the same and keeps one name, so every one needs its own colour
    const color = [...g.color];
    // The way each channel moves is fixed: decided again every time, 127 and 128 would swap for ever
    const step = color.map((v) => (v > 127 ? -1 : 1));
    for (let i = 0; colors.has(String(color)); i++) color[2 - (i % 3)] += step[2 - (i % 3)];
    colors.add(String(color));
    // The game makes a pop-up's glass see-through when its name has "lens"
    const base = g.popup && g.category === 'klosz_przod' ? 'headlight_lens' : CATEGORIES[g.category];
    const name = base + (n > 1 ? `_${n}` : '');
    return {
      ...mergeAndWeld(g.meshes.map((m) => m.geometry), Boolean(g.picture)),
      name, mesh: g.popup ? `popup_${name}` : name, color, category: g.category, picture: g.picture, side: g.side, sources: [...new Set(g.meshes.map((m) => m.material.name))],
      alpha: g.look.alpha ?? 1, rough: g.look.rough, metal: g.look.metal, tolerance: g.look.tolerance ?? 1,
    };
  }).filter((p) => p.idx.length);
  return { parts, paintColor };
}

/** Shrinks textures until the file fits the target size */
async function pack(parts, targetBytes) {
  const encoded = await encodeParts(parts);
  let glb;
  let side;
  for (let divide = 1; divide <= 8; divide *= 2) {
    side = 0;
    for (const p of encoded) {
      if (!p.picture) continue;
      const limit = Math.max(64, Math.round(p.side / divide));
      side = Math.max(side, limit);
      p.image = { key: `${p.picture.key}|${limit}`, data: await p.picture.jpeg(limit) };
    }
    glb = writeGlb(encoded);
    if (glb.length <= targetBytes || !side) break;
  }
  return { glb, side };
}

function openModel(mod) {
  try {
    return readKn5(fs.readFileSync(mod.model.file));
  } catch (e) {
    if (!(e instanceof Kn5Error)) throw e;
    throw new Error(`Nie da się odczytać modelu ${mod.model.name}: ${e.message}.\nPlik jest uszkodzony lub zabezpieczony przez autora. Narzędzie nie obchodzi zabezpieczeń.`);
  }
}

const inCockpit = (m) => m.path.some((n) => /^COCKPIT_/i.test(n.name));

/** Meshes of a model in car space, with their materials */
function loadMeshes(mod, kn5, options, overrides) {
  placeNodes(kn5.root);
  const orient = orientation(kn5.root, options);
  markPaint(kn5.materials, mod.skinTextures);
  const blurred = new Set([...mod.ini('blurred_objects.ini').values()].filter((s) => parseFloat(s.get('MIN_SPEED')) > 0).map((s) => s.get('NAME')?.toUpperCase()));
  const { meshes, skipped } = collectMeshes(kn5.root, blurred);
  for (const m of overrides ? skipped.filter(overrides.named) : []) meshes.push(...skipped.splice(skipped.indexOf(m), 1));
  for (const m of [...meshes, ...skipped]) m.material = kn5.materials[m.node.material];
  for (const m of meshes) m.geometry = bake(m, orient.matrix);
  return { orient, meshes, skipped };
}

/** Cockpit of another version of the same car, for example one with the steering wheel on the left */
function swapCockpit(dir, kn5, meshes, options) {
  const mod = openMod(dir);
  const other = openModel(mod);
  const donor = loadMeshes(mod, other, options).meshes.filter(inCockpit);
  if (!donor.length) throw new Error('Model z opcji --kokpit nie ma węzła COCKPIT_HR.');
  // Same names, maybe other pictures: kept apart
  for (const [name, data] of other.textures) kn5.textures.set(`kokpit/${name}`, data);
  for (const m of other.materials) for (const [slot, name] of m.maps) m.maps.set(slot, `kokpit/${name}`);
  return [...meshes.filter((m) => !inCockpit(m)), ...donor];
}

/** `traffic`: a car made for street traffic (pack-cars.mjs), 'drawn' = with windows drawn on its paint. `sharpCabin`: the cabin keeps full-size textures, `drawn`: lamps or trim are only drawn on the paint. Other options: triangles, texture (longest side), targetMb, id, overrides (parsed JSON), cockpit (mod folder), yaw, scale, mirror */
export async function convert(modDir, outDir, options = {}) {
  const { triangles = 120_000, texture = 1024, targetMb = 5 } = options;
  const mod = openMod(modDir);
  const out = path.resolve(outDir);
  const inside = path.relative(fs.realpathSync(mod.dir), fs.existsSync(out) ? fs.realpathSync(out) : out);
  if (!inside.startsWith('..') && !path.isAbsolute(inside)) throw new Error('Katalog wyjściowy nie może leżeć w folderze moda.');

  const kn5 = openModel(mod);
  const warnings = [];
  if (kn5.version < 5 || kn5.version > 6) warnings.push(`Nietypowa wersja kn5 (${kn5.version}): sprawdź wynik dokładniej.`);
  if (kn5.trailingBytes) warnings.push(`Za modelem jest w pliku ${kn5.trailingBytes} nieznanych bajtów. Możliwe zabezpieczenie: jeśli model wygląda źle, nie da się go użyć.`);

  const before = { textures: kn5.textures.size, bytes: [...kn5.textures.values()].reduce((s, b) => s + b.length, 0) };
  const overrides = readOverrides(options.overrides);
  const extra = checkExtra(options.overrides?.dane);
  const { orient, skipped, ...own } = loadMeshes(mod, kn5, options, overrides);
  const meshes = options.cockpit ? swapCockpit(options.cockpit, kn5, own.meshes, options) : own.meshes;
  warnings.push(...orient.notes);
  const popup = markPopups(meshes, mod.lightTurns, (at) => new THREE.Vector3(...at).applyMatrix4(orient.matrix).toArray());

  const dials = measureDials(meshes, orient.matrix);

  const sorted = classifyAll(meshes, {
    lamps: lampNodes(mod.ini('lights.ini')),
    overrides,
    wheelOf: (m) => m.path.findIndex((n) => /^WHEEL_/i.test(n.name)),
  });
  const textures = new Textures(kn5.textures);
  sorted.kept = await (options.drawn ? splitByAlpha : splitBarePaint)(sorted.kept, textures);
  if (options.traffic) sorted.kept = splitTyres(sorted.kept, (m) => m.path.findIndex((n) => /^WHEEL_/i.test(n.name)));
  if (options.traffic) sorted.kept = splitSteering(sorted.kept);
  if (options.traffic === 'drawn') sorted.kept = await splitDrawnOn(sorted.kept, textures);
  let { kept } = sorted;
  if (!kept.length) throw new Error('W modelu nie ma żadnej widocznej siatki.');
  for (const name of overrides.unused()) warnings.push(`Plik poprawek: nic nie pasuje do "${name}".`);

  // The same normalisation the game does on load: middle at zero, lowest point on the ground
  const raw = boundsOf(kept.map((m) => m.geometry));
  const middle = raw.getCenter(new THREE.Vector3());
  const shift = [-middle.x, -raw.min.y, -middle.z];
  for (const m of kept) {
    translate(m.geometry, shift);
    m.geometry.center = m.geometry.center.map((v, k) => v + shift[k]);
  }
  const size = raw.getSize(new THREE.Vector3());
  if (size.z < 2 || size.z > 8) warnings.push(`Auto ma ${r3(size.z)} m długości: popraw skalę opcją --skala.`);

  if (options.tailLamps) kept = cutTailLamps(kept, options.tailLamps);
  const byCategory = (c) => kept.filter((m) => m.category === c);
  const wheels = measureWheels(byCategory('opona'), byCategory('felga'));
  if (!wheels || wheels.wheels.some((w) => !w.ok)) warnings.push('Gra nie znajdzie czterech kół (nie będą się kręcić). Wskaż materiał opon w pliku poprawek.');
  else if (Math.max(...wheels.wheels.map((w) => w.dol)) > 0.03) warnings.push('Coś wystaje poniżej opon, więc auto będzie wisieć nad ziemią. Pomiń tę część w pliku poprawek.');
  if (sorted.paintShare < 0.15) warnings.push('Lakier zajmuje mało powierzchni nadwozia: pewnie wybrany jest zły materiał.');

  const { parts, paintColor } = await buildParts(kept, textures, texture, Boolean(options.traffic || options.sharpCabin));
  const thinned = await simplifyAll(parts, triangles);
  if (thinned.after > triangles) warnings.push(`Nie udało się zejść do ${triangles} trójkątów bez psucia kształtu (jest ${thinned.after}).`);
  const { glb, side } = await pack(parts.filter((p) => p.idx.length), targetMb * MB);
  if (glb.length > targetMb * MB) warnings.push(`Plik jest większy niż ${targetMb} MB. Zmniejsz --trojkaty.`);

  const drive = readDrive(mod, extra);
  const game = toGame(drive, mod.ui, { wheelbase: wheels?.wheelbase, tyre: wheels?.tyre });
  const steering = measureSteering(byCategory('kierownica'));
  if (steering && steering[0] < -0.05) warnings.push('Kierownica jest po prawej stronie. Gra sadza kierowcę po lewej. Jeśli mod ma wersję z kierownicą po lewej, podaj jej folder w opcji --kokpit.');
  const lamps = measureLamps(byCategory, options.traffic ? size.y * 0.62 : Infinity);
  if (popup) {
    popup.config = { mesh: 'popup_', hinge: { y: r3(popup.at[1] + shift[1]), z: r3(popup.at[2] + shift[2]) }, angle: r3(popup.angle), closed: true };
    lamps.head = undefined;
    lamps.headParts = ['popup_l', 'popup_r'];
    warnings.push('Podnoszone lampy: przyjęto, że w modelu są zamknięte. Sprawdź w grze klawiszem 1.');
  }
  const exhaust = measureExhaust(kept);
  // With the mirrors in the model the game keeps proportions only up to 1.24 of the catalogue width
  const width = Math.max(bodyWidth(kept, size.y), size.x / 1.23);
  const id = options.id ?? slug(mod.folder);
  const eye = drive.raw.oczyKierowcy && new THREE.Vector3(...drive.raw.oczyKierowcy).applyMatrix4(orient.matrix).toArray().map((v, k) => r3(v + shift[k]));
  const hip = steering ? [steering[0], r3(steering[1] - 0.36), r3(steering[2] - 0.55)] : eye ? [eye[0], r3(eye[1] - 0.64), r3(eye[2] + 0.09)] : null;

  const { ENGINE_SPECS, CAR_DRIFT_SPECS, STOCK_POWER_HP, STOCK_TIRES, CAR_TURN_RADIUS } = game;
  const data = {
    id,
    zrodlo: { folder: mod.folder, model: mod.model.name, wersjaKn5: kn5.version, daneJazdy: mod.hasData ? 'data/' : mod.hasAcd ? 'data.acd (spakowane, nieczytane)' : 'brak' },
    model: {
      wymiaryM: { szerokoscZLusterkami: r3(size.x), szerokosc: r3(width), wysokosc: r3(size.y), dlugosc: r3(size.z) },
      rozstawOsiM: wheels?.wheelbase ?? null,
      kola: wheels?.wheels.map(({ ok, dol, ...w }) => w) ?? null, // right rear, left rear, right front, left front
      kierownica: steering,
      pochylenieKierownicy: steering && measureTilt(byCategory('kierownica')),
      lusterko: measureMirror(kept, width, size.y),
      zegary: Object.fromEntries(Object.entries(dials).map(([k, d]) => [k, d.map((v, i) => r3(v + (shift[i] ?? 0)))])),
      oczyKierowcy: eye ?? null,
      materialy: Object.fromEntries(parts.map((p) => [p.name, p.sources])),
    },
    zModa: drive.raw,
    skadDane: drive.source,
    propozycja: {
      CATALOG: {
        width: r3(width), length: r3(size.z), height: r3(size.y),
        defaultColor: `#${(paintColor ?? LOOKS.lakier.color).map((v) => v.toString(16).padStart(2, '0')).join('')}`,
      },
      GLB_CAR_CONFIGS: { url: `/models/${id}.glb`, yawOffset: 0, paintKeywords: ['carpaint'], keepMirrorWidth: true, ...(popup ? { popup: popup.config } : {}) },
      CAR_DRIFT_SPECS,
      ENGINE_SPECS,
      STOCK_POWER_HP,
      STOCK_TIRES,
      CAR_TURN_RADIUS,
      CAR_LIGHTS: { ...lamps, material: '/^(lamp_(white|red)|glass_(headlight|taillight)|headlight_lens)(_\\d+)?$/' },
      CARS_carSeats: hip && { driver: { hip, scale: 0.8, recline: 0.12, ...(steering ? { wheel: steering } : {}) } },
      EXHAUST_TIPS: exhaust.length ? exhaust : null,
    },
  };

  const report = writeReport({
    mod, before, popup, data, drive, sorted, skipped: [...skipped, ...sorted.skipped], kept, parts, textures, warnings, thinned, glbSize: glb.length, side, engineGuessed: game.engineGuessed,
  });
  fs.mkdirSync(out, { recursive: true });
  const files = { glb: path.join(out, `${id}.glb`), json: path.join(out, `${id}.json`), report: path.join(out, `${id}-raport.txt`) };
  fs.writeFileSync(files.glb, glb);
  fs.writeFileSync(files.json, `${JSON.stringify(data, null, 2)}\n`);
  fs.writeFileSync(files.report, report);
  return { files, data, report, warnings };
}

const USAGE = `Użycie: node scripts/assetto/convert.mjs <folder moda> <katalog wyjściowy> [opcje]

  --id nazwa          nazwa plików i auta (małe litery, cyfry, _)
  --trojkaty 120000   limit trójkątów
  --tekstura 1024     najdłuższy bok tekstury w pikselach
  --cel-mb 5          docelowy rozmiar GLB; tekstury zmniejszą się same
  --poprawki plik     JSON z poprawkami rozpoznanych części
  --kokpit folder     wnętrze z innej wersji tego samego auta (np. kierownica po lewej)
  --obrot 180         obrót auta w stopniach, gdy przód jest z tyłu
  --skala 1           mnożnik rozmiaru
  --lustro            zamiana lewej strony z prawą`;

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      id: { type: 'string' }, trojkaty: { type: 'string' }, tekstura: { type: 'string' }, 'cel-mb': { type: 'string' },
      poprawki: { type: 'string' }, kokpit: { type: 'string' }, obrot: { type: 'string' }, skala: { type: 'string' }, lustro: { type: 'boolean' }, help: { type: 'boolean' },
    },
  });
  if (values.help || positionals.length !== 2) {
    console.log(USAGE);
    process.exitCode = values.help ? 0 : 1;
    return;
  }
  const number = (key, lo, hi) => {
    if (values[key] === undefined) return undefined;
    const n = Number(values[key]);
    if (!(n >= lo && n <= hi)) throw new Error(`--${key}: podaj liczbę od ${lo} do ${hi}.`);
    return n;
  };
  if (values.id !== undefined && !/^[a-z][a-z0-9_]{0,39}$/.test(values.id)) throw new Error('--id: małe litery, cyfry i _, na początku litera.');
  const { files, report } = await convert(positionals[0], positionals[1], {
    id: values.id,
    triangles: number('trojkaty', 1000, 1_000_000),
    texture: number('tekstura', 64, 4096),
    targetMb: number('cel-mb', 0.2, 100),
    yaw: number('obrot', -360, 360),
    scale: number('skala', 0.0001, 10000),
    mirror: values.lustro,
    cockpit: values.kokpit,
    overrides: values.poprawki ? JSON.parse(fs.readFileSync(values.poprawki, 'utf8')) : undefined,
  });
  console.log(report);
  console.log(`Zapisano:\n  ${files.glb}\n  ${files.json}\n  ${files.report}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  main().catch((e) => {
    console.error(`Błąd: ${e.message}`);
    process.exitCode = 1;
  });
}
