import type * as THREE from 'three';
import { HALL_ELEVATION } from '../utils/geometry';
import { getGraphics } from '../utils/graphicsSettings';
import { LAMP_COLOR, LAMP_POS, LAMP_RANGE, MAX_LAMPS, NIGHT_PARAMS } from '../utils/nightLight';
import { renderOrigin } from '../utils/renderOrigin';
import { LAMP_SIZE } from './lampFormat';
import { lamps as posts } from './lampPosts';
import { MILL, millLights } from './landmarks/millPlan';
import { STREET_LAMP_RGB } from '../utils/palette';

/** Picks the lamps nearest to the eye for the shaders (utils/nightLight.ts), once per frame */
export interface LampLight { x: number; y: number; z: number; /** Over its foot (m) */ height: number; range: number; rgb: readonly [number, number, number] }

/** Farthest that anything is lit by them (m) */
const REACH = 80;
/** The list of candidates is made afresh after this much way (m) */
const MOVE = 10;
const AROUND = REACH + LAMP_RANGE + MOVE;

/** By kind (lampFormat.ts): linear colour x strength straight below, range (m) */
const KINDS: ReadonlyArray<Pick<LampLight, 'range' | 'rgb'>> = [
  { range: 20, rgb: STREET_LAMP_RGB[0] },
  { range: LAMP_RANGE, rgb: STREET_LAMP_RGB[1] },
  { range: 13, rgb: STREET_LAMP_RGB[2] },
];

let near: Array<{ lamp: LampLight; d: number }> = [];
const at = { x: NaN, z: NaN, down: 0, ready: false };

function collect(x: number, z: number, fixed: readonly LampLight[]): void {
  near = [];
  const take = (lamp: LampLight) => { if (Math.hypot(lamp.x - x, lamp.z - z) < AROUND) near.push({ lamp, d: 0 }); };
  fixed.forEach(take);
  for (const [mx, mz] of millLights()) take({ x: mx, y: MILL.ground + 11, z: mz, height: 11, ...KINDS[1] });
  if (!posts.ready) return;
  posts.some(x - AROUND, z - AROUND, x + AROUND, z + AROUND, (l, i) => {
    const [px, pz, yaw, kind] = [l[i], l[i + 1], l[i + 3], l[i + 4]];
    if (posts.fallen.size && posts.lean(px, pz, 0)) return false;
    const { height, arm } = LAMP_SIZE[kind];
    take({ x: px + Math.sin(yaw) * arm, y: l[i + 2] - HALL_ELEVATION + height, z: pz + Math.cos(yaw) * arm, height, ...KINDS[kind] });
    return false;
  });
}

export function updateLampLight(camera: THREE.Camera, level: number, fixed: readonly LampLight[]): void {
  NIGHT_PARAMS[1] = 0;
  NIGHT_PARAMS[3] = level;
  if (level <= 0.02 || MAX_LAMPS < 2 || getGraphics().shadows === 'off') return;
  const { x, y, z } = camera.position;
  if (!(Math.hypot(x - at.x, z - at.z) < MOVE) || at.down !== posts.fallen.size || at.ready !== posts.ready) {
    collect(x, z, fixed);
    Object.assign(at, { x, z, down: posts.fallen.size, ready: posts.ready });
  }
  for (const n of near) n.d = Math.hypot(n.lamp.x - x, n.lamp.y - y, n.lamp.z - z);
  near.sort((a, b) => a.d - b.d);
  const count = Math.min(MAX_LAMPS, near.length);
  // As far as no lamp that was left out could shine
  NIGHT_PARAMS[0] = Math.max(1, Math.min(REACH, near.length > count ? near[count].d - LAMP_RANGE : REACH));
  NIGHT_PARAMS[1] = count;
  for (let i = 0; i < count; i++) {
    const { lamp } = near[i];
    LAMP_POS.set([lamp.x - renderOrigin.x, lamp.y, lamp.z - renderOrigin.z, lamp.range], i * 4);
    LAMP_COLOR.set([...lamp.rgb, lamp.height], i * 4);
  }
}
