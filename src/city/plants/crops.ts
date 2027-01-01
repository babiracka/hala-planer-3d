import * as THREE from 'three';
import { COVER } from './kinds';

/**
 * Corn, rape, cereals, tall grass with flowers and ferns: crossed cards with a picture of the plants, in square cells
 * of one instanced mesh each. Fields stand in rows. Filled one per frame by Foliage.tsx, like the grass.
 */
export const CROP_CELL = 16;
const PX = 256;

interface Plant {
  /** Number of the picture, plants per side of a cell, size of a card (m), how much of the ground they cover */
  cell: number;
  rows: number;
  wide: number;
  tall: number;
  share: number;
  /** In rows, or anywhere */
  sown: boolean;
}
const PLANTS: Record<number, Plant> = {
  [COVER.cereal]: { cell: 0, rows: 20, wide: 1.15, tall: 0.82, share: 1, sown: true },
  [COVER.rape]: { cell: 1, rows: 19, wide: 1.2, tall: 1.2, share: 1, sown: true },
  [COVER.corn]: { cell: 2, rows: 20, wide: 1, tall: 1.65, share: 1, sown: true },
  [COVER.meadow]: { cell: 3, rows: 15, wide: 1, tall: 0.55, share: 0.7, sown: false },
  [COVER.wood]: { cell: 4, rows: 9, wide: 1.05, tall: 0.5, share: 0.3, sown: false },
};
const CELLS = 5;
const MOST = 400;

let seed = 1;
const random = (): number => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const spread = (a: number): number => (random() - 0.5) * 2 * a;

