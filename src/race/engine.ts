import { isInWorld } from '../city/bounds.ts';
import { sanitizeChatText } from '../utils/chat.ts';
import type { RaceDriver, RacePlayer, RacePoint, RaceLeg, RaceRoute, RaceState } from './types.ts';

export const STAGE_RADIUS = 20;
export const GATE_RADIUS = 12;
/** Rally: cars queue up this far behind the start line, and set off one by one */
export const QUEUE_RADIUS = 60;
export const STAGGER_MS = 15_000;
/** Setting off before one's own time, and being put back on the road */
export const EARLY_MS = 10_000;
export const RECOVERY_MS = 30_000;
/** Between two stages of a rally: not enough to repair everything */
export const SERVICE_MS = 60_000;
const MAX_LEGS = 4;
const WEATHER: readonly RaceLeg['weather'][] = ['clear', 'cloudy', 'rain', 'storm', 'fog', 'snow'];
/** With this much of penalties the next jump ends the stage */
const MAX_PENALTY = 10 * RECOVERY_MS;
/** Put back further away than that: not a recovery but a teleport */
const RECOVERY_REACH = 60;
const QUARTER_MILE = 402.336;
const MAX_TIME = 3_600_000;
/** Leaves room for the penalties below MAX_TIME */
const LONGEST = MAX_TIME - MAX_PENALTY - RECOVERY_MS;
const MAX_PLAYERS = 16;
const STATIONARY = 0.5;
const distance = (a: RacePoint, b: RacePoint) => Math.hypot(a.x - b.x, a.z - b.z);
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const id = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 256;
const inRange = (v: unknown, limit: number): v is number => typeof v === 'number' && Math.abs(v) <= limit;

function readPoint(v: unknown): RacePoint | null {
  if (!record(v) || typeof v.x !== 'number' || typeof v.z !== 'number' || !isInWorld(v.x, v.z)) return null;
  return { x: v.x, z: v.z };
}

export function normalizeRoute(raw: unknown): RaceRoute | null {
  if (!record(raw)) return null;
  const { mode, points: input, laps } = raw;
  const name = Array.from(sanitizeChatText(raw.name)).slice(0, 48).join('');
  if (!name || (mode !== 'sprint' && mode !== 'drag' && mode !== 'circuit' && mode !== 'rally' && mode !== 'pilot')) return null;
  if (!Array.isArray(input) || input.length < 2 || input.length > 32) return null;
  if (mode === 'drag' && input.length !== 2) return null;
  if (mode === 'circuit' && input.length < 3) return null;
  if (!inRange(laps, 10) || !Number.isInteger(laps) || laps < 1 || (mode !== 'circuit' && laps !== 1)) return null;
  const points: RacePoint[] = [];
  for (const value of input) {
    const p = readPoint(value);
    if (!p) return null;
    // Keep consecutive gates disjoint, including the staging area and the first gate.
    if (points.length && distance(points[points.length - 1], p) < (mode === 'drag' ? 1 : 35)) return null;
    points.push(p);
  }
  if (mode === 'circuit' && distance(points[0], points[points.length - 1]) < 35) return null;
  if (mode === 'drag') {
    const [a, b] = points;
    const k = QUARTER_MILE / distance(a, b);
    points[1] = { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k };
    if (!readPoint(points[1])) return null;
  }
  const route: RaceRoute = { name, mode, points, laps };
  if (isRally(route) && inRange(raw.hour, 24) && raw.hour >= 0) route.hour = raw.hour;
  if (isRally(route) && raw.legs !== undefined) {
    if (!Array.isArray(raw.legs) || raw.legs.length < 2 || raw.legs.length > MAX_LEGS) return null;
    route.legs = [];
    for (const leg of raw.legs) {
      const weather = WEATHER.find(w => record(leg) && w === leg.weather);
      if (!weather || !inRange(leg.hour, 24) || leg.hour < 0) return null;
      route.legs.push({ hour: leg.hour, weather });
    }
  }
  return route;
}

/** Against the clock on a mountain road, with a voice or with a friend reading the notes */
export const isRally = (route: Pick<RaceRoute, 'mode'>): boolean => route.mode === 'rally' || route.mode === 'pilot';

