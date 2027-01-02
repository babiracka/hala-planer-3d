import * as THREE from 'three';
import { WET_FILM } from '../utils/skyMaterialPatch';
import { currentSky } from '../utils/skyQuality';
import { addSkyUniforms, SKY_GLSL } from './skyReflection';
import { LAYER, MESH_STEP, PAVE_LAYERS, PLAIN, UV_STEP } from './tileMesh';

/**
 * Asphalt, pavers, slabs, setts, gravel, grass and earth, drawn here once and shared by all city tiles: one texture
 * array with the fine grain, and one larger texture with what breaks its repetition (stains, cracks, patches).
 *
 * Every layer is a multiplier with a mean of exactly 1 (stored as 128): the hue comes from the vertex colours, and
 * the mipmaps fade to that flat colour with distance, so nothing shimmers. A vertex tells its layer by its alpha.
 *
 * The alpha of the texture is the height of the stone, 1 = its top: near the camera the view ray is followed down
 * into the joints (parallax), and the sun falls on the slopes of the stones.
 */
const SIZE = 256;
/** Metres per repeat; has to divide the 500 m of a tile, or its edges would show */
const REPEAT = 2.5;
const MACRO_SIZE = 512;

/** Colour and height of a texel */
type Paint = (x: number, y: number, out: [number, number, number, number]) => void;

let seed = 23;
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

/** Irregular, squarish stones on a jittered n x n grid, every other row shifted: tint and rounded top per stone, dark joints */
function stones(n: number, jitter: number, joint: number, depth: number, contrast: number, hue: number): Paint {
  const cells = Array.from({ length: n * n }, () => [0.5 + (random() - 0.5) * jitter, 0.5 + (random() - 0.5) * jitter, 1 + (random() - 0.5) * contrast, (random() - 0.5) * hue]);
  return (px, py, out) => {
    const x = (px / SIZE) * n;
    const y = (py / SIZE) * n;
    let [d1, d2, best] = [9, 9, cells[0]];
    for (let j = Math.floor(y) - 1; j <= Math.floor(y) + 1; j++) {
      const shift = (j & 1) * 0.5;
      for (let i = Math.floor(x - shift) - 1; i <= Math.floor(x - shift) + 1; i++) {
        const c = cells[((j + n) % n) * n + ((i + n) % n)];
        const [dx, dy] = [x - i - shift - c[0], y - j - c[1]];
        const d = (dx ** 4 + dy ** 4) ** 0.25; // between a circle and a square
        if (d < d1) { d2 = d1; d1 = d; best = c; } else if (d < d2) d2 = d;
      }
    }
    const edge = Math.min(1, (d2 - d1) / joint);
    const v = (depth + (1 - depth) * edge) * best[2] * (1.12 - d1 * d1 * 0.5) * (0.94 + random() * 0.12);
    out[0] = v * (1 + best[3]);
    out[1] = v;
    out[2] = v * (1 - best[3]);
    out[3] = edge * (2 - edge) * (1 - Math.min(0.35, d1 * d1 * 0.7)) * Math.min(1, 0.45 + best[2] * 0.5);
  };
}

/** Concrete blocks of about 10 x 20 cm in a running bond */
function pavers(): Paint {
  const [cols, rows] = [12, 24];
  const tint = Array.from({ length: cols * rows }, () => 0.92 + random() * 0.16);
  return (px, py, out) => {
    const y = ((py + 0.5) / SIZE) * rows;
    const row = Math.floor(y);
    const x = ((px + 0.5) / SIZE) * cols + (row & 1) * 0.5;
    // Distance to the nearest joint, in short sides of a block
    const edge = Math.min(Math.min(x % 1, 1 - (x % 1)) * 2, Math.min(y % 1, 1 - (y % 1)));
    out[0] = out[1] = out[2] = tint[row * cols + (Math.floor(x) % cols)] * (0.62 + 0.38 * Math.min(1, edge / 0.12)) * (0.95 + random() * 0.1);
    out[3] = Math.min(1, edge / 0.22) * (0.8 + 0.2 * Math.min(1, tint[row * cols + (Math.floor(x) % cols)]));
  };
}

