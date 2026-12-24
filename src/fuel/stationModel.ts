import * as THREE from 'three';
import { canopyOf, forecourt, grown, inOutline, type Outline } from './canopy';
import { drawLogo } from './logos';
import { ISLAND, SIGN, type Brand, type Station } from './stations';

/** What a petrol station looks like: all its paint in one mesh, all its pictures (one canvas for each brand) in another */

/** Islands, posts and the sign reach this deep: the ground may slope */
const DEEP = 0.6;
/** Slab over the lawn: just enough to hide it, and below the skid marks (DriftEffects.tsx) */
const LIFT = 0.014;
const PUMPS = [-1.1, 1.1];
const POSTS = [-2.3, 2.3];
const WHITE = '#eef0f2';
const DARK = '#262b31';

/** Triangles with a colour and `glow`: how much light of the lamps falls there at night (the lamps themselves: over 1) */
class Paint {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly col: number[] = [];
  private readonly uv: number[] = [];
  private readonly glow: number[] = [];

  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, c: THREE.Color, glow: number, u = 0.5, v = 0.5): void {
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    this.col.push(c.r, c.g, c.b);
    this.uv.push(u, v);
    this.glow.push(glow);
  }
  add(g: THREE.BufferGeometry, color: string, glow = 0.4): void {
    const flat = g.index ? g.toNonIndexed() : g;
    const [p, n, c] = [flat.attributes.position, flat.attributes.normal, new THREE.Color(color)];
    for (let i = 0; i < p.count; i++) this.vert(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i), c, glow);
  }
  box(color: string, w: number, h: number, d: number, x: number, y: number, z: number, glow?: number): void {
    this.add(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color, glow);
  }
  /** Level outline, seen from above or from below */
  flat(o: Outline, y: number, up: boolean, color: string, glow: number): void {
    const c = new THREE.Color(color);
    for (const t of triangles(o)) for (const i of up ? [t[0], t[2], t[1]] : t) this.vert(o[i * 2], y, o[i * 2 + 1], 0, up ? 1 : -1, 0, c, glow);
  }
  /** Wall along an outline that looks outwards, or inwards */
  wall(o: Outline, lo: number, hi: number, out: boolean, color: string, glow: number): void {
    const c = new THREE.Color(color);
    for (let i = 0; i < o.length; i += 2) {
      const [ax, az, bx, bz] = [o[i], o[i + 1], o[(i + 2) % o.length], o[(i + 3) % o.length]];
      const l = (Math.hypot(bx - ax, bz - az) || 1) * (out ? 1 : -1);
      const [nx, nz] = [(bz - az) / l, (ax - bx) / l];
      const p = [[ax, lo, az], [ax, hi, az], [bx, hi, bz], [bx, lo, bz]];
      for (const k of out ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) this.vert(p[k][0], p[k][1], p[k][2], nx, 0, nz, c, glow);
    }
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    for (const [name, list, size] of [['position', this.pos, 3], ['normal', this.nor, 3], ['color', this.col, 3], ['uv', this.uv, 2], ['glow', this.glow, 1]] as const) {
      g.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
    }
    return g;
  }
}

const triangles = (o: Outline): number[][] =>
  THREE.ShapeUtils.triangulateShape(Array.from({ length: o.length / 2 }, (_, i) => new THREE.Vector2(o[i * 2], o[i * 2 + 1])), []);

/** The part of an outline inside a square */
function clipped(o: Outline, x0: number, z0: number, x1: number, z1: number): number[] {
  let cur = [...o];
  for (const [axis, at, sign] of [[0, x0, 1], [0, x1, -1], [1, z0, 1], [1, z1, -1]]) {
    const next: number[] = [];
    for (let i = 0, j = cur.length - 2; i < cur.length; j = i, i += 2) {
      const [a, b] = [(cur[j + axis] - at) * sign, (cur[i + axis] - at) * sign];
      if (a >= 0 !== b >= 0) {
        const k = a / (a - b);
        next.push(cur[j] + (cur[i] - cur[j]) * k, cur[j + 1] + (cur[i + 1] - cur[j + 1]) * k);
      }
      if (b >= 0) next.push(cur[i], cur[i + 1]);
    }
    cur = next;
  }
  return cur;
}

