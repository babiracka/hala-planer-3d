import WebSocket from 'ws';
import { decodeEntries, encodeCar, encodePose } from '../../src/utils/netCodec';
import { PUBLIC_SERVER, ROOM_SLOTS } from '../../src/utils/publicServers';
import { ACK_EVERY, encodeAck, ROOM_PROTO } from '../../src/utils/roomProtocol';

/**
 * A full room of artificial drivers: node dist/load.js [address] [players] [seconds] [radius] [cars]
 * The last one stops reading for 5 seconds, as on a line that got stuck, and must not get old positions afterwards.
 *
 * Is a permanent hall kept: node dist/load.js halls [address]. Leaves TEST-HALL behind, so that it can be run again
 * after a restart of the server
 */
const HALLS = process.argv[2] === 'halls';
const URL = process.argv[HALLS ? 3 : 2] ?? 'ws://127.0.0.1:8787';
const PLAYERS = Number(process.argv[3]) || 16;
const SECONDS = Number(process.argv[4]) || 30;
/** How far apart they drive (m). Over 16 players go to the open server */
const SPREAD = Number(process.argv[5]) || 60;
/** Brings the cars into the hall, so that they can be seen in the game. Only for a server of your own: they stay there */
const WITH_CARS = process.argv[6] === 'cars';
/** One after another: a hundred at the very same moment is not what happens */
const JOIN_MS = PLAYERS > ROOM_SLOTS ? 60 : 0;
const WARM_UP_MS = 3000 + PLAYERS * JOIN_MS;
const SEND_MS = 1000 / 30;

let bytesDown = 0;
let packetsDown = 0;
let bytesUp = 0;
let maxAge = 0;
let inPlay = 0;
let measuring = false;
/** Packets over a second old that the stuck player got after coming round: about MAX_IN_FLIGHT, not 5 s of them (150) */
let stalePackets = 0;
let freshPackets = 0;

const objects = Array.from({ length: 120 }, (_, i) => ({
  id: `car-${i}`, kind: 'bmw_e46_coupe', label: `Auto ${i}`, x: i, z: 0, rotationY: 0, color: '#aa3322',
}));

function drive(i: number): void {
  const code = PLAYERS > ROOM_SLOTS ? PUBLIC_SERVER : 'TEST-LOAD';
  const ws = new WebSocket(URL);
  const stuck = i === PLAYERS - 1;
  let received = 0;
  let awake = 0;
  const carId = `car-${i}`;
  ws.on('open', () => {
    ws.send(JSON.stringify({
      type: 'join', proto: ROOM_PROTO, code, nickname: `Bot ${i}`, clientId: `bot-${i}`, version: 'load', buildTime: 1,
      ...(i === 0 ? { create: true, seed: { objects, rev: 0, damage: { cars: [] }, env: { hour: 12 }, traffic: true } } : {}),
    }));
  });
  ws.on('message', (data: Buffer, isBinary) => {
    if (measuring) bytesDown += data.length + (data.length < 126 ? 2 : 4);
    if (isBinary) {
      if (measuring) packetsDown += 1;
      if (++received % ACK_EVERY === 0) ws.send(encodeAck(received & 0xffff));
      const now = Math.round(performance.now()) & 0xffff;
      const age = Math.max(...decodeEntries(data).map((e) => (now - e.t) & 0xffff));
      if (!stuck) {
        if (measuring) maxAge = Math.max(maxAge, age);
      } else if (awake) {
        if (age > 1000) stalePackets += 1;
        else freshPackets += 1;
      }
      return;
    }
    const msg = JSON.parse(data.toString()) as { type: string; reason?: string };
    if (msg.type === 'refused' || msg.type === 'room_full') throw new Error(`refused: ${msg.reason ?? msg.type}`);
    if (msg.type !== 'welcome') return;
    if (i === 0 && WITH_CARS) ws.send(JSON.stringify({ type: 'layout_edit', seq: 1, changed: [], added: objects, removed: [] }));
    if (i === 0) for (let k = 1; k < PLAYERS; k++) setTimeout(drive, k * JOIN_MS, k);
    inPlay += 1;
    ws.send(JSON.stringify({ type: 'claim_car', carId }));
    setInterval(() => {
      const t = performance.now();
      const a = t / 3000 + i;
      const x = Math.cos(a) * SPREAD;
      const z = Math.sin(a) * SPREAD;
      const car = encodeCar(carId, {
        x, z, rotY: a, steer: 0.1, isDrifting: true, rearWheelSlip: 0.5, frontWheelSlip: 0.2, wheelSlip: [0.1, 0.1, 0.5, 0.5],
        vx: 10, vz: 10, speed: 14, engine: [3, 5000, 0.8, 0, 1],
      }, Math.round(t), 0);
      ws.send(car);
      if (measuring) bytesUp += car.length + 6;
    }, SEND_MS);
    setInterval(() => ws.send(encodePose({ x: 0, z: 0, rotY: 0, mode: 'drive', t: 0 }, Math.round(performance.now()), 0)), 500);
    if (stuck) {
      setTimeout(() => {
        ws.pause();
        setTimeout(() => {
          awake = performance.now();
          ws.resume();
        }, 5000);
      }, 6000);
    }
  });
  ws.on('close', (c) => console.log(`bot ${i} closed (${c})`));
}

