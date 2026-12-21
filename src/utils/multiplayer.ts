import { applyHostEnvState, clearHostEnvState, getEnvStatePayload, onEnvSettingsChange } from './envState';
import Peer, { DataConnection, MediaConnection } from 'peerjs';
import type { PlayerPose } from './playerPresence';

export const MAX_MULTIPLAYER_PLAYERS = 8;
// Bump on every incompatible wire change so old and new builds never share a room.
// v3: host revisions + guest edits with acks and separate `added`.
// v4: `player_pose` packets (player presence, playerPresence.ts) + PeerJS media calls (voice chat).
// v5: `env_state` (host time of day & weather).
const PEER_PREFIX = 'smardzow-hala-v5-';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export type MultiplayerStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface MultiplayerPlayer {
  peerId: string;
  nickname: string;
  carId: string | null;
  isHost: boolean;
}

export interface CarStatePacket {
  type: 'car_state';
  peerId: string;
  carId: string;
  x: number;
  z: number;
  rotY: number;
  steer: number;
  isDrifting: boolean;
  rearWheelSlip: number;
  frontWheelSlip: number;
  vx: number;
  vz: number;
  speed: number;
}

/** Where a player is (see playerPresence.ts, which owns this message). Untrusted on receipt. */
export type PlayerPosePacket = { type: 'player_pose' } & PlayerPose;

export interface RemoteCarLiveState {
  peerId: string;
  carId: string;
  targetX: number;
  targetZ: number;
  targetRotY: number;
  targetSteer: number;
  interpX: number;
  interpZ: number;
  interpRotY: number;
  interpSteer: number;
  isDrifting: boolean;
  rearWheelSlip: number;
  frontWheelSlip: number;
  vx: number;
  vz: number;
  speed: number;
  lastUpdateMs: number;
}

type WireMessage =
  | { type: 'join'; nickname: string }
  | { type: 'claim_car'; carId: string | null }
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
  | CarStatePacket
  | PlayerPosePacket;


/** Hall layout as sent over the wire. Untrusted: run it through sanitizeLayoutPayload before use. */
export interface RemoteLayout {
  objects: unknown;
  liftHeight: unknown;
}

/** A guest's layout change as sent over the wire. Untrusted: sanitize before use. */
export interface RemoteLayoutEdit {
  changed: unknown;
  added: unknown;
  removed: unknown;
  liftHeight?: unknown;
}

export interface MultiplayerCallbacks {
  onStatusChange: (status: MultiplayerStatus, error?: string | null) => void;
  onRosterChange: (players: MultiplayerPlayer[], localPeerId: string | null, roomCode: string | null) => void;
  onRemoteCarState: (packet: CarStatePacket) => void;
  onRemoteCarReleased: (carId: string, x?: number, z?: number, rotY?: number) => void;
  onClaimRejected: (carId: string, ownerNickname: string) => void;
  /**
   * Guest: the host published the room's layout (on join and after every accepted change).
   * `ackedEditSeq` = newest of this guest's edits (see sendLayoutEdit) already included in it.
   */
  onRemoteLayout: (layout: RemoteLayout, ackedEditSeq: number) => void;
  /** Host: a guest changed something. Apply it, then call `sendLayout` with the result. */
  onRemoteLayoutEdit: (edit: RemoteLayoutEdit) => void;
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

export function sanitizeRoomCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
}

export function getRoomCodeFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('room');
    if (!raw) return null;
    const clean = sanitizeRoomCode(raw);
    return clean.length >= 4 ? clean : null;
  } catch {
    return null;
  }
}

export function buildRoomShareUrl(roomCode: string): string {
  const url = new URL(window.location.href);
  url.searchParams.set('room', roomCode);
  return url.toString();
}

/**
 * Serverless WebRTC P2P multiplayer manager powered by PeerJS (star topology: 1 Host + up to 7 Guests = 8 players).
 */