/** Large slabs, `cols` x `rows` per repeat, every other row shifted by half */
function slabs(cols: number, rows: number): Paint {
  const tint = Array.from({ length: cols * rows }, () => 0.93 + random() * 0.14);
  return (px, py, out) => {
    const y = ((py + 0.5) / SIZE) * rows;
    const row = Math.floor(y);
    const x = ((px + 0.5) / SIZE) * cols + (row & 1) * 0.5;
    const edge = Math.min(Math.min(x % 1, 1 - (x % 1)) * (SIZE / cols), Math.min(y % 1, 1 - (y % 1)) * (SIZE / rows)); // px
    out[0] = out[1] = out[2] = tint[row * cols + (Math.floor(x) % cols)] * (edge < 1 ? 0.6 : edge < 2 ? 0.86 : 1) * (0.93 + random() * 0.14);
    out[3] = Math.min(1, edge / 2.5);
  };
}

/** Roof tiles, `cols` x `rows` per repeat: round across, each row a little over the one below it */
function roofTiles(cols: number, rows: number): Paint {
  const tint = Array.from({ length: cols * rows }, () => 0.84 + random() * 0.32);
  return (px, py, out) => {
    const [x, y] = [((px + 0.5) / SIZE) * cols, ((py + 0.5) / SIZE) * rows];
    const [fx, fy] = [x % 1, y % 1];
    const wave = 0.68 + 0.42 * Math.sin(fx * Math.PI);
    const v = wave * (fy < 0.14 ? 0.55 : 0.9 + 0.2 * (1 - fy)) * tint[Math.floor(y) * cols + Math.floor(x)] * (0.95 + random() * 0.1);
    out[0] = out[1] = out[2] = v;
  };
}

/** Roofing felt in strips a good metre wide, with the bitumen of their seams */
function felt(): Paint {
  const tint = [0.96, 1.05];
  return (px, py, out) => {
    const strip = Math.floor((py * 2) / SIZE);
    const seam = ((py * 2) / SIZE) % 1;
    out[0] = out[1] = out[2] = (seam < 0.035 ? 0.62 : seam < 0.1 ? 0.9 : tint[strip]) * (0.93 + random() * 0.14);
  };
}

/** Asphalt: light and dark grains of stone in a dark binder; `coarse` = how much of the stone shows */
function asphalt(coarse: number): Paint {
  const grain = soft(SIZE, 128);
  return (x, y, out) => {
    const stone = random();
    out[0] = out[1] = out[2] = 0.9 + (grain[y * SIZE + x] - 0.5) * 0.35 * coarse + (random() - 0.5) * 0.22 + (stone > 1 - 0.05 * coarse ? 0.35 : stone < 0.06 * coarse ? -0.35 : 0);
    out[3] = Math.max(0, Math.min(1, 0.5 + (grain[y * SIZE + x] - 0.5) * 0.9 + (stone > 1 - 0.05 * coarse ? 0.35 : stone < 0.06 * coarse ? -0.35 : 0)));
  };
}

/** Smooth noise 0..1 that repeats: random values on an n x n grid, blended between */
function soft(size: number, n: number): Float32Array {
  const grid = Float32Array.from({ length: n * n }, random);
  const out = new Float32Array(size * size);
  const ease = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) {
    const v = (y / size) * n;
    const [j, fy] = [Math.floor(v), ease(v % 1)];
    for (let x = 0; x < size; x++) {
      const u = (x / size) * n;
      const [i, fx] = [Math.floor(u), ease(u % 1)];
      const at = (p: number, q: number) => grid[((j + q) % n) * n + ((i + p) % n)];
      out[y * size + x] = (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy;
    }
  }
  return out;
}

