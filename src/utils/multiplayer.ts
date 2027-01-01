import { applyReports, sanitizeReports, setTrafficClock, takeReports, trafficClock } from '../traffic/trafficSim';
import { applyHostFuel, enterFuelRoom, isFuelOn, leaveFuelRoom, subscribeFuel } from '../fuel/fuelSettings';
import { applyPoliceRows, sanitizePoliceRows, takePoliceRows } from '../police/policeNet';
import { applyHostPolice, enterPoliceRoom, isPoliceOn, leavePoliceRoom, subscribePolice } from '../police/policeSettings';
import { applyHostTraffic, enterTrafficRoom, isTrafficOn, leaveTrafficRoom, subscribeTraffic, trafficSetting } from '../traffic/trafficSettings';
import { cleanLook } from '../character/look';
import { getMyLook } from '../character/myLook';
import { ChameleonHost } from '../chameleon/engine';
import { onOurClock, readChameleonState } from '../chameleon/rules';
import type { ChameleonAction, ChameleonState } from '../chameleon/types';
import { RaceHost, readRaceState, SERVICE_MS } from '../race/engine';
import type { RaceAction, RaceState } from '../race/types';
import { readTandemState, TandemHost } from '../tandem/engine';
import type { TandemAction, TandemState } from '../tandem/types';
import type { RigPacket } from './trailer';
import { adoptHostEnvState, applyHostEnvState, clearHostEnvState, getEnvStatePayload, onEnvSettingsChange } from './envState';
import Peer, { DataConnection, MediaConnection } from 'peerjs';
import type { LiftMotionPacket, LiftStatePacket } from './liftMotion';
import type { PlayerPose } from './playerPresence';
import type { KnockdownEvent } from './playerKnockdown';
import {
  APP_BUILD_TIME,
  APP_VERSION,
  clearRoomSession,
  loadRoomSession,
  claimVersionReload,
  getClientId,
  saveRoomLayoutSnapshot,
  saveRoomSession,
  touchRoomSession,
} from './roomSession';
import {
  isValidRoomCode,
  ROOM_CODE_TOO_SHORT,
  roomCodeTakenMessage,
  sanitizeRoomCode,
  saveCustomRoomCode,
} from './roomCode';
import { createRateLimiter, sanitizeChatText } from './chat';
import { connectCrew } from '../haliniarstwo/crewNet';
import { CREW_RATE, isCrewData } from './crewWire';
import { readSectorStats, sanitizeLapStats, type SectorStats } from './lapSplits';
import { firstFreeSeat, sanitizeRide, type Ride } from './carSeats';
import { carTag, decodeEntries, encodeCar, encodePose, JumpCounter, type SampleTiming } from './netCodec';
import type { Playback } from './netPlayback';
import { RELAY_TICK_MS, StateRelay } from './netRelay';
import { CROWD_BEAT_MS, mayTouch, TOUCH_EVERY_MS, TOUCH_KEPT_MS, type MovingPoint } from './netTiers';
import { ROOM_SLOTS, roomSlots } from './publicServers';
import { ROOM_PROTO, type JoinRequest } from './roomProtocol';
import { forgetHall, knownHalls, rememberHall, type HallMode } from './halls';
import { ROOM_SERVER_URL, RoomServerLink, type LinkEnd, type Welcome } from './roomServer';
import { followRoomMode, gameMode } from '../mode/gameMode';

export { sanitizeRoomCode };

export const MAX_MULTIPLAYER_PLAYERS = ROOM_SLOTS;
// Bump on every incompatible wire change so old and new builds never share a room.
// v3: host revisions + guest edits with acks and separate `added`.
// v4: `player_pose` packets (player presence, playerPresence.ts) + PeerJS media calls (voice chat).
// v5: `env_state` (host time of day & weather).
// v6: `join` carries clientId + build version; `version_mismatch`, `room_closed`, `replaced`; room reconnect.
// Positions went binary (netCodec.ts) without a bump: `join` already turns other builds away, with a message.
const PEER_PREFIX = 'smardzow-hala-v6-';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** Reloaded host: how long to keep trying to get its room's peer id back from the signaling server */
const HOST_RECLAIM_MS = 30_000;
/** Guest: how long to wait for a host that went away (reload) or for the room after our own reload */
const GUEST_RECONNECT_MS = 60_000;
/**
 * One reconnect attempt that neither opens nor fails within this is abandoned and retried.
 * The signaling server holds an offer to an absent peer ~5 s before answering `peer-unavailable`
 * (and hands it over if that peer appears meanwhile), so shorter attempts gain nothing.
 */
const ATTEMPT_TIMEOUT_MS = 6_000;
/** Guests retry quickly (each attempt already waits on the server); the host backs off further */
const GUEST_RETRY_MAX_MS = 1_500;
const HOST_RETRY_MAX_MS = 4_000;
/** Is this code already in use without the server? PeerJS usually answers much sooner */
const PEER_CODE_CHECK_MS = 2_500;
/**
 * Positions have a channel of their own next to PeerJS's: unordered, never repeated. Both ends open it under
 * this number, so PeerJS (which takes any announced channel for its own) does not notice.
 */
const STATE_CHANNEL_ID = 100;
/** More than this still waiting to go out (bytes): skip this position, a newer one follows */
const STATE_BACKLOG = 2500;
/** Judge every car sample, publish changes to the standings at 5 Hz or immediately on host commands. */
const RACE_UPDATE_MS = 200;
/** Peer errors after which a reloaded host simply tries again (old peer not expired yet, flaky net) */
const HOST_RETRYABLE_ERRORS = new Set([
  'unavailable-id',
  'network',
  'server-error',
  'socket-error',
  'socket-closed',
  'disconnected',
]);

/**
 * `reconnecting`: in a room but not connected right now (reloaded host reclaiming its id, guest
 * waiting for a host who reloads, guest coming back after its own reload). The message passed with
 * it via onStatusChange is a human-readable notice, not an error.
 */
export type MultiplayerStatus = 'disconnected' | 'connecting' | 'reconnecting' | 'connected' | 'error';

export interface MultiplayerPlayer extends SectorStats {
  peerId: string;
  nickname: string;
  /** Their character, as the text of character/look.ts; none = the default one */
  look?: string;
  /** The car this player drives */
  carId: string | null;
  /** The car this player is a passenger in; never together with `carId` */
  ride?: Ride | null;
  isHost: boolean;
  /** Number standing for this player in position packets, given by the host */
  slot?: number;
  /** Best full lap time on Tor Krzywa (ms) */
  bestLapMs?: number | null;
  /** Most recent completed full lap time (ms) */
  lastLapMs?: number | null;
  /** Total completed timed laps in this room */
  lapsCompleted?: number;
  /** Whether the player is currently on a timed lap */
  timingActive?: boolean;
  /** The same for Tor Poznań, whose times are kept apart */
  poznan?: LapStats;
}

export interface LapStats extends SectorStats {
  bestLapMs: number | null;
  lastLapMs: number | null;
  lapsCompleted: number;
  timingActive: boolean;
}

/** One car's position, as handed to and received from the manager. On the wire: netCodec.ts */
export interface CarStatePacket {
  type: 'car_state';
  peerId: string;
  carId: string;
  x: number;
  z: number;
  /** Height of the road under the car (world y), off the hall's own map only. Untrusted: read by noteCarLevel */
  y?: number;
  rotY: number;
  steer: number;
  isDrifting: boolean;
  rearWheelSlip: number;
  frontWheelSlip: number;
  /** Slip per wheel 0..1: FL, FR, RL, RR */
  wheelSlip?: number[];
  vx: number;
  vz: number;
  speed: number;
  /** [gear, rpm, load 0..1, on the limiter, exhaust bangs] for sound and fire. Missing from older builds; see sanitizeRemoteEngine */
  engine?: RemoteEngineTuple;
  /** Bits: 1 brake, 2 reverse. Left out when both are off; see sanitizeCarLights */
  lights?: number;
  /** Pop-up headlights moved by hand: 1 up, 2 closed. Left out otherwise; see sanitizePopups */
  popups?: number;
  /** Trailer towed by this player (or by his shuttle). Untrusted: read by receiveRig in trailer.ts */
  rig?: RigPacket;
}

/**
 * `limiter`: 1 while bouncing off the rev limiter (far too quick for 30 packets a second).
 * `pops`: running count of exhaust bangs modulo 256. Older builds send only the first three.
 */
export type RemoteEngineTuple = [gear: number, rpm: number, load: number, limiter?: 0 | 1, pops?: number];

