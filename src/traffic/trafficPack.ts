import { assetUrl } from '../utils/assetUrl';
import * as THREE from 'three';
import { MODELS } from './trafficModels';

/** Reads public/models/traffic-cars.bin (scripts/assetto/traffic.mjs): one mesh and one picture per car */
export interface TrafficBody { geometry: THREE.BufferGeometry; map: THREE.Texture }

interface Head { id: string; count: number; indices: number; spans: Array<[number, number]> }

async function readCar(file: ArrayBuffer, base: number, { count, indices, spans }: Head): Promise<TrafficBody> {
  const [pos, uv, idx, nrm, mark] = spans.map(([at]) => base + at);
  const [imageAt, imageSize] = spans[5];
  const geometry = new THREE.BufferGeometry();
  // Millimetres in the file
  geometry.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(new Int16Array(file, pos, count * 3), (v) => v / 1000), 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(Float32Array.from(new Int8Array(file, nrm, count * 3), (v) => v / 127), 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(file, uv, count * 2), 2, true));
  // Brightness of the paint (0 = not painted) and 1 headlight / 2 tail light
  geometry.setAttribute('mark', new THREE.BufferAttribute(Float32Array.from(new Uint8Array(file, mark, count * 2), (v, i) => (i % 2 ? v : v / 50)), 2));
  geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(file, idx, indices), 1));

  const url = URL.createObjectURL(new Blob([new Uint8Array(file, base + imageAt, imageSize)], { type: 'image/webp' }));
  try {
    const map = await new THREE.TextureLoader().loadAsync(url);
    map.flipY = false;
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    return { geometry, map };
  } finally {
    URL.revokeObjectURL(url);
  }
}

let pack: Promise<TrafficBody[]> | null = null;

/** Once per visit, on first use. After a failed download the next call tries again */
export function loadTrafficPack(): Promise<TrafficBody[]> {
  pack ??= (async () => {
    const res = await fetch(assetUrl('models/traffic-cars.bin'));
    if (!res.ok) throw new Error(`traffic-cars.bin: ${res.status}`);
    const file = await new Response(res.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const size = new DataView(file).getUint32(0, true);
    const heads = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, size))) as Head[];
    if (heads.length !== MODELS.length) throw new Error('traffic-cars.bin does not match MODELS');
    return Promise.all(heads.map((h) => readCar(file, 4 + size, h)));
  })().catch((e) => { pack = null; throw e; });
  return pack;
}

/**
 * Only the marked bodywork takes the instance's colour. `lamps` of an instance: brightness of the headlights and
 * of the tail lights, and 1 while its hazard lights are lit.
 */
export function trafficMaterial(map: THREE.Texture): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ map });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 mark;\nattribute vec3 lamps;\nvarying float vPaint;\nvarying vec3 vLamp;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vPaint = mark.x;
        float isTail = step(1.5, mark.y);
        vLamp = step(0.5, mark.y) * mix(mix(vec3(1.0, 0.95, 0.85) * lamps.x, vec3(1.0, 0.03, 0.02) * lamps.y, isTail), vec3(1.6, 0.7, 0.05), lamps.z);`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vPaint;\nvarying vec3 vLamp;')
      .replace('#include <color_fragment>', 'if (vPaint > 0.0) diffuseColor.rgb = min(diffuseColor.rgb * vPaint, vec3(1.0)) * vColor;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vLamp * (0.35 + diffuseColor.rgb);');
  };
  return m;
}
