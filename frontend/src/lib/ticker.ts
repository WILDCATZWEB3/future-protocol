import { finalTicker, MAX_BASE_TICKER_LEN, normalizeBaseTicker, TICKER_SUFFIX, TickerError } from "@future/shared";

export { MAX_BASE_TICKER_LEN, TICKER_SUFFIX };

/** Keeps only characters allowed in a base ticker and uppercases them. */
export function sanitizeBaseTicker(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, MAX_BASE_TICKER_LEN);
}

export function previewTicker(input: string): { base: string; final: string | null; error: string | null } {
  const base = normalizeBaseTicker(input);
  try { return { base, final: finalTicker(base), error: null }; }
  catch (e) {
    if (e instanceof TickerError) return { base, final: null, error: e.message };
    throw e;
  }
}
