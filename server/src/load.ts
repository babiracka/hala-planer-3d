import WebSocket from 'ws';
import { decodeEntries, encodeCar, encodePose } from '../../src/utils/netCodec';
import { ACK_EVERY, encodeAck, ROOM_PROTO } from '../../src/utils/roomProtocol';

/**
 * A full room of artificial drivers: node dist/load.js [address] [players] [seconds]
 * The last one stops reading for 5 seconds, as on a line that got stuck, and must not get old positions afterwards.
 */
const URL = process.argv[2] ?? 'ws://127.0.0.1:8787';
const PLAYERS = Number(process.argv[3]) || 16;
const SECONDS = Number(process.argv[4]) || 30;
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
  const code = 'TEST-LOAD';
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
    if (i === 0) for (let k = 1; k < PLAYERS; k++) drive(k);
    inPlay += 1;
    ws.send(JSON.stringify({ type: 'claim_car', carId }));
    setInterval(() => {
      const t = performance.now();
      const a = t / 3000 + i;
      const x = Math.cos(a) * 60;
      const z = Math.sin(a) * 60;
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

drive(0);
setTimeout(() => (measuring = true), 3000);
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
}, 3000 + SECONDS * 1000);
