import { randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';
import { ChameleonHost } from '../../src/chameleon/engine';
import type { ChameleonState } from '../../src/chameleon/types';
import { RaceHost } from '../../src/race/engine';
import { TandemHost } from '../../src/tandem/engine';
import type { TandemState } from '../../src/tandem/types';
import { firstFreeSeat, sanitizeRide } from '../../src/utils/carSeats';
import { createRateLimiter, sanitizeChatText } from '../../src/utils/chat';
import { CREW_RATE, isCrewData } from '../../src/utils/crewWire';
import { isNewerDamage, type DamageStamp } from '../../src/utils/damageStamp';
import { sanitizeLapStats } from '../../src/utils/lapSplits';
import { applyLayoutEdit } from '../../src/utils/layoutSync';
import type { LiftMotionPacket, LiftStatePacket } from '../../src/utils/liftMotion';
import type { MultiplayerPlayer, WireMessage } from '../../src/utils/multiplayer';
import { carTag, decodeEntries } from '../../src/utils/netCodec';
import { StateRelay } from '../../src/utils/netRelay';
import { isPublicServer, roomSlots } from '../../src/utils/publicServers';
import { decodeAck, MAX_IN_FLIGHT, PLACE_KEPT_MS, type HallInfo, type JoinRequest, type ServerMessage } from '../../src/utils/roomProtocol';
import type { SceneObject } from '../../src/types';
import type { HallFile, HallState } from './halls';

/**
 * One room: what the host does in a room without the server (multiplayer.ts), for players who are all guests.
 *
 * The server is updated by hand and the game with every merge, so it must not know what the cars, their tuning or
 * their damage look like: it checks sizes and what it reads itself, and passes on the rest. Every game cleans up
 * whatever it receives anyway.
 */

/** A room everybody has dropped out of (a reload, a lost network) waits this long */
const EMPTY_KEPT_MS = 5 * 60_000;
const MAX_OBJECTS = 2000;
const MAX_OBJECT_CHARS = 8_000;
const MAX_DAMAGE_CHARS = 64_000;
const MAX_DAMAGED_CARS = 128;
const MAX_TRAFFIC_ROWS = 40;
const MAX_ID = 128;
/** As in liftMotion.ts: a player who holds a button of the lift but went silent */
const LIFT_SILENT_MS = 1000;
/** More of our messages than this not sent yet: this player will not catch up */
const MAX_BACKLOG = 8 * 1024 * 1024;
/** Race standings go out this often at most, except right after somebody's action */
const RACE_UPDATE_MS = 200;
/** Over TCP nothing is gained by small packets, and each costs the same */
const MAX_PACKET = 8000;
/** On an open server the roster is long and somebody always comes, goes or changes cars: at most this often (ms) */
const ROSTER_EVERY_MS = 250;

type Obj = Record<string, unknown>;
type Outgoing = WireMessage | ServerMessage;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= MAX_ID;
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const count = (v: unknown): number => (finite(v) ? Math.max(0, Math.min(1e9, Math.floor(v))) : 0);
const chars = (v: unknown): number => JSON.stringify(v)?.length ?? 0;

function cleanObjects(raw: unknown): SceneObject[] {
  if (!Array.isArray(raw)) return [];
  const byId = new Map<string, SceneObject>();
  for (const o of raw.slice(0, MAX_OBJECTS)) {
    if (!isObj(o) || !isId(o.id) || !isId(o.kind) || byId.has(o.id)) continue;
    if (![o.x, o.z, o.rotationY].every((v) => finite(v) && Math.abs(v) < 1e6) || chars(o) > MAX_OBJECT_CHARS) continue;
    byId.set(o.id, o as unknown as SceneObject);
  }
  return Array.from(byId.values());
}

interface Player {
  info: MultiplayerPlayer;
  clientId: string;
  /** null: the connection dropped, the place is kept until `goneAt` + PLACE_KEPT_MS */
  ws: WebSocket | null;
  goneAt: number;
  /** Messages (not positions) from this player so far */
  got: number;
  /** Packets of positions sent and confirmed, both modulo 65536 */
  sent: number;
  acked: number;
  /** The race as this player last got it, JSON */
  raceSent: string;
  /** The same of the round of "Kameleon": states are replaced, never changed. undefined = send whatever there is */
  chameleonSent: ChameleonState | null | undefined;
  /** And of the drift in a pair */
  tandemSent: TandemState | null | undefined;
}

/** The newest position of a car, waiting for the referee */
interface RaceSample {
  carId: string;
  x: number;
  z: number;
  speed: number;
  jump: number;
  /** Sender's clock, modulo 65536: only for the order. Races are timed by `at`, our own */
  t: number;
  at: number;
  judged: boolean;
}

interface LiftMotion {
  state: LiftStatePacket;
  at: number;
}

type DamageEntry = Obj & DamageStamp & { carId: string };

export class Room {
  private players: Player[] = [];
  private objects: SceneObject[];
  private rev: number;
  private acks: Record<string, number> = {};
  private damage = new Map<string, DamageEntry>();
  private env: unknown = null;
  private traffic: boolean;
  private lifts = new Map<string, LiftMotion>();
  private poses = new Map<string, { x: number; z: number; rotY: number; y?: number }>();
  private relay = new StateRelay();
  private chatLimit = createRateLimiter(8, 5000);
  private crewLimit = createRateLimiter(CREW_RATE, 5000);
  /** Everything about races runs on performance.now(), which the players translate to their own clocks */
  private race = new RaceHost();
  private chameleon = new ChameleonHost();
  private tandem = new TandemHost();
  private raceLimit = createRateLimiter(8, 2000);
  private raceSamples = new Map<string, RaceSample>();
  private raceUpdatedAt = -Infinity;
  private version: string;
  private buildTime: number;
  /** Whose rights the host's are: the player who made the room, until they leave it for good */
  private owner: string;
  private rosterDue = false;
  private rosterSentAt = -Infinity;
  private keepUntil = 0;
  /** Brought back by the players after a restart of the server: the first one to come need not be the leader */
  private restored: boolean;

  /** Kept on the disk (halls.ts) */
  public hall = false;
  /** Nobody was here for a while: the next one to come is told, once */
  public away = false;

  /** `saved`: a hall from the disk, whatever the player thinks it looks like */
  constructor(public readonly code: string, req: JoinRequest, saved: HallFile | null = null) {
    const seed: Obj = saved ? { ...saved, rev: 0, damage: { cars: saved.damage } } : isObj(req.seed) ? req.seed : {};
    this.version = req.version;
    this.buildTime = req.buildTime;
    this.owner = req.clientId;
    this.restored = saved !== null || !req.create;
    this.objects = cleanObjects(seed.objects);
    this.rev = count(seed.rev) + 1;
    this.traffic = seed.traffic !== false;
    this.setEnv(seed.env);
    const cars = isObj(seed.damage) ? seed.damage.cars : null;
    if (Array.isArray(cars)) cars.slice(0, MAX_DAMAGED_CARS).forEach((c) => this.takeDamage(c));
  }

  public get size(): number {
    return this.players.length;
  }

  /** For the disk. Cars being driven stand where they were last seen */
  public state(): HallState {
    const ids = new Set(this.objects.map((o) => o.id));
    return {
      objects: this.objects.map((o) => {
        const pose = this.poses.get(o.id);
        return pose ? { ...o, x: pose.x, z: pose.z, y: pose.y, rotationY: pose.rotY } : o;
      }),
      damage: Array.from(this.damage.values()).filter((d) => ids.has(d.carId)).map((d) => ({ ...d, impact: undefined })),
      env: this.env,
      traffic: this.traffic,
    };
  }

  // === Coming and going ===

  /** False: refused, and told why. The connection may try again. `existed`: the room was not made by this request */
  public join(ws: WebSocket, req: JoinRequest, existed: boolean): boolean {
    if (req.version !== this.version) {
      // Same as when a host reloads to get a new version: the rest has to follow. Anybody else has to wait for them
      const upgrade = req.buildTime > this.buildTime && (this.players.length === 0 || req.clientId === this.owner || isPublicServer(this.code));
      const mismatch: WireMessage = { type: 'version_mismatch', hostVersion: this.version, hostBuildTime: this.buildTime };
      if (!upgrade) {
        send(ws, mismatch);
        return false;
      }
      this.version = mismatch.hostVersion = req.version;
      this.buildTime = mismatch.hostBuildTime = req.buildTime;
      for (const p of this.players) if (p.clientId !== req.clientId) this.sendTo(p, mismatch);
    }

    const known = req.resume ? this.players.find((p) => p.info.peerId === req.resume && p.clientId === req.clientId) : undefined;
    if (known) {
      const old = known.ws;
      known.ws = ws;
      known.sent = known.acked = 0;
      // May have changed clothes during the break
      const dressed = known.info.look !== req.look;
      known.info.look = req.look;
      old?.terminate();
      this.sendTo(known, { type: 'welcome', peerId: known.info.peerId, resumed: true, got: known.got, ...this.hallInfo(existed) });
      this.sendRoom(known, true);
      if (dressed) this.broadcastRoster(known);
      return true;
    }
    if (req.resume && !req.seed) {
      send(ws, { type: 'refused', reason: 'gone' });
      return false;
    }

    // The same tab after a reload, or its duplicate, which must stop trying
    for (const p of this.players.filter((other) => other.clientId === req.clientId)) {
      this.sendTo(p, { type: 'replaced' });
      p.ws?.close(4000, 'replaced');
      this.remove(p, false);
    }
    if (this.players.length >= roomSlots(this.code)) {
      send(ws, { type: 'room_full' });
      return false;
    }

    const free = isId(req.resume) && !this.players.some((p) => p.info.peerId === req.resume);
    const info: MultiplayerPlayer = {
      peerId: free ? req.resume! : randomUUID(),
      nickname: req.nickname,
      look: req.look,
      carId: null,
      isHost: false,
      slot: this.freeSlot(),
    };
    const player: Player = { info, clientId: req.clientId, ws, goneAt: 0, got: 0, sent: 0, acked: 0, raceSent: '', chameleonSent: undefined, tandemSent: undefined };
    // Back after a restart of the server: in the same car, unless somebody was quicker
    const ride = sanitizeRide(req.ride);
    if (isId(req.carId) && !this.driverOf(req.carId)) info.carId = req.carId;
    else if (ride && !this.players.some((p) => p.info.ride?.carId === ride.carId && p.info.ride.seat === ride.seat)) info.ride = ride;
    this.players.push(player);
    if (req.leader && this.restored) this.owner = req.clientId;

    this.sendTo(player, { type: 'welcome', peerId: info.peerId, resumed: false, got: 0, ...this.hallInfo(existed) });
    this.pickLeader();
    this.sendRoom(player, false);
    this.broadcastRoster(player);
    return true;
  }

  private hallInfo(existed: boolean): { hall?: HallInfo } {
    if (!this.hall) return {};
    const { away } = this;
    this.away = false;
    return { hall: { away, existed } };
  }

  /** The connection is gone. `abnormal`: nobody closed it, so the player may be back in a moment */
  public drop(ws: WebSocket, abnormal: boolean): void {
    const p = this.players.find((other) => other.ws === ws);
    if (!p) return;
    p.ws = null;
    p.goneAt = Date.now();
    if (!abnormal) this.remove(p, false);
  }

  /** `forGood`: pressed "Opuść pokój"; the host's rights stay with the next player even if this one comes back */
  private remove(p: Player, forGood: boolean): void {
    const { peerId, carId } = p.info;
    this.players = this.players.filter((other) => other !== p);
    if (forGood && this.owner === p.clientId) this.owner = '';
    if (!forGood) this.keepUntil = Date.now() + EMPTY_KEPT_MS;
    this.relay.forget(peerId);
    this.chatLimit.forget(peerId);
    this.crewLimit.forget(peerId);
    this.raceLimit.forget(peerId);
    this.raceSamples.delete(peerId);
    delete this.acks[peerId];
    this.endLifts((m) => m.state.ownerId === peerId);
    // The new leader first: it is them who work out what a car left behind means for the trailer
    if (this.pickLeader()) this.broadcastRoster();
    if (carId) this.releaseCar(carId);
    this.broadcastRoster();
  }

  /** Nobody is here nor expected back */
  public isOver(now: number): boolean {
    return this.players.length === 0 && now > this.keepUntil;
  }

  private freeSlot(): number {
    let slot = 0;
    while (this.players.some((p) => p.info.slot === slot)) slot++;
    return slot;
  }

  /** True when the leader changed */
  private pickLeader(): boolean {
    const before = this.leader();
    const next = this.players.find((p) => p.clientId === this.owner) ?? before ?? this.players.find((p) => p.ws) ?? this.players[0];
    if (!next || next === before) return false;
    if (!this.owner) this.owner = next.clientId;
    for (const p of this.players) p.info.isHost = p === next;
    return true;
  }

  private leader(): Player | undefined {
    return this.players.find((p) => p.info.isHost);
  }

  private driverOf(carId: string): Player | undefined {
    return this.players.find((p) => p.info.carId === carId);
  }

  /** Everything there is to know, for a player who has just come. `back`: after a short break */
  private sendRoom(p: Player, back: boolean): void {
    // Before the roster, which may give this player the host's rights: they go on with the weather there is
    this.sendTo(p, { type: 'env_state', env: this.env });
    this.sendTo(p, this.trafficState());
    this.sendTo(p, this.roster());
    this.sendTo(p, this.layout());
    for (const m of this.lifts.values()) this.sendTo(p, m.state);
    // Also when there is none: it may have been cancelled during the break
    p.raceSent = '';
    p.chameleonSent = undefined;
    p.tandemSent = undefined;
    this.flushRace(performance.now(), true);
    this.flushChameleon(performance.now());
    this.flushTandem(performance.now());
    // One by one after a break: a snapshot would undo what this player is about to send again
    const cars = Array.from(this.damage.values(), (d) => ({ ...d, impact: undefined }));
    if (back) for (const data of cars) this.sendTo(p, { type: 'car_damage', data });
    else this.sendTo(p, { type: 'car_damage_all', data: { cars } });
  }

  // === Messages ===

  public onMessage(ws: WebSocket, msg: Obj): void {
    const p = this.players.find((other) => other.ws === ws);
    if (!p) return;
    const { peerId } = p.info;
    p.got += 1;
    switch (msg.type) {
      case 'leave':
        this.remove(p, true);
        ws.close(1000);
        break;
      case 'look':
        if (typeof msg.look !== 'string' || msg.look.length > 64 || msg.look === p.info.look) break;
        p.info.look = msg.look;
        this.broadcastRoster();
        break;
      case 'claim_car':
        this.claimCar(p, msg);
        break;
      case 'claim_seat':
        if (isId(msg.carId) && !this.claimSeat(p, msg.carId, Math.min(7, count(msg.seats)))) {
          this.sendTo(p, { type: 'seat_rejected', carId: msg.carId });
        }
        break;
      case 'layout_edit':
        this.edit(p, msg);
        break;
      case 'env_state':
        if (p.info.isHost && this.setEnv(msg.env)) this.broadcast({ type: 'env_state', env: this.env }, p);
        break;
      case 'traffic':
        if (typeof msg.on === 'boolean' && p.info.isHost && msg.on !== this.traffic) {
          this.traffic = msg.on;
          this.broadcast(this.trafficState());
        }
        if (Array.isArray(msg.cars) && (this.traffic || this.chameleon.active)) {
          const cars = msg.cars.slice(0, MAX_TRAFFIC_ROWS).filter((r) => Array.isArray(r) && r.length <= 10 && r.every(finite));
          if (cars.length) this.broadcast({ type: 'traffic', cars }, p);
        }
        break;
      case 'chat': {
        const text = this.chatLimit.allow(peerId) ? sanitizeChatText(msg.text) : '';
        if (text) this.broadcast({ type: 'chat', peerId, nickname: p.info.nickname, text });
        break;
      }
      case 'crew':
        if (isCrewData(msg.data) && this.crewLimit.allow(peerId)) {
          this.broadcast({ type: 'crew', peerId, nickname: p.info.nickname, data: msg.data }, p);
        }
        break;
      case 'race_action': {
        if (!this.raceLimit.allow(peerId)) break;
        const now = performance.now();
        const error = this.race.action(peerId, p.info.isHost, msg.action, this.infos(), now);
        if (error) this.sendTo(p, { type: 'race_error', error });
        else this.flushRace(now, true);
        break;
      }
      case 'chameleon_action': {
        if (!this.raceLimit.allow(peerId)) break;
        const now = performance.now();
        const error = this.chameleon.action(peerId, msg.action, this.infos(), now);
        if (error) this.sendTo(p, { type: 'chameleon_error', error });
        this.flushChameleon(now);
        break;
      }
      case 'tandem_action': {
        if (!this.raceLimit.allow(peerId)) break;
        const now = performance.now();
        const error = this.tandem.action(peerId, msg.action, this.infos(), now);
        if (error) this.sendTo(p, { type: 'tandem_error', error });
        this.flushTandem(now);
        break;
      }
      case 'car_damage': {
        const current = this.takeDamage(msg.data);
        if (current === true) this.broadcast({ type: 'car_damage', data: msg.data }, p);
        else if (current) this.sendTo(p, { type: 'car_damage', data: { ...current, impact: undefined } });
        break;
      }
      case 'car_hit':
        // A car nobody drives any more: whoever hit it works out the damage
        if (isId(msg.carId) && isObj(msg.data) && chars(msg.data) < 2000) {
          this.sendTo(this.driverOf(msg.carId) ?? p, { type: 'car_hit', carId: msg.carId, data: msg.data });
        }
        break;
      case 'player_knockdown':
        if (chars(msg) < 2000) this.broadcast({ ...msg, peerId } as unknown as WireMessage, p);
        break;
      case 'rescue':
        if (isObj(msg.data) && chars(msg.data) < 500) this.broadcast({ type: 'rescue', peerId, data: msg.data }, p);
        break;
      case 'lift_motion':
        this.lift(p, msg as unknown as LiftMotionPacket);
        break;
      case 'lap_update':
        Object.assign(p.info, sanitizeLapStats(msg));
        this.broadcastRoster();
        break;
      case 'poznan_lap_update':
        p.info.poznan = sanitizeLapStats(msg);
        this.broadcastRoster();
        break;
    }
  }

  private setEnv(raw: unknown): boolean {
    if (!isObj(raw) || !finite(raw.hour) || chars(raw) > 1000) return false;
    this.env = raw;
    return true;
  }

  private claimCar(p: Player, msg: Obj): void {
    const carId = isId(msg.carId) ? msg.carId : null;
    const prev = p.info.carId;
    if (prev && isObj(msg.last)) {
      const { x, z, rotY } = msg.last;
      if (finite(x) && finite(z) && finite(rotY)) this.poses.set(prev, { ...this.poses.get(prev), x, z, rotY });
    }
    const owner = carId ? this.driverOf(carId) : undefined;
    if (carId && owner && owner !== p) {
      this.sendTo(p, { type: 'claim_rejected', carId, ownerNickname: owner.info.nickname });
      return;
    }
    p.info.carId = carId;
    p.info.ride = null; // one place per player
    if (prev && prev !== carId) {
      this.relay.dropCar(p.info.peerId);
      this.releaseCar(prev, p);
    }
    this.broadcastRoster();
  }

  private claimSeat(p: Player, carId: string, seats: number): boolean {
    if (p.info.ride?.carId === carId) return true;
    if (!this.objects.some((o) => o.id === carId)) return false;
    const seat = firstFreeSeat(seats, this.players.map((other) => other.info.ride), carId);
    if (seat === null) return false;
    if (p.info.carId) this.claimCar(p, { carId: null });
    p.info.ride = { carId, seat };
    this.broadcastRoster();
    return true;
  }

  /** The car stands where it was last seen. `by`: got out themself and already knows */
  private releaseCar(carId: string, by?: Player): void {
    const pose = this.poses.get(carId);
    this.poses.delete(carId);
    if (pose) {
      this.objects = this.objects.map((o) => (o.id === carId ? { ...o, x: pose.x, z: pose.z, y: pose.y, rotationY: pose.rotY } : o));
    }
    this.broadcast({ type: 'car_released', carId, x: pose?.x, z: pose?.z, rotY: pose?.rotY }, by);
  }

  private edit(p: Player, msg: Obj): void {
    if (finite(msg.seq)) this.acks[p.info.peerId] = Math.max(this.acks[p.info.peerId] ?? 0, msg.seq);
    const next = applyLayoutEdit({ objects: this.objects }, {
      changed: cleanObjects(msg.changed),
      added: cleanObjects(msg.added),
      removed: Array.isArray(msg.removed) ? msg.removed.filter(isId) : [],
    });
    this.objects = next.objects.slice(0, MAX_OBJECTS);
    this.rev += 1;
    this.broadcast(this.layout());
  }

  /** True: newer than what we had. Otherwise what the car really looks like, or null for rubbish */
  private takeDamage(raw: unknown): true | DamageEntry | null {
    if (!isObj(raw) || !isId(raw.carId) || chars(raw) > MAX_DAMAGE_CHARS) return null;
    const { carId } = raw;
    const stamp: DamageStamp = { gen: count(raw.gen), rev: count(raw.rev), origin: String(raw.origin ?? '').slice(0, MAX_ID) };
    const known = this.damage.get(carId);
    if (known && !isNewerDamage(stamp, known)) return known;
    if (!known && this.damage.size >= MAX_DAMAGED_CARS) {
      const ids = new Set(this.objects.map((o) => o.id));
      for (const id of this.damage.keys()) if (!ids.has(id)) this.damage.delete(id);
      if (this.damage.size >= MAX_DAMAGED_CARS) return null;
    }
    // Only a part that has just flown off comes with where to: remember it for those who join later
    const before = isObj(known?.debris) && known.gen === stamp.gen ? known.debris : null;
    const debris = before || isObj(raw.debris) ? { ...before, ...(raw.debris as Obj | undefined) } : undefined;
    const entry = { ...raw, carId, ...stamp, debris };
    if (chars(entry) > MAX_DAMAGE_CHARS) return null;
    this.damage.set(carId, entry);
    return true;
  }

  // === Lifts (the host's part of liftMotion.ts) ===

  private lift(p: Player, m: LiftMotionPacket): void {
    if (!isId(m.liftId) || !finite(m.height) || (m.dir !== 1 && m.dir !== -1)) return;
    if (!this.objects.some((o) => o.id === m.liftId)) return;
    const { peerId } = p.info;
    const height = Math.max(0, Math.min(10, m.height));
    const now = Date.now();
    const moving = this.lifts.get(m.liftId);
    if (m.action === 'start') {
      // Taken: tell again who has it, so that the late one lets go
      const state: LiftStatePacket = moving?.state
        ?? { type: 'lift_state', ownerId: peerId, ended: false, liftId: m.liftId, holdId: count(m.holdId), dir: m.dir, height };
      if (!moving) this.lifts.set(m.liftId, { state, at: now });
      this.broadcast(state);
      return;
    }
    if (!moving) return;
    if (m.action === 'stop') {
      this.endLifts((other) => other === moving);
    } else if (moving.state.ownerId === peerId && moving.state.holdId === m.holdId) {
      moving.state = { ...moving.state, height };
      moving.at = now;
      if (m.action === 'end') this.endLifts((other) => other === moving);
      else this.broadcast(moving.state);
    }
  }

  private endLifts(which: (m: LiftMotion) => boolean): void {
    for (const [liftId, m] of this.lifts) {
      if (!which(m)) continue;
      this.lifts.delete(liftId);
      const { height } = m.state;
      this.objects = this.objects.map((o) => (o.id === liftId ? { ...o, liftHeight: height } : o));
      this.broadcast({ ...m.state, ended: true });
    }
  }

  // === Positions ===

  public onState(ws: WebSocket, bytes: Uint8Array): void {
    const p = this.players.find((other) => other.ws === ws);
    if (!p) return;
    const ack = decodeAck(bytes);
    if (ack !== null) {
      p.acked = ack;
      return;
    }
    const { peerId, slot = 0, carId } = p.info;
    for (const e of decodeEntries(bytes)) {
      if (e.kind === 'pose') {
        this.relay.note(peerId, slot, 'pose', e.bytes, e.pose, e.jump);
      } else if (carId && carTag(carId) === e.tag) {
        const { x, z, rotY, y } = e.car;
        this.poses.set(carId, { x, z, rotY, y });
        this.relay.note(peerId, slot, 'car', e.bytes, e.car, e.jump);
        const now = performance.now();
        const last = this.raceSamples.get(peerId);
        const step = last ? (e.t - last.t) & 0xffff : 0;
        if (!last || now - last.at > 0x7fff || (step > 0 && step < 0x8000)) {
          this.raceSamples.set(peerId, { carId, x, z, speed: e.car.speed, jump: e.jump, t: e.t, at: now, judged: false });
        }
      }
    }
  }

  /** `now`: performance.now() */
  public flush(now: number): void {
    if (this.rosterDue && now - this.rosterSentAt >= ROSTER_EVERY_MS) {
      this.rosterDue = false;
      this.rosterSentAt = now;
      this.broadcast(this.roster());
    }
    this.judgeSamples();
    this.flushRace(now);
    this.flushChameleon(now);
    this.flushTandem(now);
    const online = new Map(this.players.filter((p) => p.ws).map((p) => [p.info.peerId, p]));
    this.relay.flush(now, online.keys(), (to, bytes) => {
      const p = online.get(to)!;
      if (((p.sent - p.acked) & 0xffff) > MAX_IN_FLIGHT) return false;
      p.sent = (p.sent + 1) & 0xffff;
      p.ws!.send(bytes, { compress: false });
      return true;
    }, MAX_PACKET);
  }

  // === Races (the host's part of multiplayer.ts) ===

  /**
   * Only the newest position since the last time. After a hiccup of the line TCP delivers all the late ones at
   * once, and judged one by one, with no time between them, they would look like a teleport.
   */
  private judgeSamples(): void {
    for (const [peerId, s] of this.raceSamples) {
      if (s.judged) continue;
      s.judged = true;
      if (this.driverOf(s.carId)?.info.peerId !== peerId) continue;
      this.race.sample(peerId, s.carId, s, s.speed, s.at, s.jump);
      this.chameleon.sample(peerId, s.carId, s, s.at);
    }
  }

  private flushRace(now: number, force = false): void {
    if (!force && now - this.raceUpdatedAt < RACE_UPDATE_MS) return;
    this.raceUpdatedAt = now;
    this.race.tick(this.infos(), now);
    const state = this.race.snapshot();
    const key = JSON.stringify(state);
    for (const p of this.players) {
      // On a line that got stuck old standings must not pile up; the newest go out once it is free
      if (!p.ws || p.raceSent === key || ((p.sent - p.acked) & 0xffff) > MAX_IN_FLIGHT) continue;
      this.sendTo(p, { type: 'race_state', state, hostNow: now });
      p.raceSent = key;
    }
  }

  private flushChameleon(now: number): void {
    this.chameleon.tick(this.infos(), now);
    const state = this.chameleon.snapshot();
    for (const p of this.players) {
      if (!p.ws || p.chameleonSent === state || ((p.sent - p.acked) & 0xffff) > MAX_IN_FLIGHT) continue;
      this.sendTo(p, { type: 'chameleon_state', state, hostNow: now });
      p.chameleonSent = state;
    }
  }

  private flushTandem(now: number): void {
    this.tandem.tick(this.infos(), now);
    const state = this.tandem.snapshot();
    for (const p of this.players) {
      if (!p.ws || p.tandemSent === state || ((p.sent - p.acked) & 0xffff) > MAX_IN_FLIGHT) continue;
      this.sendTo(p, { type: 'tandem_state', state, hostNow: now });
      p.tandemSent = state;
    }
  }

  // === Clockwork ===

  /** Every second or so */
  public tick(now: number): void {
    this.endLifts((m) => now - m.at > LIFT_SILENT_MS);
    for (const p of this.players.filter((other) => !other.ws && now - other.goneAt > PLACE_KEPT_MS)) this.remove(p, false);
  }

  public beat(): void {
    const traffic = JSON.stringify(this.trafficState());
    for (const p of this.players) {
      this.sendTo(p, { type: 'beat', got: p.got });
      this.sendTo(p, traffic);
      if (!p.info.isHost) this.sendTo(p, { type: 'env_state', env: this.env });
    }
  }

  private trafficState(): WireMessage {
    return { type: 'traffic', clock: Date.now() / 1000, on: this.traffic };
  }

  private layout(): WireMessage {
    return { type: 'layout', rev: this.rev, acks: this.acks, objects: this.objects, liftHeight: 0 };
  }

  private roster(): WireMessage {
    return { type: 'roster', roomCode: this.code, players: this.players.map((p) => p.info) };
  }

  private infos(): MultiplayerPlayer[] {
    return this.players.map((p) => p.info);
  }

  private broadcastRoster(except?: Player): void {
    // Who got out of the car is out of the race, even if they are back in it before the next standings
    this.race.tick(this.infos(), performance.now());
    if (isPublicServer(this.code)) this.rosterDue = true;
    else this.broadcast(this.roster(), except);
  }

  private broadcast(msg: Outgoing, except?: Player): void {
    const text = JSON.stringify(msg);
    for (const p of this.players) if (p !== except) this.sendTo(p, text);
  }

  private sendTo(p: Player, msg: Outgoing | string): void {
    if (p.ws) send(p.ws, msg);
  }
}

export function send(ws: WebSocket, msg: Outgoing | string): void {
  if (ws.readyState !== ws.OPEN) return;
  if (ws.bufferedAmount > MAX_BACKLOG) ws.terminate();
  else ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
}