export class MultiplayerManager {
  private peer: Peer | null = null;
  private isHost = false;
  private roomCode: string | null = null;
  private localPeerId: string | null = null;
  private localNickname = 'Kierowca';
  private hostConn: DataConnection | null = null;
  private guestConns = new Map<string, DataConnection>();
  private players: MultiplayerPlayer[] = [];
  private lastKnownCarPose = new Map<string, { x: number; z: number; rotY: number }>();
  /** Host: revision of the last broadcast layout. Guest: newest revision received. */
  private layoutRev = 0;
  /** Guest: seq of the last layout edit sent. Host: newest edit seq applied, per guest. */
  private editSeq = 0;
  private editAcks: Record<string, number> = {};
  private callbacks: MultiplayerCallbacks;
  /** Voice chat: a player in the room opened a media call to us */
  private callHandler: ((call: MediaConnection) => void) | null = null;
  /** Player presence: a `player_pose` arrived (raw; sanitize before use) */
  private poseHandler: ((packet: PlayerPosePacket) => void) | null = null;

  constructor(callbacks: MultiplayerCallbacks) {
    this.callbacks = callbacks;
  }

  /** Host: env_state heartbeat timer + settings-change subscription */
  private envTimer: ReturnType<typeof setInterval> | null = null;
  private envUnsub: (() => void) | null = null;

  private startEnvBroadcast(): void {
    this.stopEnvBroadcast();
    const send = () => this.broadcastFromHost({ type: 'env_state', env: getEnvStatePayload() });
    this.envTimer = setInterval(send, 4000);
    this.envUnsub = onEnvSettingsChange(send);
  }

  private stopEnvBroadcast(): void {
    if (this.envTimer) clearInterval(this.envTimer);
    this.envTimer = null;
    this.envUnsub?.();
    this.envUnsub = null;
  }

  public getLocalPeerId(): string | null {
    return this.localPeerId;
  }

  public getRoomCode(): string | null {
    return this.roomCode;
  }

  /** The live PeerJS object (media calls ride on it), or null when not in a room */
  public getPeer(): Peer | null {
    return this.peer && !this.peer.destroyed ? this.peer : null;
  }

  public setCallHandler(handler: ((call: MediaConnection) => void) | null): void {
    this.callHandler = handler;
  }

