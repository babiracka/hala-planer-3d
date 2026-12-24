import type { MountainRoad } from '../city/mountainRoad.ts';
import type { RacePoint } from '../race/types.ts';

/**
 * Pace notes worked out from the axis of a mountain road (a cross-section every ~3 m): bends with a grade from 1
 * (sharp) to 6 (hardly a bend), hairpins, crests, and the distance to the next note. Runs in Node as it is.
 */
export interface Note {
  /** Metres from the start of the stage */
  at: number;
  end: number;
  /** 1 = right, -1 = left, 0 = only a crest */
  dir: 1 | -1 | 0;
  /** 0 = hairpin */
  grade: number;
  long: boolean;
  /** Turns in (1) or opens up (-1) in its second half */
  change: 1 | -1 | 0;
  crest: boolean;
  /** Metres of road between this note and the next one */
  gap: number;
}

/** A stretch of the road in the direction of driving */
export interface StagePath {
  from: number;
  to: number;
  /** 1 = the way the road is stored, -1 = back */
  step: 1 | -1;
  length: number;
}

/** Radius (m) up to which a bend gets grade 1, 2, ... 6 */
const GRADES = [18, 30, 48, 75, 115, 220];
const HAIRPIN = (130 * Math.PI) / 180;
const MIN_ANGLE = (8 * Math.PI) / 180;
/** Curvature is taken over this many sections to either side */
const WINDOW = 3;
/** Change of slope over 40 m to either side; this road has only gentle crests */
const CREST = 0.03;
const CREST_REACH = 14;

export function sectionAt(road: MountainRoad, way: number): number {
  let lo = 0;
  let hi = road.n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (road.way[mid] < way) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** The section closest to a point, and how far it is */
export function nearestOn({ xz }: MountainRoad, p: RacePoint, from = 0, to = xz.length / 2 - 1): { i: number; d: number } {
  let best = Infinity;
  let at = from;
  for (let i = from; i <= to; i++) {
    const d = (xz[i * 2] - p.x) ** 2 + (xz[i * 2 + 1] - p.z) ** 2;
    if (d < best) { best = d; at = i; }
  }
  return { i: at, d: Math.sqrt(best) };
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export function stagePath(road: MountainRoad, from: number, to: number): StagePath {
  return { from, to, step: to > from ? 1 : -1, length: Math.abs(road.way[to] - road.way[from]) };
}

export function buildNotes(road: MountainRoad, path: StagePath): Note[] {
  const { from, to, step } = path;
  const count = Math.abs(to - from) + 1;
  const at = (k: number) => from + step * k;
  const s = Float64Array.from({ length: count }, (_, k) => Math.abs(road.way[at(k)] - road.way[from]));
  const last = road.n - 1;
  const bend = Float64Array.from({ length: count }, (_, k) => {
    const a = Math.max(0, at(k) - WINDOW);
    const b = Math.min(last, at(k) + WINDOW);
    const turn = wrap(Math.atan2(road.dir[b * 2 + 1], road.dir[b * 2]) - Math.atan2(road.dir[a * 2 + 1], road.dir[a * 2]));
    // Seen the other way round a right-hander is a left-hander
    return (step * turn) / (road.way[b] - road.way[a]);
  });

  const notes: Note[] = [];
  const limit = 1 / GRADES[5];
  for (let k = 0; k < count;) {
    const dir = bend[k] > limit ? 1 : bend[k] < -limit ? -1 : 0;
    if (!dir) { k++; continue; }
    const begin = k;
    let angle = 0;
    while (k < count && bend[k] * dir > limit) {
      angle += bend[k] * dir * (k ? s[k] - s[k - 1] : 0);
      k++;
    }
    if (angle < MIN_ANGLE) continue;
    const half = (begin + k) >> 1;
    const sharpest = (a: number, b: number) => bend.subarray(a, Math.max(a + 1, b)).reduce((m, v) => Math.max(m, v * dir), 0);
    const [first, second] = [sharpest(begin, half), sharpest(half, k)];
    const radius = 1 / Math.max(first, second);
    const length = s[k - 1] - s[begin];
    const hairpin = angle > HAIRPIN && radius < GRADES[1];
    notes.push({
      at: s[begin], end: s[k - 1], dir, grade: hairpin ? 0 : GRADES.findIndex((r) => radius <= r) + 1 || 6,
      long: !hairpin && length > 75, change: hairpin || length < 30 ? 0 : second > first * 1.45 ? 1 : first > second * 1.45 ? -1 : 0,
      crest: false, gap: 0,
    });
  }

  // Crests: where going up turns into going down, or down into steeper down
  const reach = CREST_REACH;
  const drop = (k: number) => {
    const [a, b] = [Math.max(0, k - reach), Math.min(count - 1, k + reach)];
    const y = (q: number) => road.y[at(q)];
    return (y(k) - y(a)) / Math.max(1, s[k] - s[a]) - (y(b) - y(k)) / Math.max(1, s[b] - s[k]);
  };
  for (let k = reach; k < count - reach; k++) {
    if (drop(k) < CREST) continue;
    let top = k;
    while (k < count - reach && drop(k) >= CREST) { if (drop(k) > drop(top)) top = k; k++; }
    const bendHere = notes.find((n) => n.dir && s[top] > n.at - 15 && s[top] < n.end + 5);
    if (bendHere) bendHere.crest = true;
    else notes.push({ at: s[top], end: s[top], dir: 0, grade: 6, long: false, change: 0, crest: true, gap: 0 });
  }
  notes.sort((a, b) => a.at - b.at);
  notes.forEach((n, i) => { n.gap = Math.max(0, (notes[i + 1]?.at ?? path.length) - n.end); });
  return notes;
}

/** Bends closer than that are called in one breath */
export const LINKED = 35;
const NUMBERS = ['', 'jeden', 'dwa', 'trzy', 'cztery', 'pięć', 'sześć'];
export const roundGap = (m: number): number => (m < 100 ? Math.round(m / 10) * 10 : Math.round(m / 50) * 50);

/** What the co-driver says. `linked`: right after another note */
export function noteText(n: Note, linked = false): string {
  const side = n.dir > 0;
  const bend = !n.dir ? '' : n.grade === 0 ? `${linked ? 'agrafkę' : 'agrafka'} w ${side ? 'prawo' : 'lewo'}`
    : `${side ? 'prawy' : 'lewy'} ${NUMBERS[n.grade]}`;
  return [linked && n.dir ? 'w' : '', bend, n.long ? 'długi' : '', n.change > 0 ? 'zacieśnia' : n.change < 0 ? 'otwiera' : '',
    n.crest ? (n.dir ? 'przez szczyt' : 'szczyt') : ''].filter(Boolean).join(' ');
}

/** The note `i` with those that follow at once (two at most), and how many that makes */
export function callFrom(notes: Note[], i: number): { text: string; count: number } {
  const said = [noteText(notes[i])];
  let last = i;
  while (last + 1 < notes.length && last - i < 2 && notes[last].gap < LINKED) said.push(noteText(notes[++last], true));
  const { gap } = notes[last];
  if (gap >= LINKED) said.push(last === notes.length - 1 ? `${roundGap(gap)} do mety` : `${roundGap(gap)}`);
  return { text: said.join(', '), count: said.length - (gap >= LINKED ? 1 : 0) };
}
