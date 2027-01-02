import * as THREE from 'three';
import { CAR_LIGHTS_NAME, CarLightSpec, LampBox } from '../../utils/carLights';
import { findLenses, LAMP_EYE, LAMP_GLOW, triangleArea } from '../../utils/lampBulbs';

/**
 * Glowing lamps of one car: a thin layer over the model's own lamp triangles that shows the glow of a bulb behind
 * the glass (utils/lampBulbs.ts), hung in the sprung body so it moves with ride height and suspension. No light
 * sources and no changes to the model's (shared) materials: each rig has its own. Tail and brake lights shine only through
 * the red parts of the glass and reversing lights through the clear ones, so indicators and frames stay dark.
 */

export type LampGroup = 'head' | 'tail' | 'stop' | 'reverse';
const GROUPS: LampGroup[] = ['head', 'tail', 'stop', 'reverse'];

/** Smaller pieces than this (m²) in the box: the lamp has been torn off or crushed */
const MIN_AREA = 2e-5;
/** With less of the right colour in the glass than this the whole lamp lights up (smoked and clear lenses) */
const MIN_COLOURED = 0.12;

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const X_AXIS = new THREE.Vector3(1, 0, 0);
const _inv = new THREE.Matrix4();
const _rel = new THREE.Matrix4();

/** Which parts of the glass let the light through: all of it, the red ones or the clear ones */
const ALL = 0;
const RED = 1;
const CLEAR = 2;
type Through = typeof ALL | typeof RED | typeof CLEAR;
const THROUGH: Record<LampGroup, Through> = { head: ALL, tail: RED, stop: RED, reverse: CLEAR };

const ramp = THREE.MathUtils.smoothstep;
/** Same as lensLets() below, for choosing the triangles; colour as on screen, 0-1 */
function lets(through: Through, r: number, g: number, b: number): number {
  if (through === ALL) return 1;
  const most = Math.max(r, g, b, 0.001);
  if (through === CLEAR) return ramp(Math.min(r, g, b) / most, 0.6, 0.8) * ramp(most, 0.12, 0.45);
  return (1 - ramp(Math.max(g, b) / Math.max(r, 0.001), 0.29, 0.4)) * ramp(r, 0.04, 0.12) * (0.3 + 0.7 * ramp(r, 0.1, 0.5));
}
const LENS_LETS = /* glsl */ `
float lensLets( vec3 linear ) {
	vec3 c = sqrt( linear );
	float most = max( max( c.r, c.g ), max( c.b, 0.001 ) );
	if ( through > 1.5 ) return smoothstep( 0.6, 0.8, min( c.r, min( c.g, c.b ) ) / most ) * smoothstep( 0.12, 0.45, most );
	return ( 1.0 - smoothstep( 0.29, 0.4, max( c.g, c.b ) / max( c.r, 0.001 ) ) ) * smoothstep( 0.04, 0.12, c.r ) * mix( 0.3, 1.0, smoothstep( 0.1, 0.5, c.r ) );
}
`;

/** Where on a triangle its colour is looked at */
const SPOTS = [[1 / 3, 1 / 3, 1 / 3], [0.7, 0.15, 0.15], [0.15, 0.7, 0.15], [0.15, 0.15, 0.7]] as const;

/** Small copy of a texture that the processor can read, made once; null = cannot be read */
const SAMPLE = 128;
const samples = new WeakMap<THREE.Texture, Uint8ClampedArray | null>();
function texel(map: THREE.Texture, u: number, v: number, out: THREE.Vector3): THREE.Vector3 {
  let data = samples.get(map);
  if (data === undefined) {
    data = null;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = SAMPLE;
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(map.image as CanvasImageSource, 0, 0, SAMPLE, SAMPLE);
      data = ctx.getImageData(0, 0, SAMPLE, SAMPLE).data;
    } catch { /* a compressed texture: taken for white */ }
    samples.set(map, data);
  }
  if (!data) return out.set(1, 1, 1);
  const at = (t: number) => Math.min(SAMPLE - 1, Math.floor((t - Math.floor(t)) * SAMPLE));
  const i = (at(map.flipY ? 1 - v : v) * SAMPLE + at(u)) * 4;
  return out.set(data[i] / 255, data[i + 1] / 255, data[i + 2] / 255);
}