/** Blades of grass: short strokes, lighter towards the tip, over a darker ground */
function grass(): Paint {
  const px = soft(SIZE, 32).map((v) => 0.5 + v * 0.35);
  for (let k = 0; k < 9000; k++) {
    let [x, y] = [random() * SIZE, random() * SIZE];
    const [a, light, n] = [random() * 6.283, 0.55 + random() * 0.75, 4 + random() * 7];
    for (let i = 0; i < n; i++, x += Math.cos(a), y += Math.sin(a)) px[(Math.floor(y + SIZE) % SIZE) * SIZE + (Math.floor(x + SIZE) % SIZE)] = light * (0.75 + (0.35 * i) / n);
  }
  return (x, y, out) => {
    const v = px[y * SIZE + x];
    out[0] = v * (0.96 + v * 0.05);
    out[1] = v;
    out[2] = v * 0.98;
  };
}

function finish<T extends THREE.Texture>(t: T, anisotropy: number): T {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  return t;
}

function paveTexture(): THREE.DataArrayTexture {
  const data = new Uint8Array(SIZE * SIZE * 4 * PAVE_LAYERS).fill(128);
  const bond = pavers();
  const clods = stones(32, 0.9, 0.9, 0.7, 0.4, 0.08);
  const paints: Array<[number, Paint]> = [
    [LAYER.pavers, bond],
    [LAYER.walk, bond],
    [LAYER.setts, stones(16, 0.4, 0.2, 0.4, 0.5, 0.1)], // 16 cm stones; an even number, as rows alternate
    [LAYER.gravel, stones(64, 0.9, 0.5, 0.62, 0.55, 0.06)],
    [LAYER.grain, (_x, _y, out) => { out[0] = out[1] = out[2] = 0.86 + random() * 0.28; }],
    [LAYER.asphalt, asphalt(0.7)],
    [LAYER.worn, asphalt(1.3)],
    [LAYER.slabs, slabs(4, 8)],
    [LAYER.grass, grass()],
    [LAYER.earth, clods],
    [LAYER.tiles, roofTiles(11, 7)],
    [LAYER.felt, felt()],
    [LAYER.kerb, (_x, _y, out) => { out[0] = out[1] = out[2] = 0.9 + random() * 0.2; }],
    [LAYER.fresh, asphalt(0.45)],
  ];
  const px = new Float32Array(SIZE * SIZE * 3);
  const c: [number, number, number, number] = [1, 1, 1, 1];
  for (const [layer, paint] of paints) {
    const sum = [0, 0, 0];
    for (let i = 0; i < SIZE * SIZE; i++) {
      paint(i % SIZE, Math.floor(i / SIZE), c);
      for (let k = 0; k < 3; k++) { px[i * 3 + k] = c[k]; sum[k] += c[k]; }
      data[(layer * SIZE * SIZE + i) * 4 + 3] = Math.max(0, Math.min(1, c[3])) * 255;
    }
    for (let i = 0; i < SIZE * SIZE; i++) {
      for (let k = 0; k < 3; k++) data[(layer * SIZE * SIZE + i) * 4 + k] = Math.min(255, Math.round((px[i * 3 + k] * 128 * SIZE * SIZE) / sum[k]));
    }
  }
  return finish(new THREE.DataArrayTexture(data, SIZE, SIZE, PAVE_LAYERS), 8);
}

