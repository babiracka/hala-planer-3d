import Peer, { DataConnection } from 'peerjs';

export const MAX_MULTIPLAYER_PLAYERS = 8;
const PEER_PREFIX = 'smardzow-hala-v1-';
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
  | { type: 'layout'; objects: unknown; liftHeight: unknown }
  | CarStatePacket;

/** Hall layout as sent over the wire. Untrusted: run it through sanitizeLayoutPayload before use. */
export interface RemoteLayout {
  objects: unknown;
  liftHeight: unknown;
}

export interface MultiplayerCallbacks {
  onStatusChange: (status: MultiplayerStatus, error?: string | null) => void;
  onRosterChange: (players: MultiplayerPlayer[], localPeerId: string | null, roomCode: string | null) => void;
  onRemoteCarState: (packet: CarStatePacket) => void;
  onRemoteCarReleased: (carId: string, x?: number, z?: number, rotY?: number) => void;
  onClaimRejected: (carId: string, ownerNickname: string) => void;
  /** Another player changed the hall layout (or the host sent it on join) */
  onRemoteLayout: (layout: RemoteLayout) => void;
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
  private callbacks: MultiplayerCallbacks;

  constructor(callbacks: MultiplayerCallbacks) {
    this.callbacks = callbacks;
  }

  public getLocalPeerId(): string | null {
    return this.localPeerId;
  }

  public getRoomCode(): string | null {
    return this.roomCode;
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

    peer.on('open', (id) => {
      if (this.peer !== peer) return;
      this.localPeerId = id;
      const conn = peer.connect(`${PEER_PREFIX}${code}`, { reliable: false });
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

  /** Share a local layout change with the room (host -> all guests, guest -> host, who relays it). */
  public sendLayout(layout: RemoteLayout): void {
    if (!this.localPeerId || !this.roomCode) return;
    const msg: WireMessage = { type: 'layout', objects: layout.objects, liftHeight: layout.liftHeight };
    if (this.isHost) {
      this.broadcastFromHost(msg);
    } else if (this.hostConn && this.hostConn.open) {
      this.hostConn.send(msg);
    }
  }

  public isInRoom(): boolean {
    return Boolean(this.localPeerId && this.roomCode);
  }

  public disconnect(): void {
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
      conn.send({ type: 'layout', objects: layout.objects, liftHeight: layout.liftHeight } satisfies WireMessage);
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
    } else if (msg.type === 'layout') {
      if (!this.players.some((p) => p.peerId === senderId)) return;
      this.callbacks.onRemoteLayout({ objects: msg.objects, liftHeight: msg.liftHeight });
      this.broadcastFromHost({ type: 'layout', objects: msg.objects, liftHeight: msg.liftHeight }, senderId);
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
    } else if (msg.type === 'car_released') {
      this.callbacks.onRemoteCarReleased(msg.carId, msg.x, msg.z, msg.rotY);
    } else if (msg.type === 'room_full') {
      this.disconnect();
      this.callbacks.onStatusChange('error', `Pokój jest pełny (maks. ${MAX_MULTIPLAYER_PLAYERS} graczy)`);
    } else if (msg.type === 'claim_rejected') {
      this.callbacks.onClaimRejected(msg.carId, msg.ownerNickname);
    } else if (msg.type === 'layout') {
      this.callbacks.onRemoteLayout({ objects: msg.objects, liftHeight: msg.liftHeight });
    }
  }
}