/** Side of the squares the slab is laid in, and of the picture of concrete on it (m) */
const TILE = 2;
const SLAB = 4;

function layGround(paint: Paint, s: Station, ground: (lx: number, lz: number) => number, light: (lx: number, lz: number) => number): void {
  const concrete = new THREE.Color('#a3a5a4');
  const lay = (o: Outline, lift: number, c: THREE.Color, skip: Outline | null) => {
    const xs = o.filter((_, i) => i % 2 === 0);
    const zs = o.filter((_, i) => i % 2 === 1);
    for (let i = Math.floor(Math.min(...xs) / TILE); i * TILE < Math.max(...xs); i++) {
      for (let j = Math.floor(Math.min(...zs) / TILE); j * TILE < Math.max(...zs); j++) {
        const [x0, z0, x1, z1] = [i * TILE, j * TILE, (i + 1) * TILE, (j + 1) * TILE];
        if (skip && [x0, x1].every((x) => [z0, z1].every((z) => inOutline(x, z, skip)))) continue;
        const part = clipped(o, x0, z0, x1, z1);
        if (part.length < 6) continue;
        for (const t of triangles(part)) for (const k of [t[0], t[2], t[1]]) {
          const [x, z] = [part[k * 2], part[k * 2 + 1]];
          // Painted lines: the middle of the picture, which is plain
          paint.vert(x, ground(x, z) + lift, z, 0, 1, 0, c, light(x, z), c === concrete ? x / SLAB : 0.5, c === concrete ? z / SLAB : 0.5);
        }
      }
    }
  };
  const [first, ...more] = forecourt(s);
  lay(first, LIFT, concrete, null);
  for (const o of more) lay(o, LIFT, concrete, first);
  const line = new THREE.Color('#e8e6dc');
  for (const lx of s.islands) for (const side of [-1, 1]) {
    const x = lx + side * 3.3;
    lay([x - 0.06, -2.7, x + 0.06, -2.7, x + 0.06, 2.7, x - 0.06, 2.7], LIFT + 0.012, line, null);
  }
}

/** Kerb, two pumps with their hoses, a bin, guards against bumpers and the posts of the roof */
function addIsland(paint: Paint, lx: number, brand: string, posts: readonly number[], roofY: number): void {
  const { width, length } = ISLAND;
  const box = (color: string, w: number, h: number, d: number, x: number, y: number, z: number, glow?: number) => paint.box(color, w, h, d, lx + x, y, z, glow);
  box('#c3c6c8', width, 0.16 + DEEP, length, 0, (0.16 - DEEP) / 2, 0);
  for (const e of [-1, 1]) {
    box('#f2b705', width + 0.02, 0.12, 0.26, 0, 0.11, e * (length / 2 - 0.12));
    for (const x of [-0.38, 0.38]) box('#f2b705', 0.07, 0.75, 0.07, x, 0.5, e * (length / 2 - 0.1));
    box('#f2b705', 0.83, 0.07, 0.07, 0, 0.9, e * (length / 2 - 0.1));
    box(DARK, 0.3, 0.075, 0.075, 0, 0.9, e * (length / 2 - 0.1));
  }
  for (const z of PUMPS) {
    box(DARK, 0.5, 0.4, 0.96, 0, 0.36, z);
    box(WHITE, 0.46, 1.06, 0.92, 0, 1.09, z, 0.55);
    box(brand, 0.54, 0.26, 1.02, 0, 1.75, z, 0.8);
    box(WHITE, 0.56, 0.04, 1.04, 0, 1.6, z, 0.9);
    for (const side of [-1, 1]) {
      box('#4a5058', 0.05, 0.62, 0.38, side * 0.24, 1.16, z + 0.24);
      for (const [i, color] of ['#2f9e44', '#111417', '#1971c2'].entries()) {
        const at = z + 0.12 + i * 0.12;
        paint.add(new THREE.BoxGeometry(0.06, 0.24, 0.06).rotateZ(side * -0.35).translate(lx + side * 0.31, 1.12, at), color);
        const hose = new THREE.CatmullRomCurve3([[0.31, 1.02], [0.4, 0.6], [0.36, 0.45], [0.3, 0.62], [0.27, 1.6]].map(([x, y]) => new THREE.Vector3(lx + side * x, y, at)));
        paint.add(new THREE.TubeGeometry(hose, 9, 0.016, 4), '#15181b', 0.3);
      }
    }
  }
  box('#5c636a', 0.34, 0.8, 0.34, 0, 0.56, -0.12);
  box(brand, 0.38, 0.12, 0.38, 0, 1.0, -0.12);
  paint.add(new THREE.CylinderGeometry(0.08, 0.08, 0.5, 8).translate(lx, 0.42, 0.28), '#c92a2a');
  for (const z of posts) {
    box(WHITE, 0.26, roofY + DEEP, 0.26, 0, (roofY - DEEP) / 2, z, 0.6);
    box(brand, 0.3, 0.5, 0.3, 0, 0.41, z);
    // Behind the number of the island
    box(DARK, 0.56, 0.56, 0.3, 0, 2.9, z);
  }
}