/** Pictures side by side, the foot of the plants at v = 0 */
function picture(): THREE.DataTexture {
  seed = 99;
  const canvas = document.createElement('canvas');
  canvas.width = PX * CELLS;
  canvas.height = PX;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  const hsl = (h: number, s: number, l: number) => `hsl(${h + spread(6)},${s + spread(6)}%,${l + spread(7)}%)`;
  /** Stalk or blade from the ground at x up to a height, bent sideways; returns its tip */
  const blade = (x: number, h: number, bend: number, w: number, color: string): [number, number] => {
    g.strokeStyle = color;
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(x, PX);
    g.quadraticCurveTo(x, PX - h * 0.6, x + bend, PX - h);
    g.stroke();
    return [x + bend, PX - h];
  };
  const dot = (x: number, y: number, rx: number, ry: number, turn: number, color: string) => {
    g.fillStyle = color;
    g.beginPath();
    g.ellipse(x, y, rx, ry, turn, 0, 6.3);
    g.fill();
  };
  const draw = (cell: number, fn: () => void) => {
    g.save();
    g.beginPath();
    g.rect(cell * PX, 0, PX, PX);
    g.clip();
    g.translate(cell * PX, 0);
    fn();
    g.restore();
  };
  draw(0, () => {
    for (let k = 0; k < 90; k++) blade(8 + random() * 240, 90 + random() * 90, spread(22), 3, hsl(62, 32, 42));
    for (let k = 0; k < 60; k++) {
      const [x, y] = blade(8 + random() * 240, 185 + random() * 45, spread(12), 2.4, hsl(48, 40, 52));
      const turn = spread(0.5);
      for (let n = 0; n < 6; n++) dot(x + turn * n * 3.5, y + n * 5 - 16, 4, 5.5, turn, hsl(45, 48, 57));
      g.strokeStyle = hsl(48, 42, 62);
      g.lineWidth = 1;
      for (let n = -2; n <= 2; n++) { g.beginPath(); g.moveTo(x, y - 12); g.lineTo(x + n * 4, y - 36); g.stroke(); }
    }
  });
  draw(1, () => {
    for (let k = 0; k < 70; k++) {
      const [x, y] = blade(8 + random() * 240, 100 + random() * 110, spread(20), 3.4, hsl(92, 30, 36));
      dot(x, y, 5, 13, spread(1.2), hsl(95, 30, 38));
    }
    for (let k = 0; k < 620; k++) {
      const [x, y] = [8 + random() * 240, 20 + random() ** 1.7 * 130];
      dot(x, y, 4.6, 4, 0, hsl(53, 72, 51));
    }
  });
  draw(2, () => {
    for (let k = 0; k < 6; k++) {
      const x = 24 + k * 42 + spread(8);
      const h = 205 + random() * 35;
      blade(x, h, spread(6), 6, hsl(82, 32, 38));
      for (let n = 0; n < 9; n++) {
        const y = PX - h * (0.14 + n * 0.095);
        const [side, l] = [n % 2 ? 1 : -1, 52 + random() * 30];
        g.fillStyle = hsl(86, 30, 32 + n * 1.4);
        g.beginPath();
        g.moveTo(x, y);
        g.quadraticCurveTo(x + side * l * 0.5, y - 38, x + side * l, y + 12);
        g.quadraticCurveTo(x + side * l * 0.45, y - 20, x, y + 9);
        g.fill();
      }
      for (let n = -2; n <= 2; n++) { g.strokeStyle = hsl(50, 30, 50); g.lineWidth = 1.3; g.beginPath(); g.moveTo(x, PX - h + 8); g.quadraticCurveTo(x + n * 1.5, PX - h - 2, x + n * 4, PX - h - 9 + Math.abs(n) * 4); g.stroke(); }
    }
  });
  draw(3, () => {
    for (let k = 0; k < 120; k++) blade(8 + random() * 240, 70 + random() * 130, spread(38), 2.3, hsl(76, 32, 40));
    for (let k = 0; k < 26; k++) { const [x, y] = blade(10 + random() * 236, 160 + random() * 80, spread(20), 1.5, hsl(58, 32, 54)); dot(x, y, 2.5, 13, spread(0.4), hsl(52, 32, 60)); }
    // Daisies, buttercups, cornflowers, clover
    for (let k = 0; k < 17; k++) {
      const [x, y] = blade(14 + random() * 228, 100 + random() * 110, spread(16), 1.6, hsl(88, 34, 38));
      const color = ['#efeee6', '#efeee6', '#e5c93a', '#e5c93a', '#6f7fc4', '#b5729c', '#c4453a'][Math.floor(random() * 7)];
      dot(x, y, 6.5, 4.6, 0, color);
      if (color === '#efeee6') dot(x, y, 2.4, 1.8, 0, '#d9b23a');
    }
  });
  draw(4, () => {
    for (let k = 0; k < 9; k++) {
      const [lean, h] = [(k - 4) * 25 + spread(8), 150 + random() * 70 - Math.abs(k - 4) * 12];
      for (let n = 0; n < 26; n++) {
        const t = n / 26;
        const [x, y] = [PX / 2 + lean * t * t * 1.1, PX - h * Math.sin(t * 1.9) * 0.95];
        const l = 24 * (1 - t) ** 0.7 * Math.min(1, t * 5) + 2;
        for (const side of [-1, 1]) dot(x + side * l * 0.6, y + 4, l * 0.62, 2.9, side * 0.35, hsl(95, 36, 31 + t * 8));
      }
    }
  });
  const { data } = g.getImageData(0, 0, PX * CELLS, PX);
  const out = new Uint8Array(data.length);
  for (let c = 0; c < CELLS; c++) {
    // What is see-through gets the mean colour of the plants, which the edges mix with when the picture shrinks
    const sum = [0, 0, 0, 0];
    const each = (fn: (i: number) => void) => { for (let y = 0; y < PX; y++) for (let x = 0; x < PX; x++) fn((y * PX * CELLS + c * PX + x) * 4); };
    each((i) => { if (data[i + 3] > 200) { for (let k = 0; k < 3; k++) sum[k] += data[i + k]; sum[3]++; } });
    each((i) => {
      const o = (PX - 1 - Math.floor(i / 4 / (PX * CELLS))) * PX * CELLS * 4 + (i % (PX * CELLS * 4));
      for (let k = 0; k < 3; k++) out[o + k] = data[i + 3] > 60 ? data[i + k] : sum[k] / sum[3];
      out[o + 3] = data[i + 3];
    });
  }
  const t = new THREE.DataTexture(out, PX * CELLS, PX);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** `view`: x time (s), y how far they are drawn (m), w none nearer than this to the camera (m) */
function material(view: { value: THREE.Vector4 }, map: THREE.Texture): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.cropView = view;
    s.uniforms.cropMap = { value: map };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec4 cropView;\nattribute float plant;\nvarying vec2 vCrop;\nvarying float vRoot;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vCrop = vec2((plant + 0.01 + uv.x * 0.98) / ${CELLS}.0, 0.004 + uv.y * 0.992);
  vRoot = uv.y;
  vec3 stem = instanceMatrix[3].xyz;
  float away = length((modelViewMatrix * vec4(stem, 1.0)).xyz);
  // Waves of wind that run over the whole field: a whole number of them per cell
  float gust = sin(cropView.x * 1.5 + stem.x * ${((Math.PI * 2) / CROP_CELL).toFixed(5)}) + 0.5 * sin(cropView.x * 3.7 + stem.z * ${((Math.PI * 6) / CROP_CELL).toFixed(5)});
  transformed.xz += vec2(0.07, 0.05) * (0.4 + gust) * position.y * position.y;
  transformed *= (1.0 - smoothstep(cropView.y * 0.75, cropView.y, away)) * (cropView.w > 0.0 ? smoothstep(cropView.w, cropView.w + 1.0, away) : 1.0);`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D cropMap;\nvarying vec2 vCrop;\nvarying float vRoot;')
      .replace('#include <color_fragment>', `#include <color_fragment>
  vec4 crop = texture2D(cropMap, vCrop);
  vec2 cropPx = max(abs(dFdx(vCrop)) * ${(PX * CELLS).toFixed(1)}, abs(dFdy(vCrop)) * ${PX.toFixed(1)});
  if (crop.a * (1.0 + 0.3 * max(0.0, log2(max(cropPx.x, cropPx.y)))) < 0.5) discard;
  diffuseColor.rgb *= crop.rgb * (0.45 + 0.6 * vRoot);`)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
  };
  m.customProgramCacheKey = () => 'plants-crops';
  return m;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

export class Crops {
  readonly view = { value: new THREE.Vector4() };
  private readonly map = picture();
  private readonly material = material(this.view, this.map);
  private readonly card: THREE.BufferGeometry;
  private readonly owned: THREE.BufferGeometry[] = [];

  constructor() {
    this.card = new THREE.BufferGeometry();
    const [pos, uv, index]: number[][] = [[], [], []];
    for (const [x, z] of [[0.5, 0], [0, 0.5]]) {
      const n = pos.length / 3;
      for (const [s, v] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) { pos.push(x * s, v, z * s); uv.push((s + 1) / 2, v); }
      index.push(n, n + 1, n + 2, n, n + 2, n + 3);
    }
    this.card.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    // Lit like the ground they stand on
    this.card.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: 8 }, () => [0, 1, 0]).flat(), 3));
    this.card.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    this.card.setIndex(index);
  }

  make(): THREE.InstancedMesh {
    const g = new THREE.BufferGeometry();
    for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, this.card.attributes[k]);
    g.setIndex(this.card.index);
    g.setAttribute('plant', new THREE.InstancedBufferAttribute(new Float32Array(MOST), 1));
    this.owned.push(g);
    const m = new THREE.InstancedMesh(g, this.material, MOST);
    m.boundingSphere = new THREE.Sphere();
    m.receiveShadow = true;
    m.raycast = () => undefined;
    return m;
  }

  /** Fills the cell whose corner is at x0, z0. `ground`: height where something grows, NaN elsewhere; `cover`: COVER there */
  plant(mesh: THREE.InstancedMesh, x0: number, z0: number, sparse: boolean, hash: (x: number, z: number) => number, ground: (x: number, z: number) => number, cover: (x: number, z: number) => number): void {
    const which = mesh.geometry.attributes.plant as THREE.InstancedBufferAttribute;
    const [a0, b0] = [(x0 / CROP_CELL) % 512, (z0 / CROP_CELL) % 512];
    const [cx, cz] = [x0 + CROP_CELL / 2, z0 + CROP_CELL / 2];
    let n = 0;
    let [lo, hi] = [Infinity, -Infinity];
    // A cell may be shared by two fields: each kind has its own grid
    const kinds = new Set([1, 5, 9, 13, 15].flatMap((u) => [1, 5, 9, 13, 15].map((v) => cover(x0 + u, z0 + v))));
    for (const kind of kinds) {
      const p = PLANTS[kind];
      if (!p) continue;
      const rows = sparse ? Math.round(p.rows * 0.7) : p.rows;
      const step = CROP_CELL / rows;
      for (let i = 0; i < rows; i++) for (let j = 0; j < rows && n < MOST; j++) {
        const [h1, h2, h3] = [hash(a0 * rows + i + 0.11, b0 * rows + j), hash(a0 * rows + i, b0 * rows + j + 0.43), hash(a0 * rows + i + 0.77, b0 * rows + j + 0.29)];
        if (h3 > p.share) continue;
        const [x, z] = [x0 + (i + 0.5 + (p.sown ? (h1 - 0.5) * 0.16 : h1 - 0.5)) * step, z0 + (j + h2) * step];
        if (cover(x, z) !== kind) continue;
        const y = ground(x, z);
        // Not over the edge of a road
        if (Number.isNaN(y) || Number.isNaN(ground(x - 0.6, z - 0.6)) || Number.isNaN(ground(x + 0.6, z + 0.6)) || Number.isNaN(ground(x - 0.6, z + 0.6)) || Number.isNaN(ground(x + 0.6, z - 0.6))) continue;
        const size = 0.86 + h3 * 0.14 + h1 * 0.16;
        const wide = p.wide * (sparse ? 1.35 : 1);
        _m.compose(_p.set(x - cx, y - 0.06, z - cz), _q.setFromAxisAngle(UP, p.sown ? (h2 - 0.5) * 0.7 + (h1 < 0.5 ? Math.PI : 0) : h2 * 6.28), _s.set(wide, p.tall * size, wide));
        mesh.setMatrixAt(n, _m);
        mesh.setColorAt(n, _c.setRGB(0.95 + h3 * 0.16, 0.97 + h1 * 0.08, 0.94).multiplyScalar(0.86 + h2 * 0.22));
        which.setX(n++, p.cell);
        lo = Math.min(lo, y);
        hi = Math.max(hi, y + p.tall);
      }
    }
    mesh.count = n;
    mesh.visible = n > 0;
    if (!n) return;
    mesh.position.set(cx, 0, cz);
    mesh.updateMatrixWorld();
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.needsUpdate = true;
    which.needsUpdate = true;
    mesh.boundingSphere!.set(_p.set(0, (lo + hi) / 2, 0), Math.hypot(CROP_CELL * 0.71, (hi - lo) / 2) + 1);
  }

  dispose(): void {
    [this.card, ...this.owned].forEach((g) => g.dispose());
    this.material.dispose();
    this.map.dispose();
  }
}
