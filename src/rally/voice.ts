/** The co-driver's voice: the browser's own Polish one. Without it the icons have to do */
const KEY = 'planer_hali_rally_voice_v1';
const RATE = 1.3;

let on = true;
try { on = localStorage.getItem(KEY) !== '0'; } catch { /* no storage */ }
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());

const synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
let voice: SpeechSynthesisVoice | null = null;
function pick(): void {
  // One that is on this device answers at once
  const polish = synth?.getVoices().filter((v) => /^pl\b/i.test(v.lang)) ?? [];
  const next = polish.find((v) => v.localService) ?? polish[0] ?? null;
  if (next === voice) return;
  voice = next;
  emit();
}
pick();
synth?.addEventListener?.('voiceschanged', pick);

export type VoiceState = 'on' | 'off' | 'none';
export const getVoiceState = (): VoiceState => (!voice ? 'none' : on ? 'on' : 'off');
export function subscribeVoice(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export function toggleVoice(): void {
  on = !on;
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* no storage */ }
  if (!on) synth?.cancel();
  emit();
}

export const say = (text: string): void => { if (on) speak(text, RATE); };

/** Whatever the switch of the co-driver says: the GPS has one of its own */
export function speak(text: string, rate: number, volume = 1, pitch = 1): void {
  if (!synth || !voice) return;
  // Still two calls behind: an old one is of no use any more
  if (synth.pending) synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.voice = voice;
  u.lang = voice.lang;
  u.rate = rate;
  u.volume = volume;
  u.pitch = pitch;
  synth.speak(u);
}
export const hush = (): void => synth?.cancel();
