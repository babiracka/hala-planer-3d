import { WEATHER_PRESETS } from '../utils/weather';
import { ENV } from '../utils/envState';
import { mountainDepth } from './bounds';

/**
 * How far one sees in the mountains: in fair weather the wall of fog that hides the edge of the city's tiles gives way
 * to thin haze, and the far terrain (MountainScene.tsx) stands behind. In rain, snow or fog it stays as in the city.
 */
export const mountainView = {
  /** 0 = fog as in the city, 1 = open view */
  open: 0,
  /** Far end of the linear fog = length of the haze (m) */
  haze: 1,
};
const HAZE = 9000;
/** Weather with at least that much sight opens the view (m) */
const FAIR = 400;
/** The view opens gradually over that distance from the edge of the region (m) */
const EDGE = 900;
/** Weather that opens the view, 0..1 */
let fair = 0;
let inside = false;

/** Every frame, before anything is drawn: sets the fog for where the camera is; `closed`: never opens the view */
export function applyFog(fog: { near: number; far: number }, near: number, far: number, x: number, z: number, dt: number, closed: boolean): void {
  const depth = Math.min(1, mountainDepth(x, z) / EDGE);
  const want = WEATHER_PRESETS[ENV.weather].fogFar >= FAIR ? 1 : 0;
  // On arrival it is the weather there is, later it changes slowly
  if (!inside) fair = want;
  else fair += Math.max(-dt / 6, Math.min(dt / 6, want - fair));
  inside = depth > 0;
  const k = mountainView.open = closed ? 0 : fair * depth * depth * (3 - 2 * depth);
  fog.near = near * (1 - k);
  fog.far = k > 0 ? 1 / ((1 - k) / far + k / HAZE) : far;
  mountainView.haze = fog.far;
}
