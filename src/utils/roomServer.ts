import type { WireMessage } from './multiplayer';
import { ACK_EVERY, BEAT_MS, encodeAck, ROOM_PROTO, type JoinRequest, type RefusedReason, type ServerMessage } from './roomProtocol';

/** The server of every built game, unless VITE_ROOM_SERVER_URL says otherwise. `npm run dev` has none */
const OUR_SERVER = 'wss://188-68-231-99.sslip.io';

/** Address of the room server (server/README.md), '' = there is none: no accounts, and rooms go through a player's browser */
export const ROOM_SERVER_URL: string = String(import.meta.env.VITE_ROOM_SERVER_URL ?? (import.meta.env.PROD ? OUR_SERVER : ''))
  .trim()
  .replace(/^http/, 'ws');

/** null: the server does not answer, or is too old to have the open server */
export async function playersOnPublicServer(): Promise<number | null> {
  try {
    const res = await fetch(`${ROOM_SERVER_URL.replace(/^ws/, 'http')}/health`, { signal: AbortSignal.timeout(OPEN_TIMEOUT_MS) });
    const { proto, onPublic } = (await res.json()) as { proto?: unknown; onPublic?: unknown };
    return proto === ROOM_PROTO && typeof onPublic === 'number' ? onPublic : null;
  } catch {
    return null;
  }
}

/** The server answers within this, or the room is made without it */
const OPEN_TIMEOUT_MS = 4000;
/** No sign of life from the server for this long: the connection is dead even if the browser does not say so */
const SILENT_MS = BEAT_MS * 2.5;
/** A dropped connection is mended quietly for this long; the player notices nothing but a short freeze */
const MEND_MS = 12_000;
const RETRY_MS = 700;
/** Messages kept in case they have to be sent again */
const KEEP_MESSAGES = 1000;
/** More than this still waiting to go out (bytes): skip this position, a newer one follows */
const STATE_BACKLOG = 2500;

/** `unreachable`: no connection, or lost for longer than MEND_MS */
export type LinkEnd = RefusedReason | 'unreachable';
export type Welcome = Extract<ServerMessage, { type: 'welcome' }>;

export interface LinkHandlers {
  /**
   * `resume`: only who we are, the server still knows the rest. Otherwise with all we know of the room, should the
   * server have been restarted (`again`), or as a new player
   */
  request: (kind: 'first' | 'resume' | 'again') => JoinRequest;
  /** Not called when the connection was mended and the server had kept our place */
  onWelcome: (msg: Welcome) => void;
  onMessage: (msg: WireMessage) => void;
  onState: (bytes: ArrayBuffer) => void;
  onEnd: (reason: LinkEnd) => void;
}

/**
 * Connection to the room server. Stands where a guest has its connection to the host (`open`, `send`, `close`),
 * except that a short break stays in here: what could not be sent waits, and goes out once we are back.
 */
export class RoomServerLink {
  /** In the room, also while a break is being mended */
  public open = false;
  private ws: WebSocket | null = null;
  /** The server has let this very connection in */
  private admitted = false;
  private ended = false;
  /** Messages from number `keptFrom` on; the server has all the earlier ones */
  private kept: string[] = [];
  private keptFrom = 0;
  /** Number of the first message of the break */
  private brokenAt = 0;
  private mendUntil = 0;
  private received = 0;
  private heardAt = 0;
  private attemptAt = 0;
  private timer: number;

  constructor(private readonly on: LinkHandlers) {
    this.timer = window.setInterval(() => this.watch(), 500);
    this.connect();
  }

  public send(msg: WireMessage | { type: 'leave' }): void {
    if (this.ended || !this.open) return;
    const text = JSON.stringify(msg);
    this.kept.push(text);
    if (this.kept.length > KEEP_MESSAGES) {
      this.kept.shift();
      this.keptFrom += 1;
    }
    if (this.admitted) this.ws?.send(text);
  }