/** Cash machine under the price sign, with a slot machine at its side (within SIGN.width, which is solid) */
function addSign(paint: Paint, [x, z]: readonly [number, number], y: number, brand: string): void {
  const box = (color: string, w: number, h: number, d: number, dx: number, dy: number, dz: number, glow = 0.3) => paint.box(color, w, h, d, x + dx, y + dy, z + dz, glow);
  box('#c3c6c8', 1.9, 0.12 + DEEP, 0.62, 0.08, (0.12 - DEEP) / 2, 0);
  for (const s of [-1, 1]) box('#495057', 0.12, 2.1, 0.2, s * (SIGN.width / 2 - 0.1), 1.05, 0);
  box('#1f7a4d', 0.86, 1.8, 0.34, -0.1, 0.96, 0);
  box('#8d1b52', 0.4, 1.66, 0.34, 0.62, 0.89, 0);
  for (const s of [-1, 1]) {
    box(DARK, 0.5, 0.05, 0.12, -0.1, 1.04, s * 0.2);
    box('#dee2e6', 0.36, 0.04, 0.02, -0.1, 0.86, s * 0.175);
    box('#fbbf24', 0.34, 0.05, 0.12, 0.62, 0.98, s * 0.2);
  }
  // Frame around the pictures
  for (const [h, dy] of [[0.16, 5.44], [0.1, 1.97]]) box(brand, SIGN.width + 0.12, h, SIGN.depth + 0.12, 0, dy, 0, 1);
  for (const s of [-1, 1]) box(WHITE, 0.08, 3.4, SIGN.depth + 0.06, s * (SIGN.width / 2 + 0.02), 3.7, 0, 0.9);
}

/** Places on the canvas: x, y, w, h */
const CANVAS = { w: 1024, h: 512 } as const;
type Region = readonly [number, number, number, number];
const FACE: Region = [0, 0, 256, 512];
const NAME: Region = [256, 0, 768, 112];
const SCREEN: Region = [256, 128, 256, 256];
const ATM: Region = [512, 128, 256, 256];
const SLOTS: Region = [768, 128, 256, 256];
const BADGE: Region = [640, 384, 128, 128];
const numberAt = (i: number): Region => [256 + i * 128, 384, 128, 128];

class Pictures {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly uv: number[] = [];
  /** Upright picture that looks along (nx, nz) */
  add([rx, ry, rw, rh]: Region, w: number, h: number, x: number, y: number, z: number, nx: number, nz: number): void {
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
      this.pos.push(x + nz * (a - 0.5) * w, y + (b - 0.5) * h, z - nx * (a - 0.5) * w);
      this.nor.push(nx, 0, nz);
      this.uv.push((rx + a * rw) / CANVAS.w, 1 - (ry + (1 - b) * rh) / CANVAS.h);
    }
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    return g;
  }
}

