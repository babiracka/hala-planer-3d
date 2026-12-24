import { AREAS, allDone, CHAMELEON_KINDS, GOAL_RADIUS, HEAD_START_MS, LEASH, MAX_PLAYERS, PAINTS, RESULT_MS, ROUND_MS, roundCarId } from './rules';
import type { ChameleonPlayer, ChameleonResult, ChameleonState, Ending, Goal, RoundCar, Spot } from './types';

/** Whoever has not loaded the streets by then starts late (ms) */
const PREPARE_MS = 35_000;
/** Out of the car of the round for longer than this: gone (ms) */
const AWAY_MS = 9_000;
/** A point of the chameleon's route every so many metres, and so many at most */
const TRAIL_STEP = 9;
const TRAIL_MAX = 900;
/** Whoever finds the chameleon was, of course, close at the end: that does not count as "without knowing" (ms) */
const UNAWARE_MS = 6_000;
const HINT_MS = 20_000;
const HINT_RADIUS = 150;
const APART = 300;

export interface RosterEntry { peerId: string; nickname: string; carId?: string | null }
interface At { x: number; z: number }
interface Near extends At { at: number; distance: number }

const far = (a: At, b: At): number => Math.hypot(a.x - b.x, a.z - b.z);
const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];
const shuffled = <T>(list: readonly T[]): T[] => list.map((v) => [Math.random(), v] as const).sort((a, b) => a[0] - b[0]).map((v) => v[1]);
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function readCar(v: unknown): RoundCar | null {
  if (!record(v) || typeof v.kind !== 'string' || JSON.stringify(v).length > 4000) return null;
  return { kind: v.kind, color: v.color, tuning: v.tuning } as RoundCar; // the players check it before they draw it
}

/** The referee: the host of the room, a player or the server. Everything on their performance.now() */
export class ChameleonHost {
  private state: ChameleonState | null = null;
  private round = Math.floor(Math.random() * 1e6);
  /** How many times somebody has been the chameleon, by nickname: that outlives a reload */
  private been = new Map<string, number>();
  private startedAt = 0;
  private places = new Map<string, At>();
  /** Since when they have not been in their car of the round */
  private away = new Map<string, number>();
  private trail: number[] = [];
  private nearest: (Near & { nickname: string }) | null = null;
  /** Not yet old enough to count, per seeker */
  private recent = new Map<string, Near[]>();

  get active(): boolean { return this.state !== null; }
  snapshot(): ChameleonState | null { return this.state; }

  /** Null = done, or what to tell the player */
  action(peerId: string, action: unknown, roster: readonly RosterEntry[], now: number): string | null {
    if (!record(action)) return null;
    const who = roster.find((p) => p.peerId === peerId);
    if (!who) return null;
    const s = this.state;
    const me = s?.players.find((p) => p.peerId === peerId);
    switch (action.type) {
      case 'join': {
        const car = readCar(action.car);
        if (!s) {
          this.state = {
            phase: 'lobby', round: ++this.round, players: [], chameleon: null, model: 0, color: 0, area: 0, goals: [], huntAt: 0, endAt: 0, hint: null, result: null,
          };
        } else if (me) return null;
        else if (s.phase !== 'lobby' && s.phase !== 'finished') return 'Runda już trwa. Dołączysz do następnej.';
        const { players } = this.state!;
        if (players.length >= MAX_PLAYERS) return 'Nie ma już miejsca w tej rundzie.';
        const slot = players.reduce((n, p) => Math.max(n, p.slot + 1), 0);
        this.change({ players: [...players, { peerId, nickname: who.nickname, slot, car, ready: false, mistakes: 0, start: [0, 0, 0, 0] }] });
        return null;
      }
      case 'leave':
        if (me) this.remove(peerId, now);
        return null;
      case 'start':
        if (!s || !me || (s.phase !== 'lobby' && s.phase !== 'finished')) return null;
        if (s.players.length < 2) return 'Do zabawy potrzeba co najmniej dwóch osób.';
        this.begin(now);
        return null;
      case 'ready':
        if (s?.phase === 'prepare' && me) this.player(peerId, { ready: true });
        return null;
      case 'hit':
        if (this.isHunting(peerId, now)) this.finish('hit', now, me!.nickname);
        return null;
      case 'miss':
        if (this.isHunting(peerId, now)) this.player(peerId, { mistakes: me!.mistakes + 1 });
        return null;
      case 'idle':
        if (s?.phase === 'running' && s.chameleon === peerId && now >= s.huntAt) this.giveAway('idle', now);
        return null;
      default:
        return null;
    }
  }

