import type { GhostRun } from '../ghost/format';
import { makePose, poseAt, type GhostPath } from '../ghost/path';
import { requestTeleport } from '../travel/teleport';
import { CATALOG, type SceneObject } from '../types';
import type { DriftFxFrameData } from '../utils/driftPhysics';
import type { RemoteCarLiveState } from '../utils/multiplayer';
import { COURSES, getCourse, type Course } from './courses';
import { leaderOf, scoreTotal } from './engine';
import { ChaseJudge, LeadJudge, slipOf, speedOf, type Motion } from './judge';
import { getRecord, noteResult, saveGhost } from './records';
import { act, currentMatch, getTandem, mySeat, setTandem, stepSolo } from './tandemStore';
import type { Score, TandemState } from './types';
import { isJumpTooFar, leadInstead } from '../mode/lineUp';
import { localPlayerPose } from '../utils/playerPresence';

/** Our own part in a match, every frame: to the start, the judge at our side, and its result to the referee */

const SAMPLE_MS = 50;
const HUD_MS = 100;
/** Results and "ready" go again until the referee has them */
const AGAIN_MS = 1000;
const NOTE_MS = 1800;
/** Where the menu is offered: this near a start (m) and this slow (m/s) */
const [NEAR, STILL] = [30, 3];

interface Frame {
  fx: DriftFxFrameData;
  car: SceneObject | undefined;
  remote: Map<string, RemoteCarLiveState> | undefined;
  objects: readonly SceneObject[];
  nick: string;
  dt: number;
}

/** Our run and its judge */
export interface Own {
  key: string;
  lead: LeadJudge | null;
  chase: ChaseJudge | null;
  path: GhostPath;
  sent: Score | null;
}
let own: Own | null = null;
let went = '';
let askedAt = 0;
let hudAt = 0;
let nearAt = 0;
let noted: { text: string; until: number } | null = null;
const ghostPose = makePose();
const theirs: Motion = { x: 0, z: 0, rotY: 0, vx: 0, vz: 0 };

export const getOwnRun = (): Own | null => own;

/** To our box on the start line */
export function goToStart(): void {
  const match = currentMatch();
  const seat = mySeat();
  const c = match && getCourse(match.place);
  if (!c || seat < 0) return;
  const slot = c.slots[seat === leaderOf(match.run) ? 0 : 1];
  if (isJumpTooFar(localPlayerPose, slot)) return leadInstead({ x: slot.x, z: slot.z, name: `Start: ${c.name}`, radius: 20 });
  requestTeleport({ x: slot.x, z: slot.z, places: () => [slot] }, 'Jedziesz na start…');
}

/** Reported by the physics: we and another player's car have just bumped into each other */
export function noteTandemHit(otherId: string, speed: number, remote: Map<string, RemoteCarLiveState> | undefined): void {
  const match = currentMatch();
  const seat = mySeat();
  if (!own || !match || seat < 0 || match.drivers[1 - seat]?.carId !== otherId) return;
  if (own.lead && speed > 1.2) own.lead.hit();
  if (!own.chase) return;
  const rc = remote?.get(otherId);
  own.chase.hit(speed, rc ? Math.max(rc.playback.lag, performance.now() - rc.lastUpdateMs) : 200);
}

function lookAround(m: Motion | null, now: number): void {
  if (now < nearAt) return;
  nearAt = now + 250;
  const reach = getTandem().near ? NEAR + 10 : NEAR;
  const c = m && speedOf(m) < STILL && !getTandem().blocked ? COURSES.find(({ slots: [a] }) => Math.hypot(a.x - m.x, a.z - m.z) < reach) : undefined;
  setTandem({ near: c?.id ?? null });
}

/** Where the other one is on our screen */
function rival(match: TandemState, seat: number, f: Frame, elapsed: number): Motion | null {
  const { solo, ghost } = getTandem();
  if (solo) {
    if (!ghost) return null;
    return Object.assign(theirs, poseAt(ghost.path, elapsed, ghostPose));
  }
  const rc = f.remote?.get(match.drivers[1 - seat].carId);
  if (!rc) return null;
  const { vx, vz } = rc.playback.out;
  return Object.assign(theirs, { x: rc.interpX, z: rc.interpZ, rotY: rc.interpRotY, vx, vz });
}

const lengthOf = (match: TandemState, seat: number, f: Frame): number => {
  const { solo, ghost } = getTandem();
  const kind = solo ? ghost?.kind : f.objects.find((o) => o.id === match.drivers[1 - seat].carId)?.kind;
  return kind ? CATALOG[kind].length : 4.4;
};

/** Deep enough in the ghost that a real car would have been hit */
function inside(me: Motion, other: Motion, length: number): boolean {
  const [dx, dz] = [me.x - other.x, me.z - other.z];
  const [s, c] = [Math.sin(other.rotY), Math.cos(other.rotY)];
  return Math.abs(dx * s + dz * c) < length * 0.75 && Math.abs(dx * c - dz * s) < 1.3;
}

