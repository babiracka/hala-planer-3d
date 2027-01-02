import * as THREE from 'three';

/**
 * Light from inside a lamp: every lens gets a bulb some way behind its glass, and the shader works out how close
 * to it one looks through each pixel. The bright spot therefore sits deep in the lamp and moves as one walks past.
 */

/** Cell of the grid that tells separate lenses apart (m): a narrower gap makes one lens */
const CELL = 0.012;
/** Smaller bits than this (half size, m) still get a spot one can see */
const MIN_REACH = 0.02;

const _ab = new THREE.Vector3();
const _ac = new THREE.Vector3();
/** Of the triangle whose nine numbers start at `o` */
export function triangleArea(p: ArrayLike<number>, o: number): number {
  _ab.set(p[o + 3] - p[o], p[o + 4] - p[o + 1], p[o + 5] - p[o + 2]);
  _ac.set(p[o + 6] - p[o], p[o + 7] - p[o + 1], p[o + 8] - p[o + 2]);
  return _ab.cross(_ac).length() / 2;
}

export interface Lens {
  bulb: THREE.Vector3;
  /** Half the width and height of the glass */
  reach: [number, number];
  /** Share of the lamp's surface, for averages */
  area: number;
}

/**
 * Split the triangles of one lamp (9 numbers each) into lenses that do not touch, as seen from the front or back.
 * `back` = which way is into the lamp: -1 for headlights, 1 for tail lights. `of` = lens of every triangle.
 */
export function findLenses(pos: ArrayLike<number>, back: number): { lenses: Lens[]; of: number[] } {
  const count = pos.length / 9;
  const parent = Array.from({ length: count }, (_, i) => i);
  const root = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const cells = new Map<number, number>();
  for (let t = 0; t < count; t++) {
    const o = t * 9;
    const x0 = Math.floor(Math.min(pos[o], pos[o + 3], pos[o + 6]) / CELL);
    const x1 = Math.floor(Math.max(pos[o], pos[o + 3], pos[o + 6]) / CELL);
    const y0 = Math.floor(Math.min(pos[o + 1], pos[o + 4], pos[o + 7]) / CELL);
    const y1 = Math.floor(Math.max(pos[o + 1], pos[o + 4], pos[o + 7]) / CELL);
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const key = x * 4096 + y;
        const other = cells.get(key);
        if (other === undefined) cells.set(key, t);
        else parent[root(t)] = root(other);
      }
    }
  }

  const index = new Map<number, number>();
  const boxes: THREE.Box3[] = [];
  const sums: { z: number; area: number }[] = [];
  const of: number[] = [];
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let t = 0; t < count; t++) {
    const r = root(t);
    let i = index.get(r);
    if (i === undefined) {
      index.set(r, (i = boxes.length));
      boxes.push(new THREE.Box3());
      sums.push({ z: 0, area: 0 });
    }
    of.push(i);
    a.fromArray(pos, t * 9);
    b.fromArray(pos, t * 9 + 3);
    c.fromArray(pos, t * 9 + 6);
    boxes[i].expandByPoint(a).expandByPoint(b).expandByPoint(c);
    const z = (a.z + b.z + c.z) / 3;
    const area = triangleArea(pos, t * 9) + 1e-9;
    sums[i].z += z * area;
    sums[i].area += area;
  }
  const lenses = boxes.map((box, i): Lens => {
    const bulb = box.getCenter(new THREE.Vector3());
    const reach: [number, number] = [Math.max(MIN_REACH, (box.max.x - box.min.x) / 2), Math.max(MIN_REACH, (box.max.y - box.min.y) / 2)];
    bulb.z = sums[i].z / sums[i].area + back * (0.02 + 0.7 * Math.min(reach[0], reach[1]));
    return { bulb, reach, area: sums[i].area };
  });
  return { lenses, of };
}

/** Vertex shader: where the eye is in the space of the lamp. `m` = model-view matrix without uneven scale */
export const LAMP_EYE = /* glsl */ `
vec3 lampEye( mat4 m ) {
	return - ( transpose( mat3( m ) ) * m[ 3 ].xyz ) / dot( m[ 0 ].xyz, m[ 0 ].xyz );
}
`;

/** Fragment shader: brightness of the glass at `at`. `spot` = 1 for clear headlights, 0 for coloured lenses, which spread the light */
export const LAMP_GLOW = /* glsl */ `
float lampGlow( vec3 at, vec3 eye, vec3 bulb, vec2 reach, float spot ) {
	// A wide headlight has two bulbs side by side
	float two = spot * step( 1.7, reach.x / reach.y );
	vec3 size = vec3( reach.x * ( 1.0 - 0.5 * two ), reach.y, min( reach.x, reach.y ) );
	vec3 to = bulb - at;
	to.x += two * 0.5 * reach.x * ( to.x > 0.0 ? - 1.0 : 1.0 );
	vec3 past = cross( to / size, normalize( ( at - eye ) / size ) );
	float d2 = dot( past, past );
	return mix( 0.28 + 0.5 * exp( - 1.6 * d2 ) + 0.9 * exp( - 9.0 * d2 ), 0.14 + 0.45 * exp( - 2.2 * d2 ) + 1.3 * exp( - 12.0 * d2 ), spot );
}
`;