/** Untrusted `engine` field of a car_state packet -> clean values, or null (then the sound guesses) */
export function sanitizeRemoteEngine(raw: unknown): RemoteEngineTuple | null {
  if (!Array.isArray(raw) || raw.length < 3) return null;
  const [gear, rpm, load] = raw as unknown[];
  if (![gear, rpm, load].every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
  return [
    Math.max(-1, Math.min(8, Math.round(gear as number))),
    Math.max(0, Math.min(12000, rpm as number)),
    Math.max(0, Math.min(1, load as number)),
    raw[3] === 1 ? 1 : 0,
    Number.isInteger(raw[4]) && raw[4] >= 0 && raw[4] <= 255 ? raw[4] : undefined,
  ];
}

/** Where a player is (see playerPresence.ts, which owns this message). Untrusted on receipt. */
export type PlayerPosePacket = { type: 'player_pose' } & PlayerPose;

/** A player on foot was hit by a car (see playerKnockdown.ts). Untrusted on receipt. */
export type PlayerKnockdownPacket = { type: 'player_knockdown'; peerId: string } & KnockdownEvent;

/** One chat line. Untrusted on receipt. */
export interface ChatPacket {
  peerId: string;
  nickname: string;
  text: string;
}

export type ChatSendResult = 'sent' | 'rate_limited' | 'offline';

export interface RemoteCarLiveState {
  peerId: string;
  carId: string;
  /** Where the newest packet has it */
  targetX: number;
  targetZ: number;
  targetRotY: number;
  targetSteer: number;
  /** Where it is drawn, moved every frame by RemoteCarsAnimator from `playback` */
  playback: Playback;
  interpX: number;
  interpZ: number;
  interpRotY: number;
  interpSteer: number;
  isDrifting: boolean;
  rearWheelSlip: number;
  frontWheelSlip: number;
  /** Slip per wheel 0..1: FL, FR, RL, RR */
  wheelSlip?: number[];
  vx: number;
  vz: number;
  speed: number;
  /** Sender's gear, rpm and load; null from older builds */
  engine: RemoteEngineTuple | null;
  /** Bangs of that car already played here (exhaustPops.ts) */
  popsSeen?: number;
  /** Brake / reverse light bits (carLights.ts), 0 from older builds */
  lights: number;
  /** Pop-up headlights moved by hand (carLights.ts), 0 from older builds */
  popups: number;
  lastUpdateMs: number;
}

export type WireMessage =
  | { type: 'join'; nickname: string; look?: string; clientId?: string; version?: string; buildTime?: number }
  /** Guest -> host: the character has changed clothes */
  | { type: 'look'; look: string }
  /** Host -> guest: different build, the guest is not admitted */
  | { type: 'version_mismatch'; hostVersion: string; hostBuildTime: number }
  /** Host -> guests: the host left with "Opuść pokój", don't wait for it to come back */
  | { type: 'room_closed' }
  /** Host -> guest: the same player (clientId) joined again from another tab; this one is dropped */
  | { type: 'replaced' }
  /** `last`: where exactly the car being left stands (its last position packet may not have made it) */
  | { type: 'claim_car'; carId: string | null; last?: { x: number; z: number; rotY: number } }
  /**
   * Guest -> host: get in as a passenger; the host picks the seat and answers with the roster.
   * `seats`: how many passengers fit in, for the room server, which does not know the cars
   */
  | { type: 'claim_seat'; carId: string; seats?: number }
  | { type: 'seat_rejected'; carId: string }
  | { type: 'roster'; roomCode: string; players: MultiplayerPlayer[] }
  | { type: 'car_released'; carId: string; x?: number; z?: number; rotY?: number }
  | { type: 'room_full' }
  | { type: 'claim_rejected'; carId: string; ownerNickname: string }
  /**
   * Host -> guests: authoritative layout, `rev` increases with every accepted change.
   * `acks[peerId]` = seq of the newest edit from that guest already included in this layout.
   */
  | { type: 'layout'; rev: number; acks: Record<string, number>; objects: unknown; liftHeight: unknown }
  /** Guest -> host: what the guest changed; the host applies it and broadcasts a new `layout` */
  | {
      type: 'layout_edit';
      seq: number;
      changed: unknown;
      added: unknown;
      removed: unknown;
      liftHeight?: unknown;
    }
  /** Host -> guests: time of day & weather (on join, on change and every few seconds) */
  | { type: 'env_state'; env: unknown }
  | { type: 'race_action'; action: unknown }
  | { type: 'race_state'; state: RaceState | null; hostNow: number }
  | { type: 'race_error'; error: string }
  | { type: 'chameleon_action'; action: unknown }
  | { type: 'chameleon_state'; state: ChameleonState | null; hostNow: number }
  | { type: 'chameleon_error'; error: string }
  | { type: 'tandem_action'; action: unknown }
  | { type: 'tandem_state'; state: TandemState | null; hostNow: number }
  | { type: 'tandem_error'; error: string }
  /** Guest -> host: player's Tor Krzywa lap timing stats (host merges into roster & broadcasts) */
  | ({ type: 'lap_update' } & LapStats)
  /** Guest -> host: the same for Tor Poznań (its own type, so an older host ignores it) */
  | ({ type: 'poznan_lap_update' } & LapStats)
  /** Complete damage of one car (author -> host -> everyone else) */
  | { type: 'car_damage'; data: unknown }
  /** Host -> joining guest: damage of every car in the room */
  | { type: 'car_damage_all'; data: unknown }
  /** A player rammed a car somebody else drives (-> host -> that car's driver) */
  | { type: 'car_hit'; carId: string; data: unknown }
  /** Lift buttons (liftMotion.ts owns both): the holder tells the host, the host tells everybody */
  | LiftMotionPacket
  | LiftStatePacket
  | PlayerKnockdownPacket
  /** Games of a few players, told apart by `data.op`: qte/carRescue.ts, qte/catTheft.ts, meet/meet.ts. Untrusted; the room server passes on 500 characters */
  | { type: 'rescue'; peerId: string; data: unknown }
  /**
   * Crews of haliniarstwo (haliniarstwo/crewNet.ts): ads, joining, who is in. Guest -> host: only `data`. Host ->
   * the others: the host fills in who sent it. Untrusted
   */
  | { type: 'crew'; data: unknown; peerId?: string; nickname?: string }
  /** Guest -> host: only `text`. Host -> everyone (author too): the host fills in who wrote it */
  | { type: 'chat'; text: string; peerId?: string; nickname?: string }
  /**
   * Street traffic: cars off their timetable (from the player who decides about them; the host passes them on) and,
   * from the host, its clock and whether there is traffic at all. Older builds ignore it
   */
  | { type: 'traffic'; clock?: number; on?: boolean; cars?: unknown };

/** Hall layout as sent over the wire. Untrusted: run it through sanitizeLayoutPayload before use. */
export interface RemoteLayout {
  objects: unknown;
  /** One height for all lifts: only from older versions, now each lift carries its own */
  liftHeight?: unknown;
}

/** A guest's layout change as sent over the wire. Untrusted: sanitize before use. */
export interface RemoteLayoutEdit {
  changed: unknown;
  added: unknown;
  removed: unknown;
  liftHeight?: unknown;
}

export type DamageSyncRole = 'host' | 'guest';

/** Car damage sync (damageSync.ts). All payloads are untrusted: sanitize them there. */
export interface DamageSyncHandler {
  /** Our place in a room changed. 'guest': connected, the room's damage is still to come */
  onRoleChange: (role: DamageSyncRole | null) => void;
  /**
   * One car's damage from another player. `accepted`: newer than ours, the host passes it on.
   * `current`: the change was outdated, the host answers its author with this.
   */
  onRemoteDamage: (data: unknown) => { accepted: boolean; current?: unknown };
  /** Guest: the room's damage of all cars, on every (re)join */
  onDamageSnapshot: (data: unknown) => void;
  /** Host: what a joining guest gets */
  getDamageSnapshot: () => unknown;
  /** Another player rammed the car we drive (host: also one nobody drives any more) */
  onCarHit: (data: unknown) => void;
}

export interface MultiplayerCallbacks {
  /** In a permanent hall. `away`: we are the first after a break. `alreadyThere`: we wanted to make it, but it exists */
  onHall?: (hall: { code: string; away: boolean; alreadyThere: boolean }) => void;
  /** Puts the copy of the hall in place of the current one. false: this browser has none */
  takeHallCopy?: (code: string) => boolean;
  onRaceState?: (state: RaceState | null) => void;
  onRaceError?: (error: string) => void;
  onChameleonState?: (state: ChameleonState | null) => void;
  onChameleonError?: (error: string) => void;
  onTandemState?: (state: TandemState | null) => void;
  onTandemError?: (error: string) => void;
  /**
   * `message`: error text for `error`, progress notice for `reconnecting`.
   * `takenCode`: the error is "this code already has a host", which the player can join instead.
   */
  onStatusChange: (status: MultiplayerStatus, message?: string | null, takenCode?: string) => void;
  onRosterChange: (players: MultiplayerPlayer[], localPeerId: string | null, roomCode: string | null) => void;
  onRemoteCarState: (packet: CarStatePacket, timing: SampleTiming) => void;
  onRemoteCarReleased: (carId: string, x?: number, z?: number, rotY?: number) => void;
  onClaimRejected: (carId: string, ownerNickname: string) => void;
  /** No free passenger seat in that car (or no such car) */
  onSeatRejected: (carId: string) => void;
  /** Host: how many passengers fit in a car; 0 when there is no such car */
  getPassengerSeats: (carId: string) => number;
  /**
   * Guest: the host published the room's layout (on join and after every accepted change).
   * `ackedEditSeq` = newest of this guest's edits (see sendLayoutEdit) already included in it.
   */
  onRemoteLayout: (layout: RemoteLayout, ackedEditSeq: number) => void;
  /** Host: a guest changed something. Apply it, then call `sendLayout` with the result. */
  onRemoteLayoutEdit: (edit: RemoteLayoutEdit) => void;
  /** Host: a guest holds / released a button of the lift. Guest: the host's word on who moves it. */
  onLiftMotion: (peerId: string, packet: LiftMotionPacket) => void;
  onLiftState: (packet: LiftStatePacket) => void;
  /** Host only: current local layout, sent to every player who joins */
  getLocalLayout: () => RemoteLayout;
}

export function generateRoomCode(length = 6): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return code;
}

export function getRoomCodeFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('room');
    if (!raw) return null;
    const clean = sanitizeRoomCode(raw);
    return isValidRoomCode(clean) ? clean : null;
  } catch {
    return null;
  }
}

export function buildRoomShareUrl(roomCode: string): string {
  const url = new URL(window.location.href);
  url.searchParams.set('room', roomCode);
  return url.toString();
}

/** Time and weather for the room, whether its cars use fuel and there is police, and its game mode. The server passes it on as it is */
const hostEnv = () => ({ ...getEnvStatePayload(), mode: gameMode(), fuel: isFuelOn(), police: isPoliceOn() });

/**
 * Multiplayer manager. A room is in one of two places:
 *
 * - On the room server (server/), when VITE_ROOM_SERVER_URL is set and it answers. The server is the host and every
 *   player a guest of it, the one who made the room too; one of them has the host's rights (`isRoomLeader`).
 *   PeerJS then only carries the voice.
 * - Otherwise at the player who made it: WebRTC P2P with PeerJS (star topology: 1 Host + up to 15 Guests = 16 players).
 *   The rest of this comment is about these rooms.
 *
 * So that nobody ends up alone in the other place: whoever makes or joins a room asks the server first, and goes
 * to PeerJS when it is silent or (joining) has no such room. A room never moves, and a reload returns to the same place.
 *
 * Two channels per guest: PeerJS's reliable one for everything that must arrive, and a lossy one for positions,
 * which the host passes on to each guest as often as that guest needs them (netTiers.ts, netRelay.ts).
 *
 * Reloads don't break the room: the host comes back under the same peer id (retrying while the
 * signaling server still holds the old one), guests wait for it and reconnect on their own, and a
 * guest who reloads rejoins and replaces its old roster entry (matched by a stable clientId).
 */
export class MultiplayerManager {
  private peer: Peer | null = null;
  private isHost = false;
  private roomCode: string | null = null;
  /** Host: the player picked this room's code (remembered once the room opens) */
  private usesCustomCode = false;
  private hallMode: HallMode = null;
  /** Until when a left room's peer is kept alive (see leaveRoom) and still holds its id */
  private closingUntil = 0;
  private localPeerId: string | null = null;
  private localNickname = 'Kierowca';
  /** Guest: the way to the host, or to the room server */
  private hostConn: DataConnection | RoomServerLink | null = null;
  /** Room server: we have been in this room, so it is worth waiting for */
  private wasInServerRoom = false;
  /** It did not answer when we joined: worth saying if the room is nowhere to be found */
  private serverSilent = false;
  /** Room server: what to undo when the host's rights go to somebody else; null = we don't have them */
  private leaderOff: (() => void) | null = null;
  private guestConns = new Map<string, DataConnection>();
  /** Host: peerId -> clientId of each guest, to recognise a guest that reloaded */
  private guestClientIds = new Map<string, string>();
  private players: MultiplayerPlayer[] = [];
  private lastKnownCarPose = new Map<string, { x: number; z: number; rotY: number }>();
  /** Host: revision of the last broadcast layout. Guest: newest revision received. */
  private layoutRev = 0;
  /** Guest: seq of the last layout edit sent. Host: newest edit seq applied, per guest. */
  private editSeq = 0;
  private editAcks: Record<string, number> = {};
  /** > 0 while reconnecting: when to give up (Date.now() ms) */
  private reconnectDeadline = 0;
  private retryAttempt = 0;
  private retryTimer: number | null = null;
  private attemptTimer: number | null = null;
  private unloading = false;
  private callbacks: MultiplayerCallbacks;
  /** Voice chat: a player in the room opened a media call to us */
  private callHandler: ((call: MediaConnection) => void) | null = null;
  /** Player presence: a `player_pose` arrived (raw; sanitize before use) */
  private poseHandler: ((packet: PlayerPosePacket, timing: SampleTiming) => void) | null = null;
  private stateChannels = new WeakMap<DataConnection, RTCDataChannel>();
  /** Host: newest positions, on their way to the guests */
  private relay = new StateRelay();
  private relayTimer: ReturnType<typeof setInterval> | null = null;
  private carJumps = new JumpCounter();
  private poseJumps = new JumpCounter();
  private damageHandler: DamageSyncHandler | null = null;

  /** Knockdowns: a player was hit by a car (raw; sanitize before use) */
  private knockdownHandler: ((packet: PlayerKnockdownPacket) => void) | null = null;

  private rescueHandler: ((peerId: string, data: unknown) => void) | null = null;
  private chatHandler: ((packet: ChatPacket) => void) | null = null;
  /** Our own lines; the host checks each guest a bit more loosely, as the network bunches packets */
  private ownChatLimit = createRateLimiter(5, 5000);
  private guestChatLimit = createRateLimiter(8, 5000);
  private crewLimit = createRateLimiter(CREW_RATE, 5000);
  private crew = connectCrew((data) => this.sendCrew(data));