export function stepTandem(f: Frame): void {
  const now = performance.now();
  stepSolo(f.car?.id ?? null, now);
  const { fx, car } = f;
  const me: Motion | null = fx.active && car ? { x: fx.carX, z: fx.carZ, rotY: fx.rotY, vx: fx.vx, vz: fx.vz } : null;
  const match = currentMatch();
  const seat = mySeat();
  if (!match || seat < 0) {
    // Without any match the judge waits: a reconnect brings the state back
    if (match) own = null;
    lookAround(me, now);
    return;
  }
  const c = getCourse(match.place);
  if (!c || !car) return;
  const leads = leaderOf(match.run) === seat;
  const key = `${match.id}:${match.run}`;

  if (match.phase === 'staging') {
    own = null;
    if (went !== key) { went = key; goToStart(); }
    const slot = c.slots[leads ? 0 : 1];
    const ready = me !== null && speedOf(me) < 0.6 && Math.hypot(me.x - slot.x, me.z - slot.z) < 3 && Math.cos(me.rotY - slot.rotY) > 0.9;
    if (ready !== match.drivers[seat].ready && now > askedAt) {
      askedAt = now + AGAIN_MS / 2;
      act({ type: 'ready', id: match.id, run: match.run, ready });
    }
    return;
  }
  const racing = match.phase === 'running' || (match.phase === 'countdown' && now >= match.at);
  if (!racing || !me) return;
  const elapsed = now - match.at;
  if (own?.key !== key) {
    const { width, length } = CATALOG[car.kind];
    own = {
      key, sent: null, path: { t: [], x: [], z: [], rotY: [] },
      lead: leads ? new LeadJudge(c, width, length) : null,
      chase: leads ? null : new ChaseJudge(c, length + lengthOf(match, seat, f)),
    };
    noted = null;
  }
  const other = rival(match, seat, f, elapsed);
  if (own.lead) stepLead(own, own.lead, c, car, me, f, elapsed);
  else if (own.chase) {
    const { solo, ghost } = getTandem();
    const result = match.runs[match.run]?.lead;
    const done = solo ? (ghost && elapsed > ghost.timeMs ? { fault: false } : null) : result ? { fault: result.fault !== null } : null;
    // Nothing to bump into in a ghost: driving through it counts as a bump
    if (solo && other && inside(me, other, (CATALOG[car.kind].length + lengthOf(match, seat, f)) / 2)) own.chase.hit(4, 0);
    const before = own.chase.score;
    own.chase.step(me, other, f.dt, done);
    if (own.chase.score && !before) noteResult(c.id, 'chase', scoreTotal(own.chase.score));
  }
  const judge = own.lead ?? own.chase!;
  if (judge.note) { noted = { text: judge.note, until: now + NOTE_MS }; judge.note = null; }

  if (now > hudAt) {
    hudAt = now + HUD_MS;
    const gap = own.chase ? own.chase.gap : other ? Math.max(0, Math.hypot(me.x - other.x, me.z - other.z) - 4.4) : null;
    setTandem({ gap: gap === null || !other ? null : Math.round(gap * 10) / 10, slip: Math.round(Math.abs(slipOf(me))), note: noted && now < noted.until ? noted.text : null });
  }
  const { score } = judge;
  if (score && match.phase === 'running' && (own.sent !== score || now > askedAt)) {
    const known = match.runs[match.run];
    if (own.sent === score && (own.lead ? known?.lead : known?.chase)) return;
    own.sent = score;
    askedAt = now + AGAIN_MS;
    act({ type: 'result', id: match.id, run: match.run, score });
  }
}

function stepLead(run: Own, judge: LeadJudge, c: Course, car: SceneObject, me: Motion, f: Frame, elapsed: number): void {
  if (judge.score) return;
  judge.step(me, f.dt);
  const { path } = run;
  const last = path.t[path.t.length - 1];
  if (judge.score || last === undefined || elapsed - last >= SAMPLE_MS) {
    path.t.push(elapsed); path.x.push(me.x); path.z.push(me.z); path.rotY.push(me.rotY);
  }
  const score = judge.score as Score | null;
  if (!score || score.fault) return;
  const ghost: GhostRun = {
    place: c.id, timeMs: Math.round(elapsed), nick: f.nick, kind: car.kind, color: car.color, tuning: car.tuning, start: c.slots[0], path,
  };
  if (getTandem().solo) setTandem({ ghost });
  // The best one stays for later, whoever chased it
  if (noteResult(c.id, 'lead', scoreTotal(score)) || !getRecord(c.id).ghost) void saveGhost(ghost);
}
