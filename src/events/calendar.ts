import { settledAt, weekOf } from '../league/rules';
import { LOTS } from '../meet/lots';
import { EVENTS, MEET } from './catalog';
import { rallyEvent } from './rallyEvent';

/**
 * What takes place every week: the leader's game announces it (events.ts), the calendar on the phone lists it.
 * Warsaw time, wherever anybody is. Two of them must not be closer to each other than half an hour.
 */
interface Weekly {
  name: string;
  /** 0 = Monday */
  day: number;
  hour: number;
  /** Place in EVENTS and what the event is given */
  ev: number;
  p: (week: number) => number;
}
const WEEKLY: readonly Weekly[] = [
  ...LOTS.flatMap((lot, i) => (lot.weekly ? [{ ...lot.weekly, ev: MEET, p: () => i }] : [])),
  // Another stage each week; 5 has no common divisor with their number (18)
  { name: 'Sobotni rajd', day: 5, hour: 20, ev: EVENTS.indexOf(rallyEvent), p: (week) => (week * 5) % rallyEvent.variants },
];

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** Before the start: nothing else is drawn, and it is announced */
const QUIET_MS = 15 * MIN;
const AHEAD_MS = 5 * MIN;
/** Something was on at that hour: still worth it so long after */
const LATE_MS = 15 * MIN;
const LEAST_S = 90;

const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Warsaw', hour: 'numeric', hourCycle: 'h23' });
/** An afternoon or evening hour in Poland. Day 4 of 1970 was a Monday */
function startIn(week: number, day: number, hour: number): number {
  const utc = (week * 7 + 4 + day) * DAY + hour * HOUR;
  return utc - (Number(clock.format(utc)) - hour) * HOUR;
}

export interface Planned { name: string; start: number; ev: number; p: number }
const inWeek = (week: number): Planned[] => WEEKLY.map(({ name, day, hour, ev, p }) => ({ name, start: startIn(week, day, hour), ev, p: p(week) }));

/** The one whose time it is, or null. `left`: seconds to announce it with, null = not yet */
export function plannedNow(now = Date.now()): (Planned & { left: number | null }) | null {
  const plan = inWeek(weekOf(now)).find(({ start }) => now >= start - QUIET_MS && now < start + LATE_MS);
  return plan ? { ...plan, left: now >= plan.start - AHEAD_MS ? Math.max(LEAST_S, Math.round((plan.start - now) / 1000)) : null } : null;
}

/** All that starts before `end`, and what has started a moment ago; the soonest first */
export function plannedUntil(end: number, now = Date.now()): { events: Planned[]; league: number[] } {
  const weeks: number[] = [];
  for (let week = weekOf(now) - 1; week <= weekOf(end); week++) weeks.push(week);
  return {
    events: weeks.flatMap(inWeek).filter(({ start }) => start > now - LATE_MS && start < end).sort((a, b) => a.start - b.start),
    league: weeks.map(settledAt).filter((at) => at > now && at < end),
  };
}
