import { COURSE_STEP, follow, ZONE_DEPTH, type Course, type CourseSpot } from './courses';
import { CHASE_MAX, LEAD_MAX } from './engine';
import type { Fault, Score } from './types';

/**
 * Points for one run. Each driver's own computer judges its own driver: the leader by the exact motion of the car,
 * the chaser by what is on the chaser's screen, where the leader is a moment behind. So a lag costs nobody points.
 */

export interface Motion { x: number; z: number; rotY: number; vx: number; vz: number }

const DEG = 180 / Math.PI;
/** Slides less than this are plain driving (degrees) */
const DRIFT = 8;
/** An angle this big gets everything */
const FULL_ANGLE = 35;
/** Averages this good get everything: nobody drifts at the full angle from one bend into the opposite one */
const GOOD = 0.75;
const SPUN = 105;
/** Centre of the car this far past the edge of the asphalt is off the track (m) */
const OFF = 1.3;
const clamp = (v: number): number => Math.max(0, Math.min(1, v));

export const speedOf = (m: Motion): number => Math.hypot(m.vx, m.vz);
/** Angle between where the car goes and where it points, in degrees; + = it goes to its left */
export function slipOf(m: Motion): number {
  if (speedOf(m) < 2) return 0;
  const [s, c] = [Math.sin(m.rotY), Math.cos(m.rotY)];
  return Math.atan2(m.vx * c - m.vz * s, m.vx * s + m.vz * c) * DEG;
}

/** Everybody's rules: keep moving, stay on the asphalt, do not spin */
class Rules {
  public readonly at: CourseSpot = { i: -1, s: 0, d: 0 };
  /** Metres made since the last frame */
  public step = 0;
  private time = 0;
  private slow = 0;
  private spun = 0;

  public check(c: Course, m: Motion, dt: number): Fault | null {
    const before = this.at.i < 0 ? null : this.at.s;
    follow(c, m.x, m.z, this.at);
    this.step = before === null ? 0 : Math.max(0, Math.min(5, this.at.s - before));
    this.time += dt;
    if (Math.abs(this.at.d) > c.half + OFF && this.at.s < c.finish) return 'off';
    this.spun = Math.abs(slipOf(m)) > SPUN && speedOf(m) > 3 ? this.spun + dt : 0;
    if (this.spun > 0.15) return 'spin';
    this.slow = this.time > 6 && speedOf(m) < 2 ? this.slow + dt : 0;
    return this.slow > 1.5 ? 'slow' : null;
  }
}

/**
 * Braking the chaser cannot expect: hard, straight, and already slower than the bend ahead asks for. Or crawling.
 * A wide slide slows a car down as much, so nothing counts until it has been over for a moment.
 * The same eye watches both ways: the leader's computer takes points for it, the chaser's one forgives the hit.
 */
class BrakeWatch {
  private last: Array<{ t: number; v: number; slip: number }> = [];
  private t = 0;
  private crawl = 0;
  public on = false;

  public step(c: Course, at: CourseSpot, m: Motion, dt: number): boolean {
    this.t += dt;
    const v = speedOf(m);
    this.last.push({ t: this.t, v, slip: Math.abs(slipOf(m)) });
    while (this.last.length > 2 && this.t - this.last[0].t > 0.35) this.last.shift();
    const first = this.last[0];
    const slowing = this.t - first.t > 0.2 ? (first.v - v) / (this.t - first.t) : 0;
    const pace = c.pace[at.i];
    if (at.s < c.from || at.s > c.finish) return (this.on = false);
    this.crawl = v < pace * 0.35 ? this.crawl + dt : 0;
    return (this.on = (slowing > 6 && v < pace * 0.8 && this.last.every(({ slip }) => slip < 20)) || this.crawl > 1.5);
  }
}

/** Share of the car's width and length that reaches sideways past its centre (m) */
const reach = (c: Course, at: CourseSpot, m: Motion, width: number, length: number): number => {
  const off = m.rotY - Math.atan2(c.tx[at.i], c.tz[at.i]);
  return (Math.abs(Math.sin(off)) * length + Math.abs(Math.cos(off)) * width) / 2;
};

const BRAKE_PENALTY = 20;

