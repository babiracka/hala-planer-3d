/**
 * Sector times and the live delta, shared by Tor Krzywa and Tor Poznań. The two timers keep deciding what a
 * valid lap is; this only watches how far along the centreline the car is.
 *
 * A sector counts when its line is driven over forwards. A lap that skips a line (cut, wrong way round) has no
 * sectors and no delta, but it still counts as a lap wherever it did before.
 */

import type { LapStats } from './multiplayer';

export type SplitTrack = 'krzywa' | 'poznan';
export type SectorTimes = [number, number, number];
export type SectorBests = [number | null, number | null, number | null];
/** Like in F1: best in the room / own best / slower */
export type SectorTone = 'purple' | 'green' | 'yellow';

/** Optional extras of the lap stats sent to the room; older builds neither send nor read them */
export interface SectorStats {
  /** Sectors of the best lap */
  lapSectors?: SectorTimes;
  /** Best single sectors, not necessarily from one lap */
  sectorBests?: SectorBests;
}

export interface SplitsView {
  sectors: ReadonlyArray<{ ms: number; tone: SectorTone } | null>;
}

interface RecordLap {
  ms: number;
  sectors: SectorTimes | null;
  /** Time at every TRACE_STEP metres of the lap */
  trace: number[] | null;
}

const TRACE_STEP = 10;
/** Further than this in one frame is a cut or a teleport, not driving */
const MAX_STEP = 40;
/** The sector lines reach this far from the centreline */
const LINE_HALF_WIDTH = 10;
/** The lap clock may start a little before the line (entry chute of Tor Krzywa) */
const START_SLACK = 60;
const MAX_TIME = 3_600_000;

const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0 && v < MAX_TIME;

/** Checks what came over the network or from storage */
export function readSectorTimes(v: unknown): SectorTimes | undefined {
  return Array.isArray(v) && v.length === 3 && v.every(isTime) ? (v.slice() as SectorTimes) : undefined;
}

export function readSectorBests(v: unknown): SectorBests | undefined {
  if (!Array.isArray(v) || v.length !== 3) return undefined;
  return v.map((t) => (isTime(t) ? t : null)) as SectorBests;
}

export function readSectorStats(v: { lapSectors?: unknown; sectorBests?: unknown }): SectorStats {
  return { lapSectors: readSectorTimes(v.lapSectors), sectorBests: readSectorBests(v.sectorBests) };
}

/** One player's lap times from the network, for either track */
export function sanitizeLapStats(v: object): LapStats {
  const m = v as Record<string, unknown>;
  const time = (t: unknown) => (typeof t === 'number' && Number.isFinite(t) ? t : null);
  return {
    bestLapMs: time(m.bestLapMs),
    lastLapMs: time(m.lastLapMs),
    lapsCompleted: Math.max(0, Math.floor(time(m.lapsCompleted) ?? 0)),
    timingActive: Boolean(m.timingActive),
    ...readSectorStats(m),
  };
}

const NO_BESTS = (): SectorBests => [null, null, null];
const minOf = (a: number | null, b: number | null): number | null => (a === null ? b : b === null ? a : Math.min(a, b));

let inRoom = false;
/** Best sectors of the other players in the room */
const others: Record<SplitTrack, SectorBests> = { krzywa: NO_BESTS(), poznan: NO_BESTS() };
/** Own best sectors since joining the room */
const ownInRoom: Record<SplitTrack, SectorBests> = { krzywa: NO_BESTS(), poznan: NO_BESTS() };

/** A new room (or none): its best sectors start from scratch */
export function resetRoomSectors(): void {
  ownInRoom.krzywa = NO_BESTS();
  ownInRoom.poznan = NO_BESTS();
}

export function getRoomSectorBests(track: SplitTrack): SectorBests {
  return [...ownInRoom[track]];
}