  private race: RaceHost | null = null;
  private chameleon: ChameleonHost | null = null;
  private sentChameleon = new WeakMap<DataConnection, ChameleonState | null>();
  private lastChameleon: ChameleonState | null = null;
  private tandem: TandemHost | null = null;
  private sentTandem = new WeakMap<DataConnection, TandemState | null>();
  private lastTandem: TandemState | null = null;
  private raceLimit = createRateLimiter(8, 2000);
  private raceSamples = new Map<string, { t: number; at: number }>();
  private lastRaceUpdate = -Infinity;
  private lastRaceState = 'null';
  private sentRaceStates = new WeakMap<DataConnection, string>();
  private raceClockOffset = Infinity;
  /** The mode of the room was compared with ours */
  private modeKnown = false;

  constructor(callbacks: MultiplayerCallbacks) {
    this.callbacks = {
      ...callbacks,
      onRosterChange: (players, localPeerId, roomCode) => {
        callbacks.onRosterChange(players, localPeerId, roomCode);
        this.crew.roster(players, localPeerId);
      },
    };
  }

  /** To everybody else in the room */
  private sendCrew(data: unknown): void {
    if (!this.localPeerId || !this.roomCode) return;
    if (this.isHost) {
      this.broadcastFromHost({ type: 'crew', peerId: this.localPeerId, nickname: this.localNickname, data });
    } else if (this.hostConn?.open) {
      this.hostConn.send({ type: 'crew', data } satisfies WireMessage);
    }
  }

  /** Host: env_state heartbeat + settings-change subscription, and the relay's tick */
  private envTimer: ReturnType<typeof setInterval> | null = null;
  private envUnsub: (() => void) | null = null;

  private startHostTimers(): void {
    this.stopHostTimers();
    const send = () => this.broadcastFromHost({ type: 'env_state', env: hostEnv() });
    this.envTimer = setInterval(send, 4000);
    this.envUnsub = onEnvSettingsChange(send);
    this.relayTimer = setInterval(() => this.flushRelay(), RELAY_TICK_MS);
    const sendTraffic = () => this.broadcastFromHost(this.hostTraffic());
    this.trafficHeartbeat = setInterval(sendTraffic, 4000);
    this.trafficUnsub = subscribeTraffic(sendTraffic);
    this.fuelUnsub = subscribeFuel(send);
    this.policeUnsub = subscribePolice(send);
    this.startTraffic();
  }

  private trafficHeartbeat: ReturnType<typeof setInterval> | null = null;
  private trafficTimer: ReturnType<typeof setInterval> | null = null;
  private trafficUnsub: (() => void) | null = null;
  private fuelUnsub: (() => void) | null = null;
  private policeUnsub: (() => void) | null = null;

  private hostTraffic(): WireMessage {
    return { type: 'traffic', clock: trafficClock(), on: trafficSetting() };
  }

  /** Tells the others about the cars we decide about; a guest starts once the host has shown it knows of traffic */
  private startTraffic(): void {
    this.trafficTimer ??= setInterval(() => {
      const cars = this.localPeerId ? [...takePoliceRows(), ...takeReports(this.localPeerId)].slice(0, 40) : [];
      if (!cars.length) return;
      if (this.isHost) this.broadcastFromHost({ type: 'traffic', cars });
      else if (this.hostConn?.open) this.hostConn.send({ type: 'traffic', cars } satisfies WireMessage);
    }, 250);
  }

  private stopTraffic(): void {
    if (this.trafficHeartbeat) clearInterval(this.trafficHeartbeat);
    if (this.trafficTimer) clearInterval(this.trafficTimer);
    this.trafficHeartbeat = this.trafficTimer = null;
    this.trafficUnsub?.();
    this.trafficUnsub = null;
    this.fuelUnsub?.();
    this.fuelUnsub = null;
    this.policeUnsub?.();
    this.policeUnsub = null;
    setTrafficClock(null);
  }

  private stopHostTimers(): void {
    this.stopTraffic();
    if (this.envTimer) clearInterval(this.envTimer);
    this.envTimer = null;
    if (this.relayTimer) clearInterval(this.relayTimer);
    this.relayTimer = null;
    this.envUnsub?.();
    this.envUnsub = null;
  }

  public getLocalPeerId(): string | null {
    return this.localPeerId;
  }

  public getRoomCode(): string | null {
    return this.roomCode;
  }

  /**
   * The live PeerJS object (media calls ride on it), or null when not in a room.
   * A reloaded host / a guest that lost the signaling server gets a NEW Peer: read it per call.
   */
  public getPeer(): Peer | null {
    return this.peer && !this.peer.destroyed ? this.peer : null;
  }

  public setCallHandler(handler: ((call: MediaConnection) => void) | null): void {
    this.callHandler = handler;
  }

  public setDamageSyncHandler(handler: DamageSyncHandler | null): void {
    this.damageHandler = handler;
  }

  /** One car's complete damage state: guest -> host, host -> all guests */
  public sendCarDamage(data: unknown): void {
    if (!this.localPeerId || !this.roomCode) return;
    if (this.isHost) {
      this.broadcastFromHost({ type: 'car_damage', data });
    } else if (this.hostConn && this.hostConn.open) {
      this.hostConn.send({ type: 'car_damage', data } satisfies WireMessage);
    }
  }

  /** We rammed `carId`, driven by another player: tell its driver */
  public sendCarHit(carId: string, data: unknown): void {
    if (!this.localPeerId || !this.roomCode) return;
    if (this.isHost) {
      this.hostRouteCarHit(carId, data);
    } else if (this.hostConn && this.hostConn.open) {
      this.hostConn.send({ type: 'car_hit', carId, data } satisfies WireMessage);
    }
  }

  private hostRouteCarHit(carId: string, data: unknown): void {
    const driver = this.players.find((p) => p.carId === carId);
    const conn = driver && driver.peerId !== this.localPeerId ? this.guestConns.get(driver.peerId) : undefined;
    if (conn?.open) conn.send({ type: 'car_hit', carId, data } satisfies WireMessage);
    else this.damageHandler?.onCarHit(data);
  }

  public setPlayerPoseHandler(handler: ((packet: PlayerPosePacket, timing: SampleTiming) => void) | null): void {
    this.poseHandler = handler;
  }

  public setKnockdownHandler(handler: ((packet: PlayerKnockdownPacket) => void) | null): void {
    this.knockdownHandler = handler;
  }

  public setRescueHandler(handler: ((peerId: string, data: unknown) => void) | null): void {
    this.rescueHandler = handler;
  }

  /** To everybody else in the room */
  public sendRescue(data: unknown): void {
    if (!this.localPeerId || !this.roomCode) return;
    const packet = { type: 'rescue', peerId: this.localPeerId, data } satisfies WireMessage;
    if (this.isHost) this.broadcastFromHost(packet);
    else if (this.hostConn?.open) this.hostConn.send(packet);
  }

  public setChatHandler(handler: ((packet: ChatPacket) => void) | null): void {
    this.chatHandler = handler;
  }

  /** Our line comes back through the handler once the host has passed it on */
  public sendChat(rawText: string): ChatSendResult {
    const text = sanitizeChatText(rawText);
    if (!text || !this.localPeerId || !this.roomCode || !(this.isHost || this.hostConn?.open)) return 'offline';
    if (!this.ownChatLimit.allow(this.localPeerId)) return 'rate_limited';
    if (this.isHost) this.hostRelayChat(this.localPeerId, text);
    else this.hostConn?.send({ type: 'chat', text } satisfies WireMessage);
    return 'sent';
  }

  private hostRelayChat(senderId: string, rawText: unknown): void {
    const player = this.players.find((p) => p.peerId === senderId);
    const text = sanitizeChatText(rawText);
    if (!player || !text) return;
    const packet: ChatPacket = { peerId: senderId, nickname: player.nickname, text };
    this.broadcastFromHost({ type: 'chat', ...packet });
    this.chatHandler?.(packet);
  }

  public sendRaceAction(action: RaceAction): void {
    if (this.localPeerId && this.race) {
      const error = this.race.action(this.localPeerId, true, action, this.players, performance.now());
      if (error) this.callbacks.onRaceError?.(error);
      else this.flushRace(true);
    } else if (this.localPeerId && this.hostConn?.open) {
      if (!this.raceLimit.allow(this.localPeerId)) {
        this.callbacks.onRaceError?.('Zbyt wiele zgłoszeń. Spróbuj ponownie za chwilę.');
        return;
      }
      this.hostConn.send({ type: 'race_action', action } satisfies WireMessage);
    } else {
      this.callbacks.onRaceError?.('Najpierw połącz się z pokojem.');
    }
  }

  public sendChameleonAction(action: ChameleonAction): void {
    if (this.localPeerId && this.chameleon) {
      const error = this.chameleon.action(this.localPeerId, action, this.players, performance.now());
      if (error) this.callbacks.onChameleonError?.(error);
      this.flushChameleon();
    } else if (this.localPeerId && this.hostConn?.open) {
      this.hostConn.send({ type: 'chameleon_action', action } satisfies WireMessage);
    }
  }

  /** The state is replaced, never changed: whoever has got the very same object knows everything */
  private flushChameleon(): void {
    if (!this.chameleon || (!this.chameleon.active && !this.lastChameleon)) return;
    const hostNow = performance.now();
    this.chameleon.tick(this.players, hostNow);
    const state = this.chameleon.snapshot();
    for (const player of this.players) {
      const conn = this.guestConns.get(player.peerId);
      if (!conn?.open || (this.sentChameleon.get(conn) ?? null) === state) continue;
      if (state && conn.dataChannel?.bufferedAmount > STATE_BACKLOG) continue;
      try {
        conn.send({ type: 'chameleon_state', state, hostNow } satisfies WireMessage);
        this.sentChameleon.set(conn, state);
      } catch {
        // Again with the next tick
      }
    }
    if (state === this.lastChameleon) return;
    this.lastChameleon = state;
    this.callbacks.onChameleonState?.(state);
  }

  public sendTandemAction(action: TandemAction): void {
    if (this.localPeerId && this.tandem) {
      const error = this.tandem.action(this.localPeerId, action, this.players, performance.now());
      if (error) this.callbacks.onTandemError?.(error);
      this.flushTandem();
    } else if (this.localPeerId && this.hostConn?.open) {
      this.hostConn.send({ type: 'tandem_action', action } satisfies WireMessage);
    }
  }

  /** The same as with "Kameleon": a new object is a new state */
  private flushTandem(): void {
    if (!this.tandem || (!this.tandem.snapshot() && !this.lastTandem)) return;
    const hostNow = performance.now();
    this.tandem.tick(this.players, hostNow);
    const state = this.tandem.snapshot();
    for (const player of this.players) {
      const conn = this.guestConns.get(player.peerId);
      if (!conn?.open || (this.sentTandem.get(conn) ?? null) === state) continue;
      if (state && conn.dataChannel?.bufferedAmount > STATE_BACKLOG) continue;
      try {
        conn.send({ type: 'tandem_state', state, hostNow } satisfies WireMessage);
        this.sentTandem.set(conn, state);
      } catch {
        // Again with the next tick
      }
    }
    if (state === this.lastTandem) return;
    this.lastTandem = state;
    this.callbacks.onTandemState?.(state);
  }

  private clearRace(): void {
    this.race = null;
    this.tandem = null;
    this.sentTandem = new WeakMap();
    this.lastTandem = null;
    this.callbacks.onTandemState?.(null);
    this.chameleon = null;
    this.sentChameleon = new WeakMap();
    this.lastChameleon = null;
    this.callbacks.onChameleonState?.(null);
    this.raceSamples.clear();
    this.sentRaceStates = new WeakMap();
    this.raceLimit.clear();
    this.lastRaceUpdate = -Infinity;
    this.lastRaceState = 'null';
    this.raceClockOffset = Infinity;
    this.callbacks.onRaceState?.(null);
  }

