// node --experimental-strip-types scripts/check-race.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextTarget, normalizeRoute, RaceHost, readRaceState, targetCount } from '../src/race/engine.ts';
import type { RacePlayer, RaceRoute } from '../src/race/types.ts';

const p = (x: number, z = 0) => ({ x, z });
const sprint: RaceRoute = { name: 'Sprint', mode: 'sprint', points: [p(0), p(60), p(120)], laps: 1 };
const drag: RaceRoute = { ...sprint, mode: 'drag', points: [p(0), p(10)] };
const circuit: RaceRoute = { ...sprint, mode: 'circuit', points: [p(0), p(60), p(60, 60)], laps: 2 };
const players: RacePlayer[] = [
  { peerId: 'host', nickname: 'Ola', carId: null },
  { peerId: 'a', nickname: 'Adam', carId: 'a' },
  { peerId: 'b', nickname: 'Beata', carId: 'b' },
];
function lobby(route = sprint) {
  const host = new RaceHost();
  assert.equal(host.action('host', true, { type: 'create', route }, players, 0), null);
  const state = () => {
    const snapshot = host.snapshot()!;
    assert.ok(readRaceState(snapshot));
    return snapshot;
  };
  const id = state().id;
  const act = (who: string, type: string, now = 0) => host.action(who, who === 'host', { type, id }, players, now);
  const stage = (who: string, x = 0) => {
    host.sample(who, who, p(x), 0, 0, 0);
    assert.equal(act(who, 'join'), null);
  };
  return { host, state, act, stage };
}

test('routes reject invalid or overlapping gates, off-map projected drag and bad lengths', () => {
  for (const raw of [null, {}, { ...sprint, points: Array(34).fill(p(1)) }, { ...sprint, laps: 10 },
    { ...sprint, points: [p(0), p(31)] }, { ...circuit, points: [p(0), p(80), p(5)] }, { ...circuit, laps: 2.5 },
    { ...drag, points: [p(1500), p(1550)] }, { ...drag, points: [p(0), p(NaN)] },
    { ...sprint, points: [p(-24000), p(0)] }, { ...sprint, name: '\u202e' }]) {
    assert.equal(normalizeRoute(raw), null);
  }
  assert.ok(normalizeRoute({ ...sprint, points: [p(-21296, 2850), p(-21296, 3000)] }));
  assert.equal(normalizeRoute(drag)?.points[1].x, 402.336);
  assert.equal(targetCount(circuit), 6);
  assert.deepEqual(nextTarget(circuit, 2), p(0));
});

test('roster, permissions, stale messages, readiness and cancellation', () => {
  const { host, state, act } = lobby();
  assert.ok(host.active);
  for (const type of ['create', 'cancel', 'start', 'rematch', 'finish']) assert.ok(act('a', type));
  assert.ok(act('host', 'join'));
  assert.ok(act('host', 'start'));
  assert.ok(act('ghost', 'join'));
  assert.ok(act('host', 'create'));
  assert.equal(act('a', 'join'), null);
  assert.ok(act('a', 'join'));
  assert.ok(act('host', 'start'));
  host.sample('a', 'a', p(21), 0, 0);
  assert.ok(act('host', 'start'));
  host.sample('a', 'a', p(0), 2, 0);
  assert.ok(act('host', 'start'));
  host.sample('a', 'a', p(0), 0, 0);
  assert.ok(act('host', 'start', 1001));
  assert.equal(act('a', 'leave', 1002), null);
  assert.equal(state().drivers.length, 0);
  assert.equal(act('host', 'cancel', 1002), null);
  assert.equal(host.snapshot(), null);
  assert.equal(host.active, false);
});

test('wire rejects malformed or contradictory results, snapshots are independent', () => {
  const { state, stage } = lobby();
  stage('a');
  const valid = state();
  const [d] = valid.drivers;
  for (const raw of [null, { ...valid, startAt: Infinity }, { ...valid, drivers: [d, d] },
    { ...valid, phase: 'finished' }, { ...valid, drivers: [{ ...d, passed: 1 }] },
    { ...valid, drivers: [{ ...d, timeMs: 12 }] }, { ...valid, drivers: [{ ...d, distance: -1 }] }]) {
    assert.equal(readRaceState(raw), null);
  }
  valid.route.points[0].x = 99;
  d.passed = 2;
  assert.equal(state().route.points[0].x, 0);
  assert.equal(state().drivers[0].passed, 0);
});