/** r = large stains, g = cracks (0 = none), b = repaired patches (128 = none), a = small stains */
function macroTexture(): THREE.DataTexture {
  const S = MACRO_SIZE;
  const data = new Uint8Array(S * S * 4);
  const [wide, mid, small, fine] = [soft(S, 5), soft(S, 13), soft(S, 41), soft(S, 110)];
  const crack = new Float32Array(S * S);
  const patch = new Float32Array(S * S).fill(0.5);
  const dot = (x: number, y: number, r: number, v: number) => {
    for (let j = Math.floor(y - r); j <= y + r; j++) for (let i = Math.floor(x - r); i <= x + r; i++) {
      const at = (((j % S) + S) % S) * S + (((i % S) + S) % S);
      crack[at] = Math.max(crack[at], v * Math.max(0, 1 - Math.hypot(i - x, j - y) / r));
    }
  };
  // Cracks wander, and send out branches
  const walk = (x: number, y: number, a: number, steps: number, v: number) => {
    let turn = 0;
    for (let k = 0; k < steps; k++) {
      if (k % 5 === 0) turn = turn * 0.5 + (random() - 0.5) * 1.5; // jagged, but never curling back
      x += Math.cos(a + turn);
      y += Math.sin(a + turn);
      dot(x, y, 1.3, v * Math.min(1, (steps - k) / 20));
      if (steps > 90 && random() < 0.018) walk(x, y, a + (random() < 0.5 ? -1 : 1) * (0.6 + random() * 0.8), 20 + random() * 60, v * 0.8);
    }
  };
  for (let k = 0; k < 15; k++) walk(random() * S, random() * S, random() * 6.283, 120 + random() * 260, 0.7 + random() * 0.3);
  // Patches: rectangles at any angle, a little darker or lighter, sealed around
  for (let k = 0; k < 9; k++) {
    const [x, y, a, w, h, tone] = [random() * S, random() * S, random() * 3.14, 14 + random() * 34, 10 + random() * 22, random() < 0.7 ? 0.2 + random() * 0.12 : 0.68];
    const [c, s, r] = [Math.cos(a), Math.sin(a), Math.ceil(Math.hypot(w, h))];
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      const edge = Math.max(Math.abs(i * c + j * s) - w, Math.abs(j * c - i * s) - h);
      if (edge < 0) patch[((Math.floor(y + j) + S) % S) * S + ((Math.floor(x + i) + S) % S)] = edge > -1.6 ? 0.04 : tone;
    }
  }
  for (let i = 0; i < S * S; i++) data.set([(wide[i] * 0.55 + mid[i] * 0.45) * 255, crack[i] * 255, patch[i] * 255, (small[i] * 0.6 + fine[i] * 0.4) * 255], i * 4);
  return finish(new THREE.DataTexture(data, S, S), 4);
}

/** How strongly a layer takes on large stains, small stains, cracks and patches */
const WEAR: Record<number, [number, number, number, number]> = {
  [LAYER.pavers]: [0.3, 0.25, 0, 0], [LAYER.walk]: [0.3, 0.25, 0, 0], [LAYER.setts]: [0.35, 0.25, 0, 0], [LAYER.gravel]: [0.35, 0.3, 0, 0],
  [LAYER.grain]: [0.3, 0.3, 0.35, 0], [LAYER.asphalt]: [0.28, 0.22, 0.5, 0.45], [LAYER.worn]: [0.4, 0.35, 1, 1], [LAYER.fresh]: [0.12, 0.1, 0, 0], [LAYER.slabs]: [0.3, 0.25, 0, 0],
  [LAYER.grass]: [0.7, 0.55, 0, 0], [LAYER.earth]: [0.6, 0.5, 0, 0], [LAYER.kerb]: [0.2, 0.2, 0, 0],
  [LAYER.tiles]: [0.45, 0.35, 0, 0], [LAYER.felt]: [0.5, 0.4, 0.4, 0.5], [LAYER.track]: [0.35, 0.3, 0, 0],
};

/** How much the puddles on a layer mirror. Between them it stays all but matt (WET_FILM). Water always mirrors */
const WET: Record<number, number> = {
  [LAYER.pavers]: 0.7, [LAYER.walk]: 0.7, [LAYER.setts]: 0.65, [LAYER.grain]: 0.8, [LAYER.asphalt]: 1, [LAYER.fresh]: 1, [LAYER.worn]: 0.9, [LAYER.slabs]: 0.8, [LAYER.kerb]: 0.5,
  [LAYER.tiles]: 0.8,
};

/** Depth of the joints (m); layers without one stay flat */
const DEPTH: Record<number, number> = { [LAYER.setts]: 0.03, [LAYER.gravel]: 0.022, [LAYER.pavers]: 0.009, [LAYER.walk]: 0.009, [LAYER.slabs]: 0.008 };

/** Height of the grain (m) of layers too fine for the parallax: they only turn the light. Their cracks and patches have height too */
const GRAIN: Record<number, number> = { [LAYER.asphalt]: 0.014, [LAYER.worn]: 0.013, [LAYER.fresh]: 0.009 };

