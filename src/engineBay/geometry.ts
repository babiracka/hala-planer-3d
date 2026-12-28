import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { EnginePart } from './parts';
import type { EngineLook } from './spec';

/**
 * Engine parts made of simple solids, in metres. Engine space: crankshaft along Z through the origin, belts at the
 * +Z end, +Y up. Every part is centred on itself; `at` puts it into the engine.
 */
export interface PartShape {
  geometry: THREE.BufferGeometry;
  /** Middle of the part in the engine. For the radiator and the battery the bay decides (bay.ts) */
  at: THREE.Vector3;
  size: THREE.Vector3;
}
export type EngineShapes = Partial<Record<EnginePart, PartShape>>;

const IRON = '#4b4f55';
const ALLOY = '#a3a8ae';
const STEEL = '#c4c8cd';
const BLACK = '#17191c';
const RUBBER = '#0d0e10';
const RUST = '#6d5546';
const BRASS = '#b08d3c';
const DARK = '#08090a';

type V3 = readonly [number, number, number];
const v = (p: V3): THREE.Vector3 => new THREE.Vector3(...p);

/** Collects coloured solids into one geometry */
export class Solid {
  private readonly parts: THREE.BufferGeometry[] = [];

  add(g: THREE.BufferGeometry, color: string, m?: THREE.Matrix4): this {
    const flat = g.index ? g.toNonIndexed() : g;
    if (flat !== g) g.dispose();
    flat.deleteAttribute('uv');
    if (m) flat.applyMatrix4(m);
    const c = new THREE.Color(color);
    const data = new Float32Array(flat.getAttribute('position').count * 3);
    for (let i = 0; i < data.length; i += 3) c.toArray(data, i);
    flat.setAttribute('color', new THREE.BufferAttribute(data, 3));
    this.parts.push(flat);
    return this;
  }
  box(w: number, h: number, l: number, at: V3, color: string, m?: THREE.Matrix4): this {
    return this.add(new THREE.BoxGeometry(w, h, l).translate(...at), color, m);
  }
  /** Block with softened upright edges, standing on `at` */
  slab(w: number, h: number, l: number, at: V3, color: string, m?: THREE.Matrix4, holes: readonly (readonly [number, number, number])[] = []): this {
    const r = Math.min(w, l) * 0.12;
    const s = new THREE.Shape();
    s.moveTo(-w / 2 + r, -l / 2).lineTo(w / 2 - r, -l / 2).quadraticCurveTo(w / 2, -l / 2, w / 2, -l / 2 + r)
      .lineTo(w / 2, l / 2 - r).quadraticCurveTo(w / 2, l / 2, w / 2 - r, l / 2)
      .lineTo(-w / 2 + r, l / 2).quadraticCurveTo(-w / 2, l / 2, -w / 2, l / 2 - r)
      .lineTo(-w / 2, -l / 2 + r).quadraticCurveTo(-w / 2, -l / 2, -w / 2 + r, -l / 2);
    // The shape lies in XY and is raised along Z; its Y becomes -Z
    for (const [x, z, hr] of holes) s.holes.push(new THREE.Path().absarc(x, -z, hr, 0, Math.PI * 2, true));
    const bevel = Math.min(0.008, h * 0.2);
    const g = new THREE.ExtrudeGeometry(s, { depth: h - bevel, bevelEnabled: holes.length === 0, bevelThickness: bevel, bevelSize: 0, bevelOffset: 0, bevelSegments: 1, curveSegments: holes.length ? 10 : 3 });
    return this.add(g.rotateX(-Math.PI / 2).translate(...at), color, m);
  }
  /** Cylinder from a to b */
  rod(a: V3, b: V3, r: number, color: string, m?: THREE.Matrix4, r2 = r, sides = 14): this {
    const d = v(b).sub(v(a));
    const g = new THREE.CylinderGeometry(r2, r, d.length(), sides);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
    return this.add(g.translate(...v(a).addScaledVector(d, 0.5).toArray()), color, m);
  }
  tube(points: readonly V3[], r: number, color: string, m?: THREE.Matrix4): this {
    return this.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(v)), Math.max(6, points.length * 4), r, 8), color, m);
  }
  ring(at: V3, r: number, tube: number, color: string, m?: THREE.Matrix4): this {
    return this.add(new THREE.TorusGeometry(r, tube, 8, 20).translate(...at), color, m);
  }
  done(): PartShape {
    const geometry = mergeGeometries(this.parts, false);
    for (const g of this.parts) g.dispose();
    geometry.computeBoundingBox();
    const at = geometry.boundingBox!.getCenter(new THREE.Vector3());
    const size = geometry.boundingBox!.getSize(new THREE.Vector3());
    geometry.translate(-at.x, -at.y, -at.z);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return { geometry, at, size };
  }
}

