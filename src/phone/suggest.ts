import { funds, isEconomyOn } from '../economy/wallet';
import { metresTo, MODES, whyNot, type Mode, type PhoneContext } from './modes';

/** Three things to do: near, for as many people as there are, and not the ones we have just seen */
const COUNT = 3;
/** At this distance a place is worth half (m) */
const HALF = 4000;
const POOR = 1500;
const LUCK = 0.5;

/** Modes shown before and how much they are still held back for it */
const tired = new Map<string, number>();

function worth(m: Mode, c: PhoneContext): number {
  let w = 1 / (1 + metresTo(m, c) / HALF) + Math.random() * LUCK - (tired.get(m.id) ?? 0);
  if ((m.people ?? 1) > 1) w += 0.5;
  if (isEconomyOn() && funds() < POOR) w += m.earns ? 0.35 : m.money ? -0.3 : 0;
  if (m.car && !c.carId) w -= 0.1;
  return w;
}

function pick(c: PhoneContext): Mode[] {
  const left = MODES.filter((m) => !whyNot(m, c)).map((m) => ({ m, w: worth(m, c) }));
  const chosen: Mode[] = [];
  while (chosen.length < COUNT && left.length) {
    const score = ({ m, w }: { m: Mode; w: number }) => w - 0.4 * chosen.filter((o) => o.kind === m.kind).length;
    const best = left.reduce((a, b) => (score(b) > score(a) ? b : a));
    left.splice(left.indexOf(best), 1);
    chosen.push(best.m);
  }
  tired.forEach((v, id) => (v > 0.1 ? tired.set(id, v / 2) : tired.delete(id)));
  chosen.forEach((m) => tired.set(m.id, 0.8));
  return chosen;
}

/** The same three for a while: opening the phone twice in a row should not lose the one we have just read about */
const KEEP_MS = 90_000;
let last: { modes: Mode[]; at: number } = { modes: [], at: -Infinity };
export function suggest(c: PhoneContext, others = false): Mode[] {
  const good = last.modes.length === COUNT && last.modes.every((m) => !whyNot(m, c));
  if (others || !good || Date.now() - last.at > KEEP_MS) last = { modes: pick(c), at: Date.now() };
  return last.modes;
}