/** Everybody else's times, for the purple sectors; null = not in a room */
export function setRoomSectors(players: ReadonlyArray<SectorStats & { poznan?: SectorStats }> | null): void {
  inRoom = players !== null;
  const best = (list: ReadonlyArray<SectorStats | undefined>): SectorBests => {
    const out = NO_BESTS();
    for (const p of list) for (let i = 0; i < 3; i++) out[i] = minOf(out[i], p?.sectorBests?.[i] ?? null);
    return out;
  };
  others.krzywa = best(players ?? []);
  others.poznan = best((players ?? []).map((p) => p.poznan));
}

const EMPTY_VIEW: SplitsView = { sectors: [null, null, null] };

export class LapSplits {
  /** Fastest lap known: what the delta is measured against */
  private record: RecordLap | null = null;
  private bests = NO_BESTS();

  private running = false;
  /** This lap skipped a sector line */
  private broken = false;
  private crossed = 0;
  private splits: number[] = [];
  private trace: number[] = [];
  private prevS = NaN;
  private prevMs = 0;

  /** Replaced (not changed) on every new sector, so React sees it */
  view: SplitsView = EMPTY_VIEW;
  /** Against the record at the same place on the track; null = nothing to compare with */
  deltaMs: number | null = null;

  /**
   * @param lines distance of the first and second sector line from the start line (m)
   * @param storageKey where the record's sectors and trace are kept; without it they last until the page is closed
   */
  constructor(
    private readonly track: SplitTrack,
    private readonly length: number,
    private readonly lines: readonly [number, number],
    private readonly storageKey?: string
  ) {}

  get recordMs(): number | null {
    return this.record?.ms ?? null;
  }

  /** A record saved by itself (also by an older build): sectors and trace only if they belong to that very lap */
  load(recordMs: number | null): void {
    if (recordMs !== null) this.record = { ms: recordMs, sectors: null, trace: null };
    if (!this.storageKey) return;
    try {
      const v = JSON.parse(localStorage.getItem(this.storageKey) ?? 'null');
      if (!v || typeof v !== 'object') return;
      this.bests = readSectorBests(v.bests) ?? NO_BESTS();
      if (!this.record || v.ms !== Math.round(this.record.ms)) return;
      this.record.sectors = readSectorTimes(v.sectors) ?? null;
      const cells = Math.floor(this.length / TRACE_STEP) + 1;
      if (Array.isArray(v.trace) && v.trace.length === cells && v.trace.every((t: unknown) => t === 0 || isTime(t))) {
        this.record.trace = v.trace;
      }
    } catch {
      // Damaged or unavailable storage: no sectors until the next record
    }
  }

  private save(): void {
    if (!this.storageKey) return;
    const r = this.record;
    try {
      localStorage.setItem(
        this.storageKey,
        JSON.stringify({ ms: r && Math.round(r.ms), sectors: r?.sectors, trace: r?.trace?.map(Math.round), bests: this.bests })
      );
    } catch {
      // Private mode: kept until the page is closed
    }
  }

  /** The lap clock starts. The previous lap's sectors stay on screen until the first new one */
  start(): void {
    this.running = true;
    this.broken = false;
    this.crossed = 0;
    this.splits = [];
    this.trace = [0];
    this.prevS = 0;
    this.prevMs = 0;
    this.deltaMs = null;
  }

  stop(): void {
    this.running = false;
    this.deltaMs = null;
    this.view = EMPTY_VIEW;
  }

  /** The rest of this lap has no sectors and no delta */
  break(): void {
    if (this.broken) return;
    this.broken = true;
    this.deltaMs = null;
    this.view = EMPTY_VIEW;
  }

