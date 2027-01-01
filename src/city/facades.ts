import * as THREE from 'three';
import { addSkyUniforms, SKY_GLSL } from './skyReflection';
import { FLOOR, FLOOR_LAYERS, GROUND, PAVE_LAYERS, PLAIN, UV_STEP } from './tileMesh';

/**
 * Facades by type of building: one texture array, drawn here on a canvas. A layer holds four window modules side
 * by side and either two upper storeys or one ground floor; walls name their two layers in the alpha of their
 * vertex colour (`tileMesh.ts`), so that all buildings of a tile stay one draw call.
 *
 * Alpha of the texture: 0 = plaster, takes the colour of the wall; half = keeps its own colour (frames, doors,
 * signs); full = glass, which may be lit at night.
 */
const COLS = 4;
const W = 512;
const H = 256;
const M = W / COLS;
const TINT = 0;
const OWN = 128;
const GLASS = 255;
/** Steepness of the edges in the normal map */
const SLOPE = 1.6;

type Draw = (p: Pen, col: number) => void;

class Pen {
  readonly color: CanvasRenderingContext2D;
  readonly mask: CanvasRenderingContext2D;
  private seed = 7;
  /** Pixels per module: height of the storey being drawn, and where it starts */
  h = H;
  x0 = 0;
  y0 = 0;
  constructor() {
    [this.color, this.mask] = [0, 1].map(() => {
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      return c.getContext('2d', { willReadFrequently: true })!;
    });
  }
  random(): number { return (this.seed = (this.seed * 16807) % 2147483647) / 2147483647; }
  /** Rectangle in fractions of the module, y from the floor up */
  box(x: number, y: number, w: number, h: number, fill: string, mask: number): void {
    const r = [this.x0 + x * M, this.y0 + (1 - y - h) * this.h, w * M, h * this.h] as const;
    this.color.fillStyle = fill;
    this.color.fillRect(...r);
    this.mask.fillStyle = `rgb(${mask},${mask},${mask})`;
    this.mask.fillRect(...r);
  }
  /** Round top over a window: x, y of its middle, radius in fractions of the module's width */
  arch(x: number, y: number, r: number, fill: string, mask: number): void {
    for (const [g, f] of [[this.color, fill], [this.mask, `rgb(${mask},${mask},${mask})`]] as const) {
      g.fillStyle = f;
      g.beginPath();
      g.arc(this.x0 + x * M, this.y0 + (1 - y) * this.h, r * M, Math.PI, 0);
      g.fill();
    }
  }
  glass(x: number, y: number, w: number, h: number, base = 58): void {
    const v = base + this.random() * 30;
    this.box(x, y, w, h, `rgb(${v | 0},${(v + 9) | 0},${(v + 17) | 0})`, GLASS);
    // Sky in the upper part, sometimes a curtain
    this.box(x, y + h * 0.62, w, h * 0.38, `rgb(${(v + 22) | 0},${(v + 34) | 0},${(v + 46) | 0})`, GLASS);
    if (this.random() < 0.35) this.box(x, y, w * 0.22, h, '#a8a59c', GLASS);
  }
  /** Window with a frame, a sill and `panes` upright panes */
  window(x: number, y: number, w: number, h: number, panes = 2, frame = '#e9e7e0'): void {
    this.box(x - 0.025, y - 0.02, w + 0.05, h + 0.035, frame, OWN);
    const p = w / panes;
    for (let i = 0; i < panes; i++) this.glass(x + p * i + 0.012, y, p - 0.024, h);
    this.box(x - 0.05, y - 0.05, w + 0.1, 0.03, '#c9c6bf', TINT);
  }
}

const line = (p: Pen, y: number, h: number, c: string) => p.box(0, y, 1, h, c, TINT);