export class LeadJudge {
  public score: Score | null = null;
  /** Metres slid over each zone so far, as a share of what is needed */
  public readonly zones: number[];
  /** For the HUD: the last thing points were taken for */
  public note: string | null = null;
  private readonly rules = new Rules();
  private readonly brake = new BrakeWatch();
  private bend = 0;
  private sliding = 0;
  private angle = 0;
  private idle = 0;
  private breaks = 0;
  private began = false;
  /** The last turning point of the angle, to count jerks */
  private top = 0;
  private low = 0;
  private jerks = 0;
  private penalty = 0;
  private quiet = 0;
  /** Somebody has just driven into us: what comes of it is not our fault (s) */
  private pushed = 0;

  public constructor(private readonly c: Course, private readonly width: number, private readonly length: number) {
    this.zones = c.zones.map(() => 0);
  }

  public step(m: Motion, dt: number): void {
    if (this.score) return;
    const { c, rules } = this;
    const fault = rules.check(c, m, dt);
    this.pushed -= dt;
    // Pushed off or round: the points made so far stay
    if (fault && this.pushed > 0) return this.finish();
    if (fault) { this.score = { parts: [0, 0, 0], penalty: 0, fault }; return; }
    const { at, step } = rules;
    const slip = Math.abs(slipOf(m));
    this.quiet -= dt;
    if (this.brake.step(c, at, m, dt) && this.quiet <= 0) {
      this.penalty += BRAKE_PENALTY;
      this.quiet = 3;
      this.note = `Hamowanie na prowadzeniu: −${BRAKE_PENALTY}`;
    }
    if (at.s >= c.from && at.s < c.finish && c.bend[at.i]) {
      this.bend += step;
      if (slip >= DRIFT) {
        this.sliding += step;
        this.angle += step * clamp((slip - DRIFT) / (FULL_ANGLE - DRIFT));
      }
      this.smoothness(slip, dt);
    }
    if (slip >= DRIFT) {
      const edge = reach(c, at, m, this.width, this.length);
      c.zones.forEach((z, i) => {
        if (at.s >= z.from && at.s <= z.to && at.d * z.side + edge >= c.half - ZONE_DEPTH) this.zones[i] = Math.min(1, this.zones[i] + step / ((z.to - z.from) * 0.6));
      });
    }
    if (at.s >= c.finish) this.finish();
  }

  /** The chaser has driven into us */
  public hit(): void {
    this.pushed = this.quiet = 2.5;
  }

  /** Straightening up for longer than a change of direction takes, and jerking the angle without changing direction */
  private smoothness(slip: number, dt: number): void {
    if (slip >= DRIFT) this.began = true;
    const was = this.idle;
    this.idle = this.began && slip < DRIFT ? this.idle + dt : 0;
    if (was < 0.6 && this.idle >= 0.6) this.breaks++;
    if (slip < DRIFT) { this.top = this.low = 0; return; }
    if (slip > this.top && this.low === 0) this.top = slip;
    else if (this.top - slip > 12) this.low = this.low === 0 ? slip : Math.min(this.low, slip);
    if (this.low > 0 && slip - this.low > 12) { this.jerks++; this.top = slip; this.low = 0; }
  }

  private finish(): void {
    const bend = Math.max(1, this.bend);
    // Mistakes weigh less on a course with more bends
    const smooth = clamp(this.sliding / bend / 0.85) * Math.max(0, 1 - (this.breaks * 0.2 + this.jerks * 0.12) * Math.min(1, 150 / bend));
    const line = this.zones.reduce((a, b) => a + b, 0) / this.zones.length;
    this.score = {
      parts: [LEAD_MAX[0] * clamp(this.angle / bend / GOOD), LEAD_MAX[1] * smooth, LEAD_MAX[2] * line].map(Math.round) as Score['parts'],
      penalty: this.penalty, fault: null,
    };
  }
}

/** Bumper to bumper within this is as close as it gets, at the other one it is no pair any more (m) */
const [CLOSE, FAR] = [2.5, 15];
/** The rest of the way of a position over the network, which the game cannot measure (ms) */
const WIRE_MS = 60;

