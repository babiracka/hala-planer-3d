// node --experimental-strip-types scripts/check-plates.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checkCustomPlate, offerPlate, plateOf, regionalPlate, sanitizePlate, STREET_POOL, streetIndex, streetPlate,
} from '../src/plates/plates.ts';
import { isSmallPlate } from '../src/plates/spots.ts';
import { boughtCarId, testCarId } from '../src/dealer/past.ts';
import type { SceneObject } from '../src/types.ts';

const na = { id: 'halina-car-mx5-na', kind: 'mazda_mx5_na' } as SceneObject;
const nb = { id: 'mazda_mx5_nb-1767300000000', kind: 'mazda_mx5_nb' } as SceneObject;

test('the default number follows from the car', () => {
  assert.equal(plateOf(na), 'DW 7LL88');
  assert.equal(plateOf(nb), plateOf({ ...nb }));
  assert.match(regionalPlate('DWR', 'a', false), /^DWR [0-9A-Z]{4,5}$/);
  assert.match(regionalPlate('DWR', 'a', true), /^D [0-9A-Z]{3}$/);
  assert.equal(plateOf({ ...nb, plate: 'D0 HALIN' }), 'D0 HALIN');
});
test('a used car keeps its number from the lot to the hall', () => {
  const number = offerPlate('x', isSmallPlate(nb.kind));
  assert.equal(plateOf({ ...nb, id: testCarId('x') }), number);
  assert.equal(plateOf({ ...nb, id: boughtCarId('x') }), number);
});
test('a custom number is corrected or refused', () => {
  assert.deepEqual(checkCustomPlate(' d0halin ', 'mazda_mx5_nb'), { plate: 'D0 HALIN' });
  for (const bad of ['D0 HALINA', 'D0 HA', 'DD HAL', 'D0 1AB', 'D0 A123', 'D0 QAZ', 'D0 ŻÓŁ', '']) {
    assert.ok('error' in checkCustomPlate(bad, 'mazda_mx5_nb'), bad);
  }
});
test('junk is not a number, everything the game makes is', () => {
  for (const junk of [7, null, '<b>', 'A'.repeat(10000)]) assert.equal(sanitizePlate(junk), undefined);
  const made = ['DW 7LL88', 'D0 HALIN', 'D0 HAL'];
  for (let i = 0; i < STREET_POOL; i++) made.push(streetPlate(i, false), streetPlate(i, true));
  for (const region of ['DW', 'DWR', 'DTR', 'DSR', 'PO']) {
    for (let i = 0; i < 100; i++) made.push(regionalPlate(region, `k${i}`, false), regionalPlate(region, `k${i}`, true));
  }
  for (const plate of made) assert.equal(sanitizePlate(plate), plate, plate);
});
test('the pool of the street', () => {
  assert.equal(streetPlate(3, false), streetPlate(3, false));
  assert.ok(streetIndex('x') >= 0 && streetIndex('x') < STREET_POOL);
});
