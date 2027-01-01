import { FIELD_Y, STANDS, TAXI, toWorld } from './plan';
import { hulls } from './obstacles';
import { arrivalWay, departureWay, FINAL, pushWay, Way } from './route';

/**
 * Traffic of the airport: one aircraft to a stand, which leaves, comes back after a while and parks again. With
 * somebody on the airfield nothing takes off or lands: who rolls stops, who comes in climbs away again. Every player
 * sees their own traffic. No three.js here.
 */
type Phase = 'stand' | 'push' | 'taxi' | 'line' | 'takeoff' | 'climb' | 'far' | 'approach' | 'roll' | 'in';

export interface Plane {
  readonly stand: number;
  readonly livery: number;
  phase: Phase;
  /** Metres along its way and the speed (m/s) */
  d: number;
  v: number;
  /** Height of the wheels over the runway, climb (m/s), nose up (rad) */
  h: number;
  vh: number;
  pitch: number;
  /** Seconds left at the stand or out of sight; seconds it has waited before the runway */
  wait: number;
  /** World, and the heading as sin/cos of x/z */
  x: number;
  z: number;
  sin: number;
  cos: number;
  /** 0..1, for the sound */
  thrust: number;
  way: Way;
}

const TAXI_SPEED = 12;
const V1 = 55;
const ROTATE = 70;
const APPROACH = 68;
/** Along the arrival way: where the glide ends in a flare, the wheels touch, the runway is left behind */
const FLARE = 90 - FINAL;
const TOUCH = 550 - FINAL;
const GLIDE = 0.0524;
const EXIT_AT = 1740 - FINAL;
const CLEAR_AT = 2110 - FINAL;
/** Along the departure way, counted back from the corner onto the runway */
const HOLD = 95;
/** An approach closer than this keeps departures off the runway (s on the airfield) */
const NEAR = -3300;
/** Lower than this an aircraft does not wait for the runway to become free */
const DECIDE = 60;

const arrive = STANDS.map((_, i) => arrivalWay(i));
const push = STANDS.map((_, i) => pushWay(i));
const depart = STANDS.map((_, i) => departureWay(i));
/** Straight over the runway, for who does not land after all. Measured as the arrival way */
const over = new Way([[FINAL, 0], [9000, 0]]);
/** Distance at which the departure way meets the runway */
const corner = depart.map((w) => w.length - (9000 - TAXI.west));

const glide = (d: number): number => (d < FLARE ? (FLARE - d) * GLIDE + 12 : d < TOUCH ? (GLIDE / 2 / (TOUCH - FLARE)) * (TOUCH - d) ** 2 : 0);

function plane(stand: number, phase: Phase, wait: number, d = 0): Plane {
  const way = phase === 'approach' ? arrive[stand] : phase === 'taxi' ? depart[stand] : push[stand];
  return { stand, livery: stand % 4, phase, d, v: phase === 'approach' ? APPROACH : 0, h: phase === 'approach' ? glide(d) : 0, vh: 0, pitch: 0, wait, x: 0, z: 0, sin: 0, cos: 1, thrust: 0, way };
}

export class Flights {
  /** Somebody is on the airfield */
  closed = false;
  readonly planes: Plane[] = [
    plane(0, 'stand', 25), plane(1, 'far', 55), plane(2, 'taxi', 0, corner[2] - 330), plane(3, 'approach', 0, 1100), plane(4, 'stand', 95), plane(5, 'far', 130),
  ];
  /** Who has the runway */
  private runway: Plane | null = null;

  constructor() {
    hulls.length = 0;
    for (const p of this.planes) { hulls.push({ x: 0, z: 0, sin: 0, cos: 1, on: false }); this.place(p); }
  }

  /** Long steps are cut up, so that nobody drives through anyone */
  update(dt: number): void {
    for (let left = Math.min(dt, 1); left > 0; left -= 0.1) for (const p of this.planes) this.step(p, Math.min(left, 0.1));
  }

  leave(): void { hulls.length = 0; }

  private start(p: Plane, phase: Phase): void { p.phase = phase; p.wait = 0; }

  private goAround(p: Plane, vh: number): void { p.vh = vh; p.way = over; this.start(p, 'climb'); }

  /** Speed moves towards `to`, `up` and `down` m/s² at most */
  private speed(p: Plane, to: number, dt: number, up = 0.9, down = 2.4): void {
    p.v = p.v < to ? Math.min(to, p.v + up * dt) : Math.max(to, p.v - down * dt);
  }

  /** Speed that still stops after `left` metres */
  private static stop(left: number, brake = 1.2): number { return left <= 0.3 ? 0 : Math.sqrt(2 * brake * left); }

  /** As fast as the bends allow, and behind those ahead */
  private rolling(p: Plane, top: number): number {
    const bend = Math.abs(Math.atan2(Math.sin(p.way.turn(p.d + 30) - p.way.turn(p.d)), Math.cos(p.way.turn(p.d + 30) - p.way.turn(p.d))));
    let v = Math.max(4.5, top - bend * 11);
    for (const o of this.planes) {
      if (o === p || o.h > 2 || o.phase === 'far' || o.phase === 'stand') continue;
      const [dx, dz] = [o.x - p.x, o.z - p.z];
      const ahead = dx * p.sin + dz * p.cos;
      if (ahead > 5 && ahead < 110 && Math.abs(dx * p.cos - dz * p.sin) < 24) v = Math.min(v, Flights.stop(ahead - 58));
    }
    return v;
  }

  private laneClear(p: Plane): boolean {
    const s = STANDS[p.stand][0];
    return !this.planes.some((o) => {
      if (o === p) return false;
      if (o.phase === 'push') return true;
      if (o.phase !== 'in' && o.phase !== 'taxi') return false;
      const [os, oq] = o.way.point(o.d);
      return oq < -140 && os > s - 70 && (o.phase === 'in' || (oq < -250 && os < s + 420));
    });
  }

