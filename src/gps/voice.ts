import { speak } from '../rally/voice';
import { carAudioBusGain, getCarAudioSettings } from '../utils/carAudioSettings';
import type { GpsGoal, Guidance } from './navigation';
import type { Turn } from './roads';

/** Says the turns aloud, once some way before and once at the junction */
const KEY = 'planer_hali_gps_voice_v1';

let on = true;
try { on = localStorage.getItem(KEY) !== '0'; } catch { /* no storage */ }
const listeners = new Set<() => void>();
export const isGpsVoiceOn = (): boolean => on;
export function subscribeGpsVoice(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export function toggleGpsVoice(): void {
  on = !on;
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* no storage */ }
  listeners.forEach((fn) => fn());
}

const ORDER = ['pierwszy', 'drugi', 'trzeci', 'czwarty', 'piąty', 'szósty'];
const PHRASES: Record<Exclude<Turn['kind'], 'ring'>, string> = {
  left: 'skręć w lewo', right: 'skręć w prawo', 'keep-left': 'trzymaj się lewej', 'keep-right': 'trzymaj się prawej', back: 'zawróć', leave: 'zjedź z ronda',
};
const phrase = (t: Turn): string => (t.kind !== 'ring' ? PHRASES[t.kind] : `na rondzie ${ORDER[(t.exit ?? 1) - 1] ?? 'kolejny'} zjazd`);

/** First words at most this far from a turn (m) */
const EARLY = 320;
/** The last ones this long before it (s), and no nearer than this (m) */
const LATE_S = 4;
const LATE = 35;
/** Not worth two calls when they would come so close together (m) */
const BETWEEN = 70;
/** A turn this soon after the other is said with it (m) */
const THEN = 70;
const BACK_EVERY_MS = 20_000;

let goal: GpsGoal | null = null;
/** The turn last spoken of, by how far from the goal it is: that does not change on the way */
let spoken = { place: Infinity, late: false };
let nextBack = 0;
let greeted = false;

function call(text: string): void {
  const volume = carAudioBusGain(getCarAudioSettings());
  if (volume) speak(text[0].toUpperCase() + text.slice(1), 1.1, Math.min(1, volume * 1.6));
}

/** Every redraw of the minimap, in a car. `speed`: m/s */
export function announce(g: Guidance, speed: number, now: number): void {
  if (!on) return;
  if (g.goal !== goal) {
    goal = g.goal;
    spoken = { place: Infinity, late: false };
    greeted = false;
  }
  if (g.arrived) {
    if (!greeted) call('Jesteś na miejscu');
    greeted = true;
    return;
  }
  const [turn, then] = g.turns;
  if (!turn || speed < 1) return;
  if (turn.kind === 'back' && !turn.at) {
    if (now > nextBack) call('Zawróć, gdy to możliwe');
    nextBack = Math.max(nextBack, now > nextBack ? now + BACK_EVERY_MS : 0);
    return;
  }
  const place = g.distance - turn.at;
  const known = Math.abs(place - spoken.place) < 40;
  if (known && spoken.late) return;
  const late = Math.max(LATE, speed * LATE_S);
  if (turn.at < late) {
    call(phrase(turn) + (then && then.at - turn.at < THEN ? `, potem ${phrase(then)}` : ''));
    spoken = { place, late: true };
  } else if (!known && turn.at < Math.max(EARLY, speed * 12) && turn.at > late + BETWEEN) {
    call(`za ${Math.round(turn.at / 50) * 50} metrów ${phrase(turn)}`);
    spoken = { place, late: false };
  }
}