/** Time of all the stages so far */
export const totalMs = (d: RaceDriver): number => (d.legTimes ?? []).reduce((sum, t) => sum + t, d.timeMs ?? 0);

/** The same stage back */
const turned = (route: RaceRoute): RaceRoute => ({
  ...route, name: route.name.split(' – ').reverse().join(' – '), points: [...route.points].reverse(),
});

export function targetCount(route: RaceRoute): number {
  return route.mode === 'circuit' ? route.points.length * route.laps : route.points.length - 1;
}

export function nextTarget(route: RaceRoute, passed: number): RacePoint {
  return route.points[Math.min(passed + 1, targetCount(route)) % route.points.length];
}

export const stageRadius = (route: RaceRoute): number => (isRally(route) ? QUEUE_RADIUS : STAGE_RADIUS);

/** Rally: numbers of gates (as in `passed`) at which split times are taken */
export function splitGates(route: RaceRoute): number[] {
  const count = targetCount(route);
  return [1, 2, 3].map((k) => Math.round((count * k) / 4)).filter((g, i, all) => g > 0 && g < count && g !== all[i - 1]);
}

/** When this driver sets off, on the clock of `startAt` */
export const driverStart = (race: RaceState, d: RaceDriver): number => race.startAt + (d.startMs ?? 0);

/** Metres past the start line of a rally stage, negative behind it. The first gate stands straight ahead of it */
export function pastStart(route: RaceRoute, p: RacePoint): number {
  const [a, b] = route.points;
  return ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / distance(a, b);
}

/** Rebuild only the fields used by the UI. Reject inconsistent progress or an impossible phase. */
export function readRaceState(raw: unknown): RaceState | null {
  if (!record(raw)) return null;
  const { phase, startAt, drivers: list } = raw;
  if (phase !== 'lobby' && phase !== 'countdown' && phase !== 'running' && phase !== 'service' && phase !== 'finished') return null;
  if (!id(raw.id) || !inRange(startAt, Number.MAX_SAFE_INTEGER) || (phase === 'lobby' && startAt !== 0)) return null;
  const route = normalizeRoute(raw.route);
  if (!route || !Array.isArray(list) || list.length > MAX_PLAYERS || (!list.length && phase !== 'lobby')) return null;
  const { leg } = raw;
  if (route.legs ? !inRange(leg, route.legs.length - 1) || !Number.isInteger(leg) || leg < 0 : leg !== undefined || phase === 'service') return null;
  const drivers: RaceDriver[] = [];
  const count = targetCount(route);
  const rally = isRally(route);
  for (const v of list) {
    if (!record(v)) return null;
    const { peerId, carId, status, passed, timeMs, ready, distance } = v;
    const nickname = sanitizeChatText(v.nickname);
    if (!id(peerId) || !id(carId) || !nickname || drivers.some(d => d.peerId === peerId || d.carId === carId)) return null;
    if (typeof ready !== 'boolean' || !inRange(distance, 200_000) || distance < 0) return null;
    if (!inRange(passed, count) || !Number.isInteger(passed) || passed < 0) return null;
    if (status !== 'joined' && status !== 'racing' && status !== 'finished' && status !== 'falseStart' && status !== 'dnf') return null;
    if (status === 'finished') {
      if (passed !== count || !inRange(timeMs, MAX_TIME) || timeMs <= 0) return null;
    } else if (timeMs !== null || passed === count) return null;
    if (ready && status !== 'joined') return null;
    if (phase === 'lobby' && status !== 'joined') return null;
    if (phase === 'countdown' && (status === 'racing' || status === 'finished')) return null;
    if (phase === 'service' && status === 'finished') return null;
    if (status === 'joined' && phase !== 'lobby' && phase !== 'countdown' && phase !== 'service' && !(rally && phase === 'running')) return null;
    if (status === 'racing' && phase !== 'running') return null;
    if ((status === 'joined' || status === 'falseStart' || phase === 'countdown') && passed !== 0) return null;
    const driver: RaceDriver = { peerId, nickname, carId, status, passed, timeMs, ready, distance };
    if (route.mode === 'drag' && phase !== 'lobby') {
      const finish = readPoint(v.dragFinish);
      if (!finish || Math.hypot(finish.x - route.points[1].x, finish.z - route.points[1].z) > STAGE_RADIUS + 1e-6) return null;
      driver.dragFinish = finish;
    }
    if (rally && phase !== 'lobby') {
      const { startMs, penaltyMs, splits } = v;
      if (!inRange(startMs, MAX_TIME) || startMs < 0 || !inRange(penaltyMs, MAX_TIME) || penaltyMs < 0) return null;
      if (!Array.isArray(splits) || splits.length > 3 || !splits.every((t) => inRange(t, MAX_TIME) && t > 0)) return null;
      Object.assign(driver, { startMs, penaltyMs, splits: [...splits] });
      if (route.legs) {
        const { legTimes } = v;
        if (!Array.isArray(legTimes) || legTimes.length > MAX_LEGS || !legTimes.every((t) => inRange(t, MAX_TIME) && t > 0)) return null;
        driver.legTimes = [...legTimes];
      }
    }
    if (route.mode === 'pilot' && record(v.coDriver)) {
      const name = sanitizeChatText(v.coDriver.nickname);
      if (!id(v.coDriver.peerId) || !name) return null;
      driver.coDriver = { peerId: v.coDriver.peerId, nickname: name };
    }
    drivers.push(driver);
  }
  if (phase === 'running' && !drivers.some(d => d.status === 'racing' || (rally && d.status === 'joined'))) return null;
  if ((phase === 'countdown' || phase === 'service') && !drivers.some(d => d.status === 'joined')) return null;
  return { id: raw.id, phase, route, drivers, startAt, ...(route.legs && { leg: leg as number }) };
}