  /** Where a player's car is */
  sample(peerId: string, carId: string, at: At, now: number): void {
    const s = this.state;
    if (s?.phase !== 'running' || !Number.isFinite(at.x) || !Number.isFinite(at.z)) return;
    const me = s.players.find((p) => p.peerId === peerId);
    if (!me || roundCarId(s, me) !== carId) return;
    const here = { x: Math.round(at.x), z: Math.round(at.z) };
    this.places.set(peerId, here);
    if (peerId !== s.chameleon) {
      this.watch(me, now);
      return;
    }
    const n = this.trail.length;
    if (n < TRAIL_MAX * 2 && (!n || Math.hypot(this.trail[n - 2] - here.x, this.trail[n - 1] - here.z) >= TRAIL_STEP)) this.trail.push(here.x, here.z);
    if (s.goals.some((g) => !g.done && far(g, at) < GOAL_RADIUS)) this.change({ goals: s.goals.map((g) => (!g.done && far(g, at) < GOAL_RADIUS ? { ...g, done: true } : g)) });
    if (now >= s.huntAt && far(AREAS[s.area], at) > LEASH) this.giveAway('away', now);
    for (const p of s.players) this.watch(p, now);
  }

  tick(roster: readonly RosterEntry[], now: number): void {
    const s = this.state;
    if (!s) return;
    for (const p of s.players) {
      const there = roster.find((r) => r.peerId === p.peerId);
      const seated = s.phase === 'lobby' || s.phase === 'finished' || there?.carId === roundCarId(s, p);
      if (there && seated) { this.away.delete(p.peerId); continue; }
      const since = this.away.get(p.peerId) ?? now;
      this.away.set(p.peerId, since);
      // Nobody is in the car right away
      if (!there || now - since > (s.phase === 'prepare' ? PREPARE_MS : AWAY_MS)) this.remove(p.peerId, now);
    }
    const next = this.state;
    if (!next) return;
    if (next.hint && now > next.hint.until) this.change({ hint: null });
    if (next.phase === 'prepare' && (now - this.startedAt > PREPARE_MS || next.players.every((p) => p.ready))) {
      this.change({ phase: 'running', huntAt: Math.round(now + HEAD_START_MS), endAt: Math.round(now + HEAD_START_MS + ROUND_MS) });
    } else if (next.phase === 'running' && now >= next.endAt) this.finish(allDone(next.goals) ? 'escaped' : 'late', now, null);
    else if (next.phase === 'finished' && now > next.endAt + RESULT_MS) this.state = null;
  }

  private change(next: Partial<ChameleonState>): void {
    this.state = { ...this.state!, ...next };
  }

  private player(peerId: string, next: Partial<ChameleonPlayer>): void {
    this.change({ players: this.state!.players.map((p) => (p.peerId === peerId ? { ...p, ...next } : p)) });
  }

  private isHunting(peerId: string, now: number): boolean {
    const s = this.state;
    return s?.phase === 'running' && now >= s.huntAt && s.chameleon !== peerId && s.players.some((p) => p.peerId === peerId);
  }

  private remove(peerId: string, now: number): void {
    const s = this.state!;
    const players = s.players.filter((p) => p.peerId !== peerId);
    this.away.delete(peerId);
    if (!players.length) { this.state = null; return; }
    this.change({ players });
    if ((s.phase === 'prepare' || s.phase === 'running') && (s.chameleon === peerId || players.length < 2)) this.finish('void', now, null);
  }

