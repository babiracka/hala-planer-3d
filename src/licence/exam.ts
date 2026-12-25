import { earnOnce } from '../economy/once';
import { EXAM_AGAIN, EXAM_FIRST, EXAMINER_PAY } from '../economy/rewards';
import { earn, payFine } from '../economy/wallet';
import { clearGpsGoal, getGpsGoal, setGpsGoal } from '../gps/navigation';
import { getPoliceView } from '../police/policeStore';
import { isPoliceOn } from '../police/policeSettings';
import { playHit } from '../qte/beatSound';
import { drivenCar } from '../qte/inspection';
import { isTrafficOn } from '../traffic/trafficSettings';
import type { MultiplayerPlayer } from '../utils/multiplayer';
import { localPlayerPose } from '../utils/playerPresence';
import { AI_NAME, aiLeaves, aiLine, aiNotes, aiSitsDown, aiVerdict, aiYard, stepAi } from './aiExaminer';
import { isLicenceTaken, restoreLicence } from './licence';
import { advance, EXAM_START, metresLeft, wayAhead } from './route';
import { stepYard, yardWay, type YardPhase } from './yard';

/**
 * The driving test: the lane on the manoeuvring yard (yard.ts), then once round the streets near the test centre, GPS
 * shows the way. The game notices what the police
 * would (police.ts tells it), and a friend in the passenger's seat is the examiner: with a brake of their own and
 * buttons for faults, true or not. The driver's game keeps the sheet and tells the examiner's about it. Alone an
 * examiner of the game's own takes the seat (aiExaminer.ts).
 */

export const EXAM_FEE = 100;
/** `fatal`: the end at once. Anything else may happen once, the second time is the end as well */
export const FAULTS = {
  speed: { text: 'Przekroczenie prędkości', fatal: false },
  fast: { text: 'Ponad 30 km/h za szybko', fatal: true },
  red: { text: 'Przejazd na czerwonym świetle', fatal: true },
  wrongWay: { text: 'Jazda pod prąd', fatal: true },
  crash: { text: 'Kolizja', fatal: true },
  cone: { text: 'Plac: najechanie na linię', fatal: false },
  help: { text: 'Egzaminator musiał hamować', fatal: false },
  blinker: { text: 'Brak kierunkowskazu', fatal: false },
  priority: { text: 'Wymuszenie pierwszeństwa', fatal: false },
  smooth: { text: 'Szarpana jazda', fatal: false },
  mirrors: { text: 'Nie patrzy w lusterka', fatal: false },
  face: { text: 'Krzywo się patrzy na egzaminatora', fatal: false },
} as const;
export type Fault = keyof typeof FAULTS;
/** The examiner's buttons, in the order of the keys 1-5 */
export const EXAMINER_FAULTS: readonly Fault[] = ['blinker', 'priority', 'smooth', 'mirrors', 'face'];

const REASONS = {
  passed: 'Plac i trasa zaliczone',
  fatal: 'Błąd, który kończy egzamin',
  twice: 'Ten sam błąd drugi raz',
  stopped: 'Egzaminator przerwał egzamin',
  left: 'Kierowca nie dokończył jazdy',
} as const;
type Reason = keyof typeof REASONS;

const START_REACH = 14;
const STILL = 0.4;
/** Remaining (m) */
const DONE = 12;
const HEARTBEAT_MS = 1000;
const SILENT_MS = 5000;
const BRAKE_EVERY_MS = 250;
const BRAKE_KEPT_MS = 800;
const SHEET_MS = 30_000;
/** The same fault is not noted again so soon */
const AGAIN_MS: Readonly<Partial<Record<Fault, number>>> = { speed: 8000 };
const EXAMINER_AGAIN_MS = 2000;
/** Where no street says otherwise: off the road, on a car park (km/h) */
export const EXAM_LIMIT = 50;
/** Over the limit this much, for this long (km/h, s) */
const OVER = { some: 10, much: 30, time: 1 } as const;

interface Notes { faults: Array<[Fault, number]>; brakes: number }
interface OwnExam extends Notes {
  id: number;
  carId: string;
  /** Still on the yard, null = on the way */
  yard: YardPhase | null;
  at: number;
  examiner: string | null;
  noted: Map<Fault, number>;
  over: number;
  /** Too fast by (km/h), as last told */
  tooFast: number;
  braked: number;
  sentAt: number;
  x: number;
  z: number;
  stepAt: number;
}
interface Judged extends Notes { peerId: string; id: number; left: number; at: number }
export interface Sheet extends Notes { passed: boolean; reason: string; driver: string | null; examiner: string | null; restored: boolean; /** What the game's own examiner has to say */ comment: string | null; until: number }

