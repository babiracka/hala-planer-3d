import * as THREE from 'three';
import type { DriftCarState } from './driftPhysics';
import { getGroundY } from './geometry';
import { renderOrigin } from './renderOrigin';
import { Surface } from './surfaces';

/**
 * Sparks, water spray, thrown snow and leaves of all cars: one ring buffer of fixed size, one draw call
 * (CarParticles.tsx draws it). A particle is written once, when it is born; its flight is worked out in the
 * vertex shader, so living particles cost no CPU. When the ring is full the oldest makes room.
 */
export const Particle = { Spark: 0, Mist: 1, SnowPuff: 2, Leaf: 3, Drop: 4, SnowClod: 5 } as const;
export type ParticleKind = (typeof Particle)[keyof typeof Particle];

export const MAX_PARTICLES = 640;
/** start xyz (from renderOrigin) + birth, velocity xyz + life, kind + size + ground y + opacity */
const STRIDE = 12;

const data = new Float32Array(MAX_PARTICLES * STRIDE);
export const particleBuffer = new THREE.InstancedInterleavedBuffer(data, STRIDE);
particleBuffer.setUsage(THREE.DynamicDrawUsage);

const T0 = performance.now();
/** Seconds since start: small enough to stay exact in a 32-bit float */
export const particleNow = (): number => (performance.now() - T0) / 1000;

/** Set by CarParticles: share of the particles this device gets (0 = none) and slots in use */
export const particleBudget = { amount: 0, slots: MAX_PARTICLES };

let cursor = 0;
let used = 0;
let allDeadAt = 0;

/** Instances to draw now, 0 when nothing is in the air */
export function liveParticleSlots(now: number): number {
  if (now > allDeadAt) {
    cursor = 0;
    used = 0;
  }
  return used;
}

export function spawnParticle(
  kind: ParticleKind,
  x: number, y: number, z: number,
  vx: number, vy: number, vz: number,
  life: number, size: number, groundY: number, opacity: number
): void {
  const now = particleNow();
  if (cursor >= particleBudget.slots) cursor = 0;
  const o = cursor * STRIDE;
  data[o] = x - renderOrigin.x;
  data[o + 1] = y;
  data[o + 2] = z - renderOrigin.z;
  data[o + 3] = now;
  data[o + 4] = vx;
  data[o + 5] = vy;
  data[o + 6] = vz;
  data[o + 7] = life;
  data[o + 8] = kind;
  data[o + 9] = size;
  data[o + 10] = groundY;
  data[o + 11] = opacity;
  particleBuffer.addUpdateRange(o, STRIDE);
  particleBuffer.needsUpdate = true;
  cursor++;
  if (cursor > used) used = cursor;
  allDeadAt = Math.max(allDeadAt, now + life);
}

/** Everything in the air is gone: the player has been moved to another region */
export function clearParticles(): void {
  allDeadAt = 0;
  for (let o = 7; o < data.length; o += STRIDE) data[o] = 1e-6;
  particleBuffer.clearUpdateRanges();
  particleBuffer.needsUpdate = true;
}

const spread = (r: number): number => (Math.random() - 0.5) * 2 * r;
/** A whole number that is `n` on average */
const roll = (n: number): number => Math.floor(n + Math.random());