  private begin(now: number): void {
    const s = this.state!;
    let ticket = s.players.map((p) => 1 / (1 + 3 * (this.been.get(p.nickname) ?? 0)));
    const total = ticket.reduce((a, b) => a + b, 0);
    let left = Math.random() * total;
    ticket = ticket.map((t) => (left -= t));
    const hidden = s.players[Math.max(0, ticket.findIndex((t) => t < 0))];
    this.been.set(hidden.nickname, (this.been.get(hidden.nickname) ?? 0) + 1);

    const area = pick(AREAS.map((_, i) => i).filter((i) => i !== s.area || !s.result));
    const { spots, goals, x, z } = AREAS[area];
    const at = ([sx, sz]: Spot): At => ({ x: sx, z: sz });
    const own = pick(spots.filter((p) => far(at(p), { x, z }) < 380));
    // Out of the chameleon's sight, as far as the area allows
    const away = shuffled(spots.filter((p) => p !== own)).sort((a, b) => Number(far(at(b), at(own)) > APART) - Number(far(at(a), at(own)) > APART));
    let next = 0;
    const players = s.players.map((p) => ({ ...p, ready: false, mistakes: 0, start: p === hidden ? own : away[next++ % away.length] }));

    const chosen: Goal[] = [];
    for (const least of [260, 150, 0]) {
      for (const [name, gx, gz] of shuffled(goals)) {
        const g = { name, x: gx, z: gz, done: false };
        if (chosen.length < 3 && far(g, at(own)) > least && chosen.every((c) => c.name !== name && far(c, g) > least)) chosen.push(g);
      }
    }
    this.places.clear();
    this.away.clear();
    this.recent.clear();
    this.nearest = null;
    this.trail = [Math.round(own[0]), Math.round(own[1])];
    this.startedAt = now;
    this.state = {
      phase: 'prepare', round: ++this.round, players, chameleon: hidden.peerId, model: Number(pick(Object.keys(CHAMELEON_KINDS))), color: Math.floor(Math.random() * PAINTS),
      area, goals: chosen, huntAt: 0, endAt: 0, hint: null, result: null,
    };
  }

  /** An area it is somewhere in; the same one until it expires */
  private giveAway(why: 'idle' | 'away', now: number): void {
    const s = this.state!;
    const at = this.places.get(s.chameleon!);
    if (s.hint || !at) return;
    const [turn, off] = [Math.random() * Math.PI * 2, Math.sqrt(Math.random()) * HINT_RADIUS * 0.7];
    this.change({ hint: { x: Math.round(at.x + Math.cos(turn) * off), z: Math.round(at.z + Math.sin(turn) * off), radius: HINT_RADIUS, until: Math.round(now + HINT_MS), why } });
  }

  private watch(p: ChameleonPlayer, now: number): void {
    const s = this.state!;
    const [me, it] = [this.places.get(p.peerId), this.places.get(s.chameleon!)];
    if (p.peerId === s.chameleon || !me || !it || now < s.huntAt) return;
    const list = this.recent.get(p.peerId) ?? [];
    list.push({ ...it, at: now, distance: Math.round(far(me, it)) });
    while (list.length && now - list[0].at > UNAWARE_MS) this.count(p.nickname, list.shift()!);
    this.recent.set(p.peerId, list);
  }

  private count(nickname: string, n: Near): void {
    if (!this.nearest || n.distance < this.nearest.distance) this.nearest = { ...n, nickname };
  }

  private finish(ending: Ending, now: number, by: string | null): void {
    const s = this.state!;
    // Those who never found out were unaware to the end
    if (ending !== 'hit') for (const p of s.players) this.recent.get(p.peerId)?.forEach((n) => this.count(p.nickname, n));
    const n = this.nearest;
    const result: ChameleonResult = { ending, by, trail: this.trail, closest: n && { nickname: n.nickname, distance: n.distance, x: n.x, z: n.z } };
    this.change({ phase: 'finished', hint: null, endAt: Math.round(now), result });
  }
}