export class ChaseJudge {
  public score: Score | null = null;
  /** From bumper to bumper (m) */
  public gap = 0;
  public note: string | null = null;
  private readonly rules = new Rules();
  private readonly brake = new BrakeWatch();
  private readonly lead: CourseSpot = { i: -1, s: 0, d: 0 };
  /** What the leader did at each sample of the course: place across the track and angle */
  private readonly trail: Array<{ d: number; slip: number } | undefined> = [];
  private w = [0, 0, 0];
  private sum = [0, 0, 0];
  private penalty = 0;
  private quiet = 0;
  private forgive = 0;
  private alone = 0;

  public constructor(private readonly c: Course, private readonly lengths: number) {}

  /** `other` null: not on our screen. `done`: how the leader's run ended, once it has */
  public step(m: Motion, other: Motion | null, dt: number, done: { fault: boolean } | null): void {
    if (this.score) return;
    const { c, rules, lead } = this;
    const fault = rules.check(c, m, dt);
    // The leader made a mistake: the chaser cannot be blamed for what comes right after
    if (done?.fault) return this.finish(true);
    if (fault) { this.score = { parts: [0, 0, 0], penalty: 0, fault }; return; }
    this.quiet -= dt;
    this.forgive -= dt;
    const slip = slipOf(m);
    if (other) {
      const before = lead.i < 0 ? null : lead.s;
      follow(c, other.x, other.z, lead);
      const step = before === null ? 0 : Math.max(0, Math.min(5, lead.s - before));
      const theirs = slipOf(other);
      this.trail[lead.i] = { d: lead.d, slip: theirs };
      if (this.brake.step(c, lead, other, dt)) this.forgive = 1;
      this.gap = Math.max(0, Math.hypot(m.x - other.x, m.z - other.z) - this.lengths / 2);
      if (lead.s >= c.from && lead.s < c.finish && step > 0) {
        // In front of the leader nobody chases
        const ahead = rules.at.s > lead.s + 2;
        if (ahead && this.quiet <= 0) this.note = 'Jesteś przed liderem: puść go';
        this.add(0, step, ahead ? 0 : clamp((FAR - this.gap) / (FAR - CLOSE)));
        if (c.bend[lead.i] && Math.abs(theirs) >= DRIFT) {
          this.add(1, step, Math.abs(slip) >= DRIFT ? 1 - clamp((Math.abs(slip - theirs) - 7) / 28) : 0);
        }
      }
    }
    const { at } = rules;
    const trace = this.trail[at.i] ?? this.trail[at.i - 1] ?? this.trail[at.i + 1];
    if (at.s >= c.from && at.s < c.finish && c.bend[at.i] && rules.step > 0) {
      const line = trace ? 1 - clamp((Math.abs(at.d - trace.d) - 0.8) / 3.7) : 0;
      // The same way at the same place: went into the slide, and over to the other side, where the leader did
      const same = !trace || Math.abs(trace.slip) < DRIFT ? line : Math.abs(slip) >= DRIFT && slip * trace.slip > 0 ? 1 : 0;
      this.add(2, rules.step, (line + same) / 2);
    }
    this.alone = done ? this.alone + dt : 0;
    if (at.s >= c.finish || this.alone > 5) this.finish(false);
  }

  /**
   * We drove into the leader at `speed` m/s. `delay`: how old what we see is (ms). In that time the leader may have
   * lost up to 10 m/s for every second of it without us knowing, so that much is forgiven, and so is a light touch.
   */
  public hit(speed: number, delay: number): void {
    if (this.score || this.quiet > 0 || this.forgive > 0) return;
    const over = speed - 1.2 - Math.min(5, ((delay + WIRE_MS) / 1000) * 10);
    if (over <= 0) return;
    const off = Math.min(30, Math.round(8 + over * 3));
    this.penalty += off;
    this.quiet = 1.2;
    this.note = `Uderzenie w lidera: −${off}`;
  }

  private add(k: 0 | 1 | 2, weight: number, value: number): void {
    this.w[k] += weight;
    this.sum[k] += weight * value;
  }

  private finish(early: boolean): void {
    const share = (k: number, good: number) => (this.w[k] >= 10 * COURSE_STEP ? clamp(this.sum[k] / this.w[k] / good) : early ? 0.5 : 0);
    this.score = {
      parts: [CHASE_MAX[0] * share(0, 0.9), CHASE_MAX[1] * share(1, GOOD), CHASE_MAX[2] * share(2, 0.95)].map(Math.round) as Score['parts'],
      penalty: this.penalty, fault: null,
    };
  }
}