const FLOORS: Record<number, Draw> = {
  [FLOOR.tenement]: (p) => {
    line(p, 0, 0.035, '#d2cfc8');
    p.box(0.26, 0.16, 0.48, 0.68, '#efede8', TINT);
    p.window(0.32, 0.2, 0.36, 0.56);
    p.box(0.31, 0.6, 0.38, 0.018, '#e9e7e0', OWN);
    p.box(0.22, 0.84, 0.56, 0.05, '#ffffff', TINT);
    p.box(0.22, 0.825, 0.56, 0.018, '#a9a59d', TINT);
  },
  [FLOOR.ornate]: (p, i) => {
    line(p, 0, 0.05, '#ffffff');
    line(p, 0.05, 0.02, '#aaa69e');
    // Flat pillars between the windows
    p.box(0, 0.07, 0.1, 0.93, i % 2 ? '#ffffff' : '#e2dfd8', TINT);
    p.box(0.1, 0.07, 0.015, 0.93, '#b9b5ad', TINT);
    p.arch(0.52, 0.72, 0.25, '#ffffff', TINT);
    p.arch(0.52, 0.7, 0.2, '#e9e7e0', OWN);
    p.window(0.34, 0.2, 0.36, 0.5);
    p.arch(0.52, 0.71, 0.17, '#5c6872', GLASS);
    p.box(0.3, 0.07, 0.44, 0.08, '#dcd8d0', TINT);
  },
  [FLOOR.back]: (p, i) => {
    if (i === 2) { p.window(0.4, 0.38, 0.2, 0.3, 1); return; }
    p.window(0.33, 0.24, 0.34, 0.5);
  },
  [FLOOR.panel]: (p, i) => {
    // Seams of the concrete slabs
    line(p, 0, 0.018, '#a5a29b');
    p.box(0, 0, 0.012, 1, '#a5a29b', TINT);
    if (i === 1) { // the balcony itself is geometry
      p.box(0.06, 0.02, 0.88, 0.9, '#cfcbc3', TINT);
      p.window(0.12, 0.3, 0.4, 0.5);
      p.window(0.6, 0.05, 0.26, 0.75, 1);
    } else p.window(i === 3 ? 0.3 : 0.18, 0.28, i === 3 ? 0.4 : 0.64, 0.48, i === 3 ? 2 : 3);
  },
  [FLOOR.strip]: (p) => {
    p.box(0, 0.26, 1, 0.56, '#8f979c', OWN);
    for (let k = 0; k < 2; k++) p.glass(0.02 + k * 0.5, 0.29, 0.46, 0.5, 48);
    line(p, 0.82, 0.02, '#aeb2b4');
  },
  [FLOOR.curtain]: (p) => {
    p.box(0, 0, 1, 1, '#79848b', OWN);
    for (let k = 0; k < 2; k++) { p.glass(0.015 + k * 0.5, 0.2, 0.47, 0.78, 60); p.box(0.015 + k * 0.5, 0.02, 0.47, 0.16, '#4b565e', OWN); }
  },
  [FLOOR.public]: (p) => {
    line(p, 0, 0.03, '#c4c0b7');
    p.box(0.12, 0.14, 0.76, 0.72, '#f0eee9', TINT);
    p.window(0.18, 0.2, 0.64, 0.6, 3);
  },
  [FLOOR.house]: (p, i) => { if (i % 2 === 0) p.window(0.24, 0.26, 0.52, 0.44); else p.window(0.36, 0.26, 0.28, 0.44, 1); },
  [FLOOR.hall]: (p) => {
    for (let k = 0; k < 12; k++) p.box(k / 12, 0, 0.012, 1, '#cfd2d3', TINT);
    p.window(0.06, 0.5, 0.88, 0.26, 5, '#8b9196');
  },
  [FLOOR.church]: (p) => {
    p.box(0, 0, 0.14, 1, '#dedad2', TINT);
    p.box(0.14, 0, 0.02, 1, '#a39f97', TINT);
    p.arch(0.58, 0.74, 0.15, '#d9d5cc', TINT);
    p.box(0.43, 0.16, 0.3, 0.58, '#d9d5cc', TINT);
    p.arch(0.58, 0.74, 0.11, '#46505a', GLASS);
    p.glass(0.47, 0.2, 0.22, 0.54, 40);
    p.box(0.575, 0.2, 0.012, 0.6, '#8d8a83', OWN);
  },
};

