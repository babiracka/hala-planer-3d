import { WEATHER_PRESETS } from '../utils/weather';
import { ENV } from '../utils/envState';
import { isInMountains } from './bounds';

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
let inside = false;

/** Every frame, before anything is drawn: sets the fog for where the camera is */
export function applyFog(fog: { near: number; far: number }, near: number, far: number, x: number, z: number, dt: number): void {
  const here = isInMountains(x, z);
  const want = here && WEATHER_PRESETS[ENV.weather].fogFar >= FAIR ? 1 : 0;
  // Arriving is a cut, a change of weather is not
  if (here !== inside) mountainView.open = want;
  else mountainView.open += Math.max(-dt / 6, Math.min(dt / 6, want - mountainView.open));
  inside = here;
  const k = mountainView.open;
  fog.near = near * (1 - k);
  fog.far = k > 0 ? 1 / ((1 - k) / far + k / HAZE) : far;
  mountainView.haze = fog.far;
}