const phone = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
/** 0 = flat, 1 = few steps close by, 2 = full; read anew with every upload, as the tier may step down */
const relief = { get value(): number { return phone || currentSky.tier === 'low' ? 0 : currentSky.tier === 'medium' ? 1 : 2; } };

/** Shared with the facades: how a texture coordinate changes per metre along a surface, and where the view ray goes behind it */
const RELIEF = `
uniform float paveRelief;
struct Relief { vec3 u; vec3 v; vec3 normal; vec2 slide; float cosine; };
// px, py = screen derivatives of the position, gx, gy = of the texture coordinate; slide = its shift per metre of depth
Relief reliefAt(vec3 px, vec3 py, vec2 gx, vec2 gy, vec3 toEye, float limit) {
  Relief r;
  r.normal = normalize(cross(px, py));
  if (dot(r.normal, toEye) < 0.0) r.normal = -r.normal;
  vec3 a = cross(py, r.normal), b = cross(r.normal, px);
  float det = dot(px, a);
  a /= det; b /= det;
  r.u = a * gx.x + b * gy.x;
  r.v = a * gx.y + b * gy.y;
  r.cosine = max(dot(toEye, r.normal), 0.05);
  vec3 way = r.normal - toEye / r.cosine;
  way *= min(1.0, limit / max(length(way), 0.001));
  r.slide = vec2(dot(r.u, way), dot(r.v, way));
  return r;
}`;

/** Height (m) of the cracks, patches and dents of a road; the same places that FRAGMENT darkens. px, py = derivatives of `at` */
const ROAD_HEIGHT = `
float roadHeight(vec2 at, vec2 worn, vec2 px, vec2 py) {
  vec4 near_ = textureGrad(paveMacro, at * 0.2, px * 0.2, py * 0.2);
  vec4 far_ = textureGrad(paveMacro, at.yx * 0.125 + 0.37, px.yx * 0.125, py.yx * 0.125);
  return near_.a * 0.06 + (far_.b - 0.5) * worn.y * 0.09 - near_.g * smoothstep(0.42, 0.62, far_.r) * worn.x * 0.06;
}`;

