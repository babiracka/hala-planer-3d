import { accessSync, constants, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Permanent halls on the disk, one file each: CODE.json, its backups CODE.<savedAt>.json. A code has only A-Z, 0-9
 * and hyphens, so the dot tells them apart. Nothing in here throws: a full disk must not end the game of anybody.
 * Node runs it as it is (scripts/check-halls.ts).
 */

export interface HallState { objects: unknown[]; damage: unknown[]; env: unknown; traffic: boolean }
export interface HallFile extends HallState { v: 1; code: string; savedAt: number }

/** Nobody in the hall for longer than this: a new evening, not a restart or a dropped connection */
export const AWAY_MS = 60 * 60_000;
export const BACKUPS = 7;
export const UNUSED_MS = 180 * 24 * 60 * 60_000;

const bodyOf = ({ objects, damage, env, traffic }: HallState): string => JSON.stringify({ objects, damage, env, traffic });

export class HallStore {
  /** false: the folder cannot be written. The halls in it can still be played in, but nothing is saved */
  public readonly ok: boolean;
  private readonly dir: string;
  private readonly log: (text: string) => void;
  /** What the file of each hall has in it, to skip writing the same again */
  private written = new Map<string, string>();

  constructor(dir: string, log: (text: string) => void) {
    this.dir = dir;
    this.log = log;
    this.ok = this.attempt(`folder ${dir}`, () => {
      mkdirSync(dir, { recursive: true });
      accessSync(dir, constants.W_OK);
      return true;
    }) ?? false;
  }

  /** Makes a backup first when `away`. null: there is no such hall */
  public load(code: string, now: number): { hall: HallFile; away: boolean } | null {
    const name = `${code}.json`;
    if (!this.files().includes(name)) return null;
    const hall = this.read(name);
    if (!hall) {
      this.written.delete(code);
      this.attempt(`setting ${name} aside`, () => renameSync(join(this.dir, name), join(this.dir, `${code}.broken-${now}`)));
      for (const backup of this.backups(code)) {
        const older = this.read(backup);
        if (older) return { hall: older, away: true };
      }
      return null;
    }
    const away = now - hall.savedAt > AWAY_MS;
    if (away) this.backUp(hall);
    return { hall, away };
  }

  /** Skips the write when nothing changed since the last one, unless `touch`. false: could not be written */
  public save(code: string, state: HallState, now: number, touch = false): boolean {
    if (!this.ok) return false;
    const body = bodyOf(state);
    if (!touch && this.written.get(code) === body) return true;
    const { objects, damage, env, traffic } = state;
    const done = this.write(`${code}.json`, { v: 1, code, savedAt: now, objects, damage, env, traffic });
    // `touch` is the last one of an evening: no need to remember the hall any longer
    if (done && !touch) this.written.set(code, body);
    else this.written.delete(code);
    return done;
  }

  /** `inUse`: codes of the rooms in memory, never removed */
  public sweep(now: number, inUse: ReadonlySet<string>): void {
    if (!this.ok) return;
    const files = this.files();
    for (const name of files) {
      const code = name.split('.')[0];
      if (name !== `${code}.json` || inUse.has(code)) continue;
      const hall = this.read(name);
      if (!hall || now - hall.savedAt <= UNUSED_MS) continue;
      this.written.delete(code);
      for (const f of files) if (f.startsWith(`${code}.`)) this.remove(f);
      this.log(`hall ${code} removed: nobody came for half a year`);
    }
  }

  private backUp(hall: HallFile): void {
    const [newest, ...rest] = this.backups(hall.code);
    const known = newest ? this.read(newest) : null;
    if (known && bodyOf(known) === bodyOf(hall)) return;
    if (!this.write(`${hall.code}.${hall.savedAt}.json`, hall)) return;
    if (newest) [newest, ...rest].slice(BACKUPS - 1).forEach((f) => this.remove(f));
  }

  /** Names of the files, the newest first */
  private backups(code: string): string[] {
    const at = (name: string): number => Number(name.split('.')[1]);
    return this.files()
      .filter((f) => f.startsWith(`${code}.`) && /^[^.]+\.\d+\.json$/.test(f))
      .sort((a, b) => at(b) - at(a));
  }

  private files(): string[] {
    return this.attempt('list of halls', () => readdirSync(this.dir)) ?? [];
  }

  private read(name: string): HallFile | null {
    return this.attempt(`reading ${name}`, () => {
      const raw = JSON.parse(readFileSync(join(this.dir, name), 'utf8')) as HallFile | null;
      if (!Array.isArray(raw?.objects) || !Number.isFinite(raw.savedAt)) throw new Error('not a hall');
      return { ...raw, damage: Array.isArray(raw.damage) ? raw.damage : [] };
    });
  }

  /** Under another name first: a write that was cut short must not cost the hall */
  private write(name: string, hall: HallFile): boolean {
    return this.attempt(`writing ${name}`, () => {
      const path = join(this.dir, name);
      writeFileSync(`${path}.tmp`, JSON.stringify(hall));
      renameSync(`${path}.tmp`, path);
      return true;
    }) ?? false;
  }

  private remove(name: string): void {
    this.attempt(`removing ${name}`, () => rmSync(join(this.dir, name), { force: true }));
  }

  private attempt<T>(what: string, run: () => T): T | null {
    try {
      return run();
    } catch (e) {
      this.log(`halls: ${what} failed: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  }
}
