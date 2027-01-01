import { createServer } from 'node:http';
import { join } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { isValidRoomCode, sanitizeRoomCode } from '../../src/utils/roomCode';
import { createInitialLayout } from '../../src/data/initialLayout';
import { isPublicServer, PUBLIC_SERVER } from '../../src/utils/publicServers';
import { BEAT_MS, ROOM_PROTO, type JoinRequest, type RefusedReason } from '../../src/utils/roomProtocol';
import { AccountStore, answerAccount } from './accounts';
import { HallStore } from './halls';
import { LeagueStore } from './league';
import { Room, send } from './room';

const PORT = Number(process.env.PORT) || 8787;
const MAX_ROOMS = Number(process.env.MAX_ROOMS) || 50;
/** The biggest message is a whole hall with its damage */
const MAX_MESSAGE = 2 * 1024 * 1024;
const MAX_STATE_BYTES = 2048;
/** Connections that have not joined anything are closed after this long */
const JOIN_WITHIN_MS = 15_000;
/** Messages a second, on average and at once. Positions are not counted: only the newest one is kept */
const RATE = 100;
const BURST = 1000;

const rooms = new Map<string, Room>();
const started = Date.now();
const log = (text: string): void => console.log(`${new Date().toISOString()} ${text}`);

const store = new HallStore(process.env.HALL_DIR || 'halls', log);
const accountDir = process.env.ACCOUNT_DIR || 'accounts';
const accounts = new AccountStore(accountDir, (process.env.INVITE_CODE ?? '').trim(), log);
/** Beside the accounts, so it is kept and copied with them; their files all end in .json */
const league = new LeagueStore(join(accountDir, 'liga'));

/** `touch`: also when nothing changed, somebody was here */
function saveHalls(touch = false): void {
  rooms.forEach((r) => r.hall && store.save(r.code, r.state(), Date.now(), touch));
}
const sweepHalls = (): void => store.sweep(Date.now(), new Set(rooms.keys()));

const http = createServer((req, res) => {
  if (req.url?.startsWith('/account/')) {
    void answerAccount(accounts, league, req, res);
    return;
  }
  if (req.url !== '/health') {
    res.writeHead(404).end();
    return;
  }
  let players = 0;
  rooms.forEach((r) => (players += r.size));
  // The game reads `onPublic` from another address
  res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*' });
  res.end(JSON.stringify({
    ok: true,
    proto: ROOM_PROTO,
    halls: store.ok,
    accounts: accounts.ok,
    rooms: rooms.size,
    players,
    onPublic: rooms.get(PUBLIC_SERVER)?.size ?? 0,
    uptimeS: Math.round((Date.now() - started) / 1000),
    memoryMb: Math.round(process.memoryUsage().rss / 1048576),
  }));
});

const wss = new WebSocketServer({
  server: http,
  maxPayload: MAX_MESSAGE,
  // Halls shrink a lot; everything smaller and all positions go as they are
  perMessageDeflate: { threshold: 2048, serverNoContextTakeover: true, clientNoContextTakeover: true, zlibDeflateOptions: { level: 3 } },
});

const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function readJoin(m: Record<string, unknown>): JoinRequest | null {
  const code = sanitizeRoomCode(text(m.code, 32));
  const clientId = text(m.clientId, 64);
  if (!isValidRoomCode(code) || !clientId) return null;
  return {
    ...(m as unknown as JoinRequest),
    code,
    clientId,
    nickname: text(m.nickname, 20) || 'Gracz',
    look: text(m.look, 64),
    version: text(m.version, 16),
    buildTime: Number.isFinite(m.buildTime) ? (m.buildTime as number) : 0,
    resume: text(m.resume, 64) || undefined,
  };
}

const publicSeed = (): JoinRequest['seed'] => ({ objects: createInitialLayout(), rev: 0, damage: { cars: [] }, env: { hour: 12, mode: 'creative' }, traffic: true });