const FRAGMENT = `#include <map_fragment>
#ifdef CITY_RELIEF
  vec3 reliefBump = vec3(0.0);
  float reliefFar = length(vViewPosition);
  vec3 reliefX = -dFdx(vViewPosition), reliefY = -dFdy(vViewPosition);
  // Has to be a part of every condition around reliefAt: otherwise graphics cards put off the derivatives until inside the
  // branch, where a neighbouring pixel may be missing. That gives NaN, and the bloom makes a black screen of a single one
  vec3 reliefCross = cross(reliefX, reliefY);
  bool reliefSound = dot(reliefCross, reliefCross) > 0.0;
#endif
  float paveShine = 0.0;
  float paveLayer = floor(${PLAIN}.5 - vColor.a * 255.0);
  if (paveLayer >= ${PAVE_LAYERS}.0) paveLayer = 0.0; // a facade
  // Slabs follow the houses around the Rynek; at just this angle (24:7) the pattern still meets at the edges of tiles
  vec2 paveSquare = mat2(0.96, -0.28, 0.28, 0.96) * vPave;
  vec2 paveAt = paveLayer == ${LAYER.slabs}.0 ? paveSquare : paveLayer == ${LAYER.walk}.0 || paveLayer == ${LAYER.tiles}.0 || paveLayer == ${LAYER.felt}.0 ? vAcross / ${REPEAT.toFixed(1)} : vPave;
  // Rows of setts divide squares into fields of 5 m
  vec2 paveField = abs(fract(paveSquare * 0.5) - 0.5);
  float paveRow = paveLayer == ${LAYER.slabs}.0 ? step(0.469, max(paveField.x, paveField.y)) : 0.0;
  float paveStone = paveRow > 0.5 ? ${LAYER.setts}.0 : paveLayer == ${LAYER.track}.0 ? ${LAYER.gravel}.0 : paveLayer;
  vec3 pave = texture(paveMap, vec3(paveAt, paveStone)).rgb;
#ifdef PAVE_RELIEF
  vec2 paveX = dFdx(paveAt), paveY = dFdy(paveAt);
  float paveDepth = PAVE_DEPTH[int(paveStone)];
  float paveReach = paveRelief > 1.5 ? 20.0 : 11.0;
  if (paveRelief > 0.0 && paveDepth > 0.0 && reliefFar < paveReach && reliefSound) {
    paveDepth *= 1.0 - smoothstep(paveReach * 0.45, paveReach, reliefFar);
    // At flat angles the shift is cut short, or the stones would smear
    Relief r = reliefAt(reliefX, reliefY, paveX, paveY, vViewPosition / reliefFar, 2.5);
    float lod = 0.25 * log2(dot(paveX, paveX) * dot(paveY, paveY)) + ${Math.log2(SIZE).toFixed(1)};
    // Down to the stone in a fixed number of steps written out one by one: a loop of varying length costs
    // every pixel of the city, even where it never runs
    vec2 stride = r.slide * paveDepth;
    float down = (1.0 - textureLod(paveMap, vec3(paveAt, paveStone), lod).a) * 0.75;
    ${`down += (1.0 - textureLod(paveMap, vec3(paveAt + stride * down, paveStone), lod).a - down) * 0.75;
    `.repeat(2)}paveAt += stride * down;
    // Slopes of the stone, for the light
    const float texel = ${(1 / SIZE).toFixed(8)};
    float here = textureLod(paveMap, vec3(paveAt, paveStone), lod).a;
    float du = textureLod(paveMap, vec3(paveAt + vec2(texel, 0.0), paveStone), lod).a - here;
    float dv = textureLod(paveMap, vec3(paveAt + vec2(0.0, texel), paveStone), lod).a - here;
    reliefBump = -(r.u * du + r.v * dv) * paveDepth / texel;
    pave = textureGrad(paveMap, vec3(paveAt, paveStone), paveX, paveY).rgb;
  }
  float paveGrain = PAVE_GRAIN[int(paveStone)];
  float grainReach = paveRelief > 1.5 ? 45.0 : 22.0;
  if (paveRelief > 0.0 && paveGrain > 0.0 && reliefFar < grainReach && reliefSound) {
    Relief r = reliefAt(reliefX, reliefY, paveX, paveY, vViewPosition / reliefFar, 2.5);
    const float texel = ${(1 / SIZE).toFixed(8)};
    vec2 tu = vec2(texel, 0.0), tv = vec2(0.0, texel);
    float here = textureGrad(paveMap, vec3(paveAt, paveStone), paveX, paveY).a;
    vec2 slope = vec2(textureGrad(paveMap, vec3(paveAt + tu, paveStone), paveX, paveY).a, textureGrad(paveMap, vec3(paveAt + tv, paveStone), paveX, paveY).a) - here;
    slope *= paveGrain / texel;
    // Cracks and patches, over a wider step: they are what one sees from a car
    vec2 worn = PAVE_WEAR[int(paveLayer)].zw;
    const float wide = ${(1 / 80).toFixed(8)};
    float rough = roadHeight(paveAt, worn, paveX, paveY);
    slope += (vec2(roadHeight(paveAt + vec2(wide, 0.0), worn, paveX, paveY), roadHeight(paveAt + vec2(0.0, wide), worn, paveX, paveY)) - rough) / wide;
    float close_ = 1.0 - smoothstep(grainReach * 0.5, grainReach, reliefFar);
    reliefBump = -(r.u * slope.x + r.v * slope.y) * close_;
    // The binder between the grains lies in their shade, their tops are polished
    pave *= 1.0 + (here - 0.5) * 0.5 * close_;
    paveShine = smoothstep(0.35, 0.8, here) * close_;
  }
#endif
  pave *= 255.0 / 128.0;
  // Two sizes of the same stains, one turned: together they repeat every 100 m only
  vec4 paveNear = texture2D(paveMacro, vPave * 0.2);
  vec4 paveFar = texture2D(paveMacro, vPave.yx * 0.125 + 0.37);
  vec4 wear = PAVE_WEAR[int(paveLayer)];
  pave *= 1.0 + (paveNear.r + paveFar.r - 1.0) * wear.x + (paveNear.a + paveFar.a - 1.0) * wear.y;
  pave *= 1.0 - paveNear.g * smoothstep(0.42, 0.62, paveFar.r) * wear.z * 0.75;
  pave *= 1.0 + (paveFar.b - 0.5) * wear.w * 0.8;
  pave *= 1.0 - paveRow * 0.14 * (1.0 - smoothstep(0.02, 0.2, fwidth(paveSquare.x) + fwidth(paveSquare.y)));
  if (paveLayer == ${LAYER.kerb}.0) {
    float past = abs(vAcross.x) - vAcross.y; // m beyond the edge of the road
    pave *= past < 0.07 ? 0.32 : 0.84 + 0.3 * smoothstep(0.07, 0.12, past);
  } else if (paveLayer == ${LAYER.asphalt}.0 || paveLayer == ${LAYER.worn}.0 || paveLayer == ${LAYER.fresh}.0) {
    // Wheels polish two tracks into every lane, the edges collect dust
    float half_ = max(vAcross.y, 0.01);
    float lane = (vAcross.x / half_ * 0.5 + 0.5) * max(1.0, floor(half_ * 2.0 / 3.4 + 0.5));
    float track = smoothstep(0.13, 0.02, abs(abs(fract(lane) - 0.5) - 0.24)) * (1.0 - smoothstep(0.1, 0.4, fwidth(lane)));
    float road = step(0.5, vAcross.y);
    pave *= 1.0 - road * track * (0.1 + 0.12 * paveNear.r);
    pave *= 1.0 + road * 0.12 * smoothstep(0.55, 0.0, half_ - abs(vAcross.x)) * paveNear.a;
  }
  else if (paveLayer == ${LAYER.track}.0) {
    // Concrete sleepers in the ballast, a mean of both far away
    float along = vAcross.y / 0.65;
    float sleeper = mix(smoothstep(0.22, 0.17, abs(fract(along) - 0.5)), 0.4, smoothstep(0.25, 0.8, fwidth(along)));
    pave = mix(pave, vec3(1.38, 1.42, 1.44) * (0.9 + 0.2 * paveNear.a), sleeper * step(abs(vAcross.x), 1.28));
  }
  diffuseColor.rgb *= pave;
  // Ray Tracing mode in the rain: darker, and only the puddles in the deepest hollows mirror
  if (rtParams.y > 0.0) {
    float soaked = rtParams.y * PAVE_WET[int(paveLayer)];
    diffuseColor.rgb *= 1.0 - 0.3 * soaked;
    rtMirror = soaked * mix(${WET_FILM}, 1.0, rtPuddle(paveFar.a * 0.6 + paveNear.r * 0.4));
  }`;

