import * as THREE from 'three';
import { TREE, TREE_KINDS } from './kinds';

/**
 * Trees made of sprays of leaves: a trunk, a few limbs and some dozens of cards with a picture of twigs, lit as if the
 * crown were one round thing. All are 1 m tall, the instance stretches them. Far away a tree is a single card with its
 * own picture on it (`impostorMaterial`), taken once from the very same model.
 */
const phone = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

let seed = 1;
const random = (): number => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const spread = (a: number): number => (random() - 0.5) * 2 * a;

// --- picture of the twigs -------------------------------------------------------
const CELL = 256;
/** Cells of the picture: broad leaves, small leaves, tuft of pine needles, branch of a spruce */
const SPRAY = { broad: 0, small: 1, pine: 2, spruce: 3 } as const;

/** Red = how light, green = is anything there. Opaque, as a canvas forgets the colour of what is see-through */
function twigTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = CELL * 2;
  const g = canvas.getContext('2d')!;
  g.fillStyle = 'rgb(110,0,0)';
  g.fillRect(0, 0, CELL * 2, CELL * 2);
  const ink = (light: number) => `rgb(${Math.round(Math.max(0, Math.min(1, light)) * 255)},255,0)`;
  const inCell = (cell: number, draw: () => void) => {
    g.save();
    g.beginPath();
    g.rect((cell % 2) * CELL + 2, (cell >> 1) * CELL + 2, CELL - 4, CELL - 4);
    g.clip();
    g.translate(((cell % 2) + 0.5) * CELL, ((cell >> 1) + 0.5) * CELL);
    draw();
    g.restore();
  };
  const leaves = (count: number, size: number, slim: number) => () => {
    g.lineWidth = 2;
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * 6.283 + spread(0.3);
      g.strokeStyle = ink(0.2);
      g.beginPath();
      g.moveTo(0, 0);
      g.quadraticCurveTo(Math.cos(a) * 50, Math.sin(a) * 50, Math.cos(a + 0.3) * 100, Math.sin(a + 0.3) * 100);
      g.stroke();
    }
    for (let k = 0; k < count; k++) {
      const [a, r] = [random() * 6.283, Math.sqrt(random()) * 108 * (0.8 + 0.2 * Math.sin(k))];
      // The later ones lie on top and get more light
      const light = 0.3 + (k / count) * 0.45 + random() * 0.25;
      const s = size * (0.7 + random() * 0.6);
      g.save();
      g.translate(Math.cos(a) * r, Math.sin(a) * r);
      g.rotate(a + spread(1.1));
      g.fillStyle = ink(light);
      g.beginPath();
      g.moveTo(-s, 0);
      g.quadraticCurveTo(0, -s * slim, s, 0);
      g.quadraticCurveTo(0, s * slim, -s, 0);
      g.fill();
      g.strokeStyle = ink(light * 0.75);
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(-s, 0);
      g.lineTo(s * 0.8, 0);
      g.stroke();
      g.restore();
    }
  };
  inCell(SPRAY.broad, leaves(430, 10, 1.1));
  inCell(SPRAY.small, leaves(540, 6.5, 1.2));
  inCell(SPRAY.pine, () => {
    for (let k = 0; k < 26; k++) {
      const [a, r] = [random() * 6.283, Math.sqrt(random()) * 78];
      const [x, y] = [Math.cos(a) * r, Math.sin(a) * r];
      for (let n = 0; n < 46; n++) {
        const [b, l] = [random() * 6.283, 20 + random() * 20];
        g.strokeStyle = ink(0.25 + (k / 26) * 0.4 + random() * 0.3);
        g.lineWidth = 1.8;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + Math.cos(b) * l, y + Math.sin(b) * l);
        g.stroke();
      }
    }
  });
  // From the trunk (left) outwards, side twigs on both sides, needles hanging from them
  inCell(SPRAY.spruce, () => {
    for (let k = 0; k < 34; k++) for (const side of [-1, 1]) {
      const t = k / 34;
      const x0 = -122 + t * 236;
      const reach = (1 - t) ** 0.7 * 105 + 10;
      const [x1, y1] = [x0 + reach * 0.5, side * reach];
      for (let n = 0; n < 26; n++) {
        const u = n / 26;
        const [x, y] = [x0 + (x1 - x0) * u, y1 * u];
        g.strokeStyle = ink(0.28 + u * 0.35 + random() * 0.35);
        g.lineWidth = 2.4;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + 7 + spread(6), y + spread(11));
        g.stroke();
      }
    }
  });
  const t = new THREE.CanvasTexture(canvas);
  t.flipY = false;
  t.anisotropy = 4;
  return t;
}

