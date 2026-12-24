import type { SampleTiming } from './netCodec';
import { TIER_INTERVAL_MS } from './netTiers';

/**
 * Smooth motion out of positions that arrive 30, 10 or 2 times a second.
 *
 * Samples are kept with the sender's time and played back a little late, so that there is usually a next one
 * to head for. How late depends on how far apart they come and how unevenly they arrive. When the next one
 * is missing, the motion carries on for a moment.
 */

export interface Motion {
  x: number;
  y: number;
  z: number;
  rotY: number;
  /** Steering of a car, pitch of a head */
  aux: number;
  vx: number;
  vz: number;
}

interface Sample extends Motion {
  /** Sender's time (ms), unwrapped */
  at: number;
  jump: number;
}

const MAX_SAMPLES = 48;
/** Without a new sample the motion goes on this long, then stops (ms) */
const EXTRAPOLATE_MS = 250;
/** Silent for longer than this: whatever comes next is a new beginning (ms) */
const RESTART_MS = 10_000;
/** After a break this long the sender's clock is compared with ours: a reloaded page starts it anew (ms) */
const CLOCK_CHECK_MS = 1000;
const MAX_GAP_MS = 1200;
const MAX_JITTER_MS = 150;
/** The playback clock runs at most this much faster or slower while the delay changes */
const SLEW = 0.15;
/** A longer frame (the tab was hidden) or a larger lag is skipped instead of being caught up with (ms) */
const SKIP_FRAME_MS = 300;
const SKIP_LAG_MS = 2500;
/** A correction larger than this is not worth gliding over (m) */
const MAX_GLIDE = 15;