/** Asphalt: the sun glints on the grains turned towards it. Taken from the light that arrived, so there is none in the shade */
const GLINT = `
#ifdef PAVE_RELIEF
  if (paveShine > 0.0) {
    vec3 toSun = normalize((viewMatrix * vec4(uKeyDir, 0.0)).xyz);
    float glint = pow(max(dot(normal, normalize(toSun + normalize(vViewPosition))), 0.0), 24.0);
    outgoingLight += reflectedLight.directDiffuse * glint * paveShine * 2.5;
  }
#endif`;

/** Water: ripples from the stains of the pavement drifting in two directions, the sky on them, glints of the sun */
const WATER = `
  if (paveLayer == ${LAYER.water}.0) {
    vec2 drift = vec2(uTime * 0.012, uTime * 0.007);
    vec4 r0 = texture2D(paveMacro, vPave * 0.23 + drift), r1 = texture2D(paveMacro, vPave.yx * 0.41 - drift * 1.7 + 0.3);
    float still = 1.0 - smoothstep(30.0, 220.0, length(vViewPosition)) * 0.8;
    vec3 wave = normalize(vec3(((r0.a - 0.5) + (r1.r - 0.5) * 0.5) * 0.16 * still, 1.0, ((r1.a - 0.5) + (r0.r - 0.5) * 0.5) * 0.16 * still));
    vec3 eye = normalize((vec4(vViewPosition, 0.0) * viewMatrix).xyz);
    vec3 back = reflect(-eye, wave);
    back.y = abs(back.y);
    float mirror = 0.04 + 0.96 * pow(1.0 - clamp(dot(eye, wave), 0.0, 1.0), 5.0);
    outgoingLight = mix(outgoingLight * 0.55, citySky(back) * vec3(0.8, 0.86, 0.82), min(mirror, 0.75));
    rtMirror = 0.9 * rtParams.x;
    outgoingLight += uCloudKey * pow(max(dot(back, uKeyDir), 0.0), 350.0) * (1.0 - uOvercastMix) * 1.5;
  }
  #include <opaque_fragment>`;

