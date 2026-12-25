import { cityHeightAt } from '../city/cityWorld';

/**
 * The police helicopter of a five-star chase. It keeps above the player and lights them up; as long as its light is on
 * them the police sees them. The light swings after them only so fast, and does not reach under bridges or into car
 * parks: that, or waiting for it to run low on fuel, is how one gets rid of it. Only the player here has it.
 */
export const heli = {
  on: false,
  x: 0, z: 0, y: 0, yaw: 0, pitch: 0, roll: 0, vx: 0, vz: 0,
  /** Where its light meets the ground */
  lx: 0, lz: 0, ly: 0,
  /** The light is on the player */
  sees: false,
  leaving: false,
};

const HEIGHT = 42;
/** It hovers this far to the side of the player (m) */
const ASIDE = 26;
const COMES_FROM = 280;
const TOP = 62;
const PULL = 16;
/** The light: how fast it swings over the ground (m/s), how wide it is, and from how far off it still finds the player (m) */
const SWING = 46;
export const LIGHT_RADIUS = 8;
const FINDS = 45;
/** In the air, and back at the airfield (s) */
const FUEL = 80;
const REFUEL = 45;

let until = 0;
let restUntil = 0;
/** Where the player was last known to be */
const known = { x: 0, z: 0 };

export function resetHeli(): void {
  heli.on = heli.sees = heli.leaving = false;
  until = restUntil = 0;
}

interface Target { x: number; z: number; y: number; vx: number; vz: number }
/** A bridge, a viaduct or the roof of a car park over the player */
const isCovered = (me: Target): boolean => cityHeightAt(me.x, me.z, me.y + 30) > me.y + 3;

/** Every frame. `wanted`: they want it here; `told`: somebody on the ground sees the player. True = it has just come */
export function stepHeli(me: Target, wanted: boolean, told: boolean, now: number, dt: number): boolean {
  let came = false;
  if (!heli.on) {
    if (!wanted || now < restUntil) return false;
    // From behind
    const v = Math.hypot(me.vx, me.vz);
    const [bx, bz] = v > 2 ? [-me.vx / v, -me.vz / v] : [0, 1];
    Object.assign(heli, { on: true, leaving: false, sees: false, x: me.x + bx * COMES_FROM, z: me.z + bz * COMES_FROM, y: me.y + HEIGHT + 25, yaw: Math.atan2(-bx, -bz), pitch: 0, roll: 0, vx: me.vx, vz: me.vz, lx: me.x + bx * 60, lz: me.z + bz * 60, ly: me.y });
    known.x = me.x;
    known.z = me.z;
    until = now + FUEL;
    came = true;
  }
  if (!heli.leaving && (!wanted || now > until)) { heli.leaving = true; restUntil = now + REFUEL; }

  const covered = isCovered(me);
  const off = Math.hypot(me.x - heli.lx, me.z - heli.lz);
  if (told || (!covered && off < FINDS)) { known.x = me.x; known.z = me.z; }
  const lost = known.x !== me.x || known.z !== me.z;

  // Flying: beside the player, with their speed; on its way home straight on
  const v = Math.hypot(heli.vx, heli.vz);
  let [wx, wz] = [0, 0];
  if (heli.leaving) {
    const d = Math.hypot(heli.x - me.x, heli.z - me.z) || 1;
    [wx, wz] = [((heli.x - me.x) / d) * TOP, ((heli.z - me.z) / d) * TOP];
    if (d > COMES_FROM + 40) { heli.on = heli.sees = false; return came; }
  } else {
    const around = now * 0.16;
    const [dx, dz] = [known.x + Math.sin(around) * ASIDE - heli.x, known.z + Math.cos(around) * ASIDE - heli.z];
    wx = dx * 0.9 + (lost ? 0 : me.vx);
    wz = dz * 0.9 + (lost ? 0 : me.vz);
    const w = Math.hypot(wx, wz);
    if (w > TOP) { wx *= TOP / w; wz *= TOP / w; }
  }
  const [ax, az] = [wx - heli.vx, wz - heli.vz];
  const a = Math.hypot(ax, az);
  const k = a > 0 ? Math.min(1, (PULL * dt) / a) : 0;
  heli.vx += ax * k;
  heli.vz += az * k;
  heli.x += heli.vx * dt;
  heli.z += heli.vz * dt;
  heli.y += (me.y + HEIGHT + (heli.leaving ? 30 : 0) - heli.y) * Math.min(1, dt * 0.6);
  // Nose where it flies, or at what it looks for when it hovers
  const to = v > 8 ? Math.atan2(heli.vx, heli.vz) : Math.atan2(known.x - heli.x, known.z - heli.z);
  const turn = Math.atan2(Math.sin(to - heli.yaw), Math.cos(to - heli.yaw));
  const rate = Math.max(-1.4, Math.min(1.4, turn * 1.5));
  heli.yaw += rate * dt;
  const ease = Math.min(1, dt * 2.5);
  heli.pitch += (Math.min(0.32, v * 0.007) - heli.pitch) * ease;
  heli.roll += (-rate * Math.min(1, v / 30) * 0.35 - heli.roll) * ease;

  // The light: after the player, or in circles where they went out of sight
  const [tx, tz] = lost ? [known.x + Math.sin(now * 0.9) * 16, known.z + Math.cos(now * 1.3) * 16] : [me.x + me.vx * 0.2, me.z + me.vz * 0.2];
  const [ox, oz] = [tx - heli.lx, tz - heli.lz];
  const o = Math.hypot(ox, oz);
  const s = o > 0 ? Math.min(1, dt * 5, (SWING * dt) / o) : 0;
  heli.lx += ox * s;
  heli.lz += oz * s;
  heli.ly = cityHeightAt(heli.lx, heli.lz, me.y + (covered ? 30 : 1));
  heli.sees = !heli.leaving && !covered && Math.hypot(me.x - heli.lx, me.z - heli.lz) < LIGHT_RADIUS + 2 && Math.hypot(me.x - heli.x, me.z - heli.z) < 160;
  return came;
}
