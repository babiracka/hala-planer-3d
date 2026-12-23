/**
 * Arrows to a beat, like the dancing in San Andreas. Both players get arrows on the same beats, but different ones,
 * worked out from a common seed: nothing but the seed has to be sent, and everybody is judged by their own clock.
 */
export type Arrow = 0 | 1 | 2 | 3;

export const BEAT_MS = 600;
/** Beats before the first arrow, to see it coming */
export const LEAD_BEATS = 4;
const REST = 0.38;
const PERFECT_MS = 80;
export const GOOD_MS = 170;

export type Verdict = 'perfect' | 'good' | 'miss';
export const POINTS: Record<Verdict, number> = { perfect: 3, good: 2, miss: -2 };

function hash(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 1, 0xc2b2ae35) ^ Math.imul(c + 7, 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** The arrow of player `who` (0 or 1) on a beat, null = a rest for both */
export function arrowAt(seed: number, who: 0 | 1, beat: number): Arrow | null {
  if (beat < 0 || (beat > 0 && hash(seed, beat, 9) < REST)) return null;
  const first = Math.floor(hash(seed, beat, 0) * 4);
  return (who === 0 ? first : (first + 1 + Math.floor(hash(seed, beat, 1) * 3)) % 4) as Arrow;
}

export class RhythmTrack {
  /** Every beat before this one is settled */
  private next = 0;
  constructor(readonly seed: number, readonly who: 0 | 1, private readonly startMs: number) {}

  /** Beats since the start, with a fraction; negative during the lead */
  beatAt(now: number): number { return (now - this.startMs) / BEAT_MS - LEAD_BEATS; }
  isSettled(beat: number): boolean { return beat < this.next; }

  /** Null: there was no arrow to hit */
  press(arrow: Arrow, now: number): { beat: number; verdict: Verdict } | null {
    const at = this.beatAt(now);
    const beat = Math.round(at);
    const off = Math.abs(at - beat) * BEAT_MS;
    const wanted = arrowAt(this.seed, this.who, beat);
    if (beat < this.next || wanted === null || off > GOOD_MS) return null;
    this.next = beat + 1;
    return { beat, verdict: arrow !== wanted ? 'miss' : off <= PERFECT_MS ? 'perfect' : 'good' };
  }

  /** Arrows that went by untouched */
  step(now: number, onMiss: (beat: number) => void): void {
    const passed = Math.floor(this.beatAt(now) - GOOD_MS / BEAT_MS);
    for (; this.next <= passed; this.next++) if (arrowAt(this.seed, this.who, this.next) !== null) onMiss(this.next);
  }
}