let textures: { fine: THREE.DataArrayTexture; macro: THREE.DataTexture } | null = null;

/**
 * Lets a material of the city tiles show the pavement its vertices ask for. `deep`: give the stones height, or the
 * windows of the facades; only where it shows, as the mere code slows every pixel. Phones and weak devices do
 * without it altogether. `water`: it has ponds and rivers in it.
 */
export function patchPavement(material: THREE.Material, deep: 'stones' | 'windows' | null = null, water = false): void {
  if (relief.value === 0) deep = null;
  textures ??= { fine: paveTexture(), macro: macroTexture() };
  const [pave, macro] = [{ value: textures.fine }, { value: textures.macro }];
  const [compile, key] = [material.onBeforeCompile, material.customProgramCacheKey()];
  const wear = Array.from({ length: PAVE_LAYERS }, (_, i) => `vec4(${(WEAR[i] ?? [0, 0, 0, 0]).map((v) => v.toFixed(2)).join(', ')})`).join(', ');
  const depth = Array.from({ length: PAVE_LAYERS }, (_, i) => (DEPTH[i] ?? 0).toFixed(3)).join(', ');
  const grain = Array.from({ length: PAVE_LAYERS }, (_, i) => (GRAIN[i] ?? 0).toFixed(3)).join(', ');
  // Markings lie on the roads without a pavement of their own; plain walls and roofs belong to other materials
  const wet = Array.from({ length: PAVE_LAYERS }, (_, i) => (WET[i] ?? (water && i === LAYER.none ? 0.7 : 0)).toFixed(2)).join(', ');
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    if (water) addSkyUniforms(shader);
    shader.uniforms.paveMap = pave;
    shader.uniforms.paveMacro = macro;
    shader.uniforms.paveRelief = relief;
    // From the vertex position (whole 2 cm steps): it is exact and runs on from tile to tile
    if (deep) shader.defines = { ...shader.defines, CITY_RELIEF: '', ...(deep === 'stones' && { PAVE_RELIEF: '' }) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPave;\nvarying vec2 vAcross;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvPave = position.xz * ${(MESH_STEP / REPEAT).toFixed(6)};\nvAcross = uv * ${UV_STEP.toFixed(6)};`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n#ifdef CITY_RELIEF${RELIEF}\n#endif\n${water ? SKY_GLSL : ''}\nuniform mediump sampler2DArray paveMap;\nuniform sampler2D paveMacro;\nvarying vec2 vPave;\nvarying vec2 vAcross;\nconst vec4 PAVE_WEAR[${PAVE_LAYERS}] = vec4[](${wear});\nconst float PAVE_DEPTH[${PAVE_LAYERS}] = float[](${depth});\nconst float PAVE_WET[${PAVE_LAYERS}] = float[](${wet});\n#ifdef PAVE_RELIEF\nconst float PAVE_GRAIN[${PAVE_LAYERS}] = float[](${grain});${ROAD_HEIGHT}\n#endif`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n#ifdef PAVE_RELIEF\nnormal = normalize(normal + reliefBump);\n#endif')
      .replace('#include <map_fragment>', FRAGMENT);
    if (water) shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', GLINT + WATER);
  };
  material.customProgramCacheKey = () => `city-pavement ${deep} ${water} ${key}`;
}