test('host adjudicates a false start and a swept sprint, rematch invalidates old actions', () => {
  const { host, state, stage, act } = lobby();
  stage('a');
  stage('b');
  assert.equal(act('host', 'start'), null);
  assert.equal(state().startAt, 3000);
  host.sample('b', 'b', p(1), 0, 2999, 0);
  assert.equal(state().drivers[1].status, 'falseStart');
  host.tick(players, 3000);
  assert.equal(state().phase, 'running');
  host.sample('a', 'a', p(80), 80, 4000, 0);
  assert.equal(state().drivers[0].passed, 1);
  host.sample('a', 'a', p(140), 80, 4750, 0);
  assert.equal(state().phase, 'finished');
  assert.equal(state().drivers[0].timeMs, 1350);
  const old = state().id;
  assert.equal(act('host', 'rematch', 4751), null);
  assert.notEqual(state().id, old);
  assert.deepEqual(state().drivers, []);
  assert.ok(act('a', 'join', 4752));
});

test('circuit only counts gates in order and returns to the start each lap', () => {
  const { host, state, stage, act } = lobby(circuit);
  stage('a');
  assert.equal(act('host', 'start'), null);
  let t = 3000;
  const drive = (point: ReturnType<typeof p>) => host.sample('a', 'a', point, 70, t += 800, 0);
  drive(p(60, 60));
  drive(p(0));
  assert.equal(state().drivers[0].passed, 0);
  for (const lap of [1, 2]) {
    drive(p(60));
    drive(p(60, 60));
    assert.equal(state().phase, 'running');
    drive(p(0));
    assert.equal(state().drivers[0].passed, lap * 3);
  }
  assert.equal(state().phase, 'finished');
});

test('quarter mile uses personal grid positions, interpolation and finish order', () => {
  const { host, state, stage, act } = lobby(drag);
  stage('a', 15);
  stage('b', -15);
  assert.equal(act('host', 'start'), null);
  for (let i = 1; i <= 4; i++) {
    host.sample('a', 'a', p(i * 100 + 15), 100, 3000 + i * 1000, 0);
    host.sample('b', 'b', p(i * 100 - 15), 100, 3000 + i * 1000, 0);
  }
  assert.ok(state().drivers.every(d => d.status === 'racing'));
  host.sample('a', 'a', p(420), 50, 7100, 0);
  host.sample('b', 'b', p(405), 100, 7200, 0);
  assert.deepEqual(state().drivers.map(d => [d.peerId, d.timeMs]), [['b', 4023], ['a', 4047]]);
});

test('car change, disconnect, withdrawal, teleport or timeout cannot award a finish', () => {
  for (const reason of ['switch', 'disconnect', 'withdraw', 'teleport', 'jump', 'stationary', 'timeout']) {
    const { host, state, stage, act } = lobby();
    stage('a');
    assert.equal(act('host', 'start'), null);
    if (reason === 'switch') host.tick(players.map(v => ({ ...v, carId: null })), 3000);
    if (reason === 'disconnect') host.tick([], 3000);
    if (reason === 'withdraw') assert.equal(act('a', 'leave', 3000), null);
    if (reason === 'teleport') host.sample('a', 'a', p(120), 0, 3010, 0);
    if (reason === 'jump') host.sample('a', 'a', p(110), 110, 4000, 1);
    if (reason === 'stationary') host.sample('a', 'a', p(120), 0, 4000, 0);
    if (reason === 'timeout') host.tick(players, 6000);
    assert.equal(state().phase, 'finished', reason);
    assert.equal(state().drivers[0].status, 'dnf', reason);
  }
});

test('drag requires a forward crossing within the lane', () => {
  const { host, state, stage, act } = lobby(drag);
  stage('a');
  assert.equal(act('host', 'start'), null);
  for (let i = 1; i <= 4; i++) host.sample('a', 'a', p(i * 105, 14), 100, 3000 + i * 1000, 0);
  assert.equal(state().phase, 'running');
  host.sample('a', 'a', p(390), 40, 8000, 0);
  assert.equal(state().phase, 'running');
  host.sample('a', 'a', p(410), 20, 9000, 0);
  assert.equal(state().phase, 'finished');
});

test('short jumps cannot reclaim the same burst allowance with each packet', () => {
  for (const speed of [0, 80]) {
    const { host, state, stage, act } = lobby();
    stage('a');
    assert.equal(act('host', 'start'), null);
    for (let i = 1; i <= 24; i++) host.sample('a', 'a', p(5 * i), speed, 3000 + 33 * i, 0);
    assert.equal(state().drivers[0].status, 'dnf');
    assert.equal(state().drivers[0].passed, 0);
  }
});

test('host allows delayed samples to arrive in a burst after packet loss', () => {
  const { host, state, stage, act } = lobby();
  stage('a');
  assert.equal(act('host', 'start'), null);
  // 80 m/s. Only every third 30 Hz packet arrives, with consecutive arrivals bunched together.
  for (let i = 1; i <= 7; i++) {
    host.sample('a', 'a', p(16 * i - 8), 80, 3000 + i * 200 - 1, 0);
    host.sample('a', 'a', p(16 * i), 80, 3000 + i * 200, 0);
  }
  assert.equal(state().drivers[0].status, 'finished');
});