let own: OwnExam | null = null;
let judged: Judged | null = null;
let sheet: Sheet | null = null;
let braking = false;
let brakeSentAt = 0;
let racing = false;

let myId: string | null = null;
let send: ((data: unknown) => void) | null = null;
let players: readonly MultiplayerPlayer[] = [];
export const setExamPlayers = (list: readonly MultiplayerPlayer[]): void => { players = list; };
export const setExamRacing = (on: boolean): void => { racing = on; };
export function setExamLink(peerId: string | null, sender: ((data: unknown) => void) | null): void {
  myId = peerId;
  send = sender;
  if (sender) return;
  judged = null;
  braking = false;
  if (own) own.examiner = null;
}
const nameOf = (peerId: string | null): string | null => (peerId ? players.find((p) => p.peerId === peerId)?.nickname ?? 'Gracz' : null);

export interface ExamView {
  /** In front of the test centre. `ready`: false without the traffic, whose streets the game judges by */
  offer: { ready: boolean; taken: boolean } | null;
  driving: (Notes & { left: number; examiner: string | null; braked: boolean; line: string | null; /** What to do on the yard, null = on the way */ task: string | null }) | null;
  judging: (Notes & { left: number; driver: string | null; braking: boolean }) | null;
  sheet: Sheet | null;
}
const NONE: ExamView = { offer: null, driving: null, judging: null, sheet: null };
let view = NONE;
const listeners = new Set<() => void>();
export const getExamView = (): ExamView => view;
export function subscribeExam(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
/** The police leaves a car with an examiner in it alone */
export const isInExam = (): boolean => own !== null;
export const isExaminer = (): boolean => judged !== null;
/** The game's own examiner sits next to the driver */
export const isAiRiding = (): boolean => own !== null && own.examiner === null;
/** The examiner's foot is on the brake */
export const examinerBrakes = (): boolean => own !== null && performance.now() < own.braked;

// --- the driver -----------------------------------------------------------------------------

/** Rooms on the server drop anything over 500 characters: codes and numbers only */
function tell(o: OwnExam, reason: Reason | null = null): void {
  o.sentAt = performance.now();
  if (o.examiner) send?.({ op: 'exam', to: o.examiner, id: o.id, left: Math.round(metresLeft(o.at)), faults: o.faults, brakes: o.brakes, end: reason });
}

function finish(reason: Reason): void {
  const o = own;
  if (!o) return;
  own = null;
  const passed = reason === 'passed';
  tell(o, reason);
  if (getGpsGoal()?.via === via) clearGpsGoal();
  const ai = o.examiner === null;
  aiLeaves();
  sheet = {
    passed, reason: REASONS[reason], driver: null, examiner: ai ? AI_NAME : nameOf(o.examiner), comment: ai && reason !== 'left' ? aiVerdict(passed) : null, faults: o.faults, brakes: o.brakes,
    restored: passed && isLicenceTaken(), until: performance.now() + SHEET_MS,
  };
  if (passed) {
    restoreLicence();
    if (!earnOnce('egzamin', EXAM_FIRST, 'Egzamin zdany po raz pierwszy')) earn(EXAM_AGAIN, 'Egzamin zdany');
  }
  playHit(passed);
}

function note(fault: Fault, again: number): void {
  if (!own) return;
  const now = performance.now();
  if (now - (own.noted.get(fault) ?? -Infinity) < again) return;
  own.noted.set(fault, now);
  const line = own.faults.find(([f]) => f === fault);
  if (line) line[1]++;
  else own.faults.push([fault, 1]);
  if (FAULTS[fault].fatal) finish('fatal');
  else if (line) finish('twice');
  else {
    playHit(false);
    tell(own);
    if (isAiRiding()) aiNotes(fault);
  }
}
/** Seen by the game itself */
export const examFault = (fault: Fault): void => note(fault, AGAIN_MS[fault] ?? 3000);

/** A few times a second. `over`: how much too fast (km/h) */
export function examSpeed(over: number, dt: number): void {
  if (!own) return;
  own.tooFast = over;
  own.over = over > OVER.some ? own.over + dt : 0;
  if (own.over < OVER.time) return;
  if (over > OVER.much) examFault('fast');
  else examFault('speed');
}

const TASKS: Readonly<Record<YardPhase, string>> = {
  go: 'Wjedź z ulicy przodem w kopertę START i zatrzymaj się przy linii z tyłu',
  forward: 'Jedź przodem po łuku i zatrzymaj się przed linią za napisem STOP',
  back: 'Wróć tyłem po łuku do koperty START i zatrzymaj się przed linią',
};

const via = () => (own ? (own.yard ? yardWay(own.yard, own.x, own.z) : wayAhead(own.at)) : []);
function lead(): void {
  if (!own?.yard) { setGpsGoal({ ...EXAM_START, name: 'Trasa egzaminu', via }); return; }
  const way = yardWay(own.yard, own.x, own.z);
  setGpsGoal({ ...way[way.length - 1], name: 'Plac manewrowy', via });
}

function carHere() {
  const car = drivenCar();
  return car && performance.now() - car.at < 500 && localPlayerPose.mode === 'drive' ? car : null;
}
/** The test centre's own car (ExamCar.tsx) */
export const isExamCar = (carId: string): boolean => carId.startsWith('egzamin-');
/** Can somebody on foot take the test here, in the car of the test centre? */
export const isExamOpen = (x: number, z: number): boolean =>
  !own && !sheet && !judged && !racing && isPoliceOn() && isTrafficOn() && !getPoliceView().stars && Math.hypot(x - EXAM_START.x, z - EXAM_START.z) < START_REACH;
/** Starts as soon as we sit in this car */
let asked: string | null = null;
export const askExam = (carId: string | null): void => { asked = carId; };

function offerHere(): ExamView['offer'] {
  const car = carHere();
  if (!car || own || sheet || racing || !isPoliceOn() || car.speed > STILL || getPoliceView().stars) return null;
  if (Math.hypot(car.x - EXAM_START.x, car.z - EXAM_START.z) > START_REACH) return null;
  return { ready: isTrafficOn(), taken: isLicenceTaken() };
}

/** Starts the test, or puts the sheet away. False: nothing to do here */
export function pressExamKey(): boolean {
  if (sheet) { sheet = null; return true; }
  const car = carHere();
  if (!offerHere()?.ready || !car) return false;
  payFine(EXAM_FEE, 'Egzamin na prawo jazdy');
  own = {
    id: Math.floor(Math.random() * 2 ** 31), carId: car.object.id, yard: 'go', at: 0, examiner: null, faults: [], brakes: 0,
    noted: new Map(), over: 0, tooFast: 0, braked: 0, sentAt: 0, x: car.x, z: car.z, stepAt: performance.now(),
  };
  lead();
  aiSitsDown(0, true);
  return true;
}
/** Out of the world, or into the planner */
export function stopExam(): void {
  finish('left');
  sheet = null;
}

function stepOwn(o: OwnExam, now: number): void {
  const car = drivenCar();
  if (localPlayerPose.mode !== 'drive' || racing || !isPoliceOn() || !isTrafficOn()) { finish('left'); return; }
  // A picture being taken or a game that froze for a moment stops the car's news, not the test
  if (!car) return;
  if (car.object.id !== o.carId) { finish('left'); return; }
  // Travelled away
  if (now - o.stepAt < 1000 && Math.hypot(car.x - o.x, car.z - o.z) > 80) { finish('left'); return; }
  o.x = car.x;
  o.z = car.z;
  o.stepAt = now;
  if (o.yard) {
    const next = stepYard(o.yard, car);
    if (next !== o.yard) {
      // Over the line: once more from the start. The second time is the end
      o.yard = next === 'out' ? 'go' : next === 'done' ? null : next;
      if (next === 'out') note('cone', 0);
      else {
        playHit(true);
        if (isAiRiding()) aiYard(next);
      }
      if (own !== o) return;
      lead();
    }
  } else {
    o.at = advance(o.at, car.x, car.z);
    if (metresLeft(o.at) < DONE) { finish('passed'); return; }
  }
  if (getGpsGoal()?.via !== via) lead();

  // Whoever sits nearest to the front is the examiner; they may get in later or change
  const riders = players.filter((p) => p.ride?.carId === o.carId && p.peerId !== myId);
  if (!riders.some((p) => p.peerId === o.examiner)) {
    // The old one's panel goes away
    if (o.examiner) send?.({ op: 'exam', to: null });
    const before = o.examiner;
    o.examiner = riders.sort((a, b) => a.ride!.seat - b.ride!.seat)[0]?.peerId ?? null;
    o.braked = 0;
    if (before && !o.examiner) aiSitsDown(o.at, false);
    else if (!before && o.examiner) aiLeaves();
    tell(o);
  }
  // Nobody to brake for on the yard, and no turns to call
  if (!o.examiner && !o.yard) {
    const foot = stepAi(o.at, car.x, car.z, car.speed, o.tooFast);
    o.braked = foot.braking ? now + BRAKE_KEPT_MS : 0;
    if (foot.started) note('help', 0);
    if (own !== o) return;
  }
  if (now - o.sentAt > HEARTBEAT_MS) tell(o);
}

// --- the examiner -----------------------------------------------------------------------------

function tellBrake(): void {
  brakeSentAt = performance.now();
  if (judged) send?.({ op: 'exam-brake', to: judged.peerId, id: judged.id, on: braking });
}
export function pressExaminerBrake(on: boolean): void {
  if (on === braking || (on && !judged)) return;
  braking = on;
  tellBrake();
}
export function noteExaminerFault(fault: Fault): void {
  if (judged) send?.({ op: 'exam-fault', to: judged.peerId, id: judged.id, fault });
}
export function breakExamOff(): void {
  if (judged) send?.({ op: 'exam-stop', to: judged.peerId, id: judged.id });
}

const count = (v: unknown, max: number): number => (typeof v === 'number' && v > 0 ? Math.min(max, Math.round(v)) : 0);
const isFault = (v: unknown): v is Fault => typeof v === 'string' && Object.keys(FAULTS).includes(v);
const readFaults = (raw: unknown): Notes['faults'] =>
  (Array.isArray(raw) ? raw.slice(0, 12) : []).filter((f) => Array.isArray(f) && isFault(f[0])).map((f: unknown[]) => [f[0] as Fault, count(f[1], 9)]);

/** From another player: untrusted. The `op`s that start with `exam` of the `rescue` message */
export function onExamMessage(peerId: string, raw: unknown): void {
  if (!raw || typeof raw !== 'object') return;
  const m = raw as Record<string, unknown>;
  const now = performance.now();
  if (m.op === 'exam') {
    if (m.to !== myId || typeof m.id !== 'number') {
      if (judged?.peerId === peerId) judged = null;
      return;
    }
    const notes: Notes = { faults: readFaults(m.faults), brakes: count(m.brakes, 999) };
    if (typeof m.end === 'string' && Object.keys(REASONS).includes(m.end)) {
      const reason = m.end as Reason;
      if (reason === 'passed' && judged?.id === m.id && judged.peerId === peerId) earn(EXAMINER_PAY, 'Praca egzaminatora');
      judged = null;
      sheet = { ...notes, passed: reason === 'passed', reason: REASONS[reason], driver: nameOf(peerId), examiner: nameOf(myId), restored: false, comment: null, until: now + SHEET_MS };
      playHit(sheet.passed);
      return;
    }
    if (judged?.id !== m.id) sheet = null;
    judged = { ...notes, peerId, id: m.id, left: count(m.left, 1e5), at: now };
    return;
  }
  if (!own || m.to !== myId || m.id !== own.id || peerId !== own.examiner) return;
  if (m.op === 'exam-brake') {
    if (m.on !== true) { own.braked = 0; return; }
    if (now > own.braked) { own.brakes++; tell(own); }
    own.braked = now + BRAKE_KEPT_MS;
  } else if (m.op === 'exam-fault' && EXAMINER_FAULTS.includes(m.fault as Fault)) note(m.fault as Fault, EXAMINER_AGAIN_MS);
  else if (m.op === 'exam-stop') finish('stopped');
}

/** Once per frame of the overlay */
export function stepExam(): void {
  const now = performance.now();
  if (asked !== null && carHere()?.object.id === asked && offerHere()?.ready) {
    asked = null;
    pressExamKey();
  }
  if (own) stepOwn(own, now);
  if (judged && now - judged.at > SILENT_MS) judged = null;
  if (!judged) braking = false;
  else if (braking && now - brakeSentAt > BRAKE_EVERY_MS) tellBrake();
  if (sheet && now > sheet.until) sheet = null;

  const next: ExamView = {
    offer: offerHere(),
    driving: own && { faults: own.faults, brakes: own.brakes, left: Math.round(metresLeft(own.at) / 10) * 10, examiner: nameOf(own.examiner), braked: examinerBrakes(), line: own.examiner ? null : aiLine(), task: own.yard && TASKS[own.yard] },
    judging: judged && { faults: judged.faults, brakes: judged.brakes, left: judged.left, driver: nameOf(judged.peerId), braking },
    sheet,
  };
  if (JSON.stringify(next) === JSON.stringify(view)) return;
  // The lists above go on changing
  view = structuredClone(next);
  listeners.forEach((fn) => fn());
}

if (import.meta.env.DEV) {
  (window as unknown as Record<string, unknown>).__exam = {
    view: getExamView, state: () => ({ own, judged, sheet, players, myId }), fault: examFault, way: wayAhead, skipTo: (at: number) => { if (own) own.at = at; },
  };
}