  /** False: not now, the line is busy */
  public sendState(bytes: Uint8Array<ArrayBuffer>): boolean {
    if (!this.admitted || !this.ws || this.ws.bufferedAmount > STATE_BACKLOG) return false;
    this.ws.send(bytes);
    return true;
  }

  public close(): void {
    this.ended = true;
    this.open = false;
    window.clearInterval(this.timer);
    this.dropSocket(true);
  }

  private end(reason: LinkEnd): void {
    if (this.ended) return;
    this.close();
    this.on.onEnd(reason);
  }

  /** `leaving`: the server gives our place away at once, otherwise it waits for us (server/src/index.ts) */
  private dropSocket(leaving: boolean): void {
    const { ws } = this;
    this.ws = null;
    this.admitted = false;
    if (!ws) return;
    ws.onopen = ws.onmessage = ws.onclose = null;
    try {
      ws.close(leaving ? 1000 : 4001);
    } catch {
      // ignore
    }
  }

  private connect(): void {
    this.attemptAt = this.heardAt = performance.now();
    let ws: WebSocket;
    try {
      ws = new WebSocket(ROOM_SERVER_URL);
    } catch {
      window.setTimeout(() => this.end('unreachable'), 0); // not an address
      return;
    }
    this.ws = ws;
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => ws.send(JSON.stringify(this.on.request(this.open ? 'resume' : 'first')));
    ws.onmessage = (e: MessageEvent<string | ArrayBuffer>) => {
      this.heardAt = performance.now();
      if (typeof e.data !== 'string') {
        this.received = (this.received + 1) & 0xffff;
        if (this.received % ACK_EVERY === 0) ws.send(encodeAck(this.received));
        this.on.onState(e.data);
        return;
      }
      let msg: ServerMessage | WireMessage;
      try {
        msg = JSON.parse(e.data) as ServerMessage | WireMessage;
      } catch {
        return;
      }
      this.receive(ws, msg);
    };
    ws.onclose = () => this.onBreak();
  }

  private receive(ws: WebSocket, msg: ServerMessage | WireMessage): void {
    if (msg.type === 'beat') {
      this.forget(msg.got);
    } else if (msg.type === 'refused') {
      if (this.open && (msg.reason === 'gone' || msg.reason === 'no_room')) ws.send(JSON.stringify(this.on.request('again')));
      else this.end(msg.reason);
    } else if (msg.type === 'welcome') {
      this.received = 0;
      this.admitted = true;
      if (msg.resumed) {
        this.forget(msg.got);
      } else {
        // It counts from the start; what it needs to know from before the break came with the request
        this.forget(this.open ? this.brokenAt : Infinity);
        this.keptFrom = 0;
        this.open = true;
        this.on.onWelcome(msg);
      }
      if (this.ws === ws) for (const text of this.kept) ws.send(text);
    } else {
      this.on.onMessage(msg);
    }
  }

  /** The server has this many of our messages */
  private forget(got: number): void {
    const n = Math.min(this.kept.length, Math.max(0, got - this.keptFrom));
    this.kept.splice(0, n);
    this.keptFrom += n;
  }

  private onBreak(): void {
    const wasIn = this.admitted;
    this.dropSocket(false);
    if (!this.open) {
      this.end('unreachable');
    } else if (wasIn) {
      this.brokenAt = this.keptFrom + this.kept.length;
      this.mendUntil = performance.now() + MEND_MS;
    }
  }

  private watch(): void {
    const now = performance.now();
    if (this.admitted) {
      if (now - this.heardAt > SILENT_MS) this.onBreak();
    } else if (!this.open) {
      if (now - this.attemptAt > OPEN_TIMEOUT_MS) this.end('unreachable');
    } else if (now > this.mendUntil) {
      this.end('unreachable');
    } else if (this.ws ? now - this.attemptAt > OPEN_TIMEOUT_MS : now - this.attemptAt > RETRY_MS) {
      this.dropSocket(false);
      this.connect();
    }
  }
}