  public setPlayerPoseHandler(handler: ((packet: PlayerPosePacket) => void) | null): void {
    this.poseHandler = handler;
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

  public createRoom(nickname: string): void {
    this.disconnect();
    this.isHost = true;
    this.localNickname = nickname.trim() || 'Host';
    const code = generateRoomCode(6);
    this.roomCode = code;
    this.callbacks.onStatusChange('connecting', null);

    const peer = new Peer(`${PEER_PREFIX}${code}`, { debug: 0 });
    this.peer = peer;
    this.listenForCalls(peer);

    peer.on('open', (id) => {
      if (this.peer !== peer) return;
      this.localPeerId = id;
      this.players = [
        {
          peerId: id,
          nickname: this.localNickname,
          carId: null,
          isHost: true,
        },
      ];
      this.callbacks.onStatusChange('connected', null);
      this.callbacks.onRosterChange([...this.players], this.localPeerId, this.roomCode);
      this.startEnvBroadcast();
    });

    peer.on('connection', (conn) => {
      if (this.peer !== peer) return;
      conn.on('open', () => {
        if (this.players.length >= MAX_MULTIPLAYER_PLAYERS) {
          conn.send({ type: 'room_full' } satisfies WireMessage);
          setTimeout(() => conn.close(), 150);
          return;
        }
        this.guestConns.set(conn.peer, conn);
      });

      conn.on('data', (raw) => {
        this.handleHostIncoming(conn, raw as WireMessage);
      });

      conn.on('close', () => {
        this.handleGuestDisconnected(conn.peer);
      });

      conn.on('error', () => {
        this.handleGuestDisconnected(conn.peer);
      });
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      this.callbacks.onStatusChange('error', err?.message || 'Błąd połączenia P2P');
    });
  }

  public joinRoom(rawCode: string, nickname: string): void {
    const code = sanitizeRoomCode(rawCode);
    if (code.length < 4) {
      this.callbacks.onStatusChange('error', 'Podaj poprawny kod pokoju');
      return;
    }

    this.disconnect();
    this.isHost = false;
    this.roomCode = code;
    this.localNickname = nickname.trim() || 'Gracz';
    this.callbacks.onStatusChange('connecting', null);

    const peer = new Peer({ debug: 0 });
    this.peer = peer;
    this.listenForCalls(peer);

    peer.on('open', (id) => {
      if (this.peer !== peer) return;
      this.localPeerId = id;
      // Reliable = ordered channel: layout edits, snapshots and car releases must not be reordered
      const conn = peer.connect(`${PEER_PREFIX}${code}`, { reliable: true });
      this.hostConn = conn;

      conn.on('open', () => {
        if (this.hostConn !== conn) return;
        conn.send({ type: 'join', nickname: this.localNickname } satisfies WireMessage);
        this.callbacks.onStatusChange('connected', null);
      });

      conn.on('data', (raw) => {
        this.handleGuestIncoming(raw as WireMessage);
      });

      conn.on('close', () => {
        if (this.hostConn !== conn) return;
        this.disconnect();
        this.callbacks.onStatusChange('error', 'Host zamknął pokój lub utracono połączenie');
      });

      conn.on('error', () => {
        if (this.hostConn !== conn) return;
        this.callbacks.onStatusChange('error', 'Nie udało się połączyć z pokojem');
      });
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      const msg =
        err?.type === 'peer-unavailable'
          ? `Pokój "${code}" nie istnieje lub host jest offline`
          : err?.message || 'Błąd połączenia WebRTC';
      this.callbacks.onStatusChange('error', msg);
    });
  }

  public claimCar(carId: string | null): boolean {
    if (!this.localPeerId) return false;
    if (this.isHost) {
      return this.hostProcessClaim(this.localPeerId, carId);
    }
    if (this.hostConn && this.hostConn.open) {
      this.hostConn.send({ type: 'claim_car', carId } satisfies WireMessage);
      return true;
    }
    return false;
  }

  public sendCarState(state: Omit<CarStatePacket, 'type' | 'peerId'>): void {
    if (!this.localPeerId) return;
    const packet: CarStatePacket = {
      type: 'car_state',
      peerId: this.localPeerId,
      ...state,
    };
    this.lastKnownCarPose.set(state.carId, { x: state.x, z: state.z, rotY: state.rotY });

    if (this.isHost) {
      this.broadcastFromHost(packet);
    } else if (this.hostConn && this.hostConn.open) {
      this.hostConn.send(packet);
    }
  }

  /** Local player's pose (host relays guests' poses to everyone else). See playerPresence.ts */
  public sendPlayerPose(pose: Omit<PlayerPose, 'peerId'>): void {
    if (!this.localPeerId || !this.roomCode) return;
    const packet: PlayerPosePacket = { type: 'player_pose', peerId: this.localPeerId, ...pose };
    if (this.isHost) {
      this.broadcastFromHost(packet);
    } else if (this.hostConn && this.hostConn.open) {
      this.hostConn.send(packet);
    }
  }

  /**
   * Host only: publish the room's layout. The host's layout is authoritative: it is stamped with a
   * new revision and sent to every guest (the author of a change included), so all peers converge.
   */
  public sendLayout(layout: RemoteLayout): void {
    if (!this.isHost || !this.localPeerId || !this.roomCode) return;
    this.layoutRev += 1;
    this.broadcastFromHost({
      type: 'layout',
      rev: this.layoutRev,
      acks: { ...this.editAcks },
      objects: layout.objects,
      liftHeight: layout.liftHeight,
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
      ...(edit.liftHeight !== undefined ? { liftHeight: edit.liftHeight } : {}),
    } satisfies WireMessage);
    return this.editSeq;
  }

  public isRoomHost(): boolean {
    return this.isHost && this.isInRoom();
  }

  public isInRoom(): boolean {
    return Boolean(this.localPeerId && this.roomCode);
  }

  public disconnect(): void {
    this.stopEnvBroadcast();
    clearHostEnvState();
    for (const conn of this.guestConns.values()) {
      try {
        conn.close();
      } catch {
        // ignore
      }
    }
    this.guestConns.clear();
    if (this.hostConn) {
      try {
        this.hostConn.close();
      } catch {
        // ignore
      }
      this.hostConn = null;
    }
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }
    this.isHost = false;
    this.roomCode = null;
    this.localPeerId = null;
    this.players = [];
    this.lastKnownCarPose.clear();
    this.layoutRev = 0;
    this.editSeq = 0;
    this.editAcks = {};
    this.callbacks.onRosterChange([], null, null);
    this.callbacks.onStatusChange('disconnected', null);
  }