/** The room the player is in now, or why not (null: they have been told) */
function admit(ws: WebSocket, m: Record<string, unknown>): Room | RefusedReason | null {
  if (m.type !== 'join') return 'bad_request';
  if (m.proto !== ROOM_PROTO) return 'proto';
  const asked = readJoin(m);
  if (!asked) return 'bad_request';
  const isPublic = isPublicServer(asked.code);
  // The open server is always there: whoever comes first makes it, from the ordinary hall and not from their own
  const req = isPublic ? { ...asked, create: false, keep: true, seed: undefined, leader: false } : asked;
  let room = rooms.get(req.code);
  if (room && req.create) {
    if (room.size > 0) return 'code_taken';
    if (!room.hall) room = undefined; // everybody dropped out of it
  }
  let existed = room !== undefined;
  if (!room) {
    // They ask again with the seed in a moment, and that time they get in for sure
    if (req.resume && !req.seed) return 'no_room';
    if (!isPublic && rooms.size >= MAX_ROOMS && !rooms.has(req.code)) return 'busy';
    const now = Date.now();
    const saved = store.load(req.code, now);
    if (!saved && !req.seed && !isPublic) return 'no_room';
    room = new Room(req.code, isPublic && !saved ? { ...req, seed: publicSeed() } : req, saved?.hall);
    if (saved) {
      existed = true;
      room.hall = store.ok;
      room.away = saved.away;
    } else if (req.keep) {
      room.hall = store.save(req.code, room.state(), now);
    }
    rooms.set(req.code, room);
    log(`room ${req.code} ${saved ? 'loaded' : req.create ? 'created' : 'restored'} (${rooms.size})`);
  }
  return room.join(ws, req, existed) ? room : null;
}

const alive = new WeakSet<WebSocket>();

wss.on('connection', (ws) => {
  let room: Room | null = null;
  let tokens = BURST;
  let filledAt = Date.now();
  alive.add(ws);
  const giveUp = setTimeout(() => ws.close(1000), JOIN_WITHIN_MS);
  ws.on('pong', () => alive.add(ws));
  ws.on('error', () => {}); // `close` follows
  ws.on('message', (data, isBinary) => {
    const bytes = data as Buffer;
    if (isBinary) {
      if (bytes.length <= MAX_STATE_BYTES) room?.onState(ws, bytes);
      return;
    }
    const now = Date.now();
    tokens = Math.min(BURST, tokens + ((now - filledAt) / 1000) * RATE) - 1;
    filledAt = now;
    if (tokens < 0) {
      ws.close(4008, 'too many messages');
      return;
    }
    try {
      const msg: unknown = JSON.parse(bytes.toString());
      if (typeof msg !== 'object' || msg === null) return;
      if (room) {
        room.onMessage(ws, msg as Record<string, unknown>);
        return;
      }
      const result = admit(ws, msg as Record<string, unknown>);
      if (result instanceof Room) {
        room = result;
        clearTimeout(giveUp);
      } else if (result) {
        send(ws, { type: 'refused', reason: result });
      }
    } catch (e) {
      // One bad message must not end the game of everybody
      log(`message failed: ${e instanceof Error ? e.stack : String(e)}`);
    }
  });
  ws.on('close', (code) => {
    clearTimeout(giveUp);
    // 1000 and 1001: the page closed it or went away. Anything else may come back in a moment
    room?.drop(ws, code !== 1000 && code !== 1001);
    if (room) sweep();
  });
});

function sweep(): void {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (!room.isOver(now)) continue;
    if (room.hall) store.save(code, room.state(), now, true);
    rooms.delete(code);
    log(`room ${code} closed (${rooms.size})`);
  }
}

setInterval(() => rooms.forEach((r) => r.flush(performance.now())), 33);
setInterval(() => {
  rooms.forEach((r) => r.tick(Date.now()));
  sweep();
}, 1000);
setInterval(() => rooms.forEach((r) => r.beat()), BEAT_MS);
setInterval(saveHalls, 10_000);
setInterval(sweepHalls, 24 * 60 * 60_000);
sweepHalls();
setInterval(() => {
  for (const ws of wss.clients) {
    if (!alive.has(ws)) ws.terminate();
    alive.delete(ws);
    ws.ping();
  }
}, 12_000);

// Docker stops the server with SIGTERM: the players come back on their own and bring their rooms with them,
// except for permanent halls, which are on the disk
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    saveHalls(true);
    for (const ws of wss.clients) ws.close(1012, 'restart');
    setTimeout(() => process.exit(0), 300);
  });
}

http.listen(PORT, () => log(`room server on :${PORT}, protocol ${ROOM_PROTO}`));