// --- models -----------------------------------------------------------------------
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

class Model {
  readonly pos: number[] = [];
  readonly normal: number[] = [];
  readonly color: number[] = [];
  readonly uv: number[] = [];
  readonly index: number[] = [];

  /** Square card around a point; `out`: along its right side, `up`: along its height; `light`: direction its light falls as on */
  card(at: THREE.Vector3, out: THREE.Vector3, up: THREE.Vector3, light: THREE.Vector3, cell: number, tint: THREE.Color, shade: number): void {
    const n = this.pos.length / 3;
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      const p = at.clone().addScaledVector(out, u - 0.5).addScaledVector(up, v - 0.5);
      this.pos.push(p.x, p.y, p.z);
      // Bent a little over the card, so that it does not look flat
      const l = light.clone().addScaledVector(p.clone().sub(at), 1.6).normalize();
      this.normal.push(l.x, l.y, l.z);
      this.color.push(tint.r * shade, tint.g * shade, tint.b * shade);
      this.uv.push(((cell % 2) + 0.01 + u * 0.98) / 2, ((cell >> 1) + 0.01 + v * 0.98) / 2);
    }
    this.index.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }

  /** Trunk or limb. Its texture coordinates are below zero: bark */
  limb(a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number, color: THREE.Color, sides: number): void {
    const n = this.pos.length / 3;
    const axis = b.clone().sub(a).normalize();
    const side = V(axis.y, -axis.x, 0.01).normalize();
    const back = axis.clone().cross(side);
    for (let k = 0; k <= sides; k++) {
      const w = (k / sides) * 6.283;
      const d = side.clone().multiplyScalar(Math.cos(w)).addScaledVector(back, Math.sin(w));
      for (const [p, r, v] of [[a, ra, 0], [b, rb, 1]] as const) {
        this.pos.push(p.x + d.x * r, p.y + d.y * r, p.z + d.z * r);
        this.normal.push(d.x, d.y, d.z);
        this.color.push(color.r, color.g, color.b);
        this.uv.push(-1 - k / sides, -1 - v);
      }
      if (k < sides) this.index.push(n + k * 2, n + k * 2 + 1, n + k * 2 + 2, n + k * 2 + 1, n + k * 2 + 3, n + k * 2 + 2);
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.index);
    return g;
  }
}

interface Look {
  /** Middle of the crown and its half axes, as shares of the height */
  middle: number;
  wide: number;
  high: number;
  /** Clumps of leaves, cards in each, size of a card */
  clumps: number;
  cards: number;
  size: number;
  cell: number;
  leaf: string;
  bark: string;
  trunk: number;
}

const LOOKS: Record<number, Look> = {
  [TREE.oak]: { middle: 0.6, wide: 0.36, high: 0.37, clumps: 15, cards: 9, size: 0.25, cell: SPRAY.broad, leaf: '#66753f', bark: '#5c554b', trunk: 0.018 },
  [TREE.ash]: { middle: 0.58, wide: 0.25, high: 0.4, clumps: 14, cards: 8, size: 0.21, cell: SPRAY.broad, leaf: '#707f47', bark: '#67614f', trunk: 0.0145 },
  [TREE.birch]: { middle: 0.6, wide: 0.2, high: 0.38, clumps: 13, cards: 7, size: 0.19, cell: SPRAY.small, leaf: '#83935a', bark: '#aaa79d', trunk: 0.01 },
  [TREE.pine]: { middle: 0.79, wide: 0.19, high: 0.19, clumps: 10, cards: 7, size: 0.17, cell: SPRAY.pine, leaf: '#5b6b47', bark: '#7d6552', trunk: 0.0125 },
  [TREE.bush]: { middle: 0.5, wide: 0.52, high: 0.38, clumps: 7, cards: 5, size: 0.5, cell: SPRAY.broad, leaf: '#63733f', bark: '#5c554b', trunk: 0 },
};