/** `n` sparks where a car touches something; (dirX, dirZ) points from the car's middle to the contact */
export function emitSparks(
  n: number, power: number,
  x: number, z: number, rotY: number, groundY: number, width: number, length: number,
  dirX: number, dirZ: number, vx: number, vz: number
): void {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  const lx = dirX * c - dirZ * s;
  const lz = dirX * s + dirZ * c;
  const reach = Math.min((width * 0.5) / Math.max(Math.abs(lx), 1e-3), (length * 0.5) / Math.max(Math.abs(lz), 1e-3));
  // Side against a wall: anywhere along the side; nose or tail: anywhere across it
  const side = Math.abs(lx) * length > Math.abs(lz) * width;
  for (let i = 0; i < n; i++) {
    const px = side ? lx * reach : lx * reach + spread(width * 0.3);
    const pz = side ? lz * reach + spread(length * 0.3) : lz * reach;
    // Out of the gap: up and along the surface, only a little back (that way is the car's own body)
    const back = 0.2 + Math.random() * 0.8;
    const along = spread(1.5 + power * 0.25);
    const keep = 0.25 + Math.random() * 0.45;
    spawnParticle(
      Particle.Spark,
      x + px * c + pz * s, groundY + 0.25 + Math.random() * 0.4, z - px * s + pz * c,
      vx * keep - dirX * back - dirZ * along, 1 + Math.random() * (2.4 + power * 0.26), vz * keep - dirZ * back + dirX * along,
      0.3 + Math.random() * 0.6, 0.017 + Math.random() * 0.016, groundY, 1
    );
  }
}

/** Impact our own car was in last: it must not spark again when it comes back through the damage model */
export const ownHit = { at: -10, otherId: null as string | null };
let hitSpeed = 0;
let scrape = 0;

/** After every physics step of the driven car: sparks of a hit (by its force) and of scraping along something */
export function sparkOwnContact(ds: DriftCarState, preVx: number, preVz: number, width: number, length: number, dt: number): void {
  if (!ds.colliding || !(ds.impactSpeed > 0) || particleBudget.amount <= 0) return;
  // Tyre walls and plastic barrels do not spark
  if (ds.impactKind === 'tire' || ds.impactKind === 'barrel') return;
  const now = particleNow();
  const metal = (ds.impactKind === 'metal' ? 1 : 0.75) * particleBudget.amount;
  const { impactSpeed, impactDirX: dx, impactDirZ: dz } = ds;
  let n = 0;
  if (impactSpeed > 1.5 && (now - ownHit.at > 0.2 || impactSpeed > hitSpeed * 1.4)) {
    ownHit.at = now;
    ownHit.otherId = ds.impactOtherId;
    hitSpeed = impactSpeed;
    n = roll(Math.min(90, 4 + impactSpeed * 7) * metal);
  }
  const along = Math.abs(preVz * dx - preVx * dz);
  if (along > 2.5) {
    scrape += Math.min(110, along * 9) * metal * dt;
    const whole = Math.floor(scrape);
    scrape -= whole;
    n += whole;
  }
  if (n > 0) emitSparks(n, impactSpeed, ds.x, ds.z, ds.rotY, getGroundY(ds.x, ds.z), width, length, dx, dz, preVx, preVz);
}

let underScrape = 0;

/** A slammed car drags its belly over kerbs and bumps: sparks from under it, no damage */
export function sparkUnderbody(ds: DriftCarState, width: number, length: number, dt: number): void {
  const speed = Math.hypot(ds.vx, ds.vz);
  if (speed < 2 || particleBudget.amount <= 0) return;
  const kerb = ds.wheelSurfaces.includes(Surface.Kerb);
  // Only a jolt from the road moves the body this fast, braking and cornering do not
  if (!kerb && Math.abs(ds.heaveVel) < 0.2) return;
  underScrape += Math.min(60, speed * 6) * particleBudget.amount * dt;
  const n = Math.floor(underScrape);
  underScrape -= n;
  const c = Math.cos(ds.rotY);
  const s = Math.sin(ds.rotY);
  const groundY = getGroundY(ds.x, ds.z);
  for (let i = 0; i < n; i++) {
    const px = spread(width * 0.4);
    const pz = spread(length * 0.45);
    spawnParticle(
      Particle.Spark,
      ds.x + px * c + pz * s, groundY + 0.03, ds.z - px * s + pz * c,
      ds.vx * 0.3 + spread(0.6), 0.4 + Math.random(), ds.vz * 0.3 + spread(0.6),
      0.25 + Math.random() * 0.35, 0.014 + Math.random() * 0.012, groundY, 1
    );
  }
}