function laneFinish(route: RaceRoute, start: RacePoint): RacePoint {
  const [a, b] = route.points;
  return { x: start.x + (b.x - a.x), z: start.z + (b.z - a.z) };
}

interface Sample extends RacePoint {
  carId: string;
  speed: number;
  at: number;
  jump?: number;
}

/** Fraction of the sample segment at first entry into a circular checkpoint. */
function gateEntry(a: RacePoint, b: RacePoint, gate: RacePoint): number | null {
  const x = b.x - a.x, z = b.z - a.z;
  const length = Math.hypot(x, z);
  if (!length) return null;
  const dx = gate.x - a.x, dz = gate.z - a.z;
  const along = (dx * x + dz * z) / length;
  const side = (dx * z - dz * x) / length;
  if (Math.abs(side) > GATE_RADIUS) return null;
  const entry = (along - Math.sqrt(GATE_RADIUS ** 2 - side ** 2)) / length;
  return entry >= 0 && entry <= 1 ? entry : null;
}

/** The finish of a drag or a rally is a line across the way there, not the near side of a circle. */
function lineEntry(a: RacePoint, b: RacePoint, start: RacePoint, finish: RacePoint): number | null {
  const length = distance(start, finish);
  const x = (finish.x - start.x) / length, z = (finish.z - start.z) / length;
  const remaining = (p: RacePoint) => (finish.x - p.x) * x + (finish.z - p.z) * z;
  const before = remaining(a), after = remaining(b);
  if (before <= 0 || after > 0) return null;
  const t = before / (before - after);
  const side = (a.x + (b.x - a.x) * t - finish.x) * z - (a.z + (b.z - a.z) * t - finish.z) * x;
  return Math.abs(side) <= GATE_RADIUS ? t : null;
}

interface GridEntry {
  start: Sample;
  spareMetres: number;
}

// Only host time replenishes the travel allowance. Bank up to 150 ms for packets
// arriving together, without giving a fresh distance bonus to every sample.
function jumped(grid: GridEntry, a: Sample, b: Sample, elapsedMs: number): boolean {
  const maxSpeed = Math.min(120, Math.max(a.speed, b.speed) * 1.5 + 1);
  const burst = 0.15 * maxSpeed;
  const available = Math.min(burst, grid.spareMetres) + maxSpeed * Math.min(1, elapsedMs / 1000);
  grid.spareMetres = Math.min(burst, available - distance(a, b));
  return a.jump !== b.jump || grid.spareMetres < 0;
}

