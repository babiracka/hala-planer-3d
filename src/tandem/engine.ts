import type { Fault, Score, TandemDriver, TandemPlayer, TandemRun, TandemState } from './types.ts';

/**
 * The referee of drift in a pair: runs in the host's game, on the room server and, for one player, in their own game.
 * It keeps the order of things and the clock. Points come from the drivers' computers: only the chaser's knows how
 * close they really were on their screen.
 */

export const GHOST_ID = 'duch';
/** The most for each part of a score */
export const LEAD_MAX = [40, 25, 35] as const;
export const CHASE_MAX = [45, 30, 25] as const;
/** Totals this close go to another round */
export const DRAW_POINTS = 2;
/** So many runs at most, then it is a draw for good */
const MAX_RUNS = 6;

const LOBBY_MS = 120_000;
const STAGING_MS = 60_000;
export const COUNTDOWN_MS = 3500;
export const BREAK_MS = 9000;
const FINISHED_MS = 60_000;
const RUN_MS = 75_000;
/** The leader is home: the chaser's result has to follow within this */
const CHASER_MS = 12_000;

const FAULTS: readonly unknown[] = ['spin', 'off', 'slow', 'lost'];
const PHASES: readonly unknown[] = ['lobby', 'staging', 'countdown', 'running', 'break', 'finished'];
const LOST: Score = { parts: [0, 0, 0], penalty: 0, fault: 'lost' };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;

export const scoreTotal = (s: Score | null | undefined): number =>
  (s && !s.fault ? Math.max(0, s.parts[0] + s.parts[1] + s.parts[2] - s.penalty) : 0);
/** Index of the leader of a run */
export const leaderOf = (run: number): 0 | 1 => (run % 2 ? 1 : 0);
/** Points of one of the drivers in all the runs so far */
export const driverTotal = (state: TandemState, driver: number): number =>
  state.runs.reduce((sum, r, i) => sum + scoreTotal(leaderOf(i) === driver ? r.lead : r.chase), 0);

function readScore(raw: unknown, max: readonly number[]): Score | null {
  if (!isObj(raw) || !Array.isArray(raw.parts) || raw.parts.length !== 3) return null;
  const whole = (v: unknown, top: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(top, Math.round(v))) : 0);
  return {
    parts: raw.parts.map((v, i) => whole(v, max[i])) as Score['parts'],
    penalty: whole(raw.penalty, 100),
    fault: FAULTS.includes(raw.fault) ? raw.fault as Fault : null,
  };
}

/** A state from the network, or null for rubbish */
export function readTandemState(raw: unknown): TandemState | null {
  if (!isObj(raw) || !isText(raw.id, 64) || !isText(raw.place, 32) || !PHASES.includes(raw.phase)) return null;
  if (!Array.isArray(raw.drivers) || !Array.isArray(raw.runs) || raw.drivers.length < 1 || raw.drivers.length > 2 || raw.runs.length > MAX_RUNS) return null;
  if (typeof raw.at !== 'number' || !Number.isFinite(raw.at) || !Number.isInteger(raw.run) || (raw.run as number) < 0 || (raw.run as number) >= MAX_RUNS) return null;
  const drivers: TandemDriver[] = [];
  for (const d of raw.drivers as unknown[]) {
    if (!isObj(d) || !isText(d.peerId, 128) || !isText(d.carId, 128)) return null;
    drivers.push({ peerId: d.peerId, carId: d.carId, nickname: String(d.nickname ?? 'Gracz').slice(0, 20), ready: d.ready === true });
  }
  if (raw.phase !== 'lobby' && drivers.length < 2) return null;
  return {
    id: raw.id, place: raw.place, phase: raw.phase as TandemState['phase'], drivers, run: raw.run as number, at: raw.at,
    runs: (raw.runs as unknown[]).map((r) => (isObj(r)
      ? { lead: readScore(r.lead, LEAD_MAX), chase: readScore(r.chase, CHASE_MAX) } : { lead: null, chase: null })),
    winner: raw.winner === 0 || raw.winner === 1 || raw.winner === -1 ? raw.winner : null,
    ...(isText(raw.quit, 128) && { quit: raw.quit }),
  };
}