/** `ground`: height at a place in local axes, over that at the middle of the station */
export function stationGeometry(s: Station, ground: (lx: number, lz: number) => number): { paint: THREE.BufferGeometry; pictures: THREE.BufferGeometry } {
  const [paint, pics] = [new Paint(), new Pictures()];
  const canopy = canopyOf(s);
  const lamps: Array<[number, number]> = [];
  if (canopy) {
    const { outline: o, bottom, top } = canopy;
    // Just outside the bare roof of the map, which stays inside
    const [rim, inner] = [grown(o, 0.12), grown(o, 0.04)];
    const [lo, hi] = [bottom - 0.12, top + 0.18];
    paint.wall(rim, lo, lo + 0.14, true, '#ffffff', 1.5);
    paint.wall(rim, lo + 0.14, hi, true, s.brand.color, 0.88);
    paint.wall(inner, top - 0.02, hi, false, '#8b9095', 0);
    const edge = new THREE.Color(s.brand.color);
    for (let i = 0; i < rim.length; i += 2) {
      const j = (i + 2) % rim.length;
      const p = [[rim[i], rim[i + 1]], [inner[i], inner[i + 1]], [inner[j], inner[j + 1]], [rim[j], rim[j + 1]]];
      for (const k of [0, 1, 2, 0, 2, 3]) paint.vert(p[k][0], hi, p[k][1], 0, 1, 0, edge, 0.2);
    }
    paint.flat(rim, lo + 0.03, false, '#dfe3e6', 0.55);
    if (s.roof) paint.flat(rim, top, true, '#7d8286', 0);

    const [xs, zs] = [o.filter((_, i) => i % 2 === 0), o.filter((_, i) => i % 2 === 1)];
    const [x0, z0, w, d] = [Math.min(...xs), Math.min(...zs), Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)];
    const [nx, nz] = [Math.max(1, Math.round(w / 3.8)), Math.max(1, Math.round(d / 3.8))];
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const [x, z] = [x0 + ((i + 0.5) * w) / nx, z0 + ((j + 0.5) * d) / nz];
      const panel = [x - 0.55, z - 0.55, x + 0.55, z - 0.55, x + 0.55, z + 0.55, x - 0.55, z + 0.55];
      if (![0, 2, 4, 6].every((k) => inOutline(panel[k], panel[k + 1], o))) continue;
      lamps.push([x, z]);
      paint.flat(grown(panel, 0.07), lo + 0.015, false, '#9aa0a6', 0.5);
      paint.flat(panel, lo, false, '#fff6e0', 3);
    }

    // The name on the longest sides
    const sides = Array.from({ length: rim.length / 2 }, (_, i) => {
      const [ax, az, bx, bz] = [rim[i * 2], rim[i * 2 + 1], rim[(i * 2 + 2) % rim.length], rim[(i * 2 + 3) % rim.length]];
      const l = Math.hypot(bx - ax, bz - az);
      return { l, x: (ax + bx) / 2, z: (az + bz) / 2, nx: (bz - az) / (l || 1), nz: (ax - bx) / (l || 1) };
    }).filter((e) => e.l > 6).sort((a, b) => b.l - a.l).slice(0, 4);
    const h = Math.min(0.66, hi - lo - 0.2);
    for (const e of sides) pics.add(NAME, (h * NAME[2]) / NAME[3], h, e.x + e.nx * 0.015, (lo + 0.14 + hi) / 2, e.z + e.nz * 0.015, e.nx, e.nz);
  }

  const light = (x: number, z: number): number => {
    let near = Infinity;
    for (const [lx, lz] of lamps) near = Math.min(near, Math.hypot(lx - x, lz - z));
    return 0.62 / (1 + (near / 2.7) ** 3);
  };
  layGround(paint, s, ground, light);

  s.islands.forEach((lx, i) => {
    const posts = canopy ? POSTS.filter((z) => inOutline(lx, z, canopy.outline)) : [];
    addIsland(paint, lx, s.brand.color, posts, canopy ? canopy.bottom - 0.08 : 0);
    for (const side of [-1, 1]) {
      for (const z of PUMPS) pics.add(SCREEN, 0.48, 0.48, lx + side * 0.236, 1.24, z - 0.2, side, 0);
      for (const z of PUMPS) pics.add(BADGE, 0.36, 0.36, lx, 1.28, z + side * 0.466, 0, side);
      for (const z of posts) pics.add(numberAt(i), 0.5, 0.5, lx, 2.9, z + side * 0.155, 0, side);
    }
  });

  const [sx, sz] = s.sign;
  const y = ground(sx, sz);
  addSign(paint, s.sign, y, s.brand.color);
  for (const side of [-1, 1]) {
    pics.add(FACE, SIGN.width, 3.4, sx, y + 3.7, sz + (side * SIGN.depth) / 2, 0, side);
    pics.add(ATM, 0.7, 0.7, sx - 0.1, y + 1.46, sz + side * 0.175, 0, side);
    pics.add(SLOTS, 0.36, 0.5, sx + 0.62, y + 1.36, sz + side * 0.175, 0, side);
  }
  return { paint: paint.geometry(), pictures: pics.geometry() };
}