let plain: THREE.DataTexture | null = null;
function plainMap(): THREE.Texture {
  if (!plain) {
    plain = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    plain.needsUpdate = true;
  }
  return plain;
}

type LampMaterial = THREE.MeshBasicMaterial & { lens: { lensMap: THREE.IUniform<THREE.Texture>; through: THREE.IUniform<number> } };

function lampMaterial(spot: boolean): LampMaterial {
  const m = new THREE.MeshBasicMaterial({
    transparent: true,
    depthWrite: false,
    // max() instead of adding: overlapping glass layers of the models must not sum up
    blending: THREE.CustomBlending,
    blendEquation: THREE.MaxEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    side: THREE.DoubleSide,
    toneMapped: false,
    fog: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  }) as LampMaterial;
  m.lens = { lensMap: { value: plainMap() }, through: { value: ALL } };
  const varyings = 'varying vec3 vLampAt;\nvarying vec3 vLampEye;\nvarying vec3 vBulb;\nvarying vec2 vReach;\nvarying vec3 vLens;\nvarying vec2 vLensUv;';
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, m.lens);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec3 bulb;\nattribute vec2 reach;\nattribute vec3 lens;\nattribute vec2 lensUv;\n${varyings}\n${LAMP_EYE}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vLampAt = position;
  vLampEye = lampEye( modelViewMatrix );
  vBulb = bulb;
  vReach = reach;
  vLens = lens;
  vLensUv = lensUv;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${varyings}\nuniform sampler2D lensMap;\nuniform float through;\n${LAMP_GLOW}\n${LENS_LETS}`)
      .replace('#include <map_fragment>', `diffuseColor.rgb *= lampGlow( vLampAt, vLampEye, vBulb, vReach, ${spot ? '1.0' : '0.0'} );
  if ( through > 0.5 ) diffuseColor.rgb *= lensLets( vLens * texture2D( lensMap, vLensUv ).rgb );`);
  };
  m.customProgramCacheKey = () => (spot ? 'car-lamp-spot' : 'car-lamp');
  return m;
}

/** Corner of a piece of glass: x, y, z, u, v */
type Corner = [number, number, number, number, number];

/** The part of a polygon where `inside` is not negative */
function cut(polygon: Corner[], inside: (c: Corner) => number): Corner[] {
  const d = polygon.map(inside);
  if (d.every((v) => v >= 0)) return polygon;
  const out: Corner[] = [];
  polygon.forEach((a, i) => {
    const n = (i + 1) % polygon.length;
    if (d[i] >= 0) out.push(a);
    if (d[i] >= 0 === d[n] >= 0) return;
    const t = d[i] / (d[i] - d[n]);
    out.push(a.map((v, k) => v + (polygon[n][k] - v) * t) as Corner);
  });
  return out;
}

/** Cut a polygon down to what lies inside the box */
function clip(polygon: Corner[], box: LampBox, sign: number): Corner[] {
  const min = [sign > 0 ? box[0] : -box[1], box[2], box[4]];
  const max = [sign > 0 ? box[1] : -box[0], box[3], box[5]];
  for (let axis = 0; axis < 3 && polygon.length >= 3; axis++) {
    polygon = cut(cut(polygon, (c) => c[axis] - min[axis]), (c) => max[axis] - c[axis]);
  }
  return polygon.length < 3 ? [] : polygon;
}

/** Cut a polygon down to the ellipse that fits in the box */
function clipRound(polygon: Corner[], box: LampBox, sign: number): Corner[] {
  const x = ((box[0] + box[1]) / 2) * sign;
  const y = (box[2] + box[3]) / 2;
  for (let i = 0; i < 20 && polygon.length >= 3; i++) {
    const nx = Math.cos((i * Math.PI) / 10) / ((box[1] - box[0]) / 2);
    const ny = Math.sin((i * Math.PI) / 10) / ((box[3] - box[2]) / 2);
    polygon = cut(polygon, (c) => 1 - (c[0] - x) * nx - (c[1] - y) * ny);
  }
  return polygon.length < 3 ? [] : polygon;
}

/** Pieces of glass of one kind of lamp; 3 corners each */
interface Glass {
  /** In the space the lamp hangs in, and turned to face straight ahead */
  pos: number[];
  ahead: number[];
  uv: number[];
  map: THREE.Texture | null;
  colour: THREE.Color;
}
interface LampVertices { pos: number[]; bulb: number[]; reach: number[]; lens: number[]; uv: number[] }
/** By texture */
type LampPieces = Map<THREE.Texture | null, LampVertices>;

function setGeometry(mesh: THREE.Mesh, v: LampVertices | undefined): void {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v?.pos ?? [], 3));
  if (v) {
    g.setAttribute('bulb', new THREE.Float32BufferAttribute(v.bulb, 3));
    g.setAttribute('reach', new THREE.Float32BufferAttribute(v.reach, 2));
    g.setAttribute('lens', new THREE.Float32BufferAttribute(v.lens, 3));
    g.setAttribute('lensUv', new THREE.Float32BufferAttribute(v.uv, 2));
    g.computeBoundingSphere();
  }
  mesh.geometry.dispose();
  mesh.geometry = g;
  mesh.visible = false;
}

type LampMesh = THREE.Mesh<THREE.BufferGeometry, LampMaterial>;

export class CarLightRig {
  private readonly group = new THREE.Group();
  /** One mesh per texture that the glass of a lamp uses; more are added when a car needs them */
  private readonly meshes: Record<LampGroup, LampMesh[]> = { head: [], tail: [], stop: [], reverse: [] };
  /** Pop-up headlights: hung in the moving nodes, sharing the material of `head` */
  private readonly partMeshes: LampMesh[] = [];
  /** What each headlight centre is relative to: the body, or the moving node of a pop-up lamp */
  readonly headSpace: [THREE.Object3D | null, THREE.Object3D | null] = [null, null];
  /** Where a pop-up lamp looks, in the space of its moving node */
  readonly headAhead = new THREE.Vector3(0, 0, 1);
  /** Where the light comes from, inside the lamps, in headSpace, only of those still in one piece: left / right headlight */
  readonly headlights: [THREE.Vector3 | null, THREE.Vector3 | null] = [null, null];
  /** What the lamps were cut from */
  body: THREE.Object3D | null = null;
  damageVersion = -1;

  constructor() {
    this.group.name = CAR_LIGHTS_NAME;
    for (const key of GROUPS) this.addMesh(key);
    for (let i = 0; i < 2; i++) {
      const mesh: LampMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.meshes.head[0].material);
      mesh.name = CAR_LIGHTS_NAME;
      mesh.renderOrder = 3;
      mesh.visible = false;
      mesh.raycast = () => undefined;
      this.partMeshes.push(mesh);
    }
  }

  private addMesh(key: LampGroup): void {
    const mesh: LampMesh = new THREE.Mesh(new THREE.BufferGeometry(), lampMaterial(key === 'head' || key === 'reverse'));
    mesh.renderOrder = 3;
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    mesh.raycast = () => undefined;
    this.group.add(mesh);
    this.meshes[key].push(mesh);
  }

  /**
   * Cut the lamps out of what is drawn right now. Called when the car gets its lights and after each
   * crash, so dented lamps glow dented, and torn off or crushed ones stay dark.
   */
  build(body: THREE.Object3D, spec: CarLightSpec, damageVersion: number): boolean {
    this.detach();
    body.updateWorldMatrix(true, true);
    let sources: THREE.Mesh[] = [];
    const visit = (o: THREE.Object3D) => {
      if (!o.visible) return;
      const mesh = o as THREE.Mesh;
      const mat = mesh.material as THREE.Material | undefined;
      if (mesh.isMesh && mat && !Array.isArray(mat) && spec.material.test((mat.name || '').toLowerCase())) sources.push(mesh);
      for (const c of o.children) visit(c);
    };
    visit(body);
    const found = sources.length > 0;

    _inv.copy(body.matrixWorld).invert();
    this.headlights[0] = this.headlights[1] = null;
    this.headSpace[0] = this.headSpace[1] = body;
    for (const key of GROUPS) {
      const lamps: { glass: Glass[]; sign: number; back: number }[] = [];
      for (const box of spec[key] ?? []) {
        for (const sign of box[0] < 0 ? [1] : [1, -1]) {
          lamps.push({ glass: this.cutGlass(sources, box, sign, 0, false, key === 'reverse' && spec.roundReverse), sign, back: box[5] > 0 ? -1 : 1 });
        }
      }
      const through = this.chooseGlass(lamps, spec.anyGlass && key !== 'reverse' ? ALL : THROUGH[key]);
      const out: LampPieces = new Map();
      for (const { glass, sign, back } of lamps) {
        const centre = this.addLamp(glass, back, 0, out, through !== ALL);
        if (centre && key === 'head') this.headlights[sign > 0 ? 0 : 1] = centre;
      }
      const pieces = [...out];
      while (this.meshes[key].length < pieces.length) this.addMesh(key);
      this.meshes[key].forEach((mesh, i) => {
        setGeometry(mesh, pieces[i]?.[1]);
        mesh.material.lens.lensMap.value = pieces[i]?.[0] ?? plainMap();
        mesh.material.lens.through.value = through;
      });
    }
    const raised = spec.headRaised ?? 0;
    this.headAhead.set(0, 0, 1).applyAxisAngle(X_AXIS, -raised);
    for (let i = 0; i < 2; i++) {
      const part = spec.headParts && body.getObjectByName(spec.headParts[i]);
      const out: LampPieces = new Map();
      if (part) {
        sources = [];
        visit(part);
        _inv.copy(part.matrixWorld).invert();
        const glass = this.cutGlass(sources, null, i ? -1 : 1, raised, spec.headParts![0] === spec.headParts![1]);
        this.headlights[i] = this.addLamp(glass, -1, raised, out, false);
        this.headSpace[i] = part;
        part.add(this.partMeshes[i]);
      }
      setGeometry(this.partMeshes[i], out.get(null));
    }
    body.add(this.group);
    this.body = body;
    this.damageVersion = damageVersion;
    return found;
  }

  private cutGlass(
    sources: THREE.Mesh[],
    box: LampBox | null,
    sign: number,
    /** Moving node with pop-up lamps: its rotation.x when raised */
    raised = 0,
    /** One node carries both lamps: take only this side */
    oneSide = false,
    round = false
  ): Glass[] {
    const all: Glass[] = [];
    for (const mesh of sources) {
      const p = mesh.geometry.getAttribute('position');
      const uv = mesh.geometry.getAttribute('uv') as THREE.BufferAttribute | undefined;
      const index = mesh.geometry.index;
      const count = index ? index.count : p.count;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      const glass: Glass = { pos: [], ahead: [], uv: [], map: (uv && mat.map) || null, colour: mat.color ?? new THREE.Color(1, 1, 1) };
      // Geometry is in car space; only a panel hanging loose moves it away from there
      _rel.multiplyMatrices(_inv, mesh.matrixWorld);
      for (let i = 0; i + 2 < count; i += 3) {
        let piece: Corner[] = [];
        for (let k = 0; k < 3; k++) {
          const n = index ? index.getX(i + k) : i + k;
          piece.push([p.getX(n), p.getY(n), p.getZ(n), uv ? uv.getX(n) : 0, uv ? uv.getY(n) : 0]);
        }
        if (oneSide && (piece[0][0] + piece[1][0] + piece[2][0]) * sign < 0) continue;
        if (box) piece = clip(piece, box, sign);
        if (box && round) piece = clipRound(piece, box, sign);
        for (let k = 1; k + 1 < piece.length; k++) {
          for (const c of [piece[0], piece[k], piece[k + 1]]) {
            _v.set(c[0], c[1], c[2]).applyMatrix4(_rel);
            glass.pos.push(_v.x, _v.y, _v.z);
            _v.applyAxisAngle(X_AXIS, raised);
            glass.ahead.push(_v.x, _v.y, _v.z);
            glass.uv.push(c[3], c[4]);
          }
        }
      }
      if (glass.pos.length) all.push(glass);
    }
    return all;
  }

  /** Leave out glass of another colour. Returns ALL when a car's lamps have hardly any of the right one */
  private chooseGlass(lamps: { glass: Glass[] }[], through: Through): Through {
    if (through === ALL) return ALL;
    const colour = new THREE.Color();
    let area = 0;
    let right = 0;
    const fits = new Map<Glass, number>();
    for (const { glass } of lamps) {
      for (const g of glass) {
        colour.copy(g.colour).convertLinearToSRGB();
        let mine = 0;
        let all = 0;
        for (let t = 0; t * 9 < g.pos.length; t++) {
          const size = triangleArea(g.pos, t * 9);
          const u = t * 6;
          all += size;
          for (const [a, b, c] of SPOTS) {
            if (g.map) texel(g.map, g.uv[u] * a + g.uv[u + 2] * b + g.uv[u + 4] * c, g.uv[u + 1] * a + g.uv[u + 3] * b + g.uv[u + 5] * c, _w);
            else _w.set(1, 1, 1);
            mine += (size / SPOTS.length) * lets(through, colour.r * _w.x, colour.g * _w.y, colour.b * _w.z);
          }
        }
        fits.set(g, mine / Math.max(all, 1e-9));
        area += all;
        right += mine;
      }
    }
    if (right < area * MIN_COLOURED) return ALL;
    for (const lamp of lamps) lamp.glass = lamp.glass.filter((g) => g.map || fits.get(g)! > 0.1);
    return through;
  }

  /** Give the glass its bulbs. Returns where the lamp shines from, null if there is none left */
  private addLamp(glass: Glass[], back: number, raised: number, out: LampPieces, coloured: boolean): THREE.Vector3 | null {
    const { lenses, of } = findLenses(glass.flatMap((g) => g.ahead), back);
    const centre = new THREE.Vector3();
    let area = 0;
    for (const lens of lenses) {
      lens.bulb.applyAxisAngle(X_AXIS, -raised);
      centre.addScaledVector(lens.bulb, lens.area);
      area += lens.area;
    }
    if (area < MIN_AREA) return null;
    let t = 0;
    for (const g of glass) {
      const map = coloured ? g.map : null;
      let v = out.get(map);
      if (!v) out.set(map, (v = { pos: [], bulb: [], reach: [], lens: [], uv: [] }));
      for (const n of g.pos) v.pos.push(n);
      for (const n of g.uv) v.uv.push(n);
      for (let i = 0; i < g.pos.length; i += 3) {
        const { bulb, reach } = lenses[of[t + Math.floor(i / 9)]];
        v.bulb.push(bulb.x, bulb.y, bulb.z);
        v.reach.push(reach[0], reach[1]);
        v.lens.push(g.colour.r, g.colour.g, g.colour.b);
      }
      t += g.pos.length / 9;
    }
    return centre.divideScalar(area);
  }

  /** Linear RGB; all zero = off */
  set(key: LampGroup, r: number, g: number, b: number): void {
    for (const mesh of this.meshes[key]) {
      mesh.visible = r > 0 && mesh.geometry.getAttribute('position')?.count > 0;
      mesh.material.color.setRGB(r, g, b);
    }
    if (key !== 'head') return;
    for (const part of this.partMeshes) part.visible = r > 0 && part.geometry.getAttribute('position')?.count > 0;
  }

  /** Take the lamps off the car; the rig (with its materials) can be used for another one */
  detach(): void {
    this.group.removeFromParent();
    for (const part of this.partMeshes) part.removeFromParent();
    this.body = null;
  }

  dispose(): void {
    this.detach();
    for (const key of GROUPS) {
      for (const mesh of this.meshes[key]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    }
    for (const part of this.partMeshes) part.geometry.dispose();
  }
}
