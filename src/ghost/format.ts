import { CATALOG, type ObjectKind } from '../types';
import { decodeTuningTuple, encodeTuningTuple, type CarTuning, type TuningTuple } from '../utils/carTuning';
import { resample, turn, type GhostPath } from './path';
import { getPlace } from './places';

/** Everything a link says about a run */
export interface GhostRun {
  place: string;
  timeMs: number;
  nick: string;
  kind: ObjectKind;
  color?: string;
  tuning?: CarTuning;
  /** Where to set off from: the car was there on its way to the start line */
  start: { x: number; z: number; rotY: number };
  path: GhostPath;
}

/**
 * The link: `#duch=1<base64url>.`, the 1 being the version and the dot a proof that nobody cut the end off.
 * Inside, deflated: length of the header (2 bytes), the header as JSON, then the samples as varints: all x, all z,
 * all headings. Places are second differences (a car hardly changes its speed between samples), headings first ones.
 */
const VERSION = '1';
export const HASH_KEY = 'duch';
/** A message on Discord takes 2000 characters; leaves some for a word from the sender */
export const MAX_LINK = 1800;
/** Time between samples (ms): the first one that fits in a link is used */
const STEPS = [250, 333, 500, 750, 1000, 1500, 2000, 3000, 4000];
const PLACE_UNIT = 0.1;
const TURN_UNITS = 512;
const MAX_SAMPLES = 20_000;

/** New slots only at the end: old links lack them, and links live for ever */
type Header = [
  place: string, timeMs: number, nick: string, kind: string, color: string | null, tuning: TuningTuple | null,
  stepMs: number, startX: number, startZ: number, startRotY: number,
];

const round = (v: number, unit: number): number => Math.round(v / unit);

class Writer {
  public readonly bytes: number[] = [];
  public int(v: number): void {
    // Zigzag: small numbers of either sign take one byte
    let u = v < 0 ? -2 * v - 1 : 2 * v;
    while (u >= 128) {
      this.bytes.push((u % 128) | 128);
      u = Math.floor(u / 128);
    }
    this.bytes.push(u);
  }
}

class Reader {
  public constructor(private readonly bytes: Uint8Array, private at: number) {}
  public int(): number {
    let u = 0;
    let k = 1;
    for (;;) {
      if (this.at >= this.bytes.length) throw new Error('short');
      const b = this.bytes[this.at++];
      u += (b & 127) * k;
      if (b < 128) return u % 2 ? -(u + 1) / 2 : u / 2;
      k *= 128;
    }
  }
}

async function pipe(bytes: Uint8Array<ArrayBuffer>, through: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(through)).arrayBuffer());
}

function pack(run: GhostRun, step: number): Uint8Array<ArrayBuffer> {
  const { x, z, rotY } = resample(run.path, step, run.timeMs);
  const out = new Writer();
  for (const places of [x, z]) {
    let last = 0;
    let speed = 0;
    places.forEach((v, i) => {
      const now = round(v, PLACE_UNIT);
      out.int(now - last - speed);
      // The first one is a place, not a step
      speed = i ? now - last : 0;
      last = now;
    });
  }
  let heading = 0;
  for (const v of rotY) {
    const d = Math.round((turn((heading / TURN_UNITS) * 2 * Math.PI, v) / (2 * Math.PI)) * TURN_UNITS);
    out.int(d);
    heading += d;
  }
  const { start } = run;
  const header: Header = [
    run.place, run.timeMs, run.nick, run.kind, run.color ?? null, run.tuning ? encodeTuningTuple(run.tuning) : null,
    step, round(start.x, PLACE_UNIT), round(start.z, PLACE_UNIT), Math.round(start.rotY * 100) / 100,
  ];
  const head = new TextEncoder().encode(JSON.stringify(header));
  return Uint8Array.from([head.length >> 8, head.length & 255, ...head, ...out.bytes]);
}

/** The link to a run, never much longer than `MAX_LINK`: a longer drive gets fewer samples */
export async function encodeRun(run: GhostRun, base: string): Promise<string> {
  let link = '';
  for (const step of STEPS) {
    const bytes = await pipe(pack(run, step), new CompressionStream('deflate'));
    const code = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    link = `${base}#${HASH_KEY}=${VERSION}${code}.`;
    if (link.length <= MAX_LINK) break;
  }
  return link;
}

/** Its message is for the player */
class LinkError extends Error {}

const isPlace = (v: unknown): v is number => typeof v === 'number' && Math.abs(v) < 1e7;

/** Reads what follows `#duch=`. Throws with a message for the player when the link is damaged or too new */
export async function decodeRun(code: string): Promise<GhostRun> {
  if (/^\d/.test(code) && code[0] !== VERSION) throw new LinkError('To wyzwanie z nowszej wersji gry. Odśwież stronę i otwórz link jeszcze raz');
  const damaged = new LinkError('Link do wyzwania jest uszkodzony lub ucięty');
  try {
    // Chats like to leave the last dot out of a link; the checksum of the data tells whether anything else is missing
    const b64 = code.slice(1).replace(/\.$/, '').replace(/-/g, '+').replace(/_/g, '/');
    const bytes = await pipe(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), new DecompressionStream('deflate'));
    const length = bytes[0] * 256 + bytes[1];
    const [place, timeMs, nick, kind, color, tuning, step, startX, startZ, startRotY] =
      JSON.parse(new TextDecoder().decode(bytes.subarray(2, 2 + length))) as Header;
    const spec = CATALOG[kind as ObjectKind];
    const where = getPlace(place);
    if (!where || spec?.category !== 'car' || ![startX, startZ, startRotY].every(isPlace) || !(timeMs > 0) || !(step >= 50)) throw damaged;
    const n = Math.ceil(timeMs / step) + 1;
    if (n > MAX_SAMPLES) throw damaged;

    const data = new Reader(bytes, 2 + length);
    const places = (): number[] => {
      let last = 0;
      let speed = 0;
      return Array.from({ length: n }, (_, i) => {
        const now = last + speed + data.int();
        speed = i ? now - last : 0;
        last = now;
        return now * PLACE_UNIT;
      });
    };
    const x = places();
    const z = places();
    let heading = 0;
    const rotY = Array.from({ length: n }, () => ((heading += data.int()) / TURN_UNITS) * 2 * Math.PI);
    const start = { x: startX * PLACE_UNIT, z: startZ * PLACE_UNIT, rotY: startRotY };
    const { moved } = where;
    if (moved && Math.hypot(x[0] + moved.x - where.x, z[0] + moved.z - where.z) <= 80) {
      for (let i = 0; i < n; i++) { x[i] += moved.x; z[i] += moved.z; }
      start.x += moved.x;
      start.z += moved.z;
    }
    // The road is somewhere else since then
    if (Math.hypot(x[0] - where.x, z[0] - where.z) > 80) throw new LinkError('Trasa z tego wyzwania zmieniła się od czasu przejazdu');
    return {
      place, timeMs, kind: kind as ObjectKind,
      nick: String(nick).trim().slice(0, 20) || 'Gracz',
      color: typeof color === 'string' && /^#[0-9a-f]{3,8}$/i.test(color) ? color : undefined,
      tuning: decodeTuningTuple(tuning, 'ghost'),
      start,
      path: { t: Array.from({ length: n }, (_, i) => Math.min(timeMs, i * step)), x, z, rotY },
    };
  } catch (e) {
    throw e instanceof LinkError ? e : damaged;
  }
}
