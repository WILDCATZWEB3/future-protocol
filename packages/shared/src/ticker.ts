export const TICKER_SUFFIX = "TURE";
export const MAX_SYMBOL_LEN = 10;
export const MAX_BASE_TICKER_LEN = MAX_SYMBOL_LEN - TICKER_SUFFIX.length;

export class TickerError extends Error {}

/** Mirrors the on-chain rule: 1-6 chars of A-Z/0-9, then the TURE suffix. */
export function finalTicker(base: string): string {
  if (base.length === 0) throw new TickerError("Base ticker cannot be empty");
  if (!/^[A-Z0-9]+$/.test(base)) throw new TickerError("Base ticker must contain only uppercase A-Z and 0-9");
  if (base.length > MAX_BASE_TICKER_LEN) throw new TickerError("Base ticker is too long");
  return base + TICKER_SUFFIX;
}

/** Normalizes user input before validation. */
export function normalizeBaseTicker(input: string): string {
  return input.trim().toUpperCase();
}
