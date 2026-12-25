import { playerLevel } from '../city/level';
import { forTrafficNear, trafficClock } from '../traffic/trafficSim';
import { lightAt, RED, type StopLine } from '../traffic/signalPlan';
import { signals } from '../traffic/signals';
import { carAudioBusGain, getCarAudioSettings } from '../utils/carAudioSettings';
import type { Fault } from './exam';
import { metresDone, TURNS } from './route';

/**
 * The examiner when no friend sits next to the driver: says where to turn, grumbles, and brakes when the car would
 * run a red light or into somebody. Plain rules and the browser's own voice, nothing goes over the network.
 */
export const AI_NAME = 'Pan Zbigniew (komputer)';

const LINES = {
  hello: ['Dzień dobry. Zbigniew, egzaminator. Proszę ruszać, kiedy będzie pan gotowy. Albo pani. Mnie tam wszystko jedno.', 'Dzień dobry. Pasy, lusterka i jedziemy. Ja tu tylko patrzę.', 'Zbigniew, WORD Wrocław. Od rana nikt nie zdał, więc proszę się nie stresować.'],
  forward: ['Dobrze. Teraz przodem po łuku, aż do końca.', 'To jest łuk. Proszę go nie prostować.'],
  reverse: ['Teraz to samo tyłem. Pachołki są nowe.', 'I wracamy tyłem. Tu się zwykle żegnamy.'],
  road: ['Plac zaliczony. Wyjeżdżamy na miasto.', 'No proszę, pachołki przeżyły. Zapraszam na ulicę.'],
  back: ['Dobrze, to ja przejmuję arkusz.'],
  left: ['Za chwilę proszę skręcić w lewo.', 'Teraz będzie w lewo. To ta strona, gdzie serce.'],
  right: ['Za chwilę proszę skręcić w prawo.', 'Teraz będzie w prawo. Kierunkowskaz to ta wajcha.'],
  slow: ['Noga z gazu, tu jest ograniczenie.', 'Trochę wolniej. Ja mam rodzinę.', 'Znak był. Ja go widziałem.'],
  red: ['Hamuję! Czerwone przecież!', 'Czerwone! Stoimy!'],
  car: ['Hamuję! Tam stoi auto!', 'Uwaga, auto! Jezus Maria!'],
  halfway: ['Połowa za nami. Kawa mi już całkiem wystygła.'],
  nearly: ['Jeszcze kawałek i wracamy pod ośrodek.'],
  chat: ['Hmm.', 'Ja tylko notuję. Proszę się nie przejmować.', 'Mój szwagier też tak jeździł. Teraz jeździ autobusem.', 'Ładnie. Podejrzanie ładnie.', 'Tu mi kiedyś kursant zgasł jedenaście razy.', 'Proszę patrzeć na drogę, nie na mnie.'],
  passed: ['Wynik pozytywny. Sam jestem zdziwiony.', 'No i zdane. Proszę nikomu nie mówić, że to ja.'],
  failed: ['Wynik negatywny. Zapraszam za tydzień, kasa jest po lewej.', 'Dziękuję, wystarczy. Wynik negatywny.'],
} as const;
type Topic = keyof typeof LINES;
const FAULT_LINES: Partial<Record<Fault, string>> = {
  speed: 'Za szybko. Zapisuję.',
  cone: 'Linia! Jeszcze raz od początku. Ostatni raz.',
};

/** What stopping in time takes (m/s²): from here the foot goes down, below it comes up again */
const BRAKE_AT = 5.5;
const RELEASE_AT = 2.5;
/** A light nobody could stop at any more is not braked for */
const HOPELESS = 14;
/** The driver brakes on their own already */
const OWN_BRAKING = 3;
const HALF_LENGTH = 2.2;
const HALF_WIDTH = 0.85;
/** Braking again so soon is still the same mistake */
const SAME_MS = 6000;
const LINE_MS = 6000;
const CHAT_EVERY_MS = 45_000;

let line: { text: string; until: number } | null = null;
const spoken = new Map<Topic, number>();
let turn = 0;
let said = new Set<Topic>();
let nextChat = 0;
let nextSlow = 0;
let braked = -Infinity;
let last: { x: number; z: number; at: number; heading: number; v: number } | null = null;
let curve = 0;
let slowing = 0;
let foot: 'red' | 'car' | null = null;
let lines: StopLine[] = [];
let linesAt = { x: Infinity, z: Infinity };

function speak(text: string): void {
  const volume = carAudioBusGain(getCarAudioSettings());
  if (!volume || typeof speechSynthesis === 'undefined') return;
  const voice = speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith('pl'));
  const words = new SpeechSynthesisUtterance(text);
  words.lang = 'pl-PL';
  if (voice) words.voice = voice;
  words.volume = Math.min(1, volume * 1.6);
  words.pitch = 0.7;
  // Only the newest matters: a turn, a red light
  speechSynthesis.cancel();
  speechSynthesis.speak(words);
}
function sayText(text: string): void {
  const now = performance.now();
  line = { text, until: now + LINE_MS };
  nextChat = now + CHAT_EVERY_MS;
  speak(text);
}
/** Lines take turns, so the same one does not come back at once */
function say(topic: Topic): string {
  const n = spoken.get(topic) ?? Math.floor(Math.random() * LINES[topic].length);
  spoken.set(topic, n + 1);
  const text = LINES[topic][n % LINES[topic].length];
  sayText(text);
  return text;
}
const once = (topic: Topic): void => { if (!said.has(topic)) { said.add(topic); say(topic); } };

export const aiLine = (): string | null => (line && performance.now() < line.until ? line.text : null);