/** A row of cylinders. Its own space: bores along +Y from the crankshaft, exhaust on the `s` side */
interface Bank { m: THREE.Matrix4; s: 1 | -1; z: number[] }

const DECK = 0.2;
const HEAD = 0.1;

function banksOf(look: EngineLook, pitch: number): Bank[] {
  const { family, cylinders } = look;
  const two = family === 'v' || family === 'boxer';
  const n = two ? cylinders / 2 : cylinders;
  const row = (shift: number) => Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * pitch + shift);
  if (!two) return [{ m: new THREE.Matrix4(), s: -1, z: row(0) }];
  const lean = family === 'boxer' ? Math.PI / 2 : cylinders === 8 ? Math.PI / 4 : cylinders === 6 ? 0.56 : 0.6;
  return [
    { m: new THREE.Matrix4().makeRotationZ(-lean), s: 1, z: row(0.012) },
    { m: new THREE.Matrix4().makeRotationZ(lean), s: -1, z: row(-0.012) },
  ];
}

/** Belt round pulleys in the plane of the front end */
function beltGeometry(pulleys: readonly (readonly [x: number, y: number, r: number])[], z: number): THREE.BufferGeometry {
  const hull = (extra: number): THREE.Vector2[] => {
    const p = pulleys.flatMap(([x, y, r]) => Array.from({ length: 20 }, (_, i) => new THREE.Vector2(x + Math.cos((i * Math.PI) / 10) * (r + extra), y + Math.sin((i * Math.PI) / 10) * (r + extra))))
      .sort((a, b) => a.x - b.x || a.y - b.y);
    const half = (list: THREE.Vector2[]) => {
      const out: THREE.Vector2[] = [];
      for (const q of list) {
        while (out.length > 1 && out[out.length - 1].clone().sub(out[out.length - 2]).cross(q.clone().sub(out[out.length - 1])) <= 0) out.pop();
        out.push(q);
      }
      return out.slice(0, -1);
    };
    return [...half(p), ...half([...p].reverse())];
  };
  const s = new THREE.Shape(hull(0.006));
  s.holes.push(new THREE.Path(hull(0)));
  return new THREE.ExtrudeGeometry(s, { depth: 0.022, bevelEnabled: false }).translate(0, 0, z);
}

const shapesCache = new Map<string, EngineShapes>();
const specKey = (l: EngineLook): string => Object.values(l).join('|');

/** Shared by every car with the same engine, never disposed */
export function engineShapes(look: EngineLook): EngineShapes {
  const key = specKey(look);
  let shapes = shapesCache.get(key);
  if (!shapes) shapesCache.set(key, (shapes = build(look)));
  return shapes;
}

