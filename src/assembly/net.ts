import type { SceneObject } from '../types';
import { numberOf, partAt, PART_INFO, type CarPart } from './partList';
import type { PartRef } from './store';

/**
 * Working on a car together. Its parts are in the layout, but that travels a car at a time and a little later: two
 * people at one car would undo each other's work. So every change also goes out by itself, in the `rescue` message
 * which the room server passes on unread, and everybody makes it in their own layout. The same goes for who holds what.
 */
const HOLD_MS = 1000;
const FORGET_MS = 3500;

let send: ((data: unknown) => void) | null = null;
let onPart: (carId: string, part: CarPart, bolts: number, x: number, z: number) => void = () => {};
const holds = new Map<string, PartRef & { at: number }>();
let saidAt = 0;
let said = false;

export function setAssemblyLink(fn: ((data: unknown) => void) | null): void {
  send = fn;
  holds.clear();
}
export const onPartChange = (fn: typeof onPart): void => { onPart = fn; };

export function onAssemblyMessage(peerId: string, raw: unknown): void {
  const d = raw as Record<string, unknown> | null;
  if (!d || typeof d !== 'object' || (d.op !== 'asm-part' && d.op !== 'asm-hold')) return;
  const part = Number.isInteger(d.p) ? partAt(d.p as number) : undefined;
  if (d.op === 'asm-hold') {
    if (part && typeof d.id === 'string') holds.set(peerId, { carId: d.id, part, at: performance.now() });
    else holds.delete(peerId);
    return;
  }
  const { id, b, x, z } = d;
  if (!part || typeof id !== 'string' || !Number.isInteger(b) || (b as number) < -1 || (b as number) > PART_INFO[part].bolts) return;
  if (!Number.isFinite(x) || !Number.isFinite(z)) return;
  onPart(id, part, b as number, x as number, z as number);
}
export const tellPart = (car: SceneObject, part: CarPart, bolts: number, x: number, z: number): void =>
  send?.({ op: 'asm-part', id: car.id, p: numberOf(part), b: bolts, x, z });

/** Now and then while we hold something, once when we have let go */
export function tellHeld(held: PartRef | null, now = false): void {
  const at = performance.now();
  if (held ? !now && at - saidAt < HOLD_MS : !said) return;
  saidAt = at;
  said = held !== null;
  send?.(held ? { op: 'asm-hold', id: held.carId, p: numberOf(held.part) } : { op: 'asm-hold' });
}
/** Who of the others has it in their hands. One who has gone quiet has dropped it where it was picked up */
export function holderOf(carId: string, part: CarPart): string | null {
  for (const [peer, h] of holds) if (h.carId === carId && h.part === part && performance.now() - h.at < FORGET_MS) return peer;
  return null;
}