const SIGNS = ['#7c2f2a', '#23424f', '#2f4a35', '#3b3a40', '#a88a45', '#5a3550'];
const DOORS = ['#5b4030', '#3f4a3d', '#4a3a34', '#37424d'];
const door = (p: Pen, x: number, w: number, h: number, c: string) => {
  p.box(x - 0.03, 0, w + 0.06, h + 0.03, '#d8d4cb', TINT);
  p.box(x, 0, w, h, c, OWN);
  p.box(x + w / 2 - 0.006, 0, 0.012, h, '#241c17', OWN);
  p.glass(x + 0.03, h - 0.14, w - 0.06, 0.1);
};

const GROUNDS: Record<number, Draw> = {
  [GROUND.shops]: (p, i) => {
    line(p, 0.93, 0.07, '#ffffff');
    line(p, 0.915, 0.018, '#99958d');
    if (i === 2) { // gate to the yard
      p.arch(0.5, 0.6, 0.31, '#dcd8d0', TINT);
      p.arch(0.5, 0.6, 0.26, DOORS[0], OWN);
      p.box(0.24, 0, 0.52, 0.6, DOORS[0], OWN);
      p.box(0.494, 0, 0.012, 0.78, '#241c17', OWN);
      return;
    }
    p.box(0.05, 0, 0.9, 0.9, '#35353a', OWN);
    p.box(0.05, 0.75, 0.9, 0.14, SIGNS[(i * 2 + 1) % SIGNS.length], OWN);
    for (let k = 0; k < 7; k++) p.box(0.2 + k * 0.085, 0.795, 0.05, 0.05, '#efe6cf', OWN); // lettering
    p.glass(0.08, 0.12, 0.52, 0.6, 74);
    p.glass(0.65, 0.03, 0.26, 0.69, 66);
    p.box(0.12, 0.12, 0.42, 0.16, '#8d7f68', GLASS); // goods in the window
  },
  [GROUND.tenement]: (p, i) => {
    for (let k = 0; k < 6; k++) p.box(0, 0.06 + k * 0.145, 1, 0.012, '#bcb8b0', TINT); // rustication
    line(p, 0, 0.09, '#b1ada5');
    line(p, 0.93, 0.07, '#ffffff');
    if (i === 1) door(p, 0.3, 0.4, 0.76, DOORS[1]);
    else p.window(0.31, 0.28, 0.38, 0.5);
  },
  [GROUND.block]: (p, i) => {
    line(p, 0, 0.14, '#9f9b94');
    line(p, 0.98, 0.02, '#a5a29b');
    if (i === 2) { door(p, 0.28, 0.44, 0.72, DOORS[3]); p.box(0.18, 0.78, 0.64, 0.06, '#8a8780', OWN); } else p.window(0.2, 0.36, 0.6, 0.42, 3);
  },
  [GROUND.lobby]: (p, i) => {
    p.box(0, 0, 1, 0.92, '#596168', OWN);
    for (let k = 0; k < 2; k++) p.glass(0.02 + k * 0.5, 0.04, 0.46, 0.84, 62);
    if (i === 1) p.box(0.1, 0.72, 0.8, 0.1, '#c9ccce', OWN);
  },
  [GROUND.public]: (p, i) => {
    line(p, 0, 0.16, '#a9a59c');
    line(p, 0.95, 0.05, '#f7f5f0');
    if (i === 2) door(p, 0.22, 0.56, 0.78, DOORS[2]); else p.window(0.2, 0.3, 0.6, 0.5, 3);
  },
  [GROUND.house]: (p, i) => {
    line(p, 0, 0.12, '#a8a49b');
    if (i === 1) door(p, 0.34, 0.32, 0.68, DOORS[0]); else p.window(0.24, 0.3, 0.52, 0.42);
  },
  [GROUND.hall]: (p, i) => {
    for (let k = 0; k < 12; k++) p.box(k / 12, 0, 0.012, 1, '#cfd2d3', TINT);
    line(p, 0, 0.1, '#8f9294');
    if (i === 1) { p.box(0.14, 0, 0.72, 0.84, '#7d868c', OWN); for (let k = 1; k < 7; k++) p.box(0.14, k * 0.12, 0.72, 0.012, '#59626a', OWN); }
    if (i === 3) p.box(0.4, 0, 0.18, 0.5, '#4d5a63', OWN);
  },
  [GROUND.garage]: (p) => {
    p.box(0.08, 0, 0.84, 0.82, '#6c665d', OWN);
    for (let k = 1; k < 6; k++) p.box(0.08, k * 0.135, 0.84, 0.012, '#4b463f', OWN);
  },
  [GROUND.back]: (p, i) => {
    line(p, 0, 0.1, '#aaa69e');
    if (i === 0) door(p, 0.36, 0.28, 0.66, DOORS[2]); else if (i !== 2) p.window(0.35, 0.34, 0.3, 0.4);
  },
  // One storey up to the eaves: gate, windows, sectional gate, door with a window
  [GROUND.workshop]: (p, i) => {
    line(p, 0, 0.1, '#a19d95');
    p.box(0.3, 0.1, 0.5, 0.05, '#dedad2', TINT); // splashes and patches of plaster
    line(p, 0.93, 0.07, '#d9d5cc');
    if (i === 0) { // two leaves of sheet metal
      p.box(0.1, 0, 0.8, 0.82, '#5b5f5e', OWN);
      p.box(0.13, 0, 0.74, 0.79, '#74624f', OWN);
      for (let k = 1; k < 9; k++) p.box(0.13 + k * 0.0822, 0, 0.008, 0.79, '#58493b', OWN);
      p.box(0.494, 0, 0.014, 0.79, '#2b2520', OWN);
      p.box(0.56, 0.36, 0.03, 0.07, '#24211f', OWN);
    } else if (i === 2) {
      p.box(0.1, 0, 0.8, 0.82, '#8a8d8d', OWN);
      p.box(0.13, 0, 0.74, 0.79, '#a9adad', OWN);
      for (let k = 1; k < 6; k++) p.box(0.13, k * 0.132, 0.74, 0.01, '#767b7c', OWN);
      for (let k = 0; k < 4; k++) p.glass(0.17 + k * 0.175, 0.43, 0.13, 0.075);
    } else if (i === 1) {
      p.window(0.1, 0.4, 0.36, 0.34, 3, '#8b8f90');
      p.window(0.56, 0.4, 0.36, 0.34, 3, '#8b8f90');
    } else {
      door(p, 0.12, 0.24, 0.56, DOORS[1]);
      p.window(0.5, 0.42, 0.38, 0.32, 3, '#8b8f90');
    }
  },
};

