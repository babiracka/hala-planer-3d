/**
 * The league of the week: five challenges, the same for everybody, and what the results are worth. Numbers in,
 * numbers out: the game and the server (server/src/league.ts) share it, and Node runs it as it is
 * (scripts/check-league.ts).
 *
 * A change of the lists below changes the challenges of the running week: update the server together with the game.
 */
const LAPS = ['krzywa', 'poznan'];
const KARTS = ['gokart', 'lemans', 'top1', 'pitlane', 'buforowa', 'bielany'];
/** Places in JUMPS (src/stunts/jumps.ts) and ZONES (src/speedzone/zones.json) */
const JUMPS = ['0', '1', '2', '3', '4', '5', '6', '7'];
const ZONES = ['0', '1', '2', '3', '4', '5', '6', '7', '8'];
/** From src/rally/stages.ts, there and back */
const STAGES = ['walim', 'rosciszow', 'calosc', 'kamionki', 'jugowska', 'sokola', 'jugow', 'bielawa', 'srebrna'].flatMap((id) => [id, `${id}-back`]);

export type Kind = 'lap' | 'kart' | 'jump' | 'zone' | 'stage';
/** Each week takes the next one, `step` further on: it has no common divisor with the length, so all have their turn */
const POOLS: ReadonlyArray<{ kind: Kind; keys: readonly string[]; step: number }> = [
  { kind: 'lap', keys: LAPS, step: 1 },
  { kind: 'kart', keys: KARTS, step: 1 },
  { kind: 'jump', keys: JUMPS, step: 3 },
  { kind: 'zone', keys: ZONES, step: 2 },
  { kind: 'stage', keys: STAGES, step: 5 },
];

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Monday 5 January 1970, in days */
const FIRST_MONDAY = 4;
const warsaw = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Warsaw', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', hourCycle: 'h23' });
function localTime(ms: number): { day: number; hour: number } {
  const p = Object.fromEntries(warsaw.formatToParts(ms).map(({ type, value }) => [type, Number(value)]));
  return { day: Date.UTC(p.year, p.month - 1, p.day) / DAY, hour: p.hour };
}

/** Weeks since 1970, from Monday midnight in Poland */
export const weekOf = (ms: number): number => Math.floor((localTime(ms).day - FIRST_MONDAY) / 7);
export function weekStart(week: number): number {
  const utc = (week * 7 + FIRST_MONDAY) * DAY;
  // Clocks change on Sundays, so the hour in Poland at midnight UTC is the whole difference
  return utc - localTime(utc).hour * HOUR;
}
/** Results driven without a connection may still come until Monday noon; then the week is settled */
const LATE_MS = 12 * HOUR;
export const settledAt = (week: number): number => weekStart(week + 1) + LATE_MS;
export const lastSettled = (now: number): number => (now >= settledAt(weekOf(now) - 1) ? weekOf(now) - 1 : weekOf(now) - 2);
/** Does the league still take results of that week? */
export const isOpen = (week: number, now: number): boolean => week === weekOf(now) || (week === weekOf(now) - 1 && now < settledAt(week));

export const challengesOf = (week: number): string[] => POOLS.map(({ kind, keys, step }) => `${kind}:${keys[(week * step) % keys.length]}`);
export function splitId(id: string): { kind: Kind; key: string } {
  const [kind, key] = id.split(':');
  return { kind: kind as Kind, key };
}

/** Times in ms, jumps in metres, average speeds in km/h */
const isTimed = (id: string): boolean => !/^(jump|zone):/.test(id);
export const isBetter = (id: string, value: number, than: number): boolean => (isTimed(id) ? value < than : value > than);
export const isValue = (id: string, value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && (isTimed(id) ? value >= 1000 && value < HOUR : value >= 1 && value <= 500);

/** The best of one player in one challenge */
export interface Result { nick: string; id: string; value: number }
export interface Row { nick: string; place: number; points: number; results: Record<string, number> }

const POINTS = [10, 7, 5, 4, 3];
/** A place for each: as many as are better, and one */
const placeOf = (better: number): number => better + 1;
const pointsFor = (place: number): number => POINTS[place - 1] ?? 1;
export const placeIn = (results: ReadonlyArray<{ value: number }>, id: string, value: number): number =>
  placeOf(results.filter((r) => isBetter(id, r.value, value)).length);

/** `results`: one for each player and challenge. The best first; equal ones share a place and what it gives */
export function standings(results: readonly Result[]): Row[] {
  const rows = new Map<string, Row>();
  for (const { nick, id, value } of results) {
    const row = rows.get(nick) ?? { nick, place: 0, points: 0, results: {} };
    rows.set(nick, row);
    row.results[id] = value;
    row.points += pointsFor(placeIn(results.filter((r) => r.id === id), id, value));
  }
  const all = [...rows.values()];
  all.forEach((row) => { row.place = placeOf(all.filter((r) => r.points > row.points).length); });
  return all.sort((a, b) => a.place - b.place || a.nick.localeCompare(b.nick, 'pl'));
}

/** For the first three places (zł) */
export const PRIZES = [10_000, 5000, 2500];

/** What the game sends to /account/league: results that wait, or none, only to look */
export interface Sent { week: number; id: string; value: number }
/** And what it gets */
export interface LeagueView {
  /** The nick of the one who asks, as in `rows` */
  you: string;
  week: number;
  endsAt: number;
  challenges: string[];
  rows: Row[];
  /** Winners of the last settled week */
  champions: string[];
  /** Places on the podium of this player lately; each is paid once */
  prizes: Array<{ week: number; place: number }>;
}