/** Takes the seat: at the start, or after a friend has got out */
export function aiSitsDown(at: number, start: boolean): void {
  last = null;
  foot = null;
  curve = slowing = 0;
  braked = -Infinity;
  if (start) said = new Set();
  turn = TURNS.findIndex((t) => t.at > metresDone(at));
  if (turn < 0) turn = TURNS.length;
  say(start ? 'hello' : 'back');
}
export function aiLeaves(): void {
  line = null;
  foot = null;
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
}
export function aiNotes(fault: Fault): void {
  const text = FAULT_LINES[fault];
  if (text) sayText(text);
}
/** The next thing to do on the yard, `done`: off to the streets */
export const aiYard = (next: 'forward' | 'back' | 'done' | 'go'): void => { if (next !== 'go') say(next === 'forward' ? 'forward' : next === 'back' ? 'reverse' : 'road'); };
export const aiVerdict = (passed: boolean): string => say(passed ? 'passed' : 'failed');

const needed = (v: number, gap: number): number => (v * v) / (2 * Math.max(0.3, gap));

/** How hard one has to brake for the next red light */
function forLight(x: number, z: number, ux: number, uz: number, v: number): number {
  const data = signals();
  if (!data) return 0;
  if (Math.hypot(x - linesAt.x, z - linesAt.z) > 40) {
    linesAt = { x, z };
    lines = data.lines.filter((l) => Math.hypot(l.x - x, l.z - z) < 110);
  }
  let most = 0;
  for (const l of lines) {
    const [lx, lz] = [Math.sin(l.yaw), Math.cos(l.yaw)];
    if (lx * ux + lz * uz < 0.8 || Math.abs(playerLevel.y - l.y) > 3) continue;
    const gap = (l.x - x) * lx + (l.z - z) * lz;
    if (gap < 0 || gap > 60 || Math.abs((x - l.x) * lz - (z - l.z) * lx) > l.half) continue;
    if (lightAt(data.junctions[l.junction], l.group, trafficClock()) === RED) most = Math.max(most, needed(v, gap - 0.8));
  }
  return most;
}
/** The same for whoever is in the way. The car is taken to keep to its bend */
function forCars(x: number, z: number, ux: number, uz: number, v: number): number {
  let most = 0;
  forTrafficNear(x, z, 45, (c) => {
    const [dx, dz] = [c.x - x, c.z - z];
    const along = dx * ux + dz * uz;
    const theirs = c.vx * ux + c.vz * uz;
    const closing = v - theirs;
    // Those that come towards us are in their own lane
    if (along < 0 || closing < 2 || theirs < -2) return;
    const turned = Math.abs(Math.sin(c.yaw) * ux + Math.cos(c.yaw) * uz);
    const across = Math.sqrt(Math.max(0, 1 - turned * turned));
    const gap = along - HALF_LENGTH - (c.length * turned + c.width * across) / 2;
    if (gap < -1) return;
    const t = Math.max(0, gap) / closing;
    const side = dx * uz - dz * ux + (c.vx * uz - c.vz * ux) * t - (curve * along * along) / 2;
    if (Math.abs(side) < HALF_WIDTH + (c.width * turned + c.length * across) / 2) most = Math.max(most, needed(closing, gap - 0.5));
  });
  return most;
}

/** Every frame. `over`: too fast by this much (km/h). `started`: the foot has just gone down */
export function stepAi(at: number, x: number, z: number, v: number, over: number): { braking: boolean; started: boolean } {
  const now = performance.now();
  const idle = { braking: foot !== null, started: false };
  if (!last) { last = { x, z, at: now, heading: NaN, v }; return idle; }
  const dt = (now - last.at) / 1000;
  if (dt < 0.05) return idle;
  const moved = Math.hypot(x - last.x, z - last.z);
  const heading = moved > 0.1 ? Math.atan2(x - last.x, z - last.z) : last.heading;
  // Metres to the right after `d` metres are curve * d² / 2, the same side as in forCars
  if (moved > 0.1 && !Number.isNaN(last.heading)) {
    const by = Math.atan2(Math.sin(heading - last.heading), Math.cos(heading - last.heading));
    curve += (Math.max(-0.15, Math.min(0.15, by / moved)) - curve) * Math.min(1, dt * 6);
  }
  slowing += ((last.v - v) / dt - slowing) * Math.min(1, dt * 8);
  last = { x, z, at: now, heading, v };

  let started = false;
  if (Number.isNaN(heading) || v < 1) foot = null;
  else {
    const [ux, uz] = [Math.sin(heading), Math.cos(heading)];
    const light = forLight(x, z, ux, uz, v);
    const car = forCars(x, z, ux, uz, v);
    if (foot) { if (foot === 'red' ? !light : car < RELEASE_AT) foot = null; else braked = now; }
    else if (v > 3 && slowing < OWN_BRAKING && (car > BRAKE_AT || (light > BRAKE_AT && light < HOPELESS))) {
      foot = car > BRAKE_AT ? 'car' : 'red';
      started = now - braked > SAME_MS;
      braked = now;
      if (started) say(foot);
    }
  }
  if (foot) return { braking: true, started };

  const done = metresDone(at);
  while (turn < TURNS.length && TURNS[turn].at < done) turn++;
  const next = TURNS[turn];
  if (next && next.at - done < Math.max(60, v * 6)) { turn++; say(next.left ? 'left' : 'right'); }
  else if (aiLine()) return idle;
  else if (over > 4) { if (now > nextSlow) { nextSlow = now + 15_000; say('slow'); } }
  else if (at > 0 && metresDone(at) > 1650) once(metresDone(at) > 2850 ? 'nearly' : 'halfway');
  if (now > nextChat && v > 3) say('chat');
  return { braking: false, started };
}