function filtered(t: THREE.DataArrayTexture): THREE.DataArrayTexture {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/**
 * Normal map of the facades, taken from the drawing itself: glass lies deepest, frames and doors above it, and on
 * the plaster light paint stands out (cornices, surrounds) while dark paint is a groove. Two channels, x and y.
 */
function normalArray(facades: THREE.DataArrayTexture): THREE.DataArrayTexture {
  const src = facades.image.data as Uint8Array;
  const layers = facades.image.depth;
  const data = new Uint8Array(W * H * 2 * layers);
  const height = new Float32Array(W * H);
  for (let l = 0; l < layers; l++) {
    for (let i = 0; i < W * H; i++) {
      const s = (l * W * H + i) * 4;
      const mask = src[s + 3];
      const light = src[s + 1] / 255;
      height[i] = mask > 200 ? 0 : mask > 60 ? 0.3 + light * 0.15 : light;
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      // Storeys repeat upwards, a ground floor does not
      const [up, down] = l < FLOOR_LAYERS ? [(y + 1) % H, (y + H - 1) % H] : [Math.min(H - 1, y + 1), Math.max(0, y - 1)];
      const nx = (height[y * W + ((x + W - 1) % W)] - height[y * W + ((x + 1) % W)]) * SLOPE;
      const ny = (height[down * W + x] - height[up * W + x]) * SLOPE;
      const k = 127 / Math.hypot(nx, ny, 1);
      const t = (l * W * H + y * W + x) * 2;
      data[t] = Math.round(128 + nx * k);
      data[t + 1] = Math.round(128 + ny * k);
    }
  }
  const t = new THREE.DataArrayTexture(data, W, H, layers);
  t.format = THREE.RGFormat;
  return filtered(t);
}

function facadeArray(): THREE.DataArrayTexture {
  const layers = FLOOR_LAYERS + Object.keys(GROUNDS).length;
  const data = new Uint8Array(W * H * 4 * layers);
  const p = new Pen();
  for (let l = 0; l < layers; l++) {
    p.color.fillStyle = '#f6f5f2';
    p.color.fillRect(0, 0, W, H);
    p.mask.fillStyle = '#000';
    p.mask.fillRect(0, 0, W, H);
    const upper = l < FLOOR_LAYERS;
    p.h = upper ? H / 2 : H;
    for (let row = 0; row < H / p.h; row++) for (let i = 0; i < COLS; i++) {
      p.x0 = i * M;
      p.y0 = row * p.h;
      (upper ? FLOORS[l] : GROUNDS[l - FLOOR_LAYERS])(p, i);
    }
    const [c, m] = [p.color, p.mask].map((g) => g.getImageData(0, 0, W, H).data);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const [s, t] = [((H - 1 - y) * W + x) * 4, ((l * H + y) * W + x) * 4]; // textures count rows from the bottom
      data[t] = c[s]; data[t + 1] = c[s + 1]; data[t + 2] = c[s + 2]; data[t + 3] = m[s];
    }
  }
  const t = new THREE.DataArrayTexture(data, W, H, layers);
  t.colorSpace = THREE.SRGBColorSpace;
  return filtered(t);
}