const rank = { finished: 0, racing: 1, joined: 2, dnf: 3, falseStart: 4 };
/** Times that count already, for the order of those with the same status */
const settled = (d: RaceDriver): number => (d.status === 'finished' || d.status === 'joined' ? totalMs(d) : 0);
let round = 0;

export class RaceHost {
  private race: RaceState | null = null;
  /** As it was announced: `race.route` turns round after every stage of a rally */
  private base: RaceRoute | null = null;
  private samples = new Map<string, Sample>();
  private grid = new Map<string, GridEntry>();

  get active(): boolean {
    return !!this.race;
  }

  snapshot(): RaceState | null {
    if (!this.race) return null;
    const state = structuredClone(this.race);
    state.drivers.sort((a, b) => rank[a.status] - rank[b.status] || settled(a) - settled(b)
      || b.passed - a.passed || a.distance - b.distance);
    return state;
  }

  private open(route: RaceRoute): void {
    this.grid.clear();
    this.race = { id: `${Date.now()}-${++round}`, route, phase: 'lobby', startAt: 0, drivers: [], ...(route.legs && { leg: 0 }) };
    this.base = route;
  }

  action(peerId: string, isHost: boolean, raw: unknown, players: RacePlayer[], now: number): string | null {
    const player = players.find(p => p.peerId === peerId);
    if (!player || !record(raw)) return 'Nieprawidłowe zgłoszenie.';
    const { type } = raw;
    if (!isHost && type !== 'join' && type !== 'leave') return 'Tylko gospodarz może zarządzać wyścigiem.';
    this.tick(players, now);
    const race = this.race;
    if (type === 'create') {
      if (race) return 'Najpierw zamknij obecny wyścig.';
      const route = normalizeRoute(raw.route);
      if (!route) return 'Nieprawidłowa trasa.';
      this.open(route);
      return null;
    }
    if (!race || raw.id !== race.id) return 'Ten wyścig jest już nieaktualny.';
    const driver = race.drivers.find(d => d.peerId === peerId);
    switch (type) {
      case 'join': {
        if (race.phase !== 'lobby') return 'Zapisy są już zamknięte.';
        if (!id(player.carId) || !id(peerId)) return 'Najpierw wsiądź za kierownicę.';
        if (driver || race.drivers.some(d => d.carId === player.carId)) return 'To auto już startuje.';
        if (race.drivers.length >= MAX_PLAYERS) return 'Brak miejsc w wyścigu.';
        const nickname = sanitizeChatText(player.nickname) || 'Gracz';
        race.drivers.push({ peerId, nickname, carId: player.carId, status: 'joined', passed: 0, timeMs: null, ready: false, distance: 0 });
        break;
      }
      case 'leave':
        if (!driver || (driver.status !== 'joined' && driver.status !== 'racing')) return 'Nie bierzesz udziału w wyścigu.';
        if (race.phase === 'lobby') race.drivers = race.drivers.filter(d => d !== driver);
        else driver.status = 'dnf';
        break;
      case 'start':
        if (race.phase !== 'lobby' || !race.drivers.length) return 'Brak kierowców na starcie.';
        if (!race.drivers.every(d => d.ready)) return race.route.mode === 'pilot' ? 'Każda załoga musi stać przed linią startu, z pilotem w aucie.' : 'Wszyscy kierowcy muszą zatrzymać się w strefie startu.';
        race.phase = 'countdown';
        race.startAt = now + 3000;
        // Whoever stands closest to the line goes first
        if (isRally(race.route)) {
          const past = (d: RaceDriver) => pastStart(race.route, this.samples.get(d.peerId)!);
          [...race.drivers].sort((a, b) => past(b) - past(a)).forEach((d, i) => Object.assign(d, { startMs: i * STAGGER_MS, penaltyMs: 0, splits: [], ...(race.route.legs && { legTimes: [] }) }));
        }
        for (const d of race.drivers) {
          const start = this.samples.get(d.peerId)!;
          this.grid.set(d.peerId, { start, spareMetres: 6 });
          if (race.route.mode === 'drag') d.dragFinish = laneFinish(race.route, start);
          d.distance = distance(start, d.dragFinish ?? nextTarget(race.route, 0));
        }
        break;
      case 'cancel':
        this.race = null;
        this.grid.clear();
        break;
      case 'rematch':
        if (race.phase !== 'finished') return 'Wyścig jeszcze trwa.';
        this.open(this.base!);
        break;
      default:
        return 'Nieznana akcja wyścigu.';
    }
    this.tick(players, now);
    return null;
  }

