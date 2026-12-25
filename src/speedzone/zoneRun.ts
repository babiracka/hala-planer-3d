import { showCityNotice } from '../city/cityNotice';
import { starPrize, ZONE_STAR } from '../economy/rewards';
import { earn, isEconomyOn } from '../economy/wallet';
import { leagueResult } from '../league/league';
import { tellZone } from '../police/policeNet';
import { MAX_KMH } from '../utils/speedRecords';
import { headingAt, starsFor, zoneRecords, ZONES, type SpeedZone } from './zones';
import { getZoneView, setZoneView } from './zoneStore';

/** The measuring itself: past the first camera the clock runs, past the last one the average is known */

/** Half of the carriageway at the first camera, from the lane of the traffic (m); the other one begins beyond */
const HALF = 14;
/** This far off the lane one has left the road (m) */
const OFF = 35;
/** Turned round and gone back this far (m) */
const BACK = 60;
/** Further in one frame is not driving (m) */
const JUMP = 60;
const RESULT_TIME = 10;

export interface ZoneCar { driving: boolean; x: number; z: number; car: string }

let run: { zone: SpeedZone; since: number; way: number; piece: number } | null = null;
const last = { x: 0, z: 0, driving: false };
let resultUntil = 0;

const starts = ZONES.map((zone) => {
  const yaw = headingAt(zone, false);
  return { zone, x: zone.x[0], z: zone.z[0], ux: Math.sin(yaw), uz: Math.cos(yaw) };
});

/** Metres done, from the piece of the way we were on; null = off the road */
function follow(r: NonNullable<typeof run>, x: number, z: number): number | null {
  const { zone } = r;
  let best = OFF;
  let way: number | null = null;
  // Only the pieces around: the road may come near itself again elsewhere
  for (let i = Math.max(0, r.piece - 2); i < Math.min(zone.x.length - 1, r.piece + 4); i++) {
    const [dx, dz, l] = [zone.x[i + 1] - zone.x[i], zone.z[i + 1] - zone.z[i], zone.at[i + 1] - zone.at[i]];
    const t = Math.max(0, Math.min(1, ((x - zone.x[i]) * dx + (z - zone.z[i]) * dz) / (l * l || 1)));
    const off = Math.hypot(zone.x[i] + dx * t - x, zone.z[i] + dz * t - z);
    if (off < best) { best = off; way = zone.at[i] + l * t; r.piece = i; }
  }
  return way;
}

function give(why: string): void {
  if (run && why) showCityNotice(why);
  run = null;
  if (getZoneView().run) setZoneView({ run: null });
}

function finish(zone: SpeedZone, seconds: number, car: string, now: number): void {
  run = null;
  const kmh = Math.min(MAX_KMH, Math.round((zone.length / Math.max(1, seconds)) * 36) / 10);
  leagueResult(`zone:${zone.id}`, kmh);
  const before = zoneRecords.ownBest(zone.id);
  if (zoneRecords.add(zone.id, { name: 'Ty', kmh, car, me: true })) tellZone(zone.id, kmh, car);
  const stars = starsFor(zone, kmh);
  const prize = isEconomyOn() ? starPrize(ZONE_STAR, starsFor(zone, before), stars) : 0;
  earn(prize, `Odcinkowy pomiar: ${zone.road}`);
  resultUntil = now + RESULT_TIME;
  setZoneView({ run: null, result: { zone: zone.id, kmh, seconds, stars, before, prize } });
}

/** Every frame; `now` in seconds */
export function stepZones(me: ZoneCar, now: number): void {
  const [x0, z0, drove] = [last.x, last.z, last.driving];
  last.x = me.x;
  last.z = me.z;
  last.driving = me.driving;
  if (resultUntil && now > resultUntil) { resultUntil = 0; setZoneView({ result: null }); }
  if (!me.driving) { if (run) give('Pomiar przerwany'); return; }
  const moved = Math.hypot(me.x - x0, me.z - z0);
  if (!drove || moved > JUMP) { if (run) give('Pomiar przerwany'); return; }

  if (run) {
    const way = follow(run, me.x, me.z);
    if (way === null) { give('Pomiar przerwany: poza drogą'); return; }
    if (way < run.way - BACK) { give('Pomiar przerwany: zawrócono'); return; }
    run.way = Math.max(run.way, way);
    const { zone, since } = run;
    const seconds = now - since;
    if (way >= zone.length - 0.5) { finish(zone, seconds, me.car, now); return; }
    const avg = seconds > 1 ? Math.min(MAX_KMH, Math.round((run.way / seconds) * 3.6)) : 0;
    const done = Math.floor((run.way / zone.length) * 100);
    const left = Math.ceil((zone.length - run.way) / 100);
    const shown = getZoneView().run;
    if (!shown || shown.zone !== zone.id || shown.avg !== avg || shown.done !== done || shown.left !== left) setZoneView({ run: { zone: zone.id, avg, done, left } });
    return;
  }
  if (!moved) return;
  for (const s of starts) {
    if (Math.abs(s.x - me.x) > JUMP || Math.abs(s.z - me.z) > JUMP) continue;
    const a = (x0 - s.x) * s.ux + (z0 - s.z) * s.uz;
    const b = (me.x - s.x) * s.ux + (me.z - s.z) * s.uz;
    // In the direction of the lane only
    if (a >= 0 || b < 0 || b - a < moved * 0.5 || Math.abs((me.x - s.x) * s.uz - (me.z - s.z) * s.ux) > HALF) continue;
    run = { zone: s.zone, since: now, way: 0, piece: 0 };
    resultUntil = 0;
    setZoneView({ run: { zone: s.zone.id, avg: 0, done: 0, left: Math.ceil(s.zone.length / 100) }, result: null });
    return;
  }
}

/** Left the car's world: the planner, another map */
export const stopZones = (): void => { last.driving = false; give(''); };