  private flushRace(force = false): void {
    if (!this.race || (!this.race.active && this.lastRaceState === 'null')) return;
    const hostNow = performance.now();
    if (!force && hostNow - this.lastRaceUpdate < RACE_UPDATE_MS) return;
    this.lastRaceUpdate = hostNow;
    this.race.tick(this.players, hostNow);
    const state = this.race.snapshot();
    const key = JSON.stringify(state);
    // A late joiner gets a snapshot even when nobody moves. Skip intermediate standings on
    // congested links, but always deliver the cancellation (there will be no next tick).
    for (const player of this.players) {
      const conn = this.guestConns.get(player.peerId);
      if (!conn?.open || this.sentRaceStates.get(conn) === key) continue;
      if (state && conn.dataChannel?.bufferedAmount > STATE_BACKLOG) continue;
      try {
        conn.send({ type: 'race_state', state, hostNow } satisfies WireMessage);
        this.sentRaceStates.set(conn, key);
      } catch {
        // Retry with the newest standings on the next tick.
      }
    }
    if (key !== this.lastRaceState) {
      this.lastRaceState = key;
      this.callbacks.onRaceState?.(state);
    }
  }

  private listenForCalls(peer: Peer): void {
    peer.on('call', (call) => {
      if (this.peer !== peer || !this.callHandler) {
        call.close();
        return;
      }
      this.callHandler(call);
    });
  }

  /** We are in a room on the room server */
  public isServerRoom(): boolean {
    return this.hostConn instanceof RoomServerLink && this.isInRoom();
  }

  /** The host's rights and duties that are not about running the room: weather, traffic, races, the trailer */
  public isRoomLeader(): boolean {
    return this.isRoomHost() || this.leaderOff !== null;
  }

  /** True for a host, also while a reloaded host is still reclaiming its room (not yet in it) */
  public getHallMode(): HallMode {
    return this.hallMode;
  }

  public isHostRole(): boolean {
    return this.isHost && this.roomCode !== null;
  }

  /**
   * Host a room. `resume`: come back to a room this tab hosted before a reload, under the same
   * code, continuing its layout revisions.
   * `customCode`: the player's own code; empty / missing means a random one.
   */
  public createRoom(
    nickname: string,
    resume?: { roomCode: string; layoutRev: number },
    customCode?: string
  ): void {
    const custom = !resume && customCode ? sanitizeRoomCode(customCode) : '';
    // Never swap a rejected own code for a random one
    if (!resume && customCode && !isValidRoomCode(custom)) {
      this.callbacks.onStatusChange('error', ROOM_CODE_TOO_SHORT);
      return;
    }
    this.disconnect();
    if (!resume) clearRoomSession();
    const code = resume ? sanitizeRoomCode(resume.roomCode) : custom || generateRoomCode(6);
    this.usesCustomCode = Boolean(custom);
    this.enterAsHost(code, nickname);
    if (resume) this.hallMode = loadRoomSession()?.hall ?? null;
    this.layoutRev = resume ? Math.max(0, Math.floor(resume.layoutRev)) : 0;
    if (resume) {
      this.reconnectDeadline = Date.now() + HOST_RECLAIM_MS;
      this.callbacks.onStatusChange('reconnecting', `Wracam jako host pokoju ${code}…`);
    } else {
      this.callbacks.onStatusChange('connecting', null);
    }
    if (!resume && ROOM_SERVER_URL) {
      void this.createOnServer(code);
      return;
    }
    this.openHostPeerSoon();
  }

  private enterAsHost(code: string, nickname: string): void {
    this.isHost = true;
    this.localNickname = nickname.trim() || 'Host';
    this.roomCode = code;
    enterTrafficRoom(code, true);
    enterFuelRoom(code, true);
    enterPoliceRoom(true);
  }

  /** The server is away and nobody plays in this hall yet: we do, on the copy this browser has */
  private hostHallCopy(code: string): void {
    const nickname = this.localNickname;
    this.disconnect();
    if (!this.callbacks.takeHallCopy?.(code)) {
      this.callbacks.onStatusChange(
        'error',
        `Serwer nie odpowiada, a ta przeglądarka nie ma kopii hali ${code}. Niech zacznie ktoś, kto był w niej ostatnio`
      );
      return;
    }
    this.enterAsHost(code, nickname);
    this.hallMode = 'copy';
    this.callbacks.onStatusChange('connecting', null);
    this.openHostPeerSoon();
  }

  private openHostPeerSoon(): void {
    // Re-creating right after leaving: our own old peer may still hold this very code
    const closingMs = this.closingUntil - Date.now();
    if (closingMs > 0) {
      this.retryTimer = window.setTimeout(() => {
        this.retryTimer = null;
        this.openHostPeer();
      }, closingMs + 300);
    } else {
      this.openHostPeer();
    }
  }

  /**
   * Join a room as a guest. `resume`: rejoin after this tab reloaded; a room that isn't there
   * (yet) is retried for a while instead of failing at once.
   */
  public joinRoom(rawCode: string, nickname: string, opts?: { resume?: boolean; via?: 'server' }): void {
    const code = sanitizeRoomCode(rawCode);
    if (!isValidRoomCode(code)) {
      this.callbacks.onStatusChange('error', ROOM_CODE_TOO_SHORT);
      return;
    }

    this.disconnect();
    if (!opts?.resume) clearRoomSession();
    this.isHost = false;
    this.usesCustomCode = false;
    this.serverSilent = false;
    this.roomCode = code;
    enterTrafficRoom(code, false);
    enterFuelRoom(code, false);
    enterPoliceRoom(false);
    this.localNickname = nickname.trim() || 'Gracz';
    if (opts?.resume) {
      this.hallMode = loadRoomSession()?.hall ?? null;
      this.reconnectDeadline = Date.now() + GUEST_RECONNECT_MS;
      this.callbacks.onStatusChange('reconnecting', `Łączę ponownie z pokojem ${code}…`);
      if (opts.via !== 'server') this.armAttemptTimeout();
    } else {
      this.callbacks.onStatusChange('connecting', null);
    }
    if (ROOM_SERVER_URL && (opts?.via === 'server' || !opts?.resume)) this.openServerLink(false);
    else this.openGuestPeer();
  }

  /** "Opuść pokój": forget the room for good (no rejoin after a reload) and tell the others */
  public leaveRoom(): void {
    clearRoomSession();
    if (this.isHost && this.localPeerId) {
      this.broadcastFromHost({ type: 'room_closed' });
      // Give the reliable channels a moment to deliver it before the peer goes away
      this.closingUntil = Date.now() + 400;
      this.disconnect(400);
    } else {
      if (this.hostConn instanceof RoomServerLink) this.hostConn.send({ type: 'leave' });
      this.disconnect();
    }
  }

  /**
   * The page is going away (reload / close). Drop the connection right now, keeping the stored
   * session: the signaling server frees the host's id at once and guests notice immediately.
   * `layout`: the hall as it is right now, driven cars included, for a host that comes back.
   */
  public releaseForUnload(layout: RemoteLayout): void {
    if (this.isRoomHost()) this.persistHostLayout(layout);
    // The TTL of the stored room counts from the moment the page was left
    if (this.roomCode) touchRoomSession(this.roomCode);
    this.unloading = true;
    this.clearRace();
    this.stopHostTimers();
    this.clearRetryTimers();
    this.teardownPeer();
  }

  public claimCar(carId: string | null): boolean {
    if (!this.localPeerId) return false;
    if (this.isHost) {
      return this.hostProcessClaim(this.localPeerId, carId);
    }
    if (this.hostConn && this.hostConn.open) {
      const mine = this.players.find((p) => p.peerId === this.localPeerId)?.carId;
      const last = mine ? this.lastKnownCarPose.get(mine) : undefined;
      this.hostConn.send({ type: 'claim_car', carId, ...(last ? { last } : null) } satisfies WireMessage);
      return true;
    }
    return false;
  }

  /** Get in as a passenger. `claimCar` (also with null) gives the seat up again */
  public claimSeat(carId: string): void {
    if (!this.localPeerId) return;
    if (this.isHost) {
      if (!this.hostProcessSeat(this.localPeerId, carId)) this.callbacks.onSeatRejected(carId);
    } else if (this.hostConn && this.hostConn.open) {
      this.hostConn.send({ type: 'claim_seat', carId, seats: this.callbacks.getPassengerSeats(carId) } satisfies WireMessage);
    }
  }

  public sendCarState(state: Omit<CarStatePacket, 'type' | 'peerId'>): void {
    if (!this.localPeerId || !Number.isFinite(state.x) || !Number.isFinite(state.z)) return;
    this.lastKnownCarPose.set(state.carId, { x: state.x, z: state.z, rotY: state.rotY });
    const now = performance.now();
    const jump = this.carJumps.next(state.carId, state.x, state.z, now);
    if (this.race && this.players.find((p) => p.peerId === this.localPeerId)?.carId === state.carId) {
      this.race.sample(this.localPeerId, state.carId, state, state.speed, now, jump);
      this.chameleon?.sample(this.localPeerId, state.carId, state, now);
    }
    this.sendState('car', encodeCar(state.carId, state, Math.round(now), jump), state, jump);
  }

  // === Positions ===

  private stateSentAt = { car: -Infinity, pose: -Infinity };
  /** Where the others were last heard of, for `isUrgent` */
  private others = new Map<string, MovingPoint & { at: number }>();
  private urgentUntil = -Infinity;
  private urgencyAt = -Infinity;
  /** The server times us by our positions */
  private racing = false;

  /** In a crowd all our samples go out only when somebody is near or coming at us; the relay thinks the same way */
  private isUrgent(me: MovingPoint, now: number): boolean {
    if (this.players.length <= ROOM_SLOTS || this.racing) return true;
    if (now - this.urgencyAt >= TOUCH_EVERY_MS) {
      this.urgencyAt = now;
      for (const [peerId, p] of this.others) {
        if (now - p.at > 5000) this.others.delete(peerId);
        else if (mayTouch(me, p)) this.urgentUntil = now + TOUCH_KEPT_MS;
      }
    }
    return now < this.urgentUntil;
  }

  private sendState(kind: 'car' | 'pose', bytes: Uint8Array<ArrayBuffer>, at: MovingPoint, jump: number): void {
    const now = performance.now();
    // A skipped teleport is not lost: `jump` counts them
    if (!this.isUrgent(at, now) && now - this.stateSentAt[kind] < CROWD_BEAT_MS - 8) return;
    this.stateSentAt[kind] = now;
    if (this.isHost) {
      const me = this.players.find((p) => p.peerId === this.localPeerId);
      // Between getting out and the scene noticing, a car that is no longer ours may still report
      if (!me || (kind === 'car' && !me.carId)) return;
      this.relay.note(me.peerId, me.slot ?? 0, kind, bytes, at, jump);
      this.flushRelay();
    } else if (this.hostConn?.open) {
      this.postState(this.hostConn, bytes);
    }
  }

  private openStateChannel(conn: DataConnection, onState: (raw: unknown) => void): void {
    try {
      const channel = conn.peerConnection.createDataChannel('state', {
        negotiated: true, id: STATE_CHANNEL_ID, ordered: false, maxRetransmits: 0,
      });
      channel.binaryType = 'arraybuffer';
      channel.onmessage = (e) => onState(e.data);
      this.stateChannels.set(conn, channel);
    } catch {
      // Then positions travel with everything else
    }
  }