  /** The co-driver is whoever sits nearest to the driver */
  private crew(d: RaceDriver, players: RacePlayer[]): void {
    const [mate] = players.filter(p => p.ride?.carId === d.carId).sort((a, b) => a.ride!.seat - b.ride!.seat);
    if (mate) d.coDriver = { peerId: mate.peerId, nickname: sanitizeChatText(mate.nickname) || 'Gracz' };
    else delete d.coDriver;
  }

  private stage(d: RaceDriver, route: RaceRoute, now: number): void {
    const s = this.samples.get(d.peerId);
    d.distance = s ? distance(s, route.points[0]) : 0;
    d.ready = !!s && s.carId === d.carId && now - s.at <= 1000 && d.distance <= stageRadius(route) && s.speed <= STATIONARY
      && (route.mode !== 'drag' || !!readPoint(laneFinish(route, s))) && (!isRally(route) || pastStart(route, s) <= 0)
      && (route.mode !== 'pilot' || !!d.coDriver);
  }

  private advance(race: RaceState, now: number): void {
    if (race.phase === 'countdown' && now >= race.startAt) race.phase = 'running';
    if (race.phase === 'service' && now >= race.startAt) this.leaveService(race);
    for (const d of race.drivers) {
      d.ready = false;
      if (d.status !== 'joined' && d.status !== 'racing') continue;
      const s = this.samples.get(d.peerId);
      if (!s || now - s.at > 5000 || now - race.startAt > LONGEST) d.status = 'dnf';
      else if (race.phase === 'running' && now >= driverStart(race, d)) d.status = 'racing';
      d.ready = d.status === 'joined';
    }
    if (race.drivers.some(d => d.status === 'joined' || d.status === 'racing')) return;
    const { legs } = race.route;
    if (legs && race.leg! + 1 < legs.length && race.drivers.some(d => d.status === 'finished')) this.enterService(race, now);
    else race.phase = 'finished';
  }

  /** Everybody still in it is through the stage: the clock of the service starts for all at once */
  private enterService(race: RaceState, now: number): void {
    race.phase = 'service';
    race.startAt = now + SERVICE_MS;
    race.leg!++;
    race.route = turned(race.route);
    // The leader opens the road
    race.drivers.filter(d => d.status === 'finished').sort((a, b) => totalMs(a) - totalMs(b)).forEach((d, i) => {
      d.legTimes!.push(d.timeMs!);
      Object.assign(d, { status: 'joined', passed: 0, timeMs: null, ready: true, startMs: i * STAGGER_MS, penaltyMs: 0, splits: [] });
    });
  }

  private leaveService(race: RaceState): void {
    race.phase = 'running';
    for (const d of race.drivers) {
      const start = this.samples.get(d.peerId);
      if (d.status !== 'joined' || !start) continue;
      this.grid.set(d.peerId, { start, spareMetres: 6 });
      // Not back behind the line in time: the clock runs already
      if (pastStart(race.route, start) > 0.5) Object.assign(d, { startMs: 0, penaltyMs: EARLY_MS });
    }
  }

  tick(players: RacePlayer[], now: number): void {
    const ownsCar = (peer: string, car: string) => players.some(p => p.peerId === peer && p.carId === car);
    for (const [peer, s] of this.samples) {
      if (!ownsCar(peer, s.carId)) this.samples.delete(peer);
    }
    const race = this.race;
    if (!race || race.phase === 'finished') return;
    if (race.phase === 'lobby') {
      race.drivers = race.drivers.filter(d => ownsCar(d.peerId, d.carId));
      for (const d of race.drivers) {
        if (race.route.mode === 'pilot') this.crew(d, players);
        this.stage(d, race.route, now);
      }
      return;
    }
    for (const d of race.drivers) {
      if ((d.status === 'joined' || d.status === 'racing') && !ownsCar(d.peerId, d.carId)) d.status = 'dnf';
      // The notes left with the co-driver
      const { coDriver } = d;
      if (coDriver && d.status !== 'finished' && !players.some(p => p.peerId === coDriver.peerId && p.ride?.carId === d.carId)) d.status = 'dnf';
    }
    this.advance(race, now);
  }

