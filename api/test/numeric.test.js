import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_DB_MONEY_MINOR, fromMinorUnits, hasDecimalPlaces, quantityToMilliUnits, toMinorUnits } from '../src/numeric.js';

test('money precision is restricted to two decimal places', () => {
  assert.equal(hasDecimalPlaces(12, 2), true);
  assert.equal(hasDecimalPlaces(12.3, 2), true);
  assert.equal(hasDecimalPlaces(12.34, 2), true);
  assert.equal(hasDecimalPlaces(12.345, 2), false);
  assert.equal(toMinorUnits(12.34), 1234);
  assert.equal(toMinorUnits(12.345), null);
});

test('quantity precision is restricted to three decimal places', () => {
  assert.equal(quantityToMilliUnits(0.125), 125);
  assert.equal(quantityToMilliUnits(2), 2000);
  assert.equal(quantityToMilliUnits(0.1255), null);
  assert.equal(quantityToMilliUnits(-1), null);
});

test('database NUMERIC(12,2) limits fit within safe integer paise', () => {
  assert.equal(fromMinorUnits(MAX_DB_MONEY_MINOR), 9_999_999_999.99);
  assert.equal(Number.isSafeInteger(MAX_DB_MONEY_MINOR), true);
});

test('money multiplied by fractional quantities rounds once to the nearest paise', async () => {
  const { multiplyMoneyQuantityToMinor } = await import('../src/numeric.js');
  assert.equal(multiplyMoneyQuantityToMinor(19.99, 1.5), 2999);
  assert.equal(multiplyMoneyQuantityToMinor(0.01, 0.5), 1);
  assert.equal(multiplyMoneyQuantityToMinor(100000000, 1000000), null);
  assert.equal(multiplyMoneyQuantityToMinor(1.001, 1), null);
});

test('purchase cost weighting keeps the prior stock valuation in the average', async () => {
  const { weightedAverageCostMinor } = await import('../src/numeric.js');
  assert.equal(weightedAverageCostMinor(10, 10, 20, 10), 1500);
  assert.equal(weightedAverageCostMinor(10, 0, 20, 5), 2000);
  assert.equal(weightedAverageCostMinor(10, 10, 20, 0), 1000);
});

test('minor-unit aggregation rejects totals above the database money bound', async () => {
  const { sumMinorUnits } = await import('../src/numeric.js');
  assert.equal(sumMinorUnits([100, 200, 300]), 600);
  assert.equal(sumMinorUnits([MAX_DB_MONEY_MINOR, 1]), null);
});