interface Visit { hall?: { away: boolean; existed: boolean }; ids: string[] }

/** Comes in, looks around and leaves with the button */
function visit(name: string, request: object): Promise<Visit> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(URL);
    let hall: Visit['hall'];
    ws.on('error', reject);
    ws.on('open', () => ws.send(JSON.stringify({
      type: 'join', proto: ROOM_PROTO, code: 'TEST-HALL', nickname: name, clientId: name, version: 'load', buildTime: 1, ...request,
    })));
    ws.on('message', (data: Buffer, isBinary) => {
      if (isBinary) return;
      const msg = JSON.parse(data.toString()) as { type: string; reason?: string; hall?: Visit['hall']; objects?: Array<{ id: string }> };
      if (msg.type === 'refused') reject(new Error(`${name} refused: ${msg.reason}`));
      if (msg.type === 'welcome') hall = msg.hall;
      if (msg.type !== 'layout') return;
      ws.send(JSON.stringify({ type: 'leave' }));
      ws.on('close', () => resolve({ hall, ids: msg.objects!.map((o) => o.id) }));
    });
  });
}

async function checkHalls(): Promise<void> {
  const seed = (ids: string[]) => ({
    objects: ids.map((id) => ({ id, kind: 'sofa', label: id, x: 1, z: 1, rotationY: 0 })), rev: 0, damage: { cars: [] }, env: { hour: 12 }, traffic: true,
  });
  const expect = (ok: boolean, what: string, got: Visit): void => {
    if (!ok) throw new Error(`${what}: ${JSON.stringify(got)}`);
  };
  const made = await visit('first', { create: true, keep: true, seed: seed(['sofa-1']) });
  expect(made.hall?.away === false && made.ids.join() === 'sofa-1', 'made or found', made);
  const again = await visit('second', { create: true, keep: true, seed: seed([]) });
  expect(again.hall?.existed === true && again.ids.join() === 'sofa-1', 'made again: the hall must stay', again);
  const joined = await visit('third', {});
  expect(joined.hall?.existed === true && joined.ids.join() === 'sofa-1', 'joined while empty', joined);
  const back = await visit('fourth', { resume: 'someone', seed: seed(['sofa-2']) });
  expect(back.ids.join() === 'sofa-1', 'back after a restart: the disk wins', back);
  console.log(`halls ok, ${made.hall?.existed ? 'found' : 'made'}`);
  process.exit(0);
}

if (HALLS) {
  void checkHalls().catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  });
} else {
  drive(0);
  setTimeout(() => (measuring = true), WARM_UP_MS);
  setTimeout(() => {
    const kbit = (b: number) => Math.round((b * 8) / 1000 / SECONDS);
    console.log(JSON.stringify({
      players: inPlay,
      downKbitPerPlayer: Math.round(kbit(bytesDown) / PLAYERS),
      upKbitPerPlayer: Math.round(kbit(bytesUp) / PLAYERS),
      serverOutMbit: +(kbit(bytesDown) / 1000).toFixed(2),
      serverInMbit: +(kbit(bytesUp) / 1000).toFixed(2),
      packetsPerPlayerPerSecond: Math.round(packetsDown / PLAYERS / SECONDS),
      oldestPositionMs: maxAge,
      afterStuck: { stalePackets, freshPackets },
    }, null, 2));
    process.exit(0);
  }, WARM_UP_MS + SECONDS * 1000);
}