export function drawPictures(canvas: HTMLCanvasElement, brand: Brand): void {
  [canvas.width, canvas.height] = [CANVAS.w, CANVAS.h];
  const g = canvas.getContext('2d')!;
  const fill = (color: string, x: number, y: number, w: number, h: number) => { g.fillStyle = color; g.fillRect(x, y, w, h); };
  const text = (t: string, x: number, y: number, font: string, color: string, width: number, align: CanvasTextAlign = 'center') => {
    g.font = font;
    g.fillStyle = color;
    g.textAlign = align;
    g.fillText(t, x, y, width);
  };
  const SANS = 'system-ui, sans-serif';
  const MONO = 'ui-monospace, monospace';
  g.textBaseline = 'middle';
  fill(brand.color, 0, 0, CANVAS.w, CANVAS.h);

  const ink = brand.ink ?? '#ffffff';

  // Price sign
  drawLogo(g, brand.logo, 128, 74, 128);
  text(brand.name, 128, 170, `800 48px ${SANS}`, ink, 236);
  fill('#ffffff', 0, 200, 256, 6);
  fill('#11151c', 0, 206, 256, 306);
  const cents = (d: number) => (Number(brand.price.replace(',', '.')) + d).toFixed(2).replace('.', ',');
  for (const [i, [kind, price, color]] of ([['95', brand.price, '#2f9e44'], ['98', cents(0.71), '#1971c2'], ['ON', brand.price.replace(/\d$/, '1'), '#343a40'], ['LPG', cents(-3.3), '#e8590c']] as const).entries()) {
    const y = 246 + i * 75;
    fill(color, 10, y - 28, 72, 56);
    text(kind, 46, y + 2, `800 34px ${SANS}`, '#ffffff', 64);
    text(price, 246, y + 3, `800 62px ${MONO}`, '#ffd43b', 154, 'right');
  }

  // Name on the edge of the roof, the badge before it
  g.font = `900 80px ${SANS}`;
  const title = brand.name.toUpperCase();
  const wide = Math.min(g.measureText(title).width, NAME[2] - 150);
  const from = NAME[0] + (NAME[2] - wide - 124) / 2;
  drawLogo(g, brand.logo, from + 52, 56, 104);
  text(title, from + 124, 61, g.font, ink, wide, 'left');

  // Pump
  const [px, py] = SCREEN;
  fill('#dfe3e6', px, py, 256, 256);
  fill('#1b2126', px + 10, py + 10, 236, 164);
  for (const [i, [label, value]] of ([['zł', '0,00'], ['litry', '0,00'], ['zł/l', brand.price]] as const).entries()) {
    const y = py + 40 + i * 52;
    fill('#b9cfb0', px + 20, y - 22, 150, 44);
    text(value, px + 164, y + 2, `700 40px ${MONO}`, '#1c2a1a', 138, 'right');
    text(label, px + 178, y + 2, `600 24px ${SANS}`, '#ffffff', 62, 'left');
  }
  for (const [i, [kind, color]] of ([['95', '#2f9e44'], ['ON', '#212529'], ['98', '#1971c2']] as const).entries()) {
    fill(color, px + 12 + i * 80, py + 188, 72, 56);
    text(kind, px + 48 + i * 80, py + 218, `800 34px ${SANS}`, '#ffffff', 64);
  }

  // Cash machine
  const [ax, ay] = ATM;
  fill('#17603c', ax, ay, 256, 256);
  text('BANKOMAT', ax + 128, ay + 30, `800 38px ${SANS}`, '#ffffff', 236);
  fill('#9ff0c4', ax + 24, ay + 58, 208, 130);
  text('Wypłać', ax + 128, ay + 100, `700 36px ${SANS}`, '#0b3d26', 190);
  text('gotówkę', ax + 128, ay + 144, `700 36px ${SANS}`, '#0b3d26', 190);
  for (let i = 0; i < 8; i++) fill('#cfd6d2', ax + 44 + (i % 4) * 44, ay + 202 + Math.floor(i / 4) * 24, 34, 17);

  // Slot machine
  const [mx, my] = SLOTS;
  fill('#fbbf24', mx, my, 256, 256);
  text('777', mx + 128, my + 38, `900 60px ${SANS}`, '#8d1b52', 230);
  fill('#f8fafc', mx + 16, my + 78, 224, 116);
  for (const i of [0, 1, 2]) {
    if (i) fill('#212529', mx + 14 + i * 75, my + 78, 4, 116);
    text('7', mx + 54 + i * 74, my + 140, `900 88px ${SANS}`, ['#e03131', '#1971c2', '#e03131'][i], 64);
  }
  text('GRAJ', mx + 128, my + 226, `900 44px ${SANS}`, '#8d1b52', 220);

  for (let i = 0; i < 3; i++) {
    const [x, y] = numberAt(i);
    fill('#ffffff', x, y, 128, 128);
    fill(brand.color, x + 8, y + 8, 112, 112);
    text(String(i + 1), x + 64, y + 68, `900 96px ${SANS}`, ink, 100);
  }
  drawLogo(g, brand.logo, BADGE[0] + 64, BADGE[1] + 64, 118);
}