  private runwayFree(): boolean {
    return !this.runway && !this.planes.some((o) => o.phase === 'approach' && o.d + FINAL > NEAR);
  }

  private step(p: Plane, dt: number): void {
    const i = p.stand;
    const shut = this.closed;
    let pitch = 0;
    switch (p.phase) {
      case 'stand':
        p.v = 0; p.thrust = 0;
        p.wait -= dt;
        if (p.wait <= 0 && !shut && this.laneClear(p)) { p.way = push[i]; p.d = 0; this.start(p, 'push'); }
        break;
      case 'push':
        p.thrust = 0.06;
        this.speed(p, shut ? 0 : Math.min(3, Flights.stop(p.way.length - p.d, 0.5)), dt, 0.4, 1);
        if (p.way.length - p.d < 0.4) { p.way = depart[i]; p.d = 0; p.v = 0; this.start(p, 'taxi'); }
        break;
      case 'taxi': {
        const left = corner[i] - HOLD - p.d;
        this.speed(p, shut ? 0 : Math.min(this.rolling(p, TAXI_SPEED), Flights.stop(left)), dt);
        p.thrust = p.v > 0.5 ? 0.16 : 0.08;
        if (left < 1) { p.wait += dt; if (!shut && this.runwayFree()) { this.runway = p; this.start(p, 'line'); } }
        break;
      }
      case 'line':
        this.speed(p, shut ? 0 : this.rolling(p, 9), dt);
        p.thrust = 0.16;
        if (p.d > corner[i] + 45) this.start(p, 'takeoff');
        break;
      case 'takeoff':
        // Too slow to fly yet: brakes. Faster, there is no way back
        if (shut && p.v < V1) { this.speed(p, 0, dt, 0, 3.4); p.thrust = p.v > 5 ? 0.6 : 0.08; break; }
        this.speed(p, 90, dt, 2.6);
        p.thrust = 1;
        if (p.v > ROTATE) pitch = 0.17;
        if (p.v > ROTATE + 4) { this.start(p, 'climb'); if (this.runway === p) this.runway = null; }
        break;
      case 'climb':
        this.speed(p, 95, dt, 1.4);
        p.vh = Math.min(11, p.vh + 3.2 * dt);
        pitch = 0.2; p.thrust = 0.9;
        if (p.h > 520) { this.start(p, 'far'); p.wait = 30 + Math.random() * 50; }
        break;
      case 'far': {
        p.thrust = 0; p.v = 0; p.vh = 0;
        p.wait -= dt;
        const waiting = this.planes.some((o) => o.phase === 'line' || (o.phase === 'taxi' && o.wait > 25));
        if (p.wait <= 0 && !shut && !waiting
          && !this.planes.some((o) => o.phase === 'approach' || (o.phase === 'roll' && o.d < TOUCH + 400))) { p.way = arrive[i]; p.d = 0; p.v = APPROACH; this.start(p, 'approach'); }
        break;
      }
      case 'approach': {
        this.speed(p, p.d > FLARE ? 62 : APPROACH, dt, 1, 1.2);
        p.thrust = 0.35;
        pitch = p.d > FLARE ? 0.09 : 0.045;
        const low = p.h < DECIDE;
        if (low && p.h > 1.5 && (shut || (this.runway && this.runway !== p))) { if (this.runway === p) this.runway = null; this.goAround(p, -2); break; }
        if (shut && !low) { this.goAround(p, -3.4); break; }
        if (low) this.runway = p;
        p.h = glide(p.d);
        if (p.h < 0.05) this.start(p, 'roll');
        break;
      }
      case 'roll': {
        // Brakes to the speed of the exit, keeps it up to there; off the runway it stops as everyone does
        const off = p.d > CLEAR_AT;
        this.speed(p, off && shut ? 0 : p.d > EXIT_AT ? Math.min(15, this.rolling(p, 15)) : 28, dt, 1, p.v > 30 ? 2.1 : 1.6);
        p.thrust = p.v > 35 ? 0.7 : 0.14;
        if (off) { if (this.runway === p) this.runway = null; this.start(p, 'in'); }
        break;
      }
      case 'in':
        this.speed(p, shut ? 0 : Math.min(this.rolling(p, TAXI_SPEED), Flights.stop(p.way.length - p.d, 0.6)), dt);
        p.thrust = 0.14;
        if (p.way.length - p.d < 0.4) { p.d = 0; p.way = push[i]; this.start(p, 'stand'); p.wait = 50 + Math.random() * 60; }
        break;
    }
    p.d += p.v * dt;
    if (p.phase === 'climb') p.h = Math.max(0, p.h + p.vh * dt);
    else if (p.phase !== 'approach' && p.phase !== 'far') { p.h = 0; p.vh = 0; }
    p.pitch += (pitch - p.pitch) * Math.min(1, dt * 0.9);
    this.place(p);
  }

  private place(p: Plane): void {
    const [x, z] = toWorld(...p.way.point(p.d));
    // Pushed tail first
    const turn = p.way.turn(p.d) + (p.phase === 'push' || p.phase === 'stand' ? Math.PI : 0);
    const [ax, az] = toWorld(Math.cos(turn), Math.sin(turn));
    const [ox, oz] = toWorld(0, 0);
    [p.x, p.z, p.sin, p.cos] = [x, z, ax - ox, az - oz];
    const h = hulls[p.stand];
    if (h) { h.x = x; h.z = z; h.sin = p.sin; h.cos = p.cos; h.on = p.phase !== 'far' && p.h < 3; }
  }
}

/** Height of the airfield over the yard of the hall, for those who draw it */
export const GROUND = FIELD_Y;
