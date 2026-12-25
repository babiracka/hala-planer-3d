// node --experimental-strip-types scripts/check-league.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { challengesOf, isOpen, lastSettled, settledAt, standings, weekOf, weekStart } from '../src/league/rules.ts';

test('a week begins on Monday midnight in Poland, in winter and in summer', () => {
  for (const monday of ['2026-12-20T23:00:00Z', '2027-03-28T22:00:00Z', '2027-10-31T23:00:00Z']) {
    const at = Date.parse(monday);
    assert.equal(weekStart(weekOf(at)), at);
    assert.equal(weekOf(at - 1), weekOf(at) - 1);
  }
});
test('late results count until Monday noon, then the week is settled', () => {
  const week = weekOf(Date.parse('2026-12-25T12:00:00Z'));
  const noon = settledAt(week);
  assert.deepEqual([isOpen(week, noon - 1), isOpen(week, noon), isOpen(week + 1, noon - 1)], [true, false, true]);
  assert.deepEqual([lastSettled(noon - 1), lastSettled(noon)], [week - 1, week]);
});
test('every challenge has its turn', () => {
  const seen = new Set(Array.from({ length: 18 }, (_, i) => challengesOf(2970 + i)).flat());
  assert.equal(seen.size, 2 + 6 + 8 + 9 + 18);
});
test('short times and long jumps win, equal ones share the place', () => {
  const rows = standings([
    { nick: 'ola', id: 'lap:krzywa', value: 60_000 }, { nick: 'kuba', id: 'lap:krzywa', value: 61_000 },
    { nick: 'ola', id: 'jump:6', value: 60 }, { nick: 'kuba', id: 'jump:6', value: 70 }, { nick: 'iga', id: 'jump:6', value: 50 },
  ]);
  assert.deepEqual(rows.map((r) => [r.nick, r.place, r.points]), [['kuba', 1, 17], ['ola', 1, 17], ['iga', 3, 5]]);
});