let matches = 0;
const newId = (): string => `${Date.now()}-${++matches}`;

export class TandemHost {
  /** Replaced with every change, never edited: whoever has sent this very object has nothing new to send */
  private state: TandemState | null = null;
  /** When the leader's result came */
  private leadAt = 0;

  public snapshot(): TandemState | null { return this.state; }

  /** Alone: the second driver is a ghost */
  public startSolo(me: TandemPlayer, place: string, solo: 'both' | 'chase', now: number): void {
    if (!me.carId) return;
    const run = solo === 'chase' ? 1 : 0;
    this.state = {
      id: newId(), place, phase: 'staging', run, runs: solo === 'chase' ? [{ lead: null, chase: null }] : [], at: now + STAGING_MS, winner: null, solo,
      drivers: [driver(me, me.carId), { peerId: GHOST_ID, nickname: 'Duch', carId: GHOST_ID, ready: true }],
    };
  }

  /** What went wrong, for the player, or null */
  public action(peerId: string, raw: unknown, players: readonly TandemPlayer[], now: number): string | null {
    if (!isObj(raw)) return null;
    this.tick(players, now);
    const me = players.find((p) => p.peerId === peerId);
    const s = this.state;
    if (raw.type === 'create') {
      if (!isText(raw.place, 32)) return null;
      if (!me?.carId) return 'Najpierw wsiądź za kierownicę';
      if (s && s.phase !== 'finished' && !(s.phase === 'lobby' && s.drivers[0].peerId === peerId)) return 'W pokoju trwa już drift w parze';
      this.state = { id: newId(), place: raw.place, phase: 'lobby', drivers: [driver(me, me.carId)], run: 0, runs: [], at: now + LOBBY_MS, winner: null };
      return null;
    }
    if (!s || raw.id !== s.id) return raw.type === 'join' ? 'To zaproszenie jest już nieaktualne' : null;
    const mine = s.drivers.findIndex((d) => d.peerId === peerId);
    if (raw.type === 'join') {
      if (mine >= 0) return null;
      if (!me?.carId) return 'Najpierw wsiądź za kierownicę';
      if (s.phase !== 'lobby') return 'Ktoś był szybszy, para jest już pełna';
      this.stage({ ...s, drivers: [s.drivers[0], driver(me, me.carId)] }, 0, now);
      return null;
    }
    if (mine < 0) return null;
    switch (raw.type) {
      case 'leave':
        this.quit(s, mine, now);
        break;
      case 'rematch':
        if (s.phase !== 'finished') break;
        if (!s.drivers.every((d) => d.peerId === GHOST_ID || players.some((p) => p.peerId === d.peerId && p.carId))) return 'Druga osoba nie siedzi już w aucie';
        this.state = null;
        if (s.solo) this.startSolo(me ?? { ...s.drivers[0] }, s.place, s.solo, now);
        else {
          // Whoever chased first leads now
          const drivers = [s.drivers[1], s.drivers[0]].map((d) => ({ ...d, carId: players.find((p) => p.peerId === d.peerId)?.carId ?? d.carId }));
          this.stage({ id: newId(), place: s.place, phase: 'staging', drivers, run: 0, runs: [], at: 0, winner: null }, 0, now);
        }
        break;
      case 'ready':
        if (s.phase !== 'staging' || raw.run !== s.run || typeof raw.ready !== 'boolean' || raw.ready === s.drivers[mine].ready) break;
        this.state = { ...s, drivers: s.drivers.map((d, i) => (i === mine ? { ...d, ready: raw.ready as boolean } : d)) };
        this.tick(players, now);
        break;
      case 'result': {
        if (s.phase !== 'running' || raw.run !== s.run) break;
        const leads = leaderOf(s.run) === mine;
        const score = readScore(raw.score, leads ? LEAD_MAX : CHASE_MAX);
        const run = s.runs[s.run];
        if (!score || (leads ? run.lead : run.chase)) break;
        if (leads) this.leadAt = now;
        this.state = { ...s, runs: s.runs.map((r, i) => (i !== s.run ? r : leads ? { ...r, lead: score } : { ...r, chase: score })) };
        this.tick(players, now);
        break;
      }
    }
    return null;
  }

