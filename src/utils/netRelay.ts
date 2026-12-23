import { stampEntry } from './netCodec';
import { TIER_INTERVAL_MS, tierFor, type NetPoint, type NetTier } from './netTiers';

type Kind = 'car' | 'pose';

interface Latest extends NetPoint {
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
  private lastFlush = -Infinity;
  private seq = 0;

  public note(from: string, slot: number, kind: Kind, bytes: Uint8Array<ArrayBuffer>, at: NetPoint, jump: number): void {
    let s = this.sources.get(from);
    if (!s) this.sources.set(from, (s = { slot, car: null, pose: null }));
    s.slot = slot;
    s[kind] = { bytes, x: at.x, z: at.z, seq: ++this.seq, jump };
  }

  /** Got out of the car: nothing about it may go out any more */
  public dropCar(from: string): void {
    const s = this.sources.get(from);
    if (s) s.car = null;
  }

  public forget(peerId: string): void {
    this.sources.delete(peerId);
    this.links.delete(peerId);
    for (const byPeer of this.links.values()) byPeer.delete(peerId);
  }

  public clear(): void {
    this.sources.clear();
    this.links.clear();
  }

  /** Call as often as you like. `send` returns false when the recipient cannot take more now */
  public flush(now: number, recipients: Iterable<string>, send: (to: string, bytes: Uint8Array<ArrayBuffer>) => boolean): void {
    if (now - this.lastFlush < RELAY_TICK_MS - 3) return;
    this.lastFlush = now;
    for (const to of recipients) this.flushTo(to, now, send);
  }

  private flushTo(to: string, now: number, send: (to: string, bytes: Uint8Array<ArrayBuffer>) => boolean): void {
    let links = this.links.get(to);
    if (!links) this.links.set(to, (links = new Map()));
    const me = this.sources.get(to);
    const here = me?.car ?? me?.pose ?? null;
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
      if (!link) links.set(from, (link = { tier: null, car: newSent(), pose: newSent() }));
      const tier = (link.tier = tierFor(link.tier, here, s.car ?? s.pose));
      for (const kind of KINDS) {
        const latest = s[kind];
        const sent = link[kind];
        if (!latest || latest.seq === sent.seq) continue;
        // A teleport goes out at once, whatever the tier
        if (latest.jump === sent.jump && now - sent.at < TIER_INTERVAL_MS[tier] - EARLY_MS) continue;
        if (size + latest.bytes.length > MAX_PACKET && !post()) return;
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
