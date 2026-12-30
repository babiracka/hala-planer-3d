import type { CarStatePacket } from './multiplayer';
import type { NetTier } from './netTiers';
import { GESTURES } from './playerMoves';
import type { PlayerMode, PlayerPose } from './playerPresence';

/**
 * Positions on the wire: a packet is a row of entries, each a car (~35 bytes) or a person (~20).
 *
 * What hardly ever changes (peer id, nick, car id) is not in here: the reliable roster tells who has which
 * slot and drives what. `tag` is a short hash of the car id, so that a late packet never moves another car.
 */

/** When a sample was taken and how it follows the previous one; see netPlayback.ts */
export interface SampleTiming {
  /** Sender's clock (ms) modulo 65536 */
  t: number;
  /** Counter (modulo 4) of the sender's teleports: a change means "appear there", not "travel there" */
  jump: number;
  tier: NetTier;
}

export type CarFields = Omit<CarStatePacket, 'type' | 'peerId' | 'carId'>;
export type PoseFields = Omit<PlayerPose, 'peerId'>;

interface EntryBase extends SampleTiming {
  slot: number;
  /** This entry alone, to be passed on as it is */
  bytes: Uint8Array<ArrayBuffer>;
}
export type NetEntry =
  | (EntryBase & { kind: 'car'; tag: number; car: CarFields })
  | (EntryBase & { kind: 'pose'; pose: PoseFields });

const TAU = Math.PI * 2;
const MODES: readonly PlayerMode[] = ['walk', 'drive', 'plan'];

const DRIFT = 1;
const SLIP = 2;
const HEIGHT = 4;
/** Trailer behind this very car / behind another one (Bogdan's shuttle) */
const RIG_OWN = 8;
const RIG_OTHER = 16;
const LIMITER = 32;
const CROUCH = 4;
const EMOTE = 8;
/** On foot in the mountains: 16 bits of centimetres end at 327 m, so `y` counts from HIGH_FROM */
const HIGH = 16;
const HIGH_FROM = 600;

const scratch = new DataView(new ArrayBuffer(256));
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

const angle = (a: number) => Math.round((a / TAU) * 65536) & 0xffff;
const unangle = (v: number) => (v / 65536) * TAU;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v || 0));
const unit = (v: number) => Math.round(clamp(v, 0, 1) * 255);
const int16 = (v: number) => Math.round(clamp(v, -32767, 32767));
const mm = (v: number) => Math.round(v * 1000);

export function carTag(carId: string): number {
  let h = 2166136261;
  for (let i = 0; i < carId.length; i++) h = Math.imul(h ^ carId.charCodeAt(i), 16777619);
  return (h ^ (h >>> 8) ^ (h >>> 16) ^ (h >>> 24)) & 0xff;
}

/** Whom an entry is about and how often it comes: filled in by the host for each recipient */
export function stampEntry(bytes: Uint8Array, slot: number, tier: NetTier): void {
  bytes[0] = (bytes[0] & 0x80) | (tier << 5);
  bytes[bytes.length - 1] = slot;
}

/** One more byte at the end: the slot, for stampEntry */
const cut = (length: number) => new Uint8Array(scratch.buffer.slice(0, length + 1));