  /** Several times a second */
  public tick(players: readonly TandemPlayer[], now: number): void {
    const s = this.state;
    if (!s) return;
    if (s.phase === 'finished') {
      if (now > s.at && !s.solo) this.state = null;
      return;
    }
    const gone = s.drivers.findIndex((d) => d.peerId !== GHOST_ID && players.find((p) => p.peerId === d.peerId)?.carId !== d.carId);
    if (gone >= 0) return this.quit(s, gone, now);
    switch (s.phase) {
      case 'lobby':
        if (now > s.at) this.state = null;
        break;
      case 'staging':
        if (s.drivers.every((d) => d.ready)) this.state = { ...s, phase: 'countdown', at: now + COUNTDOWN_MS };
        else if (now > s.at) this.quit(s, s.drivers.findIndex((d) => !d.ready), now, s.drivers.every((d) => !d.ready));
        break;
      case 'countdown':
        if (now >= s.at) this.state = { ...s, phase: 'running', runs: [...s.runs, { lead: null, chase: null }] };
        break;
      case 'running':
        this.judge(s, now);
        break;
      case 'break':
        if (now > s.at) this.stage(s, s.run + 1, now);
        break;
    }
  }

  private judge(s: TandemState, now: number): void {
    const run = s.runs[s.run];
    // In a solo match only one of the two is a person
    const [needLead, needChase] = s.solo ? [s.run === 0, s.run === 1] : [true, true];
    const late = now > s.at + RUN_MS;
    const chaserLate = needLead && run.lead !== null && now > this.leadAt + CHASER_MS;
    const lead = run.lead ?? (needLead && late ? LOST : null);
    const chase = run.chase ?? (needChase && (late || chaserLate) ? LOST : null);
    if ((needLead && !lead) || (needChase && !chase)) return;
    const next: TandemState = { ...s, runs: s.runs.map((r, i): TandemRun => (i === s.run ? { lead, chase } : r)) };
    // A run that was worth nothing leaves no ghost to chase
    const over = s.solo ? s.run === 1 || lead?.fault !== null : s.run % 2 === 1;
    if (!over) this.state = { ...next, phase: 'break', at: now + BREAK_MS };
    else {
      const lead0 = driverTotal(next, 0) - driverTotal(next, 1);
      if (!s.solo && Math.abs(lead0) <= DRAW_POINTS && s.run + 1 < MAX_RUNS) this.state = { ...next, phase: 'break', at: now + BREAK_MS };
      else this.state = { ...next, phase: 'finished', at: now + FINISHED_MS, winner: s.solo ? 0 : Math.abs(lead0) <= DRAW_POINTS ? -1 : lead0 > 0 ? 0 : 1 };
    }
  }

  private stage(s: TandemState, run: number, now: number): void {
    this.state = { ...s, phase: 'staging', run, at: now + STAGING_MS, drivers: s.drivers.map((d) => ({ ...d, ready: d.peerId === GHOST_ID })) };
  }

  private quit(s: TandemState, who: number, now: number, both = false): void {
    if (s.phase === 'lobby' || s.phase === 'finished' || s.solo || both) this.state = null;
    else this.state = { ...s, phase: 'finished', at: now + FINISHED_MS, winner: 1 - who, quit: s.drivers[who].peerId };
  }
}

function driver(p: TandemPlayer, carId: string): TandemDriver {
  return { peerId: p.peerId, nickname: p.nickname, carId, ready: false };
}