/** `fine`: 0..1, share of the cards */
function crownTree(look: Look, fine: number): THREE.BufferGeometry {
  const m = new Model();
  const middle = V(0, look.middle, 0);
  const [leaf, bark] = [new THREE.Color(look.leaf), new THREE.Color(look.bark)];
  const clumps = Array.from({ length: look.clumps }, (_, k) => {
    // Evenly around a ball, from the bottom up
    const y = 1 - (2 * (k + 0.5)) / look.clumps;
    const [r, a] = [Math.sqrt(1 - y * y), k * 2.4 + spread(0.3)];
    const far = 0.62 + random() * 0.2;
    return V(Math.cos(a) * r * look.wide * far, look.middle + y * look.high * far, Math.sin(a) * r * look.wide * far);
  });
  if (look.trunk) {
    const [fork, top] = [V(spread(0.01), look.middle - look.high * 0.55, spread(0.01)), V(spread(0.03), look.middle + look.high * 0.5, spread(0.03))];
    m.limb(V(0, -0.03, 0), V(0, 0.04, 0), look.trunk * 1.5, look.trunk, bark, 7);
    m.limb(V(0, 0.04, 0), fork, look.trunk, look.trunk * 0.75, bark, 7);
    m.limb(fork, top, look.trunk * 0.75, look.trunk * 0.2, bark, 5);
    clumps.forEach((c, k) => { if (k % 2) m.limb(fork.clone().lerp(top, Math.max(0, (c.y - fork.y) * 0.9)), c, look.trunk * 0.35, look.trunk * 0.1, bark, 3); });
    // Dead branches below the crown of a pine
    if (look.cell === SPRAY.pine) for (let k = 0; k < 7; k++) { const [y, a] = [0.3 + k * 0.045, k * 2.2]; m.limb(V(0, y, 0), V(Math.cos(a) * 0.07, y + 0.01, Math.sin(a) * 0.07), 0.003, 0.001, bark, 3); }
  }
  const tint = new THREE.Color();
  const count = Math.max(3, Math.round(look.cards * fine));
  const size = look.size / Math.sqrt(count / look.cards);
  for (const c of clumps) for (let k = 0; k < count; k++) {
    const d = V(spread(1), spread(1), spread(1)).normalize();
    const at = c.clone().addScaledVector(d, look.wide * 0.3);
    const out = at.clone().sub(middle).divide(V(look.wide, look.high, look.wide));
    const depth = Math.min(1, out.length());
    // Half of its clump, half of the whole crown
    const light = out.clone().normalize().multiplyScalar(0.7).addScaledVector(d, 0.6).add(V(0, 0.25, 0)).normalize();
    const right = V(spread(1), spread(0.5), spread(1)).cross(d).normalize();
    const up = right.clone().cross(d.clone().add(V(spread(0.5), spread(0.5), spread(0.5)))).normalize();
    const s = size * (0.8 + random() * 0.4);
    // Little light gets in between the branches and under the crown
    const shade = (0.55 + 0.45 * depth ** 1.5) * (0.72 + 0.28 * THREE.MathUtils.smoothstep(at.y, look.middle - look.high, look.middle + look.high * 0.4));
    tint.copy(leaf).offsetHSL(spread(0.012), spread(0.05), spread(0.025));
    m.card(at, right.multiplyScalar(s), up.multiplyScalar(s), light, look.cell, tint, shade);
  }
  return m.build();
}