export function encodeCar(carId: string, s: CarFields, t: number, jump: number): Uint8Array<ArrayBuffer> {
  const v = scratch;
  const w = s.wheelSlip;
  const slip = s.rearWheelSlip > 0.004 || s.frontWheelSlip > 0.004 || Boolean(w?.some((n) => n > 0.004));
  const rigOwn = s.rig?.[0] === carId;
  v.setUint8(0, 0);
  v.setUint8(1,
    (s.isDrifting ? DRIFT : 0) | (slip ? SLIP : 0) | (s.y !== undefined ? HEIGHT : 0) |
    (s.rig ? (rigOwn ? RIG_OWN : RIG_OTHER) : 0) | (s.engine?.[3] ? LIMITER : 0) | ((jump & 3) << 6));
  v.setUint16(2, t & 0xffff);
  v.setInt32(4, mm(s.x));
  v.setInt32(8, mm(s.z));
  v.setUint16(12, angle(s.rotY));
  v.setInt16(14, int16(s.steer * 10000));
  v.setInt16(16, int16(s.vx * 100));
  v.setInt16(18, int16(s.vz * 100));
  v.setUint8(20, carTag(carId));
  v.setUint8(21, (s.lights ?? 0) | ((s.popups ?? 0) << 2));
  const [gear, rpm, load, , pops] = s.engine ?? [0, 0, 0];
  v.setUint16(22, ((clamp(gear, -1, 8) + 1) << 12) | Math.round(clamp(rpm, 0, 12000) / 4));
  v.setUint8(24, unit(load));
  v.setUint8(25, pops ?? 0);
  let at = 26;
  if (slip) {
    v.setUint8(at, unit(s.rearWheelSlip));
    v.setUint8(at + 1, unit(s.frontWheelSlip));
    for (let i = 0; i < 4; i++) v.setUint8(at + 2 + i, unit(w?.[i] ?? 0));
    at += 6;
  }
  if (s.y !== undefined) {
    v.setInt16(at, int16(s.y * 10));
    at += 2;
  }
  if (s.rig) {
    v.setUint16(at, angle(s.rig[4]));
    at += 2;
    if (!rigOwn) {
      const id = textEncoder.encode(s.rig[0]).subarray(0, 100);
      v.setInt32(at, mm(s.rig[1]));
      v.setInt32(at + 4, mm(s.rig[2]));
      v.setUint16(at + 8, angle(s.rig[3]));
      v.setUint8(at + 10, id.length);
      new Uint8Array(v.buffer).set(id, at + 11);
      at += 11 + id.length;
    }
  }
  return cut(at);
}

export function encodePose(p: PoseFields, t: number, jump: number): Uint8Array<ArrayBuffer> {
  const v = scratch;
  const emote = p.emote ? GESTURES.findIndex((g) => g.id === p.emote) : -1;
  v.setUint8(0, 0x80);
  const y = p.y ?? 0;
  const high = y > 300;
  v.setUint8(1, MODES.indexOf(p.mode) | (p.crouch ? CROUCH : 0) | (high ? HIGH : 0) | (emote >= 0 ? EMOTE : 0) | ((jump & 3) << 6));
  v.setUint16(2, t & 0xffff);
  v.setInt32(4, mm(p.x));
  v.setInt32(8, mm(p.z));
  v.setInt16(12, int16((high ? y - HIGH_FROM : y) * 100));
  v.setUint16(14, angle(p.rotY));
  v.setInt8(16, Math.round(clamp((p.pitch ?? 0) / (Math.PI / 2), -1, 1) * 127));
  v.setUint16(17, Math.round(clamp(p.speed ?? 0, 0, 600) * 100));
  v.setUint8(19, p.jump ?? 0);
  if (emote < 0) return cut(20);
  v.setUint8(20, emote);
  v.setUint16(21, Math.round(clamp(p.emoteT ?? 0, 0, 65535)));
  return cut(23);
}

