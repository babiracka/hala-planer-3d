import { playerLevel } from '../city/level';
import { lanesNear } from '../police/lanes';
import { signals } from '../traffic/signals';
import { GREEN, lightAt } from '../traffic/signalPlan';
import { forTrafficNear, trafficClock } from '../traffic/trafficSim';

/** Within so many metres it still counts as standing about */
const MOVED = 15;
/** Standing for no reason: a word of warning, then the seekers get to know (s) */
const WARN = 6;
const IDLE = 12;
/** No light is red for that long */
const IDLE_ANYWAY = 75;

let anchor = { x: NaN, z: NaN };
let bare = 0;
let total = 0;
export function resetIdling(): void { anchor = { x: NaN, z: NaN }; bare = total = 0; }

/** Would a driver of the traffic stand here? A red light or somebody in front, and in a lane */
function hasReason(x: number, z: number, yaw: number): boolean {
  const y = playerLevel.y;
  const [ux, uz] = [Math.sin(yaw), Math.cos(yaw)];
  if (!lanesNear(x, z, y, 3.2).some((l) => l.ux * ux + l.uz * uz > 0.6)) return false;
  let blocked = false;
  forTrafficNear(x, z, 16, (c) => {
    const [dx, dz] = [c.x - x, c.z - z];
    const ahead = dx * ux + dz * uz;
    if (ahead > 2 && ahead < 14 && Math.abs(dx * uz - dz * ux) < 2.4) blocked = true;
  });
  if (blocked) return true;
  const data = signals();
  return !!data && data.lines.some((l) => {
    const [dx, dz] = [l.x - x, l.z - z];
    const ahead = dx * ux + dz * uz;
    return ahead > -2 && ahead < 30 && Math.abs(dx * uz - dz * ux) < l.half + 4 && Math.abs(l.y - y) < 4 && Math.sin(l.yaw) * ux + Math.cos(l.yaw) * uz > 0.6
      && lightAt(data.junctions[l.junction], l.group, trafficClock()) !== GREEN;
  });
}

/** Every now and then with the time since; what to make of it */
export function stepIdling(x: number, z: number, yaw: number, dt: number): 'fine' | 'warn' | 'idle' {
  if (!(Math.hypot(x - anchor.x, z - anchor.z) < MOVED)) { resetIdling(); anchor = { x, z }; return 'fine'; }
  total += dt;
  if (!hasReason(x, z, yaw)) bare += dt;
  return bare > IDLE || total > IDLE_ANYWAY ? 'idle' : bare > WARN ? 'warn' : 'fine';
}

/** How fast the cars of the traffic may go here (km/h), or null */
export const limitHere = (x: number, z: number, yaw: number): number | null =>
  lanesNear(x, z, playerLevel.y, 6).find((l) => l.ux * Math.sin(yaw) + l.uz * Math.cos(yaw) > 0.5)?.limit ?? null;
