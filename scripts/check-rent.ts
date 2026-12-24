// node --experimental-strip-types scripts/check-rent.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  closeRound, END_HOUR, monthAfter, monthOf, refundOf, rentPerPlayer, roundHour, ROUND_S, safeCash, safeTotal,
  type RentItem, type Round,
} from '../src/rent/rules.ts';

const round: Round = { id: 'r', month: 0, rent: 8000, startsAt: 1000, endsAt: 1000 + ROUND_S, startPeers: [] };
const bag = (player: string, amount: number, car?: string, of = 'r'): RentItem =>
  ({ t: 'bag', round: of, player, name: player, amount, car: car ? { id: `stolen-${player}-1`, kind: car } : null });
const slip = (player: string, start = true): RentItem =>
  ({ t: 'slip', round: 'r', player, peer: `p-${player}`, name: player, start, banked: 0 });

test('rent grows by month and by year', () => {
  assert.deepEqual([0, 1, 11, 12, 24].map(rentPerPlayer), [4000, 5000, 15000, 6000, 9000]);
  assert.equal(monthOf(13).name, 'Luty');
});
test('the clock runs from 21:15:23 to 21:37', () => {
  assert.ok(Math.abs(roundHour(round, round.startsAt) - (21 + 15 / 60 + 23 / 3600)) < 1e-9);
  assert.equal(roundHour(round, round.endsAt + 50), END_HOUR);
});
test('the second car of a kind and bags of other rounds do not count', () => {
  const items = [bag('ola', 2200, 'vw_golf_8'), bag('kuba', 2000, 'vw_golf_8'), bag('kuba', 1000), bag('ola', 9999, undefined, 'old')];
  assert.equal(safeTotal(items, 'r'), 3200);
});
test('surplus goes back by share', () => {
  const res = closeRound(round, [slip('ola'), slip('kuba'), bag('ola', 9000), bag('kuba', 3000)], ['p-ola', 'p-kuba']);
  assert.equal(res.won, true);
  assert.equal(res.bailiff, null);
  assert.equal(res.endedAt, round.endsAt);
  assert.deepEqual([refundOf(res, 'ola'), refundOf(res, 'kuba')], [3000, 1000]);
});
test('the bailiff goes to who gave least of those there at the start and at the end', () => {
  const items = [slip('bogdan'), slip('ela', false), slip('kuba'), slip('ola'), bag('kuba', 500), bag('ola', 900)];
  const res = closeRound(round, items, ['p-ela', 'p-kuba', 'p-ola']);
  assert.equal(res.won, false);
  assert.equal(res.bailiff, 'kuba');
  assert.equal(refundOf(res, 'ola'), 0);
  assert.equal(closeRound(round, items, []).bailiff, null);
});
test('a draw is settled the same way for everybody', () => {
  const items = [slip('ola'), slip('kuba'), slip('ela')];
  const peers = ['p-ola', 'p-kuba', 'p-ela'];
  assert.ok(closeRound(round, items, peers).bailiff);
  assert.equal(closeRound(round, items, peers).bailiff, closeRound(round, [...items].reverse(), peers).bailiff);
});
test('only money of this round fits in the safe', () => {
  assert.deepEqual([safeCash(10000, 5000, 0), safeCash(3000, 5000, 1000), safeCash(500, 200, 200)], [5000, 3000, 0]);
});
test('the hall moves on only after a win', () => {
  assert.deepEqual([monthAfter(3, true), monthAfter(3, false), monthAfter(11, true)], [4, 3, 12]);
});
