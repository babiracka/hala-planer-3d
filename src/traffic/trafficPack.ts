import { assetUrl } from '../utils/assetUrl';
import * as THREE from 'three';
import { MODELS } from './trafficModels';
import { findWheels } from './wheels';

/** Reads public/models/traffic-cars.bin (scripts/assetto/traffic.mjs): one mesh and one picture per car */
export interface TrafficBody { geometry: THREE.BufferGeometry; map: THREE.Texture }

/** The patch of glass in the picture: its size, and where it starts from the right (traffic.mjs) */
const GLASS = 64;
const PATCHES = 256;

interface Head { id: string; count: number; indices: number; spans: Array<[number, number]> }

async function readCar(file: ArrayBuffer, base: number, { count, indices, spans }: Head): Promise<TrafficBody> {
  const [pos, uv, idx, nrm, mark] = spans.map(([at]) => base + at);
  const [imageAt, imageSize] = spans[5];
  const geometry = new THREE.BufferGeometry();
  // Millimetres in the file
  const places = new Int16Array(file, pos, count * 3);
  const corners = new Uint16Array(file, idx, indices);
  geometry.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(places, (v) => v / 1000), 3));
  geometry.setAttribute('wheel', new THREE.BufferAttribute(findWheels(places, corners), 4));
  geometry.setAttribute('normal', new THREE.BufferAttribute(Float32Array.from(new Int8Array(file, nrm, count * 3), (v) => v / 127), 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(file, uv, count * 2), 2, true));
  geometry.setIndex(new THREE.BufferAttribute(corners, 1));

  const url = URL.createObjectURL(new Blob([new Uint8Array(file, base + imageAt, imageSize)], { type: 'image/webp' }));
  try {
    const map = await new THREE.TextureLoader().loadAsync(url);
    map.flipY = false;
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    // Brightness of the paint (0 = not painted, -1 = glass) and 1 headlight / 2 tail light
    const marks = Float32Array.from(new Uint8Array(file, mark, count * 2), (v, i) => (i % 2 ? v : v / 50));
    const { width, height } = map.image as HTMLImageElement;
    const at = geometry.getAttribute('uv');
    for (let i = 0; i < count; i++) {
      const [x, y] = [width - at.getX(i) * width, height - at.getY(i) * height];
      if (marks[i * 2] === 0 && marks[i * 2 + 1] === 0 && y < GLASS && x > PATCHES - GLASS && x < PATCHES) marks[i * 2] = -1;
    }
    geometry.setAttribute('mark', new THREE.BufferAttribute(marks, 2));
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

/** Wheels turn round their middle, and everything else sways above them */
const MOVE = `
  attribute vec4 wheel;
  attribute vec4 pose;
  vec3 aboutX(vec3 p, float a) { float s = sin(a), c = cos(a); return vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z); }
  vec3 aboutY(vec3 p, float a) { float s = sin(a), c = cos(a); return vec3(c * p.x + s * p.z, p.y, c * p.z - s * p.x); }
  vec3 aboutZ(vec3 p, float a) { float s = sin(a), c = cos(a); return vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z); }
  vec3 turned(vec3 p) { return aboutY(aboutX(p, pose.x / max(wheel.y, 0.2)), step(1.5, wheel.w) * pose.y); }`;

/**
 * Only the marked bodywork takes the instance's colour. `lamps` of an instance: brightness of the headlights and
 * of the tail lights, and its indicators while they are lit (1 left, -1 right, 2 both). A car that `moves` has a
 * `pose` too: metres rolled, angle of the front wheels, nose down, right side down.
 * Paint and glass mirror the sky, which is as bright as the fog, and the sun: far cheaper than a real reflection.
 */
export function trafficMaterial(map: THREE.Texture, moves = false): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ map });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec2 mark;\nattribute vec3 lamps;\nvarying float vPaint;\nvarying vec3 vLamp;${moves ? MOVE : ''}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>${moves ? '\nif (wheel.w > 0.5) objectNormal = turned(objectNormal);' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${moves ? `if (wheel.w > 0.5) transformed = turned(transformed - wheel.xyz) + wheel.xyz;
        else transformed = aboutZ(aboutX(transformed - vec3(0.0, 0.4, 0.0), pose.z), pose.w) + vec3(0.0, 0.4, 0.0);` : ''}
        vPaint = mark.x;
        float isTail = step(1.5, mark.y);
        // The outer part of the lamps, on the side that blinks
        float side = lamps.z > 1.5 ? 1.0 : step(0.5, lamps.z * sign(position.x));
        float amber = side * smoothstep(0.35, 0.6, abs(position.x));
        vLamp = step(0.5, mark.y) * mix(mix(vec3(1.0, 0.95, 0.85) * lamps.x, vec3(1.0, 0.03, 0.02) * lamps.y, isTail), vec3(2.4, 1.0, 0.05), amber);`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vPaint;\nvarying vec3 vLamp;')
      .replace('#include <color_fragment>', 'if (vPaint > 0.0) diffuseColor.rgb = min(diffuseColor.rgb * vPaint, vec3(1.0)) * vColor;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vLamp * (0.35 + diffuseColor.rgb);')
      .replace('#include <opaque_fragment>', `
        float gloss = vPaint < -0.5 ? 1.0 : vPaint > 0.0 ? 0.45 : 0.0;
        if (gloss > 0.0) {
          vec3 eye = normalize(vViewPosition);
          float grazing = pow(1.0 - clamp(dot(normal, eye), 0.0, 1.0), 4.0);
          #ifdef USE_FOG
            vec3 back = inverseTransformDirection(reflect(-eye, normal), viewMatrix);
            vec3 seen = fogColor * mix(0.25, 1.0, smoothstep(-0.08, 0.12, back.y));
            if (rtAround.w > 0.0) {
              vec3 place = cameraPosition - (vec4(vViewPosition, 0.0) * viewMatrix).xyz;
              seen = mix(seen, rtAroundAt(place, back, 1.0), 1.0 - smoothstep(35.0, 80.0, distance(place, rtAround.xyz)));
            }
            outgoingLight = mix(outgoingLight, seen, gloss * (0.07 + 0.6 * grazing));
          #endif
          #if NUM_DIR_LIGHTS > 0
            outgoingLight += directionalLights[0].color * gloss * 0.35 * pow(max(dot(normal, normalize(directionalLights[0].direction + eye)), 0.0), 120.0);
          #endif
        }
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => (moves ? 'traffic-moves' : 'traffic');
  return m;
}
