import { PLACES } from './places';
import { startWinch } from './winch';

/**
 * Looking for barns together. Every player says now and then whose wreck is still in which barn, so that the others see
 * it too; whoever finds it tells the owner, and only the owner's game puts it into the hall. All of it travels in the
 * `rescue` message, which the room server passes on unread. From then on the car is in the layout like any other.
 */
const SEND_MS = 4000;
const FORGET_MS = 13_000;

let send: ((data: unknown) => void) | null = null;
let sentAt = 0;
const friends = new Map<string, { tag: string; places: number[]; steps: number[]; at: number }>();
let onFound: (place: number) => void = () => {};

export function setBarnLink(fn: ((data: unknown) => void) | null): void {
  send = fn;
  sentAt = 0;
  friends.clear();
}
export const onOwnFound = (fn: (place: number) => void): void => { onFound = fn; };

const ints = (v: unknown, below: number): number[] => (Array.isArray(v) ? v.slice(0, PLACES.length).filter((n): n is number => Number.isInteger(n) && n >= 0 && n < below) : []);
export function onBarnMessage(peerId: string, raw: unknown): void {
  const d = raw as Record<string, unknown> | null;
  if (!d || typeof d !== 'object') return;
  if (d.op === 'barn-out' && typeof d.t === 'string') {
    const [places, steps] = [ints(d.p, PLACES.length), ints(d.s, 9)];
    if (places.length === steps.length) friends.set(peerId, { tag: d.t.slice(0, 12), places, steps, at: performance.now() });
  } else if (d.op === 'barn-found' && typeof d.t === 'string' && Number.isInteger(d.p) && PLACES[d.p as number]) {
    if (d.t === myTag) onFound(d.p as number);
  } else if (d.op === 'barn-winch' && typeof d.id === 'string') startWinch(d.id, false);
}

let myTag = '';
export function announce(tag: string, out: ReadonlyArray<{ place: number; step: number }>): void {
  myTag = tag;
  const now = performance.now();
  if (!send || now - sentAt < SEND_MS) return;
  sentAt = now;
  send({ op: 'barn-out', t: tag, p: out.map((o) => o.place), s: out.map((o) => o.step) });
}
export const tellFound = (tag: string, place: number): void => send?.({ op: 'barn-found', t: tag, p: place });
export const tellWinch = (id: string): void => send?.({ op: 'barn-winch', id });

export function friendsWrecks(): Array<{ tag: string; place: number; step: number }> {
  const now = performance.now();
  return [...friends.values()].filter((f) => now - f.at < FORGET_MS).flatMap((f) => f.places.map((place, i) => ({ tag: f.tag, place, step: f.steps[i] })));
}