  private handleHostIncoming(conn: DataConnection, msg: WireMessage): void {
    if (!msg || typeof msg !== 'object') return;
    const senderId = conn.peer;

    if (msg.type === 'join') {
      const existing = this.players.find((p) => p.peerId === senderId);
      const nick = (msg.nickname || 'Gracz').trim().slice(0, 20) || 'Gracz';
      if (existing) {
        existing.nickname = nick;
      } else {
        if (this.players.length >= MAX_MULTIPLAYER_PLAYERS) {
          conn.send({ type: 'room_full' } satisfies WireMessage);
          conn.close();
          return;
        }
        this.players.push({
          peerId: senderId,
          nickname: nick,
          carId: null,
          isHost: false,
        });
      }
      this.broadcastRoster();
      // Host's hall is the shared one: everybody who joins gets it
      const layout = this.callbacks.getLocalLayout();
      conn.send({
        type: 'layout',
        rev: this.layoutRev,
        acks: { ...this.editAcks },
        objects: layout.objects,
        liftHeight: layout.liftHeight,
      } satisfies WireMessage);
      conn.send({ type: 'env_state', env: getEnvStatePayload() } satisfies WireMessage);
    } else if (msg.type === 'claim_car') {
      const ok = this.hostProcessClaim(senderId, msg.carId);
      if (!ok && msg.carId) {
        const owner = this.players.find((p) => p.carId === msg.carId);
        conn.send({
          type: 'claim_rejected',
          carId: msg.carId,
          ownerNickname: owner?.nickname ?? 'Inny gracz',
        } satisfies WireMessage);
      }
    } else if (msg.type === 'car_state') {
      const player = this.players.find((p) => p.peerId === senderId);
      if (!player || player.carId !== msg.carId) return;
      const packet: CarStatePacket = { ...msg, peerId: senderId };
      this.lastKnownCarPose.set(packet.carId, { x: packet.x, z: packet.z, rotY: packet.rotY });
      this.callbacks.onRemoteCarState(packet);
      // Relay to all OTHER guests
      this.broadcastFromHost(packet, senderId);
    } else if (msg.type === 'player_pose') {
      if (!this.players.some((p) => p.peerId === senderId)) return;
      const packet: PlayerPosePacket = { ...msg, peerId: senderId };
      this.poseHandler?.(packet);
      this.broadcastFromHost(packet, senderId);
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

  private hostProcessClaim(peerId: string, carId: string | null): boolean {
    const player = this.players.find((p) => p.peerId === peerId);
    if (!player) return false;

    if (carId !== null) {
      const occupant = this.players.find((p) => p.carId === carId && p.peerId !== peerId);
      if (occupant) return false;
    }

    const prevCarId = player.carId;
    player.carId = carId;

    if (prevCarId && prevCarId !== carId) {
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

  private handleGuestDisconnected(peerId: string): void {
    this.guestConns.delete(peerId);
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

  private handleGuestIncoming(msg: WireMessage): void {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'roster') {
      this.players = msg.players;
      this.callbacks.onRosterChange([...msg.players], this.localPeerId, msg.roomCode);
    } else if (msg.type === 'car_state') {
      if (msg.peerId === this.localPeerId) return;
      this.callbacks.onRemoteCarState(msg);
    } else if (msg.type === 'player_pose') {
      if (msg.peerId === this.localPeerId) return;
      this.poseHandler?.(msg);
    } else if (msg.type === 'car_released') {
      this.callbacks.onRemoteCarReleased(msg.carId, msg.x, msg.z, msg.rotY);
    } else if (msg.type === 'room_full') {
      this.disconnect();
      this.callbacks.onStatusChange('error', `Pokój jest pełny (maks. ${MAX_MULTIPLAYER_PLAYERS} graczy)`);
    } else if (msg.type === 'claim_rejected') {
      this.callbacks.onClaimRejected(msg.carId, msg.ownerNickname);
    } else if (msg.type === 'env_state') {
      // Host is authoritative for time of day & weather (sanitized in envState)
      applyHostEnvState(msg.env);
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