const FRAGMENT = /* glsl */ `
  float cityLit = 0.0;
  int cityWall = int(vColor.a * 255.0 + 0.5);
  if (cityWall > ${PLAIN - PAVE_LAYERS}) diffuseColor.rgb *= vColor.rgb;
  else {
    bool low = vFacade.y < 1.0;
    int layer = low ? ${FLOOR_LAYERS} + (cityWall & 15) : cityWall >> 4;
    vec2 size = vec2(${(1 / COLS).toFixed(4)}, low ? 1.0 : 0.5);
    vec2 gx = dFdx(vFacade), gy = dFdy(vFacade);
    vec4 f = textureGrad(facades, vec3(vec2(vFacade.x, max(vFacade.y, 0.01)) * size, float(layer)), gx * size, gy * size);
    // Windows, doors and shop fronts lie deeper than the wall: seen from the side, their edge covers a part of them.
    // reliefAt and what it needs come with the pavement (paveTexture.ts)
#ifdef CITY_RELIEF
    if (paveRelief > 0.0 && reliefFar < 90.0 && reliefSound) {
      Relief r = reliefAt(reliefX, reliefY, gx, gy, vViewPosition / reliefFar, 2.0);
      vec2 at = vec2(vFacade.x, max(vFacade.y, 0.01));
      if (f.a > 0.1 && reliefFar < 45.0) {
        at = vFacade + r.slide * 0.14 * (1.0 - smoothstep(25.0, 45.0, reliefFar));
        if (low) at.y = clamp(at.y, 0.01, 0.99);
        vec4 deep = textureGrad(facades, vec3(at * size, float(layer)), gx * size, gy * size);
        f = mix(f, mix(vec4(0.62, 0.61, 0.6, 0.0), deep, smoothstep(0.1, 0.35, deep.a)), smoothstep(0.1, 0.35, f.a));
      }
      vec2 bump = (textureGrad(facadeNormals, vec3(at * size, float(layer)), gx * size, gy * size).rg * 255.0 - 128.0) / 127.0;
      bump *= 1.0 - smoothstep(50.0, 90.0, reliefFar);
      facadeBump = (r.u * bump.x / max(length(r.u), 1e-5) + r.v * bump.y / max(length(r.v), 1e-5)) / sqrt(max(1.0 - dot(bump, bump), 0.05));
    }
#endif
    diffuseColor.rgb *= f.rgb * mix(vColor.rgb, vec3(1.0), min(1.0, f.a * 2.0));
    cityGlass = smoothstep(0.7, 1.0, f.a);
    cityPane = floor(vFacade * vec2(2.0, 1.0));
    // Each window has a light of its own; far away, where they merge, the average of all
    float share = low && (cityWall & 15) == ${GROUND.shops} ? 0.75 : 0.3;
    float dice = fract(sin(dot(floor(vFacade), vec2(12.9898, 78.233))) * 43758.5453);
    float blur = smoothstep(0.4, 1.2, max(length(gx), length(gy)));
    cityLit = smoothstep(0.6, 1.0, f.a) * mix(step(dice, share), share, blur);
    cityGlow = mix(vec3(0.72, 0.8, 0.95), vec3(1.0, 0.66, 0.3), step(0.2, fract(dice * 57.0)));
  }`;