function spruceTree(fine: number): THREE.BufferGeometry {
  const m = new Model();
  const [leaf, bark, tint] = [new THREE.Color('#505f41'), new THREE.Color('#574d43'), new THREE.Color()];
  m.limb(V(0, -0.03, 0), V(0, 0.95, 0), 0.02, 0.003, bark, 6);
  const tiers = Math.round(11 + 9 * fine);
  for (let t = 0; t < tiers; t++) {
    const k = t / (tiers - 1);
    const y = 0.1 + k * 0.84;
    const reach = (0.215 * (1 - k) ** 0.85 + 0.018) * (0.9 + random() * 0.2);
    const n = k > 0.8 ? 4 : 6;
    for (let b = 0; b < n; b++) {
      const a = ((b + (t % 2) * 0.5) / n) * 6.283 + spread(0.25);
      const d = V(Math.cos(a), 0, Math.sin(a));
      // Hanging down at the foot, almost level at the top
      const along = V(d.x, -0.5 + k * 0.35, d.z).normalize().multiplyScalar(reach * 1.15);
      const across = V(-d.z, spread(0.25), d.x).multiplyScalar(reach * 1.25);
      tint.copy(leaf).offsetHSL(spread(0.012), spread(0.04), spread(0.02));
      m.card(V(0, y + 0.01, 0).addScaledVector(along, 0.5), along, across, V(d.x, 0.75, d.z).normalize(), SPRAY.spruce, tint, 0.68 + 0.32 * k);
    }
  }
  for (const a of [0, 1.57]) m.card(V(0, 0.95, 0), V(0, 0.11, 0), V(Math.cos(a) * 0.05, 0, Math.sin(a) * 0.05), V(0, 1, 0), SPRAY.spruce, leaf, 1);
  return m.build();
}

// --- materials ----------------------------------------------------------------------
/** x: time (s), y: trees nearer than this are models, beyond it cards (m) */
export const treeView = { value: new THREE.Vector4(0, 75, 0, 0) };
let twigs: { value: THREE.Texture } | null = null;
const getTwigs = () => (twigs ??= { value: twigTexture() });

/** The smaller a twig gets on screen, the more its picture fades: made up for, or crowns would thin out with distance */
const TWIG = /* glsl */ `
uniform sampler2D twigMap;
varying vec2 vTwig;
varying vec3 vBark;
// Light of the twig or bark here; thrown away where there is none
float twigLight() {
  if (vTwig.x < 0.0) {
    float groove = sin(vTwig.x * 75.0 + sin(vBark.y * 60.0) * 0.8) * sin(vBark.y * 130.0 + vTwig.x * 9.0);
    return 0.86 + 0.16 * groove;
  }
  vec4 t = texture2D(twigMap, vTwig);
  vec2 px = max(abs(dFdx(vTwig)), abs(dFdy(vTwig))) * ${(CELL * 2).toFixed(1)};
  if (t.g * (1.0 + 0.3 * max(0.0, log2(max(px.x, px.y)))) < 0.5) discard;
  return 0.35 + 1.3 * t.r;
}`;
const TWIG_VERTEX = '#include <begin_vertex>\nvTwig = uv;\nvBark = position;';

/** They sway with the wind, the tips the most */
const SWAY = /* glsl */ `
#ifdef USE_INSTANCING
  float swayAt = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.17;
  transformed.xz += vec2(0.8, 0.6) * (sin(treeView.x * 1.1 + swayAt) + 0.4 * sin(treeView.x * 2.7 + swayAt * 3.0 + position.x * 9.0)) * position.y * position.y * 0.006;
#endif`;

