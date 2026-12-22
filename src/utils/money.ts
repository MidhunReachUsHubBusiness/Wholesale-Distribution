/**
 * Decimal-safe monetary arithmetic helpers using integer minor units (e.g., paise / cents).
 *
 * All Phase 4 accounting models compute and verify balances in integer minor units
 * and serialize boundary amounts as exact fixed 2-decimal strings ("1250.50") to eliminate
 * IEEE-754 binary floating-point drift in multi-line double-entry journals.
 */

export type MoneyMinor = number;
export type DecimalString = string;

const SCALE = 100;

/**
 * Convert a numeric amount or decimal string into integer minor units (rounded half-away-from-zero).
 */
export function toMinorUnits(value: number | string | undefined | null): MoneyMinor {
  if (value === undefined || value === null || value === '') return 0;

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 0;
    const sign = value < 0 ? -1 : 1;
    return sign * Math.round((Math.abs(value) + Number.EPSILON) * SCALE);
  }

  const trimmed = value.trim().replace(/,/g, '');
  if (!trimmed) return 0;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return 0;
  const sign = parsed < 0 ? -1 : 1;
  return sign * Math.round((Math.abs(parsed) + Number.EPSILON) * SCALE);
}

/**
 * Convert integer minor units back to a 2-decimal JS number for interop with Phase 2/3 DTOs.
 */
export function fromMinorUnits(minor: MoneyMinor): number {
  return Math.round(minor) / SCALE;
}

/**
 * Serialize integer minor units as an exact fixed 2-decimal string (e.g. "1250.50").
 */
export function minorToDecimalString(minor: MoneyMinor): DecimalString {
  const safe = Math.round(minor);
  const abs = Math.abs(safe);
  const whole = Math.floor(abs / SCALE);
  const frac = String(abs % SCALE).padStart(2, '0');
  return `${safe < 0 ? '-' : ''}${whole}.${frac}`;
}

export function decimalStringToMinor(value: DecimalString | number): MoneyMinor {
  return toMinorUnits(value);
}

export function addMinor(...values: MoneyMinor[]): MoneyMinor {
  let sum = 0;
  for (const val of values) {
    sum += Math.round(val);
  }
  return sum;
}

export function subMinor(a: MoneyMinor, b: MoneyMinor): MoneyMinor {
  return Math.round(a) - Math.round(b);
}

/**
 * Pro-rate an integer minor-unit amount across weighted slices using the largest-remainder method
 * so the allocated shares always sum exactly to `totalMinor`.
 */
export function allocateProportionally(totalMinor: MoneyMinor, weights: number[]): MoneyMinor[] {
  if (weights.length === 0) return [];
  const totalWeight = weights.reduce((acc, w) => acc + Math.max(0, w), 0);
  if (totalWeight <= 0) {
    return weights.map((_, idx) => (idx === 0 ? Math.round(totalMinor) : 0));
  }

  const sign = totalMinor < 0 ? -1 : 1;
  const target = Math.abs(Math.round(totalMinor));
  const raw = weights.map((w) => (target * Math.max(0, w)) / totalWeight);
  const floors = raw.map((r) => Math.floor(r));
  let remainder = target - floors.reduce((acc, v) => acc + v, 0);

  const ranked = raw
    .map((r, idx) => ({ idx, frac: r - floors[idx]! }))
    .sort((a, b) => b.frac - a.frac);

  for (let i = 0; i < ranked.length && remainder > 0; i += 1) {
    floors[ranked[i]!.idx] = (floors[ranked[i]!.idx] ?? 0) + 1;
    remainder -= 1;
  }

  return floors.map((v) => sign * v);
}

export interface DoubleEntryValidationResult {
  balanced: boolean;
  totalDebitMinor: MoneyMinor;
  totalCreditMinor: MoneyMinor;
  varianceMinor: MoneyMinor;
}

export function validateDoubleEntryLines(
  lines: ReadonlyArray<{ debitMinor: MoneyMinor; creditMinor: MoneyMinor }>,
): DoubleEntryValidationResult {
  let totalDebitMinor = 0;
  let totalCreditMinor = 0;
  for (const line of lines) {
    totalDebitMinor += Math.round(line.debitMinor);
    totalCreditMinor += Math.round(line.creditMinor);
  }
  const varianceMinor = totalDebitMinor - totalCreditMinor;
  return {
    balanced: varianceMinor === 0 && totalDebitMinor > 0,
    totalDebitMinor,
    totalCreditMinor,
    varianceMinor,
  };
}
