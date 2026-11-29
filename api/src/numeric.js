// Shared numeric rules for values persisted in NUMERIC(12,2) and NUMERIC(14,3) columns.
export const MAX_DB_MONEY_MINOR = 999_999_999_999; // NUMERIC(12,2) maximum in paise.

export function hasDecimalPlaces(value, places) {
  if (!Number.isFinite(value) || !Number.isInteger(places) || places < 0 || places > 8) return false;
  const scale = 10 ** places;
  return Math.abs(value * scale - Math.round(value * scale)) < 1e-7;
}

export function toMinorUnits(value) {
  if (!hasDecimalPlaces(value, 2)) return null;
  const minor = Math.round(value * 100);
  return Number.isSafeInteger(minor) ? minor : null;
}

export function fromMinorUnits(value) {
  if (!Number.isSafeInteger(value)) throw new TypeError('Minor-unit amount must be a safe integer.');
  return value / 100;
}

export function quantityToMilliUnits(value) {
  if (!hasDecimalPlaces(value, 3) || value < 0) return null;
  const milli = Math.round(value * 1000);
  return Number.isSafeInteger(milli) ? milli : null;
}

export function multiplyMoneyQuantityToMinor(price, quantity) {
  const priceMinor = toMinorUnits(price);
  const quantityMilli = quantityToMilliUnits(quantity);
  if (priceMinor === null || quantityMilli === null) return null;
  const product = BigInt(priceMinor) * BigInt(quantityMilli);
  const rounded = (product + 500n) / 1000n;
  if (rounded > BigInt(MAX_DB_MONEY_MINOR)) return null;
  return Number(rounded);
}

export function sumMinorUnits(values) {
  let total = 0n;
  for (const value of values) {
    if (!Number.isSafeInteger(value) || value < 0) return null;
    total += BigInt(value);
    if (total > BigInt(MAX_DB_MONEY_MINOR)) return null;
  }
  return Number(total);
}

export function weightedAverageCostMinor(oldCost, oldQuantity, newCost, newQuantity) {
  const oldCostMinor = toMinorUnits(oldCost);
  const newCostMinor = toMinorUnits(newCost);
  const oldQuantityMilli = quantityToMilliUnits(oldQuantity);
  const newQuantityMilli = quantityToMilliUnits(newQuantity);
  if (oldCostMinor === null || newCostMinor === null || oldQuantityMilli === null || newQuantityMilli === null) return null;
  const totalQuantity = BigInt(oldQuantityMilli) + BigInt(newQuantityMilli);
  if (totalQuantity <= 0n) return null;
  const weighted = BigInt(oldCostMinor) * BigInt(oldQuantityMilli) + BigInt(newCostMinor) * BigInt(newQuantityMilli);
  const rounded = (weighted + totalQuantity / 2n) / totalQuantity;
  if (rounded > BigInt(MAX_DB_MONEY_MINOR)) return null;
  return Number(rounded);
}