/** Untrusted packet -> its entries. A broken one ends the list, whatever was read before it stays */
export function decodeEntries(raw: ArrayBuffer | ArrayBufferView): NetEntry[] {
  const all = ArrayBuffer.isView(raw) ? new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength) : new Uint8Array(raw);
  const v = new DataView(all.buffer, all.byteOffset, all.byteLength);
  const out: NetEntry[] = [];
  let at = 0;
  try {
    while (at < all.length && out.length < 256) {
      const from = at;
      const head = v.getUint8(at);
      const flags = v.getUint8(at + 1);
      const base = {
        tier: Math.min(2, (head >> 5) & 3) as NetTier,
        t: v.getUint16(at + 2),
        jump: flags >> 6,
      };
      const x = v.getInt32(at + 4) / 1000;
      const z = v.getInt32(at + 8) / 1000;
      if (head & 0x80) {
        const pose: PoseFields = {
          x, z,
          y: v.getInt16(at + 12) / 100 + (flags & HIGH ? HIGH_FROM : 0),
          rotY: unangle(v.getUint16(at + 14)),
          pitch: (v.getInt8(at + 16) / 127) * (Math.PI / 2),
          mode: MODES[flags & 3] ?? 'walk',
          speed: v.getUint16(at + 17) / 100,
          t: base.t,
          jump: v.getUint8(at + 19),
        };
        if (flags & CROUCH) pose.crouch = true;
        at += 20;
        if (flags & EMOTE) {
          pose.emote = GESTURES[v.getUint8(at)]?.id;
          pose.emoteT = v.getUint16(at + 1);
          at += 3;
        }
        const slot = v.getUint8(at++);
        out.push({ kind: 'pose', ...base, slot, pose, bytes: all.slice(from, at) });
        continue;
      }
      const vx = v.getInt16(at + 16) / 100;
      const vz = v.getInt16(at + 18) / 100;
      const engine = v.getUint16(at + 22);
      const car: CarFields = {
        x, z, vx, vz,
        rotY: unangle(v.getUint16(at + 12)),
        steer: v.getInt16(at + 14) / 10000,
        speed: Math.hypot(vx, vz),
        isDrifting: Boolean(flags & DRIFT),
        rearWheelSlip: 0,
        frontWheelSlip: 0,
        wheelSlip: [0, 0, 0, 0],
        lights: v.getUint8(at + 21) & 3,
        popups: v.getUint8(at + 21) >> 2,
        engine: [(engine >> 12) - 1, (engine & 0xfff) * 4, v.getUint8(at + 24) / 255, flags & LIMITER ? 1 : 0, v.getUint8(at + 25)],
      };
      const tag = v.getUint8(at + 20);
      at += 26;
      if (flags & SLIP) {
        car.rearWheelSlip = v.getUint8(at) / 255;
        car.frontWheelSlip = v.getUint8(at + 1) / 255;
        car.wheelSlip = [2, 3, 4, 5].map((i) => v.getUint8(at + i) / 255);
        at += 6;
      }
      if (flags & HEIGHT) {
        car.y = v.getInt16(at) / 10;
        at += 2;
      }
      if (flags & (RIG_OWN | RIG_OTHER)) {
        const yaw = unangle(v.getUint16(at));
        at += 2;
        // Empty id: this very car, which the receiver knows from the roster
        car.rig = ['', x, z, car.rotY, yaw];
        if (flags & RIG_OTHER) {
          const n = v.getUint8(at + 10);
          if (at + 11 + n > all.length) break;
          car.rig = [
            textDecoder.decode(all.subarray(at + 11, at + 11 + n)),
            v.getInt32(at) / 1000, v.getInt32(at + 4) / 1000, unangle(v.getUint16(at + 8)), yaw,
          ];
          at += 11 + n;
        }
      }
      const slot = v.getUint8(at++);
      out.push({ kind: 'car', ...base, slot, tag, car, bytes: all.slice(from, at) });
    }
  } catch {
    // Cut short: DataView refuses to read past the end
  }
  return out;
}

/** Counts our own teleports: further between two samples than anything can drive */
export class JumpCounter {
  private last: { key: string; x: number; z: number; at: number } | null = null;
  private count = 0;

  /** `key`: another one (a different car) starts afresh */
  public next(key: string, x: number, z: number, now: number): number {
    const l = this.last;
    if (l && l.key === key && Math.hypot(x - l.x, z - l.z) > 6 + 0.12 * Math.min(1000, now - l.at)) this.count = (this.count + 1) & 3;
    this.last = { key, x, z, at: now };
    return this.count;
  }
}