const turn = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export class Playback {
  /** The pose to draw, updated by `step` */
  public readonly out: Motion = { x: 0, y: 0, z: 0, rotY: 0, aux: 0, vx: 0, vz: 0 };

  private samples: Sample[] = [];
  private arrivedAt = 0;
  /** Our clock minus the sender's, for the quickest packets */
  private offset = 0;
  private jitter = 0;
  /** Measured time between samples; the tier alone would miss a sender in a background tab */
  private gap = 0;
  private delay = 0;
  /** Playback clock, sender's time */
  private playAt = 0;
  private playing = false;
  /** What is left of the last correction, fading away */
  private err = { x: 0, y: 0, z: 0, rotY: 0 };
  private scratch: Motion = { ...this.out };

  /** How far behind the sender's newest known motion we play (ms), without the time on the wire */
  public get lag(): number { return this.delay; }

  /** `knowsVelocity` false: it is worked out from the samples. Returns false for a late or repeated sample */
  public push(m: Motion, timing: SampleTiming, now: number, knowsVelocity: boolean): boolean {
    const silent = now - this.arrivedAt;
    let last: Sample | undefined = this.samples[this.samples.length - 1];
    if (last && (silent > RESTART_MS ||
      (silent > CLOCK_CHECK_MS && Math.abs(((timing.t - last.at) & 0xffff) - silent) > CLOCK_CHECK_MS))) {
      this.reset();
      last = undefined;
    }
    if (!last) {
      this.samples.push({ ...m, at: timing.t, jump: timing.jump });
      this.offset = now - timing.t;
      this.arrivedAt = now;
      this.jitter = 20;
      this.gap = TIER_INTERVAL_MS[timing.tier];
      this.delay = this.gap + this.jitter;
      Object.assign(this.out, m);
      return true;
    }
    const step = (timing.t - last.at) & 0xffff;
    if (step === 0 || step >= 0x8000) return false;
    const at = last.at + step;
    this.arrivedAt = now;

    const late = now - at - this.offset;
    // Slowly forget the quickest packet: clocks drift and routes change
    this.offset += late < 0 ? late : Math.min(late, 200) * 0.01;
    this.jitter = Math.min(MAX_JITTER_MS, Math.max(late, this.jitter * 0.98, 5));
    this.gap += (Math.min(step, MAX_GAP_MS) - this.gap) * 0.3;
    this.delay = Math.max(TIER_INTERVAL_MS[timing.tier], this.gap) + this.jitter;

    const jumped = timing.jump !== last.jump;
    const sample: Sample = { ...m, at, jump: timing.jump };
    if (!knowsVelocity) {
      const k = jumped || step > MAX_GAP_MS ? 0 : 1000 / step;
      sample.vx = (m.x - last.x) * k;
      sample.vz = (m.z - last.z) * k;
    }
    const s = this.scratch;
    if (this.playing) {
      this.sample(this.playAt, s);
      const { x, y, z, rotY } = s;
      this.samples.push(sample);
      this.sample(this.playAt, s);
      const e = this.err;
      // What was guessed ahead turns out a little different: glide over
      if (Math.hypot(x - s.x, z - s.z) < MAX_GLIDE) {
        e.x += x - s.x;
        e.y += y - s.y;
        e.z += z - s.z;
        e.rotY += turn(s.rotY, rotY);
      }
    } else {
      this.samples.push(sample);
    }
    while (this.samples.length > 2 && (this.samples.length > MAX_SAMPLES || this.samples[1].at < this.playAt)) this.samples.shift();
    return true;
  }

  /** Once per frame; `dt` = real frame time (s) */
  public step(now: number, dt: number): void {
    if (!this.samples.length) return;
    const ms = dt * 1000;
    const target = now - this.offset - this.delay;
    const lag = target - (this.playAt + ms);
    const e = this.err;
    if (!this.playing || ms > SKIP_FRAME_MS || Math.abs(lag) > SKIP_LAG_MS) {
      this.playing = true;
      this.playAt = target;
      e.x = e.y = e.z = e.rotY = 0;
    } else {
      this.playAt += ms + Math.max(-SLEW * ms, Math.min(SLEW * ms, lag * Math.min(1, dt * 4)));
    }
    const o = this.out;
    if (this.sample(this.playAt, o)) e.x = e.y = e.z = e.rotY = 0;
    const k = Math.exp(-9 * dt);
    e.x *= k;
    e.y *= k;
    e.z *= k;
    e.rotY *= k;
    o.x += e.x;
    o.y += e.y;
    o.z += e.z;
    o.rotY += e.rotY;
  }

  private reset(): void {
    this.samples.length = 0;
    this.playing = false;
    this.err.x = this.err.y = this.err.z = this.err.rotY = 0;
  }

  /** Pose at `at` (sender's time). Returns true while waiting for a teleport: nothing is smoothed over it */
  private sample(at: number, o: Motion): boolean {
    const list = this.samples;
    const n = list.length;
    let i = n - 1;
    while (i > 0 && list[i].at > at) i--;
    const a = list[i];
    const b = list[i + 1];
    o.y = a.y;
    o.aux = a.aux;
    if (at <= a.at || (b && b.jump !== a.jump)) {
      o.x = a.x;
      o.z = a.z;
      o.rotY = a.rotY;
      o.vx = a.vx;
      o.vz = a.vz;
      return Boolean(b && b.jump !== a.jump);
    }
    if (!b) {
      const ahead = Math.min(at - a.at, EXTRAPOLATE_MS);
      const before = list[i - 1];
      const spin = before && before.jump === a.jump ? turn(before.rotY, a.rotY) / Math.max(20, a.at - before.at) : 0;
      o.x = a.x + (a.vx * ahead) / 1000;
      o.z = a.z + (a.vz * ahead) / 1000;
      o.rotY = a.rotY + Math.max(-0.004, Math.min(0.004, spin)) * Math.min(ahead, 100);
      o.vx = a.vx;
      o.vz = a.vz;
      return false;
    }
    // Cubic through both places with both speeds: a bend stays round even at 2 samples a second
    const span = b.at - a.at;
    const u = (at - a.at) / span;
    const s = span / 1000;
    const u2 = u * u;
    const u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1;
    const h10 = (u3 - 2 * u2 + u) * s;
    const h01 = 1 - h00;
    const h11 = (u3 - u2) * s;
    o.x = h00 * a.x + h10 * a.vx + h01 * b.x + h11 * b.vx;
    o.z = h00 * a.z + h10 * a.vz + h01 * b.z + h11 * b.vz;
    o.y = a.y + (b.y - a.y) * u;
    o.aux = a.aux + (b.aux - a.aux) * u;
    o.rotY = a.rotY + turn(a.rotY, b.rotY) * u;
    o.vx = a.vx + (b.vx - a.vx) * u;
    o.vz = a.vz + (b.vz - a.vz) * u;
    return false;
  }
}
