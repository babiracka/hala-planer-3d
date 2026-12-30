import { stampEntry } from './netCodec';
import { CROWD, CROWD_BEAT_MS, mayTouch, TIER_INTERVAL_MS, tierFor, TOUCH_EVERY_MS, TOUCH_KEPT_MS, type MovingPoint, type NetPoint, type NetTier } from './netTiers';

type Kind = 'car' | 'pose';

interface Latest extends MovingPoint {
  bytes: Uint8Array<ArrayBuffer>;
  /** Grows with every sample of this player */
  seq: number;
  jump: number;
}

interface Source {
  slot: number;
  car: Latest | null;
  pose: Latest | null;
}

interface Sent {
  seq: number;
  jump: number;
  at: number;
}

interface Link {
  tier: NetTier | null;
  /** No better than this: others are nearer (CROWD) */
  crowd: NetTier;
  /** They might have touched not long ago (mayTouch) */
  touchUntil: number;
  car: Sent;
  pose: Sent;
}

/** One packet per recipient per tick, no more often than this (ms) */
export const RELAY_TICK_MS = 33;
/** Below the usual MTU: a lost fragment would lose the whole packet */
const MAX_PACKET = 1100;
/** Ticks are not exact: a position due within this goes out now (ms) */
const EARLY_MS = 12;
const KINDS: readonly Kind[] = ['car', 'pose'];
const newSent = (): Sent => ({ seq: 0, jump: 0, at: -Infinity });

/**
 * Host: keeps only the newest position of every player and hands each recipient, in one packet, those due
 * for them. What could not be sent is replaced by something newer, never queued.
 */
export class StateRelay {
  private sources = new Map<string, Source>();
  private links = new Map<string, Map<string, Link>>();
  private rankedAt = new Map<string, number>();
  /** When what is not urgent went out last, in a crowd */
  private beatAt = new Map<string, number>();
  private lastFlush = -Infinity;
  private seq = 0;

  public note(from: string, slot: number, kind: Kind, bytes: Uint8Array<ArrayBuffer>, at: MovingPoint, jump: number): void {
    let s = this.sources.get(from);
    if (!s) this.sources.set(from, (s = { slot, car: null, pose: null }));
    s.slot = slot;
    s[kind] = { bytes, x: at.x, z: at.z, vx: at.vx, vz: at.vz, seq: ++this.seq, jump };
  }

  /** Got out of the car: nothing about it may go out any more */
  public dropCar(from: string): void {
    const s = this.sources.get(from);
    if (s) s.car = null;
  }

  public forget(peerId: string): void {
    this.sources.delete(peerId);
    this.links.delete(peerId);
    this.rankedAt.delete(peerId);
    this.beatAt.delete(peerId);
    for (const byPeer of this.links.values()) byPeer.delete(peerId);
  }

  public clear(): void {
    this.sources.clear();
    this.links.clear();
    this.rankedAt.clear();
    this.beatAt.clear();
  }

  /** Call as often as you like. `send` returns false when the recipient cannot take more now. */
  public flush(now: number, recipients: Iterable<string>, send: (to: string, bytes: Uint8Array<ArrayBuffer>) => boolean, maxPacket = MAX_PACKET): void {
    if (now - this.lastFlush < RELAY_TICK_MS - 3) return;
    this.lastFlush = now;
    for (const to of recipients) this.flushTo(to, now, send, maxPacket);
  }

  private rank(to: string, here: MovingPoint | null, links: Map<string, Link>, now: number, crowded: boolean): void {
    if (now - (this.rankedAt.get(to) ?? -Infinity) < TOUCH_EVERY_MS) return;
    this.rankedAt.set(to, now);
    if (!here || !crowded) {
      for (const link of links.values()) link.crowd = 0;
      return;
    }
    const byDistance: Array<{ link: Link; d: number }> = [];
    for (const [from, link] of links) {
      const s = this.sources.get(from);
      const at = s?.car ?? s?.pose;
      if (!at) continue;
      if (mayTouch(here, at)) link.touchUntil = now + TOUCH_KEPT_MS;
      byDistance.push({ link, d: Math.hypot(at.x - here.x, at.z - here.z) });
    }
    byDistance.sort((a, b) => a.d - b.d).forEach(({ link }, i) => {
      link.crowd = i >= CROWD[1] ? 2 : i < CROWD[0] && link.touchUntil > now ? 0 : 1;
    });
  }

  private flushTo(to: string, now: number, send: (to: string, bytes: Uint8Array<ArrayBuffer>) => boolean, maxPacket: number): void {
    let links = this.links.get(to);
    if (!links) this.links.set(to, (links = new Map()));
    const me = this.sources.get(to);
    const here = me?.car ?? me?.pose ?? null;
    const crowded = this.sources.size > CROWD[0];
    this.rank(to, here, links, now, crowded);
    const beat = !crowded || now - (this.beatAt.get(to) ?? -Infinity) >= CROWD_BEAT_MS - EARLY_MS;
    if (beat) this.beatAt.set(to, now);
    let parts: Uint8Array<ArrayBuffer>[] = [];
    let done: Array<() => void> = [];
    let size = 0;
    const post = (): boolean => {
      if (size === 0) return true;
      const packet = new Uint8Array(size);
      let at = 0;
      for (const p of parts) {
        packet.set(p, at);
        at += p.length;
      }
      if (!send(to, packet)) return false;
      done.forEach((fn) => fn());
      parts = [];
      done = [];
      size = 0;
      return true;
    };

    for (const [from, s] of this.sources) {
      if (from === to) continue;
      let link = links.get(from);
      if (!link) links.set(from, (link = { tier: null, crowd: crowded ? 1 : 0, touchUntil: 0, car: newSent(), pose: newSent() }));
      link.tier = tierFor(link.tier, here, s.car ?? s.pose);
      const tier = Math.max(link.tier, link.crowd) as NetTier;
      if (tier > 0 && !beat) continue;
      for (const kind of KINDS) {
        const latest = s[kind];
        const sent = link[kind];
        if (!latest || latest.seq === sent.seq) continue;
        // A teleport goes out at once, whatever the tier
        if (latest.jump === sent.jump && now - sent.at < TIER_INTERVAL_MS[tier] - EARLY_MS) continue;
        if (size + latest.bytes.length > maxPacket && !post()) return;
        const bytes = latest.bytes.slice();
        stampEntry(bytes, s.slot, tier);
        parts.push(bytes);
        size += bytes.length;
        done.push(() => {
          sent.seq = latest.seq;
          sent.jump = latest.jump;
          sent.at = now;
        });
      }
    }
    post();
  }
}
