import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  challengesOf, isBetter, isOpen, isValue, lastSettled, PRIZES, standings, weekOf, weekStart, type LeagueView, type Result, type Sent,
} from '../../src/league/rules';

interface WeekFile { v: 1; week: number; results: Result[] }

/** Podiums of this many weeks back wait for the players who were away */
const PRIZE_WEEKS = 8;
const MAX_SENT = 50;

/** The league of the week on the disk, one file a week, next to the accounts. Throws when the disk fails */
export class LeagueStore {
  private weeks = new Map<number, Result[]>();

  constructor(private readonly dir: string) {}

  /** Takes what is better than before. What does not belong to an open week is left out, not refused: it would come again */
  public submit(nick: string, sent: unknown, now: number): void {
    if (!Array.isArray(sent)) return;
    for (const { week, id, value } of (sent.slice(0, MAX_SENT) as Array<Partial<Sent> | null>).map((s) => s ?? {})) {
      if (typeof week !== 'number' || typeof id !== 'string' || !isOpen(week, now) || !challengesOf(week).includes(id) || !isValue(id, value)) continue;
      const results = this.read(week);
      const old = results.find((r) => r.nick === nick && r.id === id);
      if (old && !isBetter(id, value, old.value)) continue;
      this.write(week, [...results.filter((r) => r !== old), { nick, id, value }]);
    }
  }

  public view(nick: string, now: number): LeagueView {
    const week = weekOf(now);
    const settled = lastSettled(now);
    const prizes: LeagueView['prizes'] = [];
    for (let w = settled; w > settled - PRIZE_WEEKS; w--) {
      const place = standings(this.read(w)).find((r) => r.nick === nick)?.place;
      if (place && place <= PRIZES.length) prizes.push({ week: w, place });
    }
    return {
      you: nick, week, endsAt: weekStart(week + 1), challenges: challengesOf(week), rows: standings(this.read(week)),
      champions: standings(this.read(settled)).filter((r) => r.place === 1).map((r) => r.nick), prizes,
    };
  }

  private path(week: number): string { return join(this.dir, `${week}.json`); }

  private read(week: number): Result[] {
    let results = this.weeks.get(week);
    if (!results) {
      const path = this.path(week);
      results = existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as WeekFile).results : [];
      this.weeks.set(week, results);
    }
    return results;
  }

  /** Under another name first, as the accounts */
  private write(week: number, results: Result[]): void {
    mkdirSync(this.dir, { recursive: true });
    const path = this.path(week);
    const file: WeekFile = { v: 1, week, results };
    writeFileSync(`${path}.tmp`, JSON.stringify(file), { mode: 0o600 });
    renameSync(`${path}.tmp`, path);
    this.weeks.set(week, results);
  }
}
