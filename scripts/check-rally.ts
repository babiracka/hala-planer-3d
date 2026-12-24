// node --experimental-strip-types scripts/check-rally.ts
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { decodeRoad, F_LAST } from '../src/city/mountainRoad.ts';
import { EARLY_MS, normalizeRoute, RaceHost, readRaceState, RECOVERY_MS, STAGGER_MS } from '../src/race/engine.ts';
import type { RaceRoute } from '../src/race/types.ts';
import { buildNotes, callFrom, sectionAt, stagePath } from '../src/rally/notes.ts';
import { stageRoute, STAGES, stageWays } from '../src/rally/stages.ts';

const file = readFileSync(new URL('../public/city/sowie/road.bin', import.meta.url));
const road = decodeRoad(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);

test('every stage is a valid route and has notes that mirror on the way back', () => {
  for (const stage of STAGES) {
    for (const back of [false, true]) assert.ok(normalizeRoute(stageRoute(road, stage, back)), stage.id);
    const [a, b] = stageWays(road, stage).map((way) => sectionAt(road, way));
    for (let i = Math.min(a, b) - 35; i < Math.max(a, b) + 35; i++) assert.ok(i >= 0 && !(road.flags[i] & F_LAST), `${stage.id}: one road, with room beyond both lines`);
    const there = buildNotes(road, stagePath(road, a, b)).filter((n) => n.dir);
    const back = buildNotes(road, stagePath(road, b, a)).filter((n) => n.dir);
    assert.equal(there.length, back.length);
    assert.deepEqual(there.map((n) => -n.dir), back.map((n) => n.dir).reverse());
    if (process.argv.includes('--print')) {
      const notes = buildNotes(road, stagePath(road, a, b));
      for (let i = 0; i < notes.length;) {
        const c = callFrom(notes, i);
        console.log(Math.round(notes[i].at), c.text);
        i += c.count;
      }
    }
  }
});

test('rally: staggered starts, splits, a jump start and a recovery cost time', () => {
  const p = (x: number) => ({ x, z: 0 });
  const route: RaceRoute = { name: 'OS', mode: 'rally', laps: 1, points: [p(0), p(60), p(200), p(400), p(600), p(800)] };
  const players = ['a', 'b'].map((id) => ({ peerId: id, nickname: id, carId: id }));
  const host = new RaceHost();
  assert.equal(host.action('a', true, { type: 'create', route }, players, 0), null);
  const { id } = host.snapshot()!;
  const x: Record<string, number> = { a: -5, b: -15 };
  const jump: Record<string, number> = { a: 0, b: 0 };
  const put = (who: string, now: number, speed = 0) => host.sample(who, who, p(x[who]), speed, now, jump[who]);
  for (const who of ['b', 'a']) { put(who, 0); assert.equal(host.action(who, who === 'a', { type: 'join', id }, players, 0), null); }
  assert.equal(host.action('a', true, { type: 'start', id }, players, 0), null);
  const of = (who: string) => { const s = host.snapshot()!; assert.ok(readRaceState(s)); return s.drivers.find((d) => d.peerId === who)!; };
  assert.deepEqual([of('a').startMs, of('b').startMs], [0, STAGGER_MS]);
  // a drives at 20 m/s from its start; b sets off 5 s after the first one, and is put back 40 m once
  for (let t = 100; t <= 60_000; t += 100) {
    if (t > 3000 && x.a < 900) x.a += 2;
    if (t > 8000 && x.b < 900) x.b += 2;
    if (t === 20_000) { x.b -= 40; jump.b = 1; }
    put('a', t, 20);
    put('b', t, 20);
  }
  const [a, b] = [of('a'), of('b')];
  assert.equal(a.timeMs, 40_250);
  assert.equal(a.splits?.length, 3);
  assert.equal(b.penaltyMs, EARLY_MS + RECOVERY_MS);
  assert.ok(Math.abs(b.timeMs! - (40_000 + 2000 + EARLY_MS + RECOVERY_MS)) < 200, String(b.timeMs));
  assert.equal(host.snapshot()!.phase, 'finished');
});

test('pilot: a crew needs somebody with the notes, from the start to the end', () => {
  const p = (x: number) => ({ x, z: 0 });
  const route: RaceRoute = { name: 'OS', mode: 'pilot', laps: 1, hour: 23, points: [p(0), p(60), p(200), p(400)] };
  const driver = { peerId: 'a', nickname: 'a', carId: 'car' };
  const mate = { peerId: 'b', nickname: 'b', carId: null, ride: { carId: 'car', seat: 1 } };
  const host = new RaceHost();
  assert.equal(host.action('a', true, { type: 'create', route }, [driver], 0), null);
  const { id } = host.snapshot()!;
  host.sample('a', 'car', p(-5), 0, 0, 0);
  host.action('a', true, { type: 'join', id }, [driver], 0);
  const me = () => { const s = host.snapshot()!; assert.ok(readRaceState(s)); assert.equal(s.route.hour, 23); return s.drivers[0]; };
  assert.equal(me().ready, false);
  host.tick([driver, mate], 0);
  assert.deepEqual([me().ready, me().coDriver?.peerId], [true, 'b']);
  assert.equal(host.action('a', true, { type: 'start', id }, [driver, mate], 0), null);
  host.sample('a', 'car', p(-5), 0, 3100, 0);
  host.tick([driver, mate], 3100);
  assert.equal(me().status, 'racing');
  host.tick([driver, { ...mate, ride: null }], 3200);
  assert.equal(me().status, 'dnf');
});