  /** False: not now, the line is busy */
  private postState(conn: DataConnection | RoomServerLink, bytes: Uint8Array<ArrayBuffer>): boolean {
    if (conn instanceof RoomServerLink) return conn.sendState(bytes);
    const own = this.stateChannels.get(conn);
    const ready = own?.readyState === 'open';
    const channel = ready ? own : conn.dataChannel;
    if (!conn.open || !channel || channel.bufferedAmount > STATE_BACKLOG) return false;
    try {
      if (ready) own.send(bytes);
      else conn.send(bytes);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Host: send out what is due. Called by a timer and by every position that comes in, because timers of a
   * tab in the background run only once a second.
   */
  private flushRelay(): void {
    this.flushRace();
    this.flushChameleon();
    this.flushTandem();
    const guests = this.players.filter((p) => !p.isHost).map((p) => p.peerId);
    this.relay.flush(performance.now(), guests, (to, bytes) => {
      const conn = this.guestConns.get(to);
      return conn ? this.postState(conn, bytes) : false;
    });
  }

  /** Positions from `senderId` (host) or from the host about anybody (guest: `senderId` null). Untrusted */
  private receiveState(raw: unknown, senderId: string | null): void {
    if (!(raw instanceof ArrayBuffer) && !ArrayBuffer.isView(raw)) return;
    for (const entry of decodeEntries(raw)) {
      const player = this.players.find((p) => (senderId ? p.peerId === senderId : p.slot === entry.slot));
      if (!player || player.peerId === this.localPeerId) continue;
      const { peerId, carId } = player;
      const { x, z, vx, vz }: MovingPoint = entry.kind === 'car' ? entry.car : entry.pose;
      if (entry.kind === 'car' || !carId) this.others.set(peerId, { x, z, vx, vz, at: performance.now() });
      if (entry.kind === 'pose') {
        this.poseHandler?.({ type: 'player_pose', peerId, ...entry.pose }, entry);
        if (senderId) this.relay.note(peerId, player.slot ?? 0, 'pose', entry.bytes, entry.pose, entry.jump);
        continue;
      }
      // Late packets: the car has been left or taken by somebody else in the meantime
      if (!carId || carTag(carId) !== entry.tag) continue;
      const { car } = entry;
      if (car.rig && !car.rig[0]) car.rig[0] = carId;
      if (senderId) {
        // The lossy channel may reorder samples. Use the wrapping 16-bit sender time only
        // for ordering; race times and deadlines always use the host's monotonic clock.
        const now = performance.now();
        const last = this.raceSamples.get(peerId);
        const step = last ? (entry.t - last.t) & 0xffff : 0;
        if (!last || now - last.at > 0x7fff || (step > 0 && step < 0x8000)) {
          this.raceSamples.set(peerId, { t: entry.t, at: now });
          this.race?.sample(peerId, carId, car, car.speed, now, entry.jump);
          this.chameleon?.sample(peerId, carId, car, now);
        }
        this.lastKnownCarPose.set(carId, { x: car.x, z: car.z, rotY: car.rotY });
        this.relay.note(peerId, player.slot ?? 0, 'car', entry.bytes, car, entry.jump);
      }
      this.callbacks.onRemoteCarState({ type: 'car_state', peerId, carId, ...car }, entry);
    }
    if (senderId) this.flushRelay();
  }

  /** We were hit by a car: everyone plays the same flight. See playerKnockdown.ts */
  public sendKnockdown(event: KnockdownEvent): void {
    if (!this.localPeerId || !this.roomCode) return;
    const packet: PlayerKnockdownPacket = { type: 'player_knockdown', peerId: this.localPeerId, ...event };
    if (this.isHost) {
      this.broadcastFromHost(packet);
    } else if (this.hostConn && this.hostConn.open) {
      this.hostConn.send(packet);
    }
  }

  /** Local player's pose (host relays guests' poses to everyone else). See playerPresence.ts */
  public sendPlayerPose(pose: Omit<PlayerPose, 'peerId'>): void {
    if (!this.localPeerId || !this.roomCode) return;
    const now = performance.now();
    const jump = this.poseJumps.next(pose.mode, pose.x, pose.z, now);
    this.sendState('pose', encodePose(pose, Math.round(now), jump), pose, jump);
  }

  /** Our character has changed clothes: tell the room */
  public sendLook(): void {
    if (!this.localPeerId || !this.roomCode) return;
    const look = getMyLook();
    const me = this.players.find((p) => p.peerId === this.localPeerId);
    if (!me || me.look === look) return;
    if (this.isHost) {
      me.look = look;
      this.broadcastRoster();
    } else if (this.hostConn && this.hostConn.open) {
      this.hostConn.send({ type: 'look', look } satisfies WireMessage);
    }
  }

  /** Publish local player's Tor Poznań lap timing stats to the room leaderboard */
  public sendPoznanLapUpdate(stats: LapStats): void {
    if (!this.localPeerId || !this.roomCode) return;
    if (this.isHost) {
      const me = this.players.find((p) => p.peerId === this.localPeerId);
      if (!me) return;
      me.poznan = { ...stats };
      this.broadcastRoster();
    } else if (this.hostConn && this.hostConn.open) {
      this.hostConn.send({ type: 'poznan_lap_update', ...stats } satisfies WireMessage);
    }
  }

  /** Publish local player's Tor Krzywa lap timing stats to the room leaderboard */
  public sendLapUpdate(stats: LapStats): void {
    if (!this.localPeerId || !this.roomCode) return;
    if (this.isHost) {
      const me = this.players.find((p) => p.peerId === this.localPeerId);
      if (!me) return;
      me.bestLapMs = stats.bestLapMs;
      me.lastLapMs = stats.lastLapMs;
      me.lapsCompleted = stats.lapsCompleted;
      me.timingActive = stats.timingActive;
      me.lapSectors = stats.lapSectors;
      me.sectorBests = stats.sectorBests;
      this.broadcastRoster();
    } else if (this.hostConn && this.hostConn.open) {
      this.hostConn.send({
        type: 'lap_update',
        ...stats,
      } satisfies WireMessage);
    }
  }

  /**
   * Host only: publish the room's layout. The host's layout is authoritative: it is stamped with a
   * new revision and sent to every guest (the author of a change included), so all peers converge.
   */
  public sendLayout(layout: RemoteLayout): void {
    if (!this.isHost || !this.localPeerId || !this.roomCode) return;
    this.layoutRev += 1;
    this.persistHostLayout(layout);
    this.broadcastFromHost({
      type: 'layout',
      rev: this.layoutRev,
      acks: { ...this.editAcks },
      objects: layout.objects,
      liftHeight: 0,
    });
  }

  /**
   * Guest only: send what this player changed to the host, who merges it and republishes.
   * Returns the edit's seq (acknowledged later via `onRemoteLayout`), or null if not sent.
   */
  public sendLayoutEdit(edit: RemoteLayoutEdit): number | null {
    if (this.isHost || !this.hostConn || !this.hostConn.open) return null;
    this.editSeq += 1;
    this.hostConn.send({
      type: 'layout_edit',
      seq: this.editSeq,
      changed: edit.changed,
      added: edit.added,
      removed: edit.removed,
    } satisfies WireMessage);
    return this.editSeq;
  }

  /** Guest: holding / releasing a lift button. Host: the room's lift state. */
  public sendLift(packet: LiftMotionPacket | LiftStatePacket): void {
    if (packet.type === 'lift_state') {
      if (this.isRoomHost()) this.broadcastFromHost(packet);
    } else if (!this.isHost && this.hostConn?.open) {
      this.hostConn.send(packet);
    }
  }

  public isRoomHost(): boolean {
    return this.isHost && this.isInRoom();
  }

  public isInRoom(): boolean {
    return Boolean(this.localPeerId && this.roomCode);
  }

  /**
   * Leave the room locally (the stored session is kept: see leaveRoom to forget it).
   * `destroyDelayMs`: keep the old peer alive that long so queued messages still go out.
   */
  public disconnect(destroyDelayMs = 0): void {
    this.stopHostTimers();
    this.leaderOff?.();
    this.wasInServerRoom = false;
    this.modeKnown = false;
    this.hallMode = null;
    this.clearRace();
    clearHostEnvState();
    leaveTrafficRoom();
    leaveFuelRoom();
    leavePoliceRoom();
    this.damageHandler?.onRoleChange(null);
    this.clearRetryTimers();
    this.teardownPeer(destroyDelayMs);
    this.isHost = false;
    this.roomCode = null;
    this.localPeerId = null;
    this.players = [];
    this.lastKnownCarPose.clear();
    this.relay.clear();
    this.layoutRev = 0;
    this.editSeq = 0;
    this.editAcks = {};
    this.guestClientIds.clear();
    this.ownChatLimit.clear();
    this.guestChatLimit.clear();
    this.crewLimit.clear();
    this.reconnectDeadline = 0;
    this.retryAttempt = 0;
    this.callbacks.onRosterChange([], null, null);
    this.callbacks.onStatusChange('disconnected', null);
  }

  // === Peer lifecycle ===

  private newPeer(id?: string): Peer {
    const peer = id ? new Peer(id, { debug: 0 }) : new Peer({ debug: 0 });
    this.peer = peer;
    this.listenForCalls(peer);
    return peer;
  }

  /** Closes connections and the peer without touching room state or emitting callbacks */
  private teardownPeer(destroyDelayMs = 0): void {
    const conns = Array.from(this.guestConns.values());
    this.guestConns.clear();
    const hostConn = this.hostConn;
    this.hostConn = null;
    const peer = this.peer;
    this.peer = null; // handlers check `this.peer !== peer` and ignore the events below
    const destroy = () => {
      for (const conn of conns) {
        try {
          conn.close();
        } catch {
          // ignore
        }
      }
      try {
        hostConn?.close();
      } catch {
        // ignore
      }
      try {
        peer?.destroy();
      } catch {
        // ignore
      }
    };
    if (destroyDelayMs > 0) window.setTimeout(destroy, destroyDelayMs);
    else destroy();
  }

  private clearRetryTimers(): void {
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.attemptTimer !== null) {
      window.clearTimeout(this.attemptTimer);
      this.attemptTimer = null;
    }
  }

  private nextBackoffMs(maxMs: number): number {
    const delay = Math.min(maxMs, 500 * 1.5 ** this.retryAttempt);
    this.retryAttempt += 1;
    return delay;
  }

  /** Ends a reconnect that ran out of time: forget the room and show why */
  private failReconnect(message: string): void {
    clearRoomSession();
    this.disconnect();
    this.callbacks.onStatusChange('error', message);
  }

  // === Room server ===

  private async createOnServer(code: string): Promise<void> {
    // An own code may already be a room of somebody who made it while the server was down
    if (this.usesCustomCode && !(await this.isPeerCodeFree(code))) {
      if (this.roomCode !== code || this.hostConn || this.peer) return;
      this.disconnect();
      this.callbacks.onStatusChange('error', roomCodeTakenMessage(code), code);
      return;
    }
    if (this.roomCode === code && !this.hostConn && !this.peer) this.openServerLink(true);
  }

  private isPeerCodeFree(code: string): Promise<boolean> {
    return new Promise((resolve) => {
      const probe = new Peer(`${PEER_PREFIX}${code}`, { debug: 0 });
      const done = (free: boolean) => {
        window.clearTimeout(timer);
        probe.destroy();
        resolve(free);
      };
      const timer = window.setTimeout(() => done(true), PEER_CODE_CHECK_MS);
      probe.on('open', () => done(true));
      probe.on('error', (err) => done(err?.type !== 'unavailable-id'));
    });
  }

  private openServerLink(create: boolean): void {
    const code = this.roomCode;
    if (!code) return;
    // On the server everybody is a guest
    this.isHost = false;
    const current = () => this.hostConn === link;
    const link: RoomServerLink = new RoomServerLink({
      request: (kind) => this.joinRequest(code, create && kind === 'first', kind),
      onWelcome: (msg) => current() && this.onServerWelcome(code, create, msg),
      onMessage: (msg) => current() && this.handleGuestIncoming(msg),
      onState: (bytes) => current() && this.receiveState(bytes, null),
      onEnd: (reason) => current() && this.onServerEnd(code, create, reason),
    });
    this.hostConn = link;
  }

  private joinRequest(code: string, create: boolean, kind: 'first' | 'resume' | 'again'): JoinRequest {
    const me = this.players.find((p) => p.peerId === this.localPeerId);
    return {
      type: 'join',
      proto: ROOM_PROTO,
      code,
      nickname: this.localNickname,
      look: getMyLook(),
      clientId: getClientId(),
      version: APP_VERSION,
      buildTime: APP_BUILD_TIME,
      ...(create ? { create } : {}),
      ...((create && this.usesCustomCode) || this.hallMode === 'server' ? { keep: true } : {}),
      ...(kind !== 'first' && this.localPeerId ? { resume: this.localPeerId } : {}),
      ...(kind === 'again' ? { carId: me?.carId ?? null, ride: me?.ride ?? null } : {}),
      // Also a player who waited for the server to come back: nobody else may have the hall
      ...(create || (kind !== 'resume' && this.wasInServerRoom)
        ? {
            leader: this.leaderOff !== null,
            seed: {
              objects: this.callbacks.getLocalLayout().objects,
              rev: this.layoutRev,
              damage: this.damageHandler?.getDamageSnapshot(),
              env: hostEnv(),
              traffic: trafficSetting(),
            },
          }
        : {}),
    };
  }

  private onServerWelcome(code: string, create: boolean, msg: Welcome): void {
    this.clearRetryTimers();
    // Perhaps a restarted server: it knows no race of before, and its clock began anew
    this.clearRace();
    this.reconnectDeadline = 0;
    this.retryAttempt = 0;
    // The roster says who has the host's rights now
    this.setLeader(false);
    const alreadyThere = create && !this.wasInServerRoom && msg.hall?.existed === true;
    this.hallMode = msg.hall ? 'server' : this.usesCustomCode || this.hallMode || knownHalls().includes(code) ? 'unsaved' : null;
    this.wasInServerRoom = true;
    if (msg.hall) {
      rememberHall(code);
      this.callbacks.onHall?.({ code, away: msg.hall.away, alreadyThere });
    }
    this.layoutRev = 0;
    this.localPeerId = msg.peerId;
    this.openVoicePeer(msg.peerId);
    this.damageHandler?.onRoleChange('guest');
    if (this.usesCustomCode) saveCustomRoomCode(code);
    saveRoomSession({ roomCode: code, role: 'guest', via: 'server', nickname: this.localNickname, layoutRev: 0, ...this.sessionHall() });
    this.callbacks.onStatusChange('connected', null);
  }

  private onServerEnd(code: string, create: boolean, reason: LinkEnd): void {
    this.hostConn = null;
    if (this.wasInServerRoom || this.reconnectDeadline > 0) {
      if (this.reconnectDeadline === 0) {
        this.damageHandler?.onRoleChange(null);
        this.reconnectDeadline = Date.now() + GUEST_RECONNECT_MS;
        this.callbacks.onStatusChange('reconnecting', 'Brak połączenia z serwerem pokoi, łączę ponownie…');
      }
      if (Date.now() >= this.reconnectDeadline) {
        this.failReconnect(
          reason === 'no_room'
            ? `Pokój ${code} już nie istnieje. Stwórz nowy pokój.`
            : knownHalls().includes(code)
              ? `Serwer pokoi nie odpowiada. Kliknij „Wróć do ${code}”, żeby grać na kopii`
              : `Nie udało się wrócić do pokoju ${code}: serwer pokoi nie odpowiada. Stwórz nowy pokój.`
        );
        return;
      }
      this.retryTimer = window.setTimeout(() => {
        this.retryTimer = null;
        this.openServerLink(false);
      }, this.nextBackoffMs(GUEST_RETRY_MAX_MS));
      return;
    }
    if (reason === 'code_taken') {
      this.disconnect();
      this.callbacks.onStatusChange('error', roomCodeTakenMessage(code), code);
      return;
    }
    if (knownHalls().includes(code)) {
      if (reason === 'no_room') {
        forgetHall(code);
        this.disconnect();
        this.callbacks.onStatusChange('error', `Hali ${code} nie ma już na serwerze. Możesz założyć ją od nowa tym samym kodem`);
        return;
      }
      // An evening on a copy: somebody may be playing on theirs already, otherwise see hostHallCopy
      this.hallMode = 'copy';
      enterTrafficRoom(code, false);
      enterFuelRoom(code, false);
      enterPoliceRoom(false);
      this.openGuestPeer();
      return;
    }
    if (create && this.usesCustomCode) this.hallMode = 'unsaved';
    // Not there, or no such room there: without it, as if it did not exist
    this.serverSilent = reason === 'unreachable';
    this.isHost = create;
    if (create) this.openHostPeerSoon();
    else this.openGuestPeer();
  }

  /** Only for calls: whatever happens to it, the room goes on */
  private openVoicePeer(id: string): void {
    if (this.peer?.id === id && !this.peer.destroyed) return;
    const old = this.peer;
    const peer = this.newPeer(id);
    old?.destroy();
    let again = false;
    const later = (ms: number, fn: () => void) => {
      if (again) return;
      again = true;
      window.setTimeout(() => {
        again = false;
        if (this.peer === peer && !this.unloading) fn();
      }, ms);
    };
    peer.on('disconnected', () => {
      later(3000, () => {
        if (!peer.destroyed && peer.disconnected) peer.reconnect();
      });
    });
    peer.on('error', (err) => {
      if (err?.type === 'peer-unavailable') return;
      later(5000, () => {
        // Never got on: once more from the start
        if (!peer.destroyed && peer.open) return;
        peer.destroy();
        this.peer = null;
        this.openVoicePeer(id);
      });
    });
  }

  /** The host's rights came to us or went to somebody else: from now on our weather and traffic count, or not */
  private setLeader(leader: boolean): void {
    if (!this.roomCode || leader === (this.leaderOff !== null)) return;
    if (!leader) {
      this.leaderOff?.();
      enterTrafficRoom(this.roomCode, false);
      enterFuelRoom(this.roomCode, false);
      enterPoliceRoom(false);
      return;
    }
    adoptHostEnvState();
    enterTrafficRoom(this.roomCode, true);
    enterFuelRoom(this.roomCode, true);
    enterPoliceRoom(true);
    const send = (msg: WireMessage) => {
      if (this.hostConn?.open) this.hostConn.send(msg);
    };
    const sendEnv = () => send({ type: 'env_state', env: hostEnv() });
    const timer = window.setInterval(sendEnv, 4000);
    const envUnsub = onEnvSettingsChange(sendEnv);
    const fuelUnsub = subscribeFuel(sendEnv);
    const policeUnsub = subscribePolice(sendEnv);
    const trafficUnsub = subscribeTraffic(() => send({ type: 'traffic', on: trafficSetting() }));
    this.leaderOff = () => {
      this.leaderOff = null;
      window.clearInterval(timer);
      envUnsub();
      trafficUnsub();
      fuelUnsub();
      policeUnsub();
    };
  }

  // === Host ===

  /** For the session, so that a reload does not hide that nothing is being saved */
  private sessionHall(): { hall?: 'copy' | 'unsaved' } {
    return this.hallMode === 'copy' || this.hallMode === 'unsaved' ? { hall: this.hallMode } : {};
  }

  private openHostPeer(): void {
    const code = this.roomCode;
    if (!code) return;
    const peer = this.newPeer(`${PEER_PREFIX}${code}`);

    peer.on('open', (id) => {
      if (this.peer !== peer) return;
      // Signaling can reopen on the same Peer while the room's data channels stay alive.
      if (this.localPeerId === id && this.race) {
        this.callbacks.onStatusChange('connected', null);
        this.callbacks.onRaceState?.(this.race.snapshot());
        this.callbacks.onChameleonState?.(this.chameleon?.snapshot() ?? null);
        this.callbacks.onTandemState?.(this.tandem?.snapshot() ?? null);
        return;
      }
      this.clearRetryTimers();
      this.reconnectDeadline = 0;
      this.retryAttempt = 0;
      this.localPeerId = id;
      this.race = new RaceHost();
      this.chameleon = new ChameleonHost();
      this.tandem = new TandemHost();
      if (this.usesCustomCode) saveCustomRoomCode(code);
      this.players = [
        {
          peerId: id,
          nickname: this.localNickname,
          look: getMyLook(),
          carId: null,
          isHost: true,
          slot: 0,
        },
      ];
      saveRoomSession({ roomCode: code, role: 'host', nickname: this.localNickname, layoutRev: this.layoutRev, ...this.sessionHall() });
      this.persistHostLayout(this.callbacks.getLocalLayout());
      this.callbacks.onStatusChange('connected', null);
      this.callbacks.onRosterChange([...this.players], this.localPeerId, this.roomCode);
      this.startHostTimers();
      this.damageHandler?.onRoleChange('host');
    });

    peer.on('connection', (conn) => {
      if (this.peer !== peer) return;
      conn.on('open', () => {
        if (this.peer !== peer) return;
        if (this.players.length >= MAX_MULTIPLAYER_PLAYERS) {
          conn.send({ type: 'room_full' } satisfies WireMessage);
          setTimeout(() => conn.close(), 150);
          return;
        }
        this.guestConns.set(conn.peer, conn);
      });

      conn.on('data', (raw) => {
        if (this.peer !== peer) return;
        this.handleHostIncoming(conn, raw as WireMessage);
      });

      conn.on('close', () => {
        if (this.peer !== peer) return;
        this.handleGuestDisconnected(conn.peer, conn);
      });

      conn.on('error', () => {
        if (this.peer !== peer) return;
        this.handleGuestDisconnected(conn.peer, conn);
      });
    });

    // Lost the signaling server mid-game: get back on it (guests already connected stay connected)
    peer.on('disconnected', () => {
      if (this.peer !== peer || this.unloading || !this.localPeerId) return;
      try {
        peer.reconnect();
      } catch {
        // ignore
      }
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      // A voice call to a player who just left/reloaded: not a problem of the room
      if (err?.type === 'peer-unavailable') return;
      if (this.reconnectDeadline > 0 && HOST_RETRYABLE_ERRORS.has(String(err?.type))) {
        this.scheduleHostRetry();
        return;
      }
      // Only while opening: a running room that loses the signaling server must not be torn down
      if (err?.type === 'unavailable-id' && !this.localPeerId) {
        this.disconnect();
        this.callbacks.onStatusChange('error', roomCodeTakenMessage(code), code);
        return;
      }
      if (this.localPeerId) return;
      this.callbacks.onStatusChange('error', err?.message || 'Błąd połączenia P2P');
    });
  }

  /** Reloaded host: the old peer may still hold our id on the signaling server for a few seconds */
  private scheduleHostRetry(): void {
    if (this.retryTimer !== null) return;
    this.teardownPeer();
    if (Date.now() >= this.reconnectDeadline) {
      this.failReconnect(
        `Nie udało się odzyskać pokoju ${this.roomCode}: kod jest wciąż zajęty. Stwórz nowy pokój.`
      );
      return;
    }
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null;
      this.openHostPeer();
    }, this.nextBackoffMs(HOST_RETRY_MAX_MS));
  }

  /** Host: remember what the room was last told, so a reload brings the same hall back */
  private persistHostLayout(layout: RemoteLayout): void {
    if (!this.roomCode) return;
    saveRoomLayoutSnapshot({ roomCode: this.roomCode, objects: layout.objects, liftHeight: 0 });
    touchRoomSession(this.roomCode, this.layoutRev);
  }

  private handleHostIncoming(conn: DataConnection, msg: WireMessage): void {
    if (!msg || typeof msg !== 'object') return;
    const senderId = conn.peer;
    if (this.guestConns.get(senderId) !== conn) return;
    this.receiveState(msg, senderId);

    if (msg.type === 'join') {
      if (msg.version !== APP_VERSION) {
        conn.send({
          type: 'version_mismatch',
          hostVersion: APP_VERSION,
          hostBuildTime: APP_BUILD_TIME,
        } satisfies WireMessage);
        setTimeout(() => conn.close(), 300);
        return;
      }
      // Same player after a reload: its old connection may not have closed yet, replace it
      const clientId = typeof msg.clientId === 'string' ? msg.clientId.slice(0, 64) : '';
      if (clientId) {
        for (const [pid, cid] of Array.from(this.guestClientIds.entries())) {
          if (cid !== clientId || pid === senderId) continue;
          const stale = this.guestConns.get(pid);
          this.handleGuestDisconnected(pid);
          try {
            // A reloaded tab's old connection is dead anyway; a duplicated tab must stop retrying
            if (stale?.open) stale.send({ type: 'replaced' } satisfies WireMessage);
          } catch {
            // ignore
          }
          try {
            if (stale) setTimeout(() => stale.close(), 300);
          } catch {
            // ignore
          }
        }
        this.guestClientIds.set(senderId, clientId);
      }
      const existing = this.players.find((p) => p.peerId === senderId);
      const nick = (msg.nickname || 'Gracz').trim().slice(0, 20) || 'Gracz';
      if (existing) {
        existing.nickname = nick;
        existing.look = cleanLook(msg.look);
      } else {
        if (this.players.length >= MAX_MULTIPLAYER_PLAYERS) {
          conn.send({ type: 'room_full' } satisfies WireMessage);
          conn.close();
          return;
        }
        this.players.push({
          peerId: senderId,
          nickname: nick,
          look: cleanLook(msg.look),
          carId: null,
          isHost: false,
          slot: this.freeSlot(),
        });
        this.openStateChannel(conn, (raw) => {
          if (this.guestConns.get(senderId) === conn) this.receiveState(raw, senderId);
        });
      }
      this.broadcastRoster();
      // Before the hall: a guest in another game mode reloads first
      conn.send({ type: 'env_state', env: hostEnv() } satisfies WireMessage);
      // Host's hall is the shared one: everybody who joins gets it
      const layout = this.callbacks.getLocalLayout();
      conn.send({
        type: 'layout',
        rev: this.layoutRev,
        acks: { ...this.editAcks },
        objects: layout.objects,
        liftHeight: 0,
      } satisfies WireMessage);
      conn.send(this.hostTraffic());
      if (this.damageHandler) {
        conn.send({ type: 'car_damage_all', data: this.damageHandler.getDamageSnapshot() } satisfies WireMessage);
      }
    } else if (msg.type === 'race_action') {
      if (!this.race || !this.players.some((p) => p.peerId === senderId && !p.isHost)) return;
      if (!this.raceLimit.allow(senderId)) return;
      const error = this.race.action(senderId, false, msg.action, this.players, performance.now());
      if (error) conn.send({ type: 'race_error', error } satisfies WireMessage);
    } else if (msg.type === 'tandem_action') {
      if (!this.tandem || !this.players.some((p) => p.peerId === senderId && !p.isHost)) return;
      if (!this.raceLimit.allow(senderId)) return;
      const error = this.tandem.action(senderId, msg.action, this.players, performance.now());
      if (error) conn.send({ type: 'tandem_error', error } satisfies WireMessage);
      this.flushTandem();
    } else if (msg.type === 'chameleon_action') {
      if (!this.chameleon || !this.players.some((p) => p.peerId === senderId && !p.isHost)) return;
      const error = this.chameleon.action(senderId, msg.action, this.players, performance.now());
      if (error) conn.send({ type: 'chameleon_error', error } satisfies WireMessage);
      this.flushChameleon();
    } else if (msg.type === 'car_damage') {
      if (!this.players.some((p) => p.peerId === senderId)) return;
      const result = this.damageHandler?.onRemoteDamage(msg.data);
      if (result?.accepted) {
        this.broadcastFromHost({ type: 'car_damage', data: msg.data }, senderId);
      } else if (result?.current) {
        conn.send({ type: 'car_damage', data: result.current } satisfies WireMessage);
      }
    } else if (msg.type === 'car_hit') {
      if (!this.players.some((p) => p.peerId === senderId)) return;
      this.hostRouteCarHit(msg.carId, msg.data);
    } else if (msg.type === 'claim_car') {
      const left = this.players.find((p) => p.peerId === senderId)?.carId;
      const { x, z, rotY } = msg.last ?? {};
      if (left && [x, z, rotY].every(Number.isFinite)) this.lastKnownCarPose.set(left, { x: x!, z: z!, rotY: rotY! });
      const ok = this.hostProcessClaim(senderId, msg.carId);
      if (!ok && msg.carId) {
        const owner = this.players.find((p) => p.carId === msg.carId);
        conn.send({
          type: 'claim_rejected',
          carId: msg.carId,
          ownerNickname: owner?.nickname ?? 'Inny gracz',
        } satisfies WireMessage);
      }
    } else if (msg.type === 'claim_seat') {
      if (typeof msg.carId !== 'string') return;
      if (!this.hostProcessSeat(senderId, msg.carId)) {
        conn.send({ type: 'seat_rejected', carId: msg.carId } satisfies WireMessage);
      }
    } else if (msg.type === 'lift_motion') {
      if (this.players.some((p) => p.peerId === senderId)) this.callbacks.onLiftMotion(senderId, msg);
    } else if (msg.type === 'player_knockdown') {
      if (!this.players.some((p) => p.peerId === senderId)) return;
      const packet: PlayerKnockdownPacket = { ...msg, peerId: senderId };
      this.knockdownHandler?.(packet);
      this.broadcastFromHost(packet, senderId);
    } else if (msg.type === 'rescue') {
      if (!this.players.some((p) => p.peerId === senderId)) return;
      this.rescueHandler?.(senderId, msg.data);
      this.broadcastFromHost({ type: 'rescue', peerId: senderId, data: msg.data }, senderId);
    } else if (msg.type === 'traffic') {
      if (!this.players.some((p) => p.peerId === senderId)) return;
      // Only the cars: the clock and the switch are the host's own
      const cars = sanitizeReports(msg.cars);
      const police = sanitizePoliceRows(msg.cars);
      if (!(cars.length || police.length) || !(isTrafficOn() || this.chameleon?.active)) return;
      applyReports(cars);
      applyPoliceRows(police);
      this.broadcastFromHost({ type: 'traffic', cars: [...cars, ...police] }, senderId);
    } else if (msg.type === 'chat') {
      if (this.guestChatLimit.allow(senderId)) this.hostRelayChat(senderId, msg.text);
    } else if (msg.type === 'look') {
      const player = this.players.find((p) => p.peerId === senderId);
      const look = cleanLook(msg.look);
      if (!player || player.look === look) return;
      player.look = look;
      this.broadcastRoster();
    } else if (msg.type === 'crew') {
      const player = this.players.find((p) => p.peerId === senderId);
      if (!player || !isCrewData(msg.data) || !this.crewLimit.allow(senderId)) return;
      this.crew.receive(senderId, player.nickname, msg.data);
      this.broadcastFromHost({ type: 'crew', peerId: senderId, nickname: player.nickname, data: msg.data }, senderId);
    } else if (msg.type === 'lap_update') {
      const player = this.players.find((p) => p.peerId === senderId);
      if (!player) return;
      Object.assign(player, sanitizeLapStats(msg));
      this.broadcastRoster();
    } else if (msg.type === 'poznan_lap_update') {
      const player = this.players.find((p) => p.peerId === senderId);
      if (!player) return;
      player.poznan = sanitizeLapStats(msg);
      this.broadcastRoster();
    } else if (msg.type === 'layout_edit') {
      if (!this.players.some((p) => p.peerId === senderId)) return;
      if (typeof msg.seq === 'number') {
        this.editAcks[senderId] = Math.max(this.editAcks[senderId] ?? 0, msg.seq);
      }
      // App applies the edit and answers with sendLayout(), which broadcasts the new revision to all
      this.callbacks.onRemoteLayoutEdit({
        changed: msg.changed,
        added: msg.added,
        removed: msg.removed,
        liftHeight: msg.liftHeight,
      });
    }
  }

  private freeSlot(): number {
    let slot = 0;
    while (this.players.some((p) => p.slot === slot)) slot++;
    return slot;
  }

  private hostProcessClaim(peerId: string, carId: string | null): boolean {
    const player = this.players.find((p) => p.peerId === peerId);
    if (!player) return false;

    if (carId !== null) {
      const occupant = this.players.find((p) => p.carId === carId && p.peerId !== peerId);
      if (occupant) return false;
    }

    const prevCarId = player.carId;
    player.carId = carId;
    player.ride = null; // one place per player

    if (prevCarId && prevCarId !== carId) {
      this.relay.dropCar(peerId);
      const pose = this.lastKnownCarPose.get(prevCarId);
      this.broadcastFromHost({
        type: 'car_released',
        carId: prevCarId,
        x: pose?.x,
        z: pose?.z,
        rotY: pose?.rotY,
      });
      if (peerId !== this.localPeerId) {
        this.callbacks.onRemoteCarReleased(prevCarId, pose?.x, pose?.z, pose?.rotY);
      }
    }

    this.broadcastRoster();
    return true;
  }

  private hostProcessSeat(peerId: string, carId: string): boolean {
    const player = this.players.find((p) => p.peerId === peerId);
    if (!player) return false;
    if (player.ride?.carId === carId) return true;
    const seat = firstFreeSeat(this.callbacks.getPassengerSeats(carId), this.players.map((p) => p.ride), carId);
    if (seat === null) return false;
    if (player.carId) this.hostProcessClaim(peerId, null);
    player.ride = { carId, seat };
    this.broadcastRoster();
    return true;
  }

  /** `conn`: the connection that closed; ignored if that guest has a newer one by now */
  private handleGuestDisconnected(peerId: string, conn?: DataConnection): void {
    const current = this.guestConns.get(peerId);
    if (conn && current && current !== conn) return;
    this.guestConns.delete(peerId);
    this.guestClientIds.delete(peerId);
    this.relay.forget(peerId);
    this.guestChatLimit.forget(peerId);
    this.crewLimit.forget(peerId);
    this.raceLimit.forget(peerId);
    this.raceSamples.delete(peerId);
    delete this.editAcks[peerId];
    const idx = this.players.findIndex((p) => p.peerId === peerId);
    if (idx === -1) return;
    const [removed] = this.players.splice(idx, 1);

    if (removed.carId) {
      const pose = this.lastKnownCarPose.get(removed.carId);
      this.callbacks.onRemoteCarReleased(removed.carId, pose?.x, pose?.z, pose?.rotY);
      this.broadcastFromHost({
        type: 'car_released',
        carId: removed.carId,
        x: pose?.x,
        z: pose?.z,
        rotY: pose?.rotY,
      });
    }
    this.broadcastRoster();
  }

  private broadcastRoster(): void {
    if (!this.roomCode) return;
    // Catch even a release followed by an immediate reclaim between race updates.
    this.race?.tick(this.players, performance.now());
    const msg: WireMessage = {
      type: 'roster',
      roomCode: this.roomCode,
      players: this.players.map((p) => ({ ...p })),
    };
    this.broadcastFromHost(msg);
    this.callbacks.onRosterChange([...this.players], this.localPeerId, this.roomCode);
  }

  private broadcastFromHost(msg: WireMessage, excludePeerId?: string): void {
    for (const [pid, conn] of this.guestConns.entries()) {
      if (pid === excludePeerId) continue;
      if (conn.open) {
        try {
          conn.send(msg);
        } catch {
          // ignore transient send error
        }
      }
    }
  }

  // === Guest ===

  private openGuestPeer(): void {
    const peer = this.newPeer();
    const code = this.roomCode;

    peer.on('open', (id) => {
      if (this.peer !== peer) return;
      this.localPeerId = id;
      if (!this.hostConn) this.connectToHost();
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      // Voice calls dial other players too: only "the host isn't there" concerns the room
      if (err?.type === 'peer-unavailable' && code && !String(err?.message ?? '').includes(`${PEER_PREFIX}${code}`)) {
        return;
      }
      if (this.reconnectDeadline > 0) {
        // Host not (back) yet, or our own peer broke: try again until the deadline
        this.scheduleGuestRetry();
        return;
      }
      // The signaling server is gone, the host is still there
      if (this.hostConn?.open) return;
      if (code && this.hallMode === 'copy' && err?.type === 'peer-unavailable') {
        this.hostHallCopy(code);
        return;
      }
      const msg =
        err?.type === 'peer-unavailable'
          ? `Pokój "${code}" nie istnieje lub host jest offline${this.serverSilent ? '. Serwer pokoi nie odpowiada' : ''}`
          : err?.message || 'Błąd połączenia WebRTC';
      this.callbacks.onStatusChange('error', msg);
    });
  }

  private connectToHost(): void {
    const peer = this.peer;
    const code = this.roomCode;
    if (!peer || !code) return;
    // Reliable = ordered channel: layout edits, snapshots and car releases must not be reordered
    const conn = peer.connect(`${PEER_PREFIX}${code}`, { reliable: true });
    this.hostConn = conn;
    let opened = false;

    conn.on('open', () => {
      if (this.hostConn !== conn) return;
      opened = true;
      this.clearRetryTimers();
      this.reconnectDeadline = 0;
      this.retryAttempt = 0;
      // The host may have reloaded: it starts a fresh ack table and its revisions are accepted anew
      this.layoutRev = 0;
      this.editSeq = 0;
      this.damageHandler?.onRoleChange('guest');
      this.openStateChannel(conn, (raw) => {
        if (this.hostConn === conn) this.receiveState(raw, null);
      });
      conn.send({
        type: 'join',
        nickname: this.localNickname,
        look: getMyLook(),
        clientId: getClientId(),
        version: APP_VERSION,
        buildTime: APP_BUILD_TIME,
      } satisfies WireMessage);
      saveRoomSession({ roomCode: code, role: 'guest', nickname: this.localNickname, layoutRev: 0, ...this.sessionHall() });
      this.callbacks.onStatusChange('connected', null);
    });

    conn.on('data', (raw) => {
      if (this.hostConn !== conn) return;
      this.handleGuestIncoming(raw as WireMessage);
    });

    conn.on('close', () => {
      if (this.hostConn !== conn || this.unloading) return;
      if (opened) {
        this.startHostLostWait();
      } else if (this.reconnectDeadline > 0) {
        this.scheduleGuestRetry();
      } else {
        this.disconnect();
        this.callbacks.onStatusChange('error', 'Host zamknął pokój lub utracono połączenie');
      }
    });

    conn.on('error', () => {
      if (this.hostConn !== conn || this.unloading) return;
      if (this.reconnectDeadline > 0) {
        this.scheduleGuestRetry();
        return;
      }
      if (!opened) this.callbacks.onStatusChange('error', 'Nie udało się połączyć z pokojem');
    });
  }

  /** The host went away (most likely reloading): wait for it instead of leaving the room */
  private startHostLostWait(): void {
    this.hostConn = null;
    this.clearRace();
    this.damageHandler?.onRoleChange(null);
    this.reconnectDeadline = Date.now() + GUEST_RECONNECT_MS;
    this.retryAttempt = 0;
    this.callbacks.onStatusChange('reconnecting', 'Host się przeładowuje, czekam…');
    this.scheduleGuestRetry(800);
  }

  private armAttemptTimeout(): void {
    if (this.attemptTimer !== null) window.clearTimeout(this.attemptTimer);
    this.attemptTimer = window.setTimeout(() => {
      this.attemptTimer = null;
      if (!this.hostConn?.open) this.scheduleGuestRetry();
    }, ATTEMPT_TIMEOUT_MS);
  }

  private scheduleGuestRetry(delayMs?: number): void {
    if (this.retryTimer !== null) return;
    if (this.attemptTimer !== null) {
      window.clearTimeout(this.attemptTimer);
      this.attemptTimer = null;
    }
    const stale = this.hostConn;
    this.hostConn = null;
    try {
      stale?.close();
    } catch {
      // ignore
    }
    if (Date.now() >= this.reconnectDeadline) {
      this.failReconnect(
        `Pokój ${this.roomCode} nie istnieje: host mógł zaktualizować grę. Odśwież stronę albo stwórz nowy pokój.`
      );
      return;
    }
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null;
      this.armAttemptTimeout();
      const peer = this.peer;
      if (peer && !peer.destroyed && !peer.disconnected && peer.open) {
        this.connectToHost();
      } else {
        // Our own peer lost the signaling server: start over with a new one
        this.teardownPeer();
        this.localPeerId = null;
        this.openGuestPeer();
      }
    }, delayMs ?? this.nextBackoffMs(GUEST_RETRY_MAX_MS));
  }

  /** The first word about the room comes before its hall. Another mode than ours: true, and the page reloads into it */
  private followMode(env: unknown): boolean {
    if (this.modeKnown || !env || typeof env !== 'object') return false;
    this.modeKnown = true;
    // Permanent halls from before there were modes were made in what is now the creative one
    const next = (env as { mode?: unknown }).mode === 'normal' ? 'normal' : 'creative';
    if (next === gameMode()) return false;
    if (this.roomCode) touchRoomSession(this.roomCode);
    return followRoomMode(next);
  }

  private handleGuestIncoming(msg: WireMessage): void {
    if (!msg || typeof msg !== 'object') return;
    this.receiveState(msg, null);
    if (msg.type === 'roster') {
      if (!Array.isArray(msg.players)) return;
      this.players = msg.players.map((p) => ({
        ...p,
        look: cleanLook(p.look),
        ride: p.carId ? null : sanitizeRide(p.ride),
        slot: Number.isInteger(p.slot) ? p.slot : undefined,
        ...readSectorStats(p),
        ...(p.poznan ? { poznan: { ...p.poznan, ...readSectorStats(p.poznan) } } : {}),
      }));
      if (this.roomCode) touchRoomSession(this.roomCode);
      if (this.hostConn instanceof RoomServerLink) {
        this.setLeader(this.players.some((p) => p.isHost && p.peerId === this.localPeerId));
      }
      this.callbacks.onRosterChange([...this.players], this.localPeerId, msg.roomCode);
    } else if (msg.type === 'race_error') {
      const error = sanitizeChatText(msg.error);
      if (error) this.callbacks.onRaceError?.(error);
    } else if (msg.type === 'chameleon_error') {
      const error = sanitizeChatText(msg.error);
      if (error) this.callbacks.onChameleonError?.(error);
    } else if (msg.type === 'chameleon_state') {
      if (!Number.isFinite(msg.hostNow)) return;
      const state = readChameleonState(msg.state);
      this.raceClockOffset = Math.min(this.raceClockOffset, performance.now() - msg.hostNow);
      this.callbacks.onChameleonState?.(state && onOurClock(state, this.raceClockOffset));
    } else if (msg.type === 'race_state') {
      if (msg.state === null) {
        this.racing = false;
        this.callbacks.onRaceState?.(null);
        return;
      }
      const state = readRaceState(msg.state);
      if (!state || !Number.isFinite(msg.hostNow) || msg.hostNow < 0 || msg.hostNow > 1e11) return;
      if (state.startAt < 0 || state.startAt > msg.hostNow + (state.phase === 'service' ? SERVICE_MS : 3000)) return;
      // Use the fastest packet on this connection so delayed standings never rewind the clock.
      this.raceClockOffset = Math.min(this.raceClockOffset, performance.now() - msg.hostNow);
      if (state.phase !== 'lobby') state.startAt += this.raceClockOffset;
      this.racing = state.drivers.some((d) => d.peerId === this.localPeerId);
      this.callbacks.onRaceState?.(state);
    } else if (msg.type === 'tandem_error') {
      const error = sanitizeChatText(msg.error);
      if (error) this.callbacks.onTandemError?.(error);
    } else if (msg.type === 'tandem_state') {
      const state = readTandemState(msg.state);
      if (!state) return this.callbacks.onTandemState?.(null);
      if (!Number.isFinite(msg.hostNow) || Math.abs(state.at - msg.hostNow) > 200_000) return;
      this.raceClockOffset = Math.min(this.raceClockOffset, performance.now() - msg.hostNow);
      state.at += this.raceClockOffset;
      this.callbacks.onTandemState?.(state);
    } else if (msg.type === 'lift_state') {
      this.callbacks.onLiftState(msg);
    } else if (msg.type === 'chat') {
      const text = sanitizeChatText(msg.text);
      if (!text || typeof msg.peerId !== 'string') return;
      this.chatHandler?.({ peerId: msg.peerId, nickname: String(msg.nickname ?? 'Gracz').slice(0, 20), text });
    } else if (msg.type === 'crew') {
      if (typeof msg.peerId !== 'string' || msg.peerId === this.localPeerId || !isCrewData(msg.data)) return;
      this.crew.receive(msg.peerId, String(msg.nickname ?? 'Gracz').slice(0, 20), msg.data);
    } else if (msg.type === 'player_knockdown') {
      if (msg.peerId === this.localPeerId) return;
      this.knockdownHandler?.(msg);
    } else if (msg.type === 'rescue') {
      if (msg.peerId !== this.localPeerId) this.rescueHandler?.(String(msg.peerId), msg.data);
    } else if (msg.type === 'car_released') {
      this.callbacks.onRemoteCarReleased(msg.carId, msg.x, msg.z, msg.rotY);
    } else if (msg.type === 'room_full') {
      clearRoomSession();
      this.disconnect();
      this.callbacks.onStatusChange('error', `Pokój jest pełny (maks. ${roomSlots(this.roomCode)} graczy)`);
    } else if (msg.type === 'version_mismatch') {
      const hostOlder = typeof msg.hostBuildTime === 'number' && msg.hostBuildTime < APP_BUILD_TIME;
      const hostVersion = String(msg.hostVersion ?? '?').slice(0, 16);
      // Keep the stored room: after the reload that fixes this, the player is back in it on its own
      const code = this.roomCode;
      if (code) touchRoomSession(code);
      this.disconnect();
      if (!hostOlder && claimVersionReload(hostVersion)) {
        // Host runs a newer build (just deployed): reload once to get it, then rejoin
        this.callbacks.onStatusChange('reconnecting', `Host ma nowszą wersję gry (${hostVersion}): odświeżam stronę…`);
        window.setTimeout(() => window.location.reload(), 1500);
        return;
      }
      this.callbacks.onStatusChange(
        'error',
        hostOlder
          ? `Host ma inną (starszą) wersję gry: ${hostVersion}, Ty: ${APP_VERSION}. Niech host odświeży stronę.`
          : `Host ma inną wersję gry: ${hostVersion}, Ty: ${APP_VERSION}. Odśwież stronę.`
      );
    } else if (msg.type === 'replaced') {
      clearRoomSession();
      this.disconnect();
      this.callbacks.onStatusChange('error', 'Dołączyłeś do tego pokoju w innej karcie');
    } else if (msg.type === 'room_closed') {
      clearRoomSession();
      this.disconnect();
      this.callbacks.onStatusChange('error', 'Host zamknął pokój');
    } else if (msg.type === 'claim_rejected') {
      this.callbacks.onClaimRejected(msg.carId, msg.ownerNickname);
    } else if (msg.type === 'seat_rejected') {
      this.callbacks.onSeatRejected(String(msg.carId));
    } else if (msg.type === 'car_damage') {
      this.damageHandler?.onRemoteDamage(msg.data);
    } else if (msg.type === 'car_hit') {
      this.damageHandler?.onCarHit(msg.data);
    } else if (msg.type === 'car_damage_all') {
      this.damageHandler?.onDamageSnapshot(msg.data);
    } else if (msg.type === 'env_state') {
      if (this.followMode(msg.env)) return;
      // Host is authoritative for time of day & weather (sanitized in envState)
      if (!this.leaderOff) {
        applyHostEnvState(msg.env);
        applyHostFuel(msg.env);
        applyHostPolice(msg.env);
      }
    } else if (msg.type === 'traffic') {
      if (typeof msg.clock === 'number' && Number.isFinite(msg.clock) && msg.clock > 0 && msg.clock < 1e11) setTrafficClock(msg.clock);
      if (typeof msg.on === 'boolean') applyHostTraffic(msg.on);
      if (msg.cars !== undefined) {
        applyReports(sanitizeReports(msg.cars));
        applyPoliceRows(sanitizePoliceRows(msg.cars));
      }
      this.startTraffic();
    } else if (msg.type === 'layout') {
      // Defensive: never go back to an older revision
      if (typeof msg.rev !== 'number' || msg.rev < this.layoutRev) return;
      this.layoutRev = msg.rev;
      const ack = msg.acks && this.localPeerId ? msg.acks[this.localPeerId] : undefined;
      this.callbacks.onRemoteLayout(
        { objects: msg.objects, liftHeight: msg.liftHeight },
        typeof ack === 'number' ? ack : 0
      );
    }
  }
}
