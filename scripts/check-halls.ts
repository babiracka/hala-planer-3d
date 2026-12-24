// node --experimental-strip-types scripts/check-halls.ts
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AWAY_MS, BACKUPS, HallStore, UNUSED_MS, type HallState } from '../server/src/halls.ts';

const T = 1_800_000_000_000;
const quiet = (): void => {};
const folder = (): string => mkdtempSync(join(tmpdir(), 'halls-'));
const hall = (x: number): HallState => ({
  objects: [{ id: 'sofa-1', kind: 'sofa', x, z: 0, rotationY: 0 }], damage: [{ carId: 'car-1', gen: 1, rev: 2, origin: 'a' }],
  env: { hour: 21 }, traffic: false,
});
const savedAt = (dir: string, code = 'HALINA'): number => (JSON.parse(readFileSync(join(dir, `${code}.json`), 'utf8')) as { savedAt: number }).savedAt;
const backups = (dir: string): string[] => readdirSync(dir).filter((f) => /^HALINA\.\d+\.json$/.test(f)).sort();

test('a saved hall comes back whole', () => {
  const dir = folder();
  assert.equal(new HallStore(dir, quiet).save('HALINA', hall(1), T), true);
  const again = new HallStore(dir, quiet);
  const { objects, damage, env, traffic } = again.load('HALINA', T)!.hall;
  assert.deepEqual({ objects, damage, env, traffic }, hall(1));
  assert.equal(again.load('INNA', T), null);
});
test('a restart is not a break, an evening is', () => {
  const store = new HallStore(folder(), quiet);
  store.save('HALINA', hall(1), T);
  assert.equal(store.load('HALINA', T + 60_000)!.away, false);
  assert.equal(store.load('HALINA', T + AWAY_MS + 1)!.away, true);
});
test('an unchanged hall is not written again, but a visit counts', () => {
  const dir = folder();
  const store = new HallStore(dir, quiet);
  store.save('HALINA', hall(1), T);
  assert.equal(store.save('HALINA', hall(1), T + 5000), true);
  assert.equal(savedAt(dir), T);
  store.save('HALINA', hall(1), T + 5000, true);
  assert.equal(savedAt(dir), T + 5000);
});
test('backups: one an evening, seven at most, none for a visit without changes', () => {
  const dir = folder();
  const store = new HallStore(dir, quiet);
  let now = T;
  store.save('HALINA', hall(0), now);
  for (let evening = 1; evening <= 9; evening++) {
    store.load('HALINA', (now += 2 * AWAY_MS));
    store.save('HALINA', hall(evening), now, true);
  }
  assert.equal(backups(dir).length, BACKUPS);
  const newest = JSON.parse(readFileSync(join(dir, backups(dir).at(-1)!), 'utf8')) as HallState;
  assert.deepEqual(newest.objects, hall(8).objects);
  const names: string[][] = [];
  for (let visit = 0; visit < 3; visit++) {
    store.load('HALINA', (now += 2 * AWAY_MS));
    store.save('HALINA', hall(9), now, true);
    names.push(backups(dir));
  }
  assert.deepEqual(names[1], names[0]);
  assert.deepEqual(names[2], names[0]);
});
test('a broken file gives way to the newest backup', () => {
  const dir = folder();
  const store = new HallStore(dir, quiet);
  store.save('HALINA', hall(1), T);
  store.load('HALINA', T + 2 * AWAY_MS);
  store.save('HALINA', hall(2), T + 2 * AWAY_MS);
  writeFileSync(join(dir, 'HALINA.json'), '{"v":1,');
  const back = store.load('HALINA', T + 2 * AWAY_MS + 1000)!;
  assert.deepEqual(back.hall.objects, hall(1).objects);
  assert.equal(back.away, true);
  assert.ok(readdirSync(dir).some((f) => f.startsWith('HALINA.broken-')));
  // Nobody has changed anything since: it must be a hall again all the same
  assert.equal(store.save('HALINA', back.hall, T + 2 * AWAY_MS + 2000), true);
  assert.deepEqual(new HallStore(dir, quiet).load('HALINA', T + 2 * AWAY_MS + 3000)!.hall.objects, hall(1).objects);
});
test('unused for half a year: gone with its backups', () => {
  const dir = folder();
  const store = new HallStore(dir, quiet);
  store.save('HALINA', hall(1), T);
  store.load('HALINA', T + 2 * AWAY_MS);
  store.save('HALINA-2', hall(1), T + UNUSED_MS);
  store.sweep(T + UNUSED_MS + 1, new Set(['HALINA']));
  assert.equal(readdirSync(dir).length, 3);
  store.sweep(T + UNUSED_MS + 1, new Set());
  assert.deepEqual(readdirSync(dir), ['HALINA-2.json']);
});
test('no folder, no crash', () => {
  const file = join(folder(), 'file');
  writeFileSync(file, '');
  const store = new HallStore(join(file, 'halls'), quiet);
  assert.equal(store.ok, false);
  assert.equal(store.save('HALINA', hall(1), T), false);
  assert.equal(store.load('HALINA', T), null);
  store.sweep(T, new Set());
});
test('a folder that cannot be written still gives the halls it has', () => {
  const dir = folder();
  new HallStore(dir, quiet).save('HALINA', hall(1), T);
  chmodSync(dir, 0o555);
  try {
    const store = new HallStore(dir, quiet);
    assert.equal(store.ok, false);
    assert.deepEqual(store.load('HALINA', T + 2 * AWAY_MS)?.hall.objects, hall(1).objects);
    assert.equal(store.save('HALINA', hall(2), T), false);
  } finally {
    chmodSync(dir, 0o755);
  }
});