/** The sky in the panes, each hung a little differently. In the lower storeys the houses across the street are in the way */
const GLASS_SKY = /* glsl */ `
  if (cityGlass > 0.0) {
    vec3 eye = normalize((vec4(vViewPosition, 0.0) * viewMatrix).xyz);
    vec3 out_ = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
    vec2 hang = fract(sin(vec2(dot(cityPane, vec2(12.99, 78.23)), dot(cityPane, vec2(39.35, 11.14)))) * 43758.55) - 0.5;
    vec3 back = reflect(-eye, normalize(out_ + vec3(hang.x, hang.y * 0.6, hang.x) * 0.05));
    rtMirror = max(rtMirror, 0.45 * cityGlass * rtParams.x * (1.0 - 0.8 * cityLit * min(emissive.r, 1.0)));
    float open_ = smoothstep(-0.02, 0.3, back.y + max(vFacade.y - 2.0, 0.0) * 0.05);
    float mirror = 0.14 + 0.86 * pow(1.0 - clamp(dot(eye, out_), 0.0, 1.0), 4.0);
    vec3 cityBack = mix(uFogColor * 0.3, citySky(back), open_);
    if (rtAround.w > 0.0) {
      vec3 place = cameraPosition - eye * length(vViewPosition);
      float near_ = 1.0 - smoothstep(35.0, 80.0, distance(place, rtAround.xyz));
      if (near_ > 0.0) cityBack = mix(cityBack, rtAroundAt(place, back, 1.0), near_);
    }
    outgoingLight = mix(outgoingLight, cityBack, mirror * cityGlass * (1.0 - 0.7 * cityLit * min(emissive.r, 1.0)));
  }
  #include <opaque_fragment>`;

/** Lambert material whose walls look up their facade; the emissive intensity lights the windows */
export function facadeMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#ffffff', emissiveIntensity: 0 });
  const facades = { value: facadeArray() };
  const normals = { value: normalArray(facades.value) };
  m.onBeforeCompile = (s) => {
    s.uniforms.facades = facades;
    s.uniforms.facadeNormals = normals;
    addSkyUniforms(s);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFacade;')
      .replace('#include <color_vertex>', `#include <color_vertex>\nvFacade = uv * ${UV_STEP};`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFacade;\nuniform highp sampler2DArray facades;\nuniform mediump sampler2DArray facadeNormals;' + SKY_GLSL)
      .replace('#include <color_fragment>', `vec3 facadeBump = vec3(0.0);\nvec3 cityGlow = vec3(0.0);\nfloat cityGlass = 0.0;\nvec2 cityPane = vec2(0.0);\n${FRAGMENT}`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + facadeBump);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= cityGlow * cityLit;')
      .replace('#include <opaque_fragment>', GLASS_SKY);
  };
  m.customProgramCacheKey = () => 'city-facades';
  return m;
}