function build(look: EngineLook): EngineShapes {
  const { family, turbos, air, cover } = look;
  const boxer = family === 'boxer';
  const rotary = family === 'rotary';
  const smoke = family === 'twoStroke';
  const pitch = family === 'v' ? 0.102 : boxer ? 0.112 : 0.09;
  const banks = rotary ? [] : banksOf(look, pitch);
  const n = rotary ? 2 : banks[0].z.length;
  const len = rotary ? 0.4 : n * pitch + 0.05 + (banks.length > 1 ? 0.02 : 0);
  const front = len / 2;
  const boreR = pitch * 0.42;
  const deck = boxer ? 0.17 : smoke ? 0.12 : DECK;
  const out: EngineShapes = {};

  // ---- block, pistons ----
  const block = new Solid();
  const pistons = new Solid();
  if (rotary) {
    // Two rotors in their housings between iron plates; the front one is open once the cover is off
    const oval = (r: number): THREE.Vector2[] => Array.from({ length: 40 }, (_, i) => {
      const a = (i * Math.PI) / 20;
      const k = r * (1 + 0.13 * Math.cos(2 * a + Math.PI));
      return new THREE.Vector2(Math.cos(a) * k, Math.sin(a) * k);
    });
    const plate = (z: number, l: number, r: number, color: string, open: boolean) => {
      const s = new THREE.Shape(oval(r));
      if (open) s.holes.push(new THREE.Path(oval(r - 0.035).reverse()));
      block.add(new THREE.ExtrudeGeometry(s, { depth: l, bevelEnabled: false }).translate(0, 0.02, z), color);
    };
    plate(-0.2, 0.07, 0.165, IRON, false);
    plate(-0.13, 0.08, 0.16, ALLOY, true);
    plate(-0.05, 0.05, 0.165, IRON, false);
    plate(0, 0.08, 0.16, ALLOY, true);
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5 + 0.3;
      block.rod([Math.cos(a) * 0.15, 0.02 + Math.sin(a) * 0.17, -0.205], [Math.cos(a) * 0.15, 0.02 + Math.sin(a) * 0.17, 0.09], 0.007, STEEL, undefined, 0.007, 6);
    }
    block.slab(0.24, 0.09, 0.36, [0, -0.24, -0.02], BLACK);
    for (const [z, turn] of [[-0.12, Math.PI], [0.012, 0]]) {
      const tri = new THREE.Shape(Array.from({ length: 36 }, (_, i) => {
        const a = (i * Math.PI) / 18 + turn;
        const k = 0.103 + 0.014 * Math.cos(3 * a);
        return new THREE.Vector2(Math.cos(a) * k, Math.sin(a) * k);
      }));
      tri.holes.push(new THREE.Path().absarc(0, 0, 0.045, 0, Math.PI * 2, true));
      pistons.add(new THREE.ExtrudeGeometry(tri, { depth: 0.066, bevelEnabled: false }).translate(0.008, 0.02, z), '#8b8175');
      pistons.rod([0, 0.02, z], [0, 0.02, z + 0.07], 0.03, STEEL);
    }
  } else {
    const wide = pitch * 1.35 + 0.06;
    for (const { m, z } of banks) {
      const low = banks.length > 1 ? 0.06 : -0.02;
      if (smoke) {
        // Finned barrels on a small crankcase
        for (const c of z) for (let f = 0; f < 6; f++) block.add(new THREE.CylinderGeometry(boreR * 1.25, boreR * 1.25, 0.007, 16).translate(0, 0.03 + f * 0.016, c), ALLOY);
        for (const c of z) block.rod([0, 0, c], [0, deck - 0.002, c], boreR * 1.02, IRON);
      } else {
        block.slab(wide, deck - low - 0.07, len, [0, low, 0], boxer ? ALLOY : IRON, m);
        block.slab(wide, 0.07, len, [0, deck - 0.07, 0], ALLOY, m, z.map((c) => [0, c, boreR]));
        for (const c of z) block.add(new THREE.CylinderGeometry(boreR, boreR, 0.002, 14).translate(0, deck - 0.069, c), DARK, m);
        // Ribs and core plugs
        for (const c of z) for (const side of [-1, 1]) block.rod([side * wide * 0.5, (deck + low) / 2 - 0.02, c], [side * (wide * 0.5 + 0.004), (deck + low) / 2 - 0.02, c], 0.018, STEEL, m, 0.018, 10);
      }
      z.forEach((c, i) => {
        const y = deck - 0.012 - (i % 2 ? 0.03 : 0);
        if (!smoke) pistons.rod([0, y - 0.05, c], [0, y, c], boreR * 0.95, '#b9bdc2', m, boreR * 0.95, 18);
        else pistons.rod([0, y - 0.05, c], [0, deck + 0.004, c], boreR * 0.95, '#b9bdc2', m, boreR * 0.95, 18);
        for (const k of [0.008, 0.018]) pistons.rod([0, y - k - 0.003, c], [0, y - k, c], boreR * 0.965, BLACK, m, boreR * 0.965, 18);
        pistons.rod([0, 0.03, c], [0, y - 0.05, c], 0.013, STEEL, m, 0.013, 6);
        pistons.rod([0, 0.02, c - 0.012], [0, 0.02, c + 0.012], 0.034, STEEL, m, 0.034, 12);
      });
    }
    if (banks.length > 1) block.slab(boxer ? 0.17 : 0.22, boxer ? 0.24 : 0.17, len, [0, boxer ? -0.12 : -0.08, 0], boxer ? ALLOY : IRON);
    else block.slab(smoke ? 0.2 : wide * 1.04, 0.09, len, [0, -0.09, 0], smoke ? ALLOY : IRON);
    if (!smoke) block.slab(boxer ? 0.24 : 0.2, 0.07, len * 0.86, [0, boxer ? -0.19 : -0.15, -0.01], BLACK);
  }
  // End of the crankshaft with the flywheel flange
  block.rod([0, 0, -front - 0.012], [0, 0, -front + 0.02], 0.045, STEEL);
  out.block = block.done();
  out.pistons = pistons.done();

  // ---- heads, covers ----
  const headW = boxer ? 0.15 : 0.18;
  if (!rotary) {
    const head = new Solid();
    const lids = new Solid();
    for (const { m, s, z } of banks) {
      if (smoke) {
        for (const c of z) {
          for (let f = 0; f < 4; f++) head.add(new THREE.CylinderGeometry(boreR * 1.3, boreR * 1.3, 0.007, 16).translate(0, deck + 0.012 + f * 0.015, c), ALLOY);
          head.rod([0, deck, c], [0, deck + 0.07, c], boreR * 0.8, ALLOY).rod([0, deck + 0.06, c], [0, deck + 0.1, c], 0.012, '#e8e4da').rod([0, deck + 0.095, c], [0, deck + 0.125, c], 0.014, RUBBER);
        }
        continue;
      }
      head.slab(headW, HEAD * 0.72, len, [0, deck, 0], ALLOY, m);
      // Camshafts in their bearings, seen once the cover is off
      const at = deck + HEAD * 0.72;
      for (const cam of [-1, 1]) {
        head.rod([cam * headW * 0.25, at + 0.02, -front + 0.01], [cam * headW * 0.25, at + 0.02, front - 0.01], 0.011, STEEL, m, 0.011, 8);
        for (const c of z) {
          for (const k of [-0.02, 0.02]) head.add(new THREE.CylinderGeometry(0.019, 0.019, 0.012, 10).rotateX(Math.PI / 2).translate(cam * headW * 0.25 + 0.006 * (k > 0 ? 1 : -1), at + 0.024, c + k), '#8d9298', m);
          head.box(0.034, 0.02, 0.012, [cam * headW * 0.25, at + 0.008, c], IRON, m);
        }
      }
      for (const c of z) head.rod([s * headW * 0.5, deck + 0.035, c], [s * (headW * 0.5 + 0.012), deck + 0.035, c], 0.024, IRON, m, 0.024, 8);
      lids.slab(headW * 0.98, 0.06, len * 0.97, [0, at + 0.004, 0], cover, m);
      lids.slab(headW * 0.34, 0.012, len * 0.86, [0, at + 0.064, 0], BLACK, m);
      for (const c of z) lids.rod([0, at + 0.07, c], [0, at + 0.092, c], 0.013, RUBBER, m, 0.016, 8);
      for (const c of [-1, 1]) for (const x of [-1, 1]) lids.rod([x * headW * 0.43, at + 0.05, c * len * 0.42], [x * headW * 0.43, at + 0.072, c * len * 0.42], 0.007, STEEL, m, 0.007, 6);
      if (s < 0) lids.rod([headW * 0.3, at + 0.05, front * 0.7], [headW * 0.3, at + 0.088, front * 0.7], 0.022, BLACK, m, 0.024, 10);
    }
    out.head = head.done();
    if (!smoke) out.camCover = lids.done();
  }

  // ---- front end: timing cover, alternator, belt ----
  const altSide = banks.length > 1 ? 0.17 : 0.15;
  const altY = boxer ? 0.2 : banks.length > 1 ? 0.12 : 0.06;
  const beltZ = front + 0.07;
  if (!smoke) {
    const t = new Solid();
    if (rotary) t.slab(0.26, 0.26, 0.05, [0, -0.11, front - 0.025], ALLOY).rod([0, 0.02, front - 0.02], [0, 0.02, front + 0.03], 0.09, ALLOY);
    else {
      for (const { m } of banks) {
        const h = deck + HEAD * 0.8;
        t.box(headW * 0.92, h, 0.035, [0, h / 2 + 0.01, front + 0.0175], boxer || family === 'v' ? ALLOY : BLACK, m);
        for (const cam of [-1, 1]) t.rod([cam * headW * 0.25, h - 0.005, front + 0.03], [cam * headW * 0.25, h - 0.005, front + 0.046], 0.042, BLACK, m, 0.038, 16);
      }
      t.rod([0, 0, front], [0, 0, front + 0.045], 0.1, banks.length > 1 ? ALLOY : BLACK, undefined, 0.09, 18);
    }
    out.timing = t.done();
  }
  const alt = new Solid();
  alt.rod([altSide, altY, front - 0.1], [altSide, altY, front + 0.03], 0.058, ALLOY, undefined, 0.058, 18);
  for (let i = 0; i < 9; i++) {
    const a = (i * Math.PI * 2) / 9;
    alt.box(0.012, 0.02, 0.1, [altSide + Math.cos(a) * 0.056, altY + Math.sin(a) * 0.056, front - 0.035], '#7f848a');
  }
  alt.rod([altSide, altY, front + 0.03], [altSide, altY, beltZ + 0.024], 0.016, STEEL).rod([altSide, altY, beltZ - 0.004], [altSide, altY, beltZ + 0.026], 0.03, IRON, undefined, 0.03, 16);
  alt.box(0.05, 0.03, 0.06, [altSide * 0.72, altY - 0.03, front - 0.05], IRON);
  out.alternator = alt.done();
  // Crankshaft pulley and water pump go on with the belt that drives them
  const pump = [-0.055, boxer ? 0.13 : 0.12, 0.045] as const;
  const pulleys = [[0, 0, 0.07], [altSide, altY, 0.032], pump] as const;
  const belt = new Solid().add(beltGeometry(pulleys, beltZ), RUBBER);
  for (const [x, y, r] of [pulleys[0], pump]) {
    belt.rod([x, y, front + 0.045], [x, y, beltZ + 0.02], r * 0.4, STEEL).rod([x, y, beltZ], [x, y, beltZ + 0.022], r * 0.97, IRON, undefined, r * 0.97, 20).rod([x, y, beltZ + 0.02], [x, y, beltZ + 0.03], r * 0.3, STEEL, undefined, r * 0.3, 6);
  }
  if (air === 'compressor') {
    belt.add(beltGeometry([[0, 0, 0.05], [0.12, 0.3, 0.035]], beltZ + 0.026), RUBBER);
  }
  out.belt = belt.done();

  // ---- intake ----
  const intake = new Solid();
  const two = banks.length > 1;
  /** A point of the bank in engine space */
  const on = (b: Bank, x: number, y: number, z: number): V3 => v([x, y, z]).applyMatrix4(b.m).toArray() as unknown as V3;
  const airbox = (x: number, y: number, from: V3) => {
    intake.slab(0.17, 0.13, 0.2, [x, y, front - 0.13], BLACK).box(0.176, 0.012, 0.206, [x, y + 0.085, front - 0.13], '#24272b');
    intake.tube([from, [(from[0] + x) / 2, Math.max(from[1], y + 0.08), (from[2] + front) / 2], [x, y + 0.08, front - 0.2]], 0.032, RUBBER);
  };
  if (rotary) {
    for (const z of [-0.09, 0.04]) intake.tube([[0.13, 0.05, z], [0.2, 0.12, z], [0.12, 0.24, z]], 0.024, ALLOY);
    intake.slab(0.2, 0.07, 0.3, [0.06, 0.23, -0.02], ALLOY).rod([0.06, 0.265, 0.13], [0.06, 0.265, 0.18], 0.04, STEEL);
    intake.tube([[0.06, 0.265, 0.17], [0.12, 0.27, 0.24], [0.24, 0.14, 0.2]], 0.032, RUBBER);
  } else if (smoke) {
    intake.tube([[0.02, 0.07, 0], [0.11, 0.08, 0], [0.13, 0.13, 0]], 0.018, ALLOY).rod([0.13, 0.12, 0], [0.13, 0.19, 0], 0.03, BRASS).rod([0.13, 0.19, 0], [0.13, 0.25, 0], 0.075, BLACK, undefined, 0.075, 18);
  } else {
    const top = two ? (boxer ? 0.2 : deck + (n > 3 && look.cylinders === 8 ? 0.13 : 0.17)) : deck + 0.03;
    const px = two ? 0 : headW * 0.5 + 0.13;
    for (const b of banks) {
      const inSide = -b.s;
      for (const c of b.z) {
        const port = on(b, inSide * headW * 0.48, deck + 0.035, c);
        const step = on(b, inSide * (headW * 0.48 + (two ? 0.03 : 0.06)), deck + (boxer ? 0.03 : 0.05), c);
        if (air === 'itb') {
          const mouth: V3 = two ? [step[0] * 0.7, top + 0.06, c] : [px - 0.01, deck + 0.13, c];
          intake.tube([port, step, mouth], 0.021, STEEL).rod(mouth, [mouth[0] + (two ? 0 : 0.02), mouth[1] + 0.05, c], 0.024, STEEL, undefined, 0.036, 16);
        } else intake.tube([port, step, two ? [b.s * 0.05, top + 0.02, c] : [px - 0.02, top + 0.01, c]], 0.018, two || turbos ? ALLOY : BLACK);
      }
    }
    if (air === 'itb') intake.box(two ? 0.1 : 0.03, 0.02, len * 0.8, [two ? 0 : px - 0.02, two ? top + 0.02 : deck + 0.1, 0], ALLOY);
    else if (air === 'compressor') {
      // Twin-screw blower in place of the plenum
      const [x, y] = two ? [0, top] : [px + 0.01, top - 0.04];
      intake.slab(0.16, 0.12, len * 0.8, [x, y, 0], STEEL);
      for (let i = 0; i < 6; i++) intake.box(0.164, 0.01, 0.008, [x, y + 0.03 + i * 0.013, 0], '#8d9298');
      intake.rod([x, y + 0.06, len * 0.4], [x, y + 0.06, beltZ + 0.03], 0.02, STEEL).rod([x, y + 0.06, beltZ + 0.026], [x, y + 0.06, beltZ + 0.05], 0.036, IRON);
      intake.slab(0.12, 0.05, len * 0.5, [x, y + 0.12, -0.02], BLACK);
    } else {
      intake.slab(two ? 0.2 : 0.1, two ? 0.075 : 0.1, len * 0.88, [px, top - (two ? 0 : 0.04), 0], two || turbos ? ALLOY : BLACK);
      const mouth: V3 = [px, top + 0.03, front * 0.86];
      intake.rod(mouth, [px, top + 0.03, front + 0.03], 0.036, STEEL);
      if (!two) airbox(px + 0.05, top - 0.13, [px, top + 0.03, front + 0.02]);
      else intake.tube([[px, top + 0.03, front + 0.02], [0.03, top + 0.02, front + 0.12], [0.12, top - 0.05, front + 0.16]], 0.036, RUBBER);
    }
    if (air === 'rotrex') {
      const x = two ? -0.2 : -0.15;
      intake.ring([x, 0.1, front + 0.02], 0.055, 0.026, STEEL).rod([x, 0.1, front - 0.03], [x, 0.1, front + 0.07], 0.045, STEEL).rod([x, 0.1, beltZ], [x, 0.1, beltZ + 0.022], 0.028, IRON);
      intake.tube([[x, 0.17, front + 0.02], [x * 0.5, top + 0.12, front + 0.05], [px, top + 0.04, front + 0.02]], 0.027, ALLOY);
    }
  }
  out.intake = intake.done();

  // ---- exhaust, turbo ----
  const exhaust = new Solid();
  const turbo = new Solid();
  const snail = (x: number, y: number, z: number, side: number) => {
    turbo.ring([x, y, z + 0.045], 0.044, 0.024, ALLOY).rod([x, y, z + 0.03], [x, y, z + 0.095], 0.032, ALLOY, undefined, 0.036, 18).rod([x, y, z + 0.094], [x, y, z + 0.0965], 0.028, DARK);
    turbo.ring([x, y, z - 0.045], 0.042, 0.026, RUST).rod([x, y, z - 0.03], [x, y, z - 0.09], 0.032, RUST).rod([x, y, z - 0.04], [x, y, z + 0.04], 0.028, IRON);
    turbo.rod([x + side * 0.05, y + 0.045, z + 0.045], [x + side * 0.05, y + 0.1, z + 0.045], 0.018, ALLOY).rod([x + side * 0.055, y - 0.02, z - 0.02], [x + side * 0.055, y - 0.02, z + 0.03], 0.018, BRASS);
  };
  if (rotary) {
    for (const z of [-0.09, 0.04]) exhaust.tube([[-0.13, -0.03, z], [-0.2, -0.05, z], [-0.24, -0.06, -0.02]], 0.026, RUST);
    exhaust.rod([-0.24, -0.06, -0.05], [-0.24, -0.16, -0.12], 0.03, RUST);
    for (let i = 0; i < turbos; i++) snail(-0.25, 0.03, 0.07 - i * 0.2, -1);
  } else {
    for (const b of banks) {
      const s = b.s;
      const ends = b.z.map((c): V3 => on(b, s * headW * 0.55, deck + 0.035, c));
      // Collector below the ports, off the block
      const base: V3 = two ? (boxer ? [s * 0.17, -0.2, -front * 0.4] : [s * (0.24 + (look.cylinders === 8 ? 0.05 : 0)), 0.02, -front * 0.5]) : [-headW * 0.5 - 0.1, smoke ? -0.03 : deck - 0.1, -front * 0.2];
      ends.forEach((p, i) => {
        const z = b.z[i];
        const mid: V3 = boxer ? [p[0], p[1] - 0.05, z] : [p[0] + s * (two ? 0.05 : 0.075), p[1] - (two ? 0.05 : 0.02), z];
        exhaust.tube([p, mid, [base[0], base[1] + 0.03, base[2] + (z - base[2]) * 0.35], base], 0.019, RUST);
      });
      exhaust.rod(base, [base[0], base[1] - 0.09, base[2] - 0.05], 0.03, RUST);
      if (turbos && !(turbos === 1 && two && s < 0)) {
        if (two) snail(base[0] + (boxer ? s * 0.06 : 0), boxer ? -0.14 : base[1] + 0.02, front * 0.5, s);
        else for (let i = 0; i < turbos; i++) snail(base[0] - 0.035, base[1] + 0.05, front * 0.45 - i * 0.24, -1);
      }
    }
    if (smoke) exhaust.rod([-0.2, -0.06, -0.12], [-0.2, -0.06, 0.12], 0.045, IRON);
  }
  out.exhaust = exhaust.done();
  if (turbos) out.turbo = turbo.done();

  // ---- gearbox ----
  const box = new Solid();
  const g = -front - 0.012;
  box.rod([0, 0, g], [0, 0, g - 0.13], smoke ? 0.13 : 0.165, ALLOY, undefined, 0.09, 20);
  box.slab(0.17, 0.17, 0.2, [0, -0.095, g - 0.22], ALLOY);
  for (let i = 0; i < 4; i++) box.box(0.18, 0.18, 0.008, [0, -0.01, g - 0.15 - i * 0.045], '#8d9298');
  box.rod([0, 0, g - 0.32], [0, 0, g - 0.36], 0.03, STEEL).rod([0, 0.07, g - 0.22], [0, 0.12, g - 0.22], 0.012, STEEL);
  out.gearbox = box.done();

  // ---- radiator, battery: the bay stretches the radiator to its own size ----
  const rad = new Solid();
  rad.box(RADIATOR.x - 0.08, RADIATOR.y, 0.03, [0, 0, 0], '#2a2d31');
  for (let i = 0; i < 16; i++) rad.box(RADIATOR.x - 0.08, 0.004, 0.036, [0, (i / 15 - 0.5) * (RADIATOR.y - 0.03), 0], '#6c7177');
  for (const x of [-1, 1]) rad.slab(0.045, RADIATOR.y, 0.055, [x * (RADIATOR.x / 2 - 0.022), -RADIATOR.y / 2, 0], BLACK);
  rad.ring([0, 0, -0.04], RADIATOR.y * 0.42, 0.014, BLACK).rod([0, 0, -0.03], [0, 0, -0.075], 0.04, BLACK);
  for (let i = 0; i < 6; i++) rad.add(new THREE.BoxGeometry(RADIATOR.y * 0.36, 0.045, 0.006).rotateX(0.5).translate(RADIATOR.y * 0.21, 0, -0.05).rotateZ((i * Math.PI) / 3), '#24272b');
  rad.rod([RADIATOR.x * 0.36, RADIATOR.y * 0.5, 0], [RADIATOR.x * 0.36, RADIATOR.y * 0.5 + 0.02, 0], 0.024, STEEL);
  out.radiator = rad.done();
  out.battery = new Solid().slab(0.24, 0.15, 0.17, [0, 0, 0], BLACK).slab(0.236, 0.02, 0.166, [0, 0.15, 0], '#2b4f78')
    .rod([-0.08, 0.17, 0.04], [-0.08, 0.19, 0.04], 0.012, '#b3231d').rod([0.08, 0.17, 0.04], [0.08, 0.19, 0.04], 0.012, STEEL).box(0.13, 0.05, 0.002, [0, 0.08, 0.086], '#e4c21c').done();
  return out;
}

/** Radiator as built (m) */
export const RADIATOR = { x: 0.68, y: 0.4 } as const;
