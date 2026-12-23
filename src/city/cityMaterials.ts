import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchPavement } from './paveTexture';
import { UV_STEP } from './tileMesh';

/** The few materials all city tiles share: one draw call each per tile, textures drawn here on small canvases */
const MODULES = 8; // window modules per side of the facade texture
const PX = 32; // pixels per module

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')!];
}

function repeating(c: HTMLCanvasElement, repeat: number): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 4;
  return t;
}

/** White wall with one window per module (multiplied by the wall colour), and which of them are lit at night */
function facadeTextures(): { day: THREE.Texture; night: THREE.Texture } {
  const [day, d] = canvas(MODULES * PX);
  const [night, n] = canvas(MODULES * PX);
  d.fillStyle = '#ffffff';
  d.fillRect(0, 0, day.width, day.height);
  n.fillStyle = '#000000';
  n.fillRect(0, 0, night.width, night.height);
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < MODULES; i++) {
    for (let j = 0; j < MODULES; j++) {
      const x = i * PX + PX * 0.3;
      const y = j * PX + PX * 0.24;
      const w = PX * 0.4;
      const h = PX * 0.5;
      d.fillStyle = '#f4f4f4';
      d.fillRect(x - 1.5, y - 1.5, w + 3, h + 3);
      const v = 62 + random() * 34;
      d.fillStyle = `rgb(${v}, ${v + 10}, ${v + 20})`;
      d.fillRect(x, y, w, h);
      if (random() < 0.3) {
        n.fillStyle = random() < 0.75 ? '#ffc979' : '#e8eefc';
        n.fillRect(x, y, w, h);
      }
    }
  }
  return { day: repeating(day, UV_STEP / MODULES), night: repeating(night, UV_STEP / MODULES) };
}

/** Faint blotches, so that lawns and asphalt are not perfectly flat */
function groundTexture(): THREE.Texture {
  const [c, g] = canvas(128);
  const img = g.createImageData(128, 128);
  let seed = 11;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const coarse = Float32Array.from({ length: 256 }, random);
  const at = (x: number, y: number) => coarse[(y & 15) * 16 + (x & 15)];
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const [fx, fy] = [(x % 8) / 8, (y % 8) / 8];
      const [ix, iy] = [x >> 3, y >> 3];
      const soft = (at(ix, iy) * (1 - fx) + at(ix + 1, iy) * fx) * (1 - fy) + (at(ix, iy + 1) * (1 - fx) + at(ix + 1, iy + 1) * fx) * fy;
      const v = 214 + soft * 26 + random() * 15;
      img.data.set([v, v, v, 255], (y * 128 + x) * 4);
    }
  }
  g.putImageData(img, 0, 0);
  return repeating(c, UV_STEP);
}

/** Low-poly tree about 7 m tall: a trunk and two lumps of leaves */
function treeGeometry(): THREE.BufferGeometry {
  const paint = (geo: THREE.BufferGeometry, hex: string) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const c = new THREE.Color(hex);
    const n = g.attributes.position.count;
    g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => c.toArray()[i % 3]), 3));
    g.deleteAttribute('uv');
    return g;
  };
  const trunk = new THREE.CylinderGeometry(0.14, 0.22, 2.6, 5, 1, true).translate(0, 1.3, 0);
  const crown = new THREE.IcosahedronGeometry(2.1, 0).scale(1, 1.15, 1).translate(0, 4.2, 0);
  const lump = new THREE.IcosahedronGeometry(1.5, 0).rotateY(0.8).translate(0.9, 3.4, 0.7);
  const g = mergeGeometries([paint(trunk, '#5b4a3a'), paint(crown, '#4d6b34'), paint(lump, '#5b7a3d')])!;
  g.computeVertexNormals();
  return g;
}

export interface CityMaterials {
  base: THREE.Material;
  overlay: THREE.Material;
  buildings: THREE.MeshLambertMaterial;
  trees: THREE.Material;
  treeGeometry: THREE.BufferGeometry;
}

let shared: CityMaterials | null = null;

/** Created when the player first leaves for the city */
export function getCityMaterials(): CityMaterials {
  if (shared) return shared;
  const ground = groundTexture();
  const { day, night } = facadeTextures();
  shared = {
    base: new THREE.MeshLambertMaterial({ map: ground, vertexColors: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4 }),
    // Painted straight over the base in the order of its triangles: roads over lawns over estates, no z-fighting.
    // The base is pushed back a little, so that only hills in front hide the paint
    overlay: new THREE.MeshLambertMaterial({ map: ground, vertexColors: true, depthWrite: false }),
    buildings: new THREE.MeshLambertMaterial({ map: day, vertexColors: true, emissive: '#ffffff', emissiveMap: night, emissiveIntensity: 0 }),
    trees: new THREE.MeshLambertMaterial({ vertexColors: true }),
    treeGeometry: treeGeometry(),
  };
  // Bridges and embankments are part of the building mesh
  patchPavement(shared.overlay);
  patchPavement(shared.buildings);
  return shared;
}