/** Leaves let some of the sun through: only part of a shadow shows on them */
const LEAF_LIGHTS = THREE.ShaderChunk.lights_fragment_begin.replace(/\? getShadow\(/g, '? leafGlow + (1.0 - leafGlow) * getShadow(');
/** Gaps in the crown that the twigs are too coarse for: specks of sun on the ground */
const SPECKS = 'if (vTwig.x >= 0.0 && fract(sin(dot(floor(vBark * 17.0), vec3(12.99, 78.23, 37.72))) * 43758.5) < 0.38) discard;';

let near: { material: THREE.MeshLambertMaterial; depth: THREE.MeshDepthMaterial } | null = null;
function nearMaterials() {
  if (near) return near;
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  material.onBeforeCompile = (s) => {
    s.uniforms.twigMap = getTwigs();
    s.uniforms.treeView = treeView;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec4 treeView;\nvarying vec2 vTwig;\nvarying vec3 vBark;')
      .replace('#include <begin_vertex>', TWIG_VERTEX + SWAY);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${TWIG}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= twigLight();')
      .replace('#include <lights_fragment_begin>', `float leafGlow = vTwig.x < 0.0 ? 0.12 : 0.6;\n${LEAF_LIGHTS}`)
      // Both sides of a leaf get the light of the crown
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(normalize(vNormal) + (vTwig.x < 0.0 ? 0.0 : 0.55) * (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);');
  };
  material.customProgramCacheKey = () => 'plants-near';
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  depth.onBeforeCompile = (s) => {
    s.uniforms.twigMap = getTwigs();
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vTwig;\nvarying vec3 vBark;').replace('#include <begin_vertex>', TWIG_VERTEX);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${TWIG}`).replace('#include <map_fragment>', `#include <map_fragment>\ntwigLight();\n${SPECKS}`);
  };
  depth.customProgramCacheKey = () => 'plants-depth';
  near = { material, depth };
  return near;
}

let geometries: THREE.BufferGeometry[] | null = null;
function getGeometries(): THREE.BufferGeometry[] {
  if (geometries) return geometries;
  seed = 4711;
  const fine = phone ? 0.55 : 1;
  geometries = Array.from({ length: TREE_KINDS }, (_, kind) => (kind === TREE.spruce ? spruceTree(fine) : crownTree(LOOKS[kind], fine)));
  return geometries;
}

/** An empty mesh for `count` models of a kind */
export function treeMesh(kind: number, count: number): THREE.InstancedMesh {
  const { material, depth } = nearMaterials();
  const mesh = new THREE.InstancedMesh(getGeometries()[kind], material, count);
  mesh.customDepthMaterial = depth;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.raycast = () => undefined;
  return mesh;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

/** 0..1, always the same for the same tree; `x`, `z` from its tile, or floats would be too coarse */
const toneOf = (x: number, z: number, k: number): number => { const v = Math.abs(Math.sin(x * 12.9898 * k + z * 78.233) * 43758.5453); return v - Math.floor(v); };
/** How wide it is for its height: single trees and small ones spread, tall ones in a wood are drawn up */
const widthOf = (x: number, z: number, height: number): number => height * (1.25 - Math.min(0.4, height * 0.014)) * (0.85 + toneOf(x, z, 3) * 0.3);
/** From yellowish to bluish, from light to dark: no two of them the same */
const tintOf = (x: number, z: number): THREE.Color => {
  const [a, b] = [toneOf(x, z, 1), toneOf(x, z, 2)];
  return _c.setRGB(0.88 + a * 0.3, 1, 0.95 - a * 0.2).multiplyScalar(0.82 + b * 0.36);
};

/** `dx`, `dy`, `dz`: added to the place; the looks of a tree follow from x and z alone */
export function setTree(mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, height: number, dx = 0, dy = 0, dz = 0): void {
  const wide = widthOf(x, z, height);
  mesh.setMatrixAt(i, _m.compose(_p.set(x + dx, y + dy, z + dz), _q.setFromAxisAngle(UP, toneOf(x, z, 4) * 6.283), _s.set(wide, height, wide)));
  mesh.setColorAt(i, tintOf(x, z));
}

// --- pictures of the trees for far away ------------------------------------------------
const VIEWS = 2;
const GRID = 4;
const SHOT = 256;
let shots: THREE.WebGLRenderTarget | null = null;
const shotMap = { value: null as THREE.Texture | null };

/** Takes them, once; call before anything is drawn in a frame */
export function takeTreePictures(gl: THREE.WebGLRenderer): void {
  if (shots) return;
  shots = new THREE.WebGLRenderTarget(SHOT * GRID, SHOT * GRID, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, vertexColors: true, uniforms: { twigMap: getTwigs() },
    vertexShader: 'varying vec2 vTwig; varying vec3 vBark; varying vec3 vTint; void main() { vTwig = uv; vBark = position; vTint = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    // The root spreads the few bits over the dark tones
    fragmentShader: `${TWIG}\nvarying vec3 vTint; void main() { gl_FragColor = vec4(sqrt(vTint * twigLight()), 1.0); }`,
  });
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-0.55, 0.55, 1.03, -0.02, 0.1, 10);
  camera.position.set(0, 0, 5);
  const [target, clear, alpha, auto] = [gl.getRenderTarget(), gl.getClearColor(new THREE.Color()), gl.getClearAlpha(), gl.autoClear];
  gl.autoClear = false;
  gl.setRenderTarget(shots);
  gl.setClearColor(0x000000, 0);
  gl.clear();
  getGeometries().forEach((g, kind) => {
    const mesh = new THREE.Mesh(g, material);
    scene.add(mesh);
    for (let v = 0; v < VIEWS; v++) {
      const cell = kind * VIEWS + v;
      mesh.rotation.y = v * 1.9;
      shots!.viewport.set((cell % GRID) * SHOT, Math.floor(cell / GRID) * SHOT, SHOT, SHOT);
      gl.setRenderTarget(shots);
      gl.render(scene, camera);
    }
    scene.remove(mesh);
  });
  shots.viewport.set(0, 0, SHOT * GRID, SHOT * GRID);
  gl.setRenderTarget(target);
  gl.setClearColor(clear, alpha);
  gl.autoClear = auto;
  material.dispose();
  shotMap.value = shots.texture;
}

let far: { geometry: THREE.BufferGeometry; material: THREE.MeshLambertMaterial } | null = null;
function farLook() {
  if (far) return far;
  const geometry = new THREE.PlaneGeometry(1.1, 1.05).translate(0, 0.505, 0);
  const material = new THREE.MeshLambertMaterial();
  material.onBeforeCompile = (s) => {
    s.uniforms.shotMap = shotMap;
    s.uniforms.treeView = treeView;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec4 treeView;\nvarying vec2 vShot;\nvarying vec2 vCard;\nvarying vec3 vRight;\nvarying vec3 vUpward;\nvarying vec3 vToward;')
      // The card turns about its trunk towards the camera. Its matrix is no rotation but width, height and number of the picture
      .replace('#include <project_vertex>', /* glsl */ `
  vec4 mvPosition = modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.0);
  float treeFar = length(mvPosition.xyz);
  vUpward = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  vRight = normalize(cross(vUpward, -mvPosition.xyz));
  vToward = cross(vRight, vUpward);
  vec2 shot = vec2(mod(instanceMatrix[2].x, ${GRID}.0), floor(instanceMatrix[2].x / ${GRID}.0));
  vShot = (shot + 0.004 + uv * 0.992) / ${GRID}.0;
  vCard = vec2(uv.x * 2.0 - 1.0, uv.y);
  mvPosition.xyz += vRight * position.x * instanceMatrix[0].x + vUpward * position.y * instanceMatrix[1].y;
  gl_Position = treeFar < treeView.y ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mvPosition;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D shotMap;\nvarying vec2 vShot;\nvarying vec2 vCard;\nvarying vec3 vRight;\nvarying vec3 vUpward;\nvarying vec3 vToward;')
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
  vec4 shot = texture2D(shotMap, vShot);
  vec2 shotPx = max(abs(dFdx(vShot)), abs(dFdy(vShot))) * ${(SHOT * GRID).toFixed(1)};
  if (shot.a * (1.0 + 0.2 * max(0.0, log2(max(shotPx.x, shotPx.y)))) < 0.5) discard;
  // What is see-through is black: taken out again where it mixed in
  shot.rgb /= max(shot.a, 0.05);
  diffuseColor.rgb *= shot.rgb * shot.rgb;`)
      // Round like the crown
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vRight * vCard.x * 1.3 + vUpward * (vCard.y * 1.5 - 0.45) + vToward * 0.6);');
  };
  material.customProgramCacheKey = () => 'plants-far';
  far = { geometry, material };
  return far;
}

/** Cards for trees of a tile (TREE_SIZE numbers each), `list`: which of them, `dy`: added to their height */
export function farTrees(trees: Float32Array, list: readonly number[], dy: number): THREE.InstancedMesh {
  const { geometry, material } = farLook();
  const mesh = new THREE.InstancedMesh(geometry, material, list.length);
  const m = mesh.instanceMatrix.array as Float32Array;
  const box = new THREE.Box3();
  m.fill(0);
  list.forEach((o, i) => {
    const [x, y, z, height, kind] = trees.subarray(o, o + 5);
    m[i * 16] = widthOf(x, z, height);
    m[i * 16 + 5] = height;
    m[i * 16 + 8] = kind * VIEWS + (toneOf(x, z, 5) < 0.5 ? 0 : 1);
    m.set([x, y + dy, z, 1], i * 16 + 12);
    mesh.setColorAt(i, tintOf(x, z));
    box.expandByPoint(_p.set(x, y + dy, z)).expandByPoint(_p.set(x, y + dy + height, z));
  });
  mesh.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
  mesh.boundingSphere.radius += 8;
  mesh.raycast = () => undefined;
  return mesh;
}
