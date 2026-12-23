import * as THREE from 'three';
import { LAYER, MESH_STEP, PAVE_LAYERS, PLAIN } from './tileMesh';

/**
 * Pavers, setts, gravel and asphalt grain, drawn here once and shared by all city tiles as one texture array.
 *
 * Every layer is a multiplier with a mean of exactly 1 (stored as 128): the hue comes from the vertex colours, and
 * the mipmaps fade to that flat colour with distance, so nothing shimmers. A vertex tells its layer by its alpha.
 */
const SIZE = 256;
/** Metres per repeat; has to divide the 500 m of a tile, or its edges would show */
const REPEAT = 2.5;

type Paint = (x: number, y: number, out: [number, number, number]) => void;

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
  };
}

function paveTexture(): THREE.DataArrayTexture {
  const data = new Uint8Array(SIZE * SIZE * 4 * PAVE_LAYERS).fill(128);
  const paints: Array<[number, Paint]> = [
    [LAYER.pavers, pavers()],
    [LAYER.setts, stones(16, 0.4, 0.2, 0.4, 0.5, 0.1)], // 16 cm stones; an even number, as rows alternate
    [LAYER.gravel, stones(64, 0.9, 0.5, 0.62, 0.55, 0.06)],
    [LAYER.grain, (_x, _y, out) => { out[0] = out[1] = out[2] = 0.84 + random() * 0.32; }],
  ];
  const px = new Float32Array(SIZE * SIZE * 3);
  const c: [number, number, number] = [1, 1, 1];
  for (const [layer, paint] of paints) {
    const sum = [0, 0, 0];
    for (let i = 0; i < SIZE * SIZE; i++) {
      paint(i % SIZE, Math.floor(i / SIZE), c);
      for (let k = 0; k < 3; k++) { px[i * 3 + k] = c[k]; sum[k] += c[k]; }
    }
    for (let i = 0; i < SIZE * SIZE; i++) {
      for (let k = 0; k < 3; k++) data[(layer * SIZE * SIZE + i) * 4 + k] = Math.min(255, Math.round((px[i * 3 + k] * 128 * SIZE * SIZE) / sum[k]));
    }
  }
  const t = new THREE.DataArrayTexture(data, SIZE, SIZE, PAVE_LAYERS);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

let texture: THREE.DataArrayTexture | null = null;

/** Lets a material of the city tiles show the pavement its vertices ask for */
export function patchPavement(material: THREE.Material): void {
  const pave = { value: (texture ??= paveTexture()) };
  const [compile, key] = [material.onBeforeCompile, material.customProgramCacheKey()];
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.uniforms.paveMap = pave;
    // From the vertex position (whole 2 cm steps): the uv of the ground is far too coarse for single stones
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPave;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvPave = position.xz * ${(MESH_STEP / REPEAT).toFixed(6)};`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform mediump sampler2DArray paveMap;\nvarying vec2 vPave;')
      .replace('#include <map_fragment>', `#include <map_fragment>
  float paveLayer = floor(${PLAIN}.5 - vColor.a * 255.0);
  if (paveLayer >= ${PAVE_LAYERS}.0) paveLayer = 0.0; // a facade
  diffuseColor.rgb *= texture(paveMap, vec3(vPave, paveLayer)).rgb * (255.0 / 128.0);`);
  };
  material.customProgramCacheKey = () => `city-pavement ${key}`;
}