  /** Only the room's normal car stream supplies positions. All timing uses host receipt times. */
  sample(peerId: string, carId: string, point: RacePoint, speed: number, now: number, jump?: number): void {
    const position = readPoint(point);
    if (!position || !Number.isFinite(speed) || !Number.isFinite(now)) return;
    const prev = this.samples.get(peerId);
    if (prev && now < prev.at) return;
    const current: Sample = { ...position, speed: Math.abs(speed), carId, at: now, jump };
    this.samples.set(peerId, current);
    const race = this.race;
    if (!race || race.phase === 'finished') return;
    const d = race.drivers.find(v => v.peerId === peerId);
    if (!d || (d.status !== 'joined' && d.status !== 'racing')) return;
    if (race.phase === 'lobby') {
      this.stage(d, race.route, now);
      return;
    }
    if (race.phase === 'service') {
      d.distance = distance(current, race.route.points[0]);
      this.advance(race, now);
      return;
    }
    const grid = this.grid.get(peerId)!;
    const { start } = grid;
    if (prev && isRally(race.route) && now < driverStart(race, d) && carId === d.carId) {
      this.queue(d, race, prev, current);
      this.advance(race, now);
      return;
    }
    const since = Math.max(prev?.at ?? now, driverStart(race, d));
    if (!prev || carId !== d.carId || now - prev.at > 5000 || now - race.startAt > LONGEST) {
      d.status = 'dnf';
    } else if (now < race.startAt) {
      if (current.speed > STATIONARY || distance(start, current) > 0.5 || current.jump !== start.jump) d.status = 'falseStart';
    } else if (jumped(grid, prev, current, now - since)) {
      // Rolled into the forest: back on the road for a penalty
      if (isRally(race.route) && distance(prev, current) <= RECOVERY_REACH && (d.penaltyMs ?? 0) < MAX_PENALTY) {
        d.penaltyMs = (d.penaltyMs ?? 0) + RECOVERY_MS;
        this.grid.set(peerId, { start, spareMetres: 6 });
      } else d.status = 'dnf';
    } else {
      this.progress(d, race, start, prev, current, since);
    }
    this.advance(race, now);
  }

  /** Rally, before one's own start: free to move up in the queue, but crossing the line starts the clock and costs time */
  private queue(d: RaceDriver, race: RaceState, a: Sample, b: Sample): void {
    d.distance = distance(b, nextTarget(race.route, 0));
    if (pastStart(race.route, a) > 0.5 || pastStart(race.route, b) <= 0.5) return;
    // During the countdown the clock can only start together with the race
    d.startMs = Math.max(0, b.at - race.startAt);
    d.penaltyMs = EARLY_MS;
  }

  private progress(d: RaceDriver, race: RaceState, start: Sample, a: Sample, b: Sample, since: number): void {
    const { route } = race;
    let last = -1;
    const time = (t: number) => Math.max(1, Math.round(since + t * (b.at - since) - driverStart(race, d) + (d.penaltyMs ?? 0)));
    // A delayed sample may span several gates. Their crossing times must be increasing.
    while (d.passed < targetCount(route)) {
      const gate = d.dragFinish ?? nextTarget(route, d.passed);
      const rallyFinish = isRally(route) && d.passed + 1 === targetCount(route);
      const t = d.dragFinish ? lineEntry(a, b, start, gate)
        : rallyFinish ? lineEntry(a, b, route.points[d.passed], gate) : gateEntry(a, b, gate);
      if (t === null || t <= last) {
        d.distance = distance(b, gate);
        return;
      }
      last = t;
      d.passed++;
      if (d.splits && splitGates(route).includes(d.passed)) d.splits.push(time(last));
    }
    d.status = 'finished';
    d.timeMs = time(last);
    d.distance = 0;
  }
}