  /** Every frame of a running lap: `s` = distance from the start line (NaN = off the track), `d` = from the centreline */
  step(s: number, d: number, elapsedMs: number): void {
    if (!this.running || this.broken) return;
    if (Number.isNaN(s)) {
      this.prevS = NaN;
      this.deltaMs = null;
      return;
    }
    if (this.crossed === 0 && s > this.length - START_SLACK) s -= this.length;
    else if (this.crossed === 2 && s < START_SLACK) s += this.length;

    const from = this.prevS;
    const fromMs = this.prevMs;
    this.prevS = s;
    this.prevMs = elapsedMs;
    const driven = Math.abs(s - from) <= MAX_STEP;
    const at = (mark: number) => fromMs + ((elapsedMs - fromMs) * (mark - from)) / (s - from);

    if (this.crossed < 2 && s >= this.lines[this.crossed]) {
      if (!driven || Math.abs(d) > LINE_HALF_WIDTH) {
        this.break();
        return;
      }
      const lineMs = at(this.lines[this.crossed]);
      this.addSector(lineMs - (this.splits[0] ?? 0));
      this.splits.push(lineMs);
      this.crossed++;
    }

    if (driven && s > from) {
      for (let k = Math.max(1, Math.floor(from / TRACE_STEP) + 1); k * TRACE_STEP <= s; k++) {
        this.trace[k] = at(k * TRACE_STEP);
      }
    }
    const ref = this.refAt(s);
    this.deltaMs = ref === null ? null : elapsedMs - ref;
  }

  /** The timer accepted a lap. Returns its sectors, or null if a line was missed */
  finish(lapMs: number): SectorTimes | null {
    let sectors: SectorTimes | null = null;
    if (this.running && !this.broken && this.crossed === 2) {
      const [a, b] = this.splits;
      sectors = [a, b - a, lapMs - b];
      this.addSector(sectors[2]);
    }
    if (this.record === null || lapMs < this.record.ms) {
      this.record = { ms: lapMs, sectors, trace: sectors && this.closeTrace(lapMs) };
      this.save();
    }
    this.running = false;
    return sectors;
  }

  private addSector(ms: number): void {
    const i = this.crossed;
    const own = this.bests[i];
    const room = ownInRoom[this.track];
    const roomBest = minOf(others[this.track][i], room[i]);
    const tone: SectorTone =
      inRoom && (roomBest === null || ms <= roomBest) ? 'purple' : own === null || ms <= own ? 'green' : 'yellow';
    room[i] = minOf(room[i], ms);
    const shown = i === 0 ? [null, null, null] : [...this.view.sectors];
    shown[i] = { ms, tone };
    this.view = { sectors: shown };
    if (own === null || ms < own) {
      this.bests[i] = ms;
      this.save();
    }
  }

  /** Fills the gaps left by shortcuts; null when the times do not grow along the lap */
  private closeTrace(lapMs: number): number[] | null {
    const cells = Math.floor(this.length / TRACE_STEP) + 1;
    const out: number[] = [0];
    for (let k = 1; k < cells; k++) {
      const t = this.trace[k];
      if (t === undefined) continue;
      const last = out.length - 1;
      if (t < out[last] || t > lapMs) return null;
      for (let g = last + 1; g <= k; g++) out[g] = out[last] + ((t - out[last]) * (g - last)) / (k - last);
    }
    const last = out.length - 1;
    const end = this.length / TRACE_STEP;
    for (let g = last + 1; g < cells; g++) out[g] = out[last] + ((lapMs - out[last]) * (g - last)) / (end - last);
    return out;
  }

  private refAt(s: number): number | null {
    const r = this.record;
    if (!r?.trace) return null;
    const pos = Math.max(0, Math.min(this.length, s)) / TRACE_STEP;
    const k = Math.min(Math.floor(pos), r.trace.length - 1);
    const endPos = k + 1 < r.trace.length ? k + 1 : this.length / TRACE_STEP;
    const next = k + 1 < r.trace.length ? r.trace[k + 1] : r.ms;
    return endPos > k ? r.trace[k] + ((next - r.trace[k]) * (pos - k)) / (endPos - k) : next;
  }
}

/** 32.41 or 1:12.41 */
export function formatSector(ms: number): string {
  const cs = Math.floor(ms / 10);
  const sec = (cs % 6000) / 100;
  return cs < 6000 ? sec.toFixed(2) : `${Math.floor(cs / 6000)}:${sec.toFixed(2).padStart(5, '0')}`;
}

export function formatSignedDelta(ms: number): string {
  return `${ms < 0 ? '−' : '+'}${(Math.abs(ms) / 1000).toFixed(2)}`;
}