/** Concrete slab with joints and stains; white in the middle, where all other paint takes its colour from */
function concreteTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const img = g.createImageData(size, size);
  const dice = (i: number) => Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
  for (let i = 0; i < size * size; i++) img.data.set([0, 1, 2].map(() => 226 + dice(i) * 29).concat(255), i * 4);
  g.putImageData(img, 0, 0);
  for (let i = 0; i < 26; i++) {
    const [x, y, r] = [dice(i + 0.1) * size, dice(i + 0.4) * size, 8 + dice(i + 0.7) * 30];
    const spot = g.createRadialGradient(x, y, 0, x, y, r);
    spot.addColorStop(0, `rgba(40,40,45,${(0.05 + dice(i + 0.9) * 0.14).toFixed(2)})`);
    spot.addColorStop(1, 'rgba(40,40,45,0)');
    g.fillStyle = spot;
    g.fillRect(0, 0, size, size);
  }
  g.fillStyle = 'rgba(45,45,48,0.6)';
  g.fillRect(0, 0, size, 2);
  g.fillRect(0, 0, 2, size);
  g.fillStyle = '#ffffff';
  g.fillRect(size / 2 - 2, size / 2 - 2, 4, 4);
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

/** `emissiveIntensity` is the strength of the station's own lamps */
export function paintMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, map: concreteTexture(), emissive: '#fff4de', emissiveIntensity: 0, roughness: 0.65 });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float glow;\nvarying float vGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= diffuseColor.rgb * vGlow;');
  };
  m.customProgramCacheKey = () => 'fuel-station';
  return m;
}
