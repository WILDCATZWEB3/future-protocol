export interface RetryOptions { retries: number; baseMs: number; maxMs?: number; onRetry?: (err: unknown, attempt: number) => void; shouldRetry?: (err: unknown) => boolean }
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function withRetry<T>(fn: () => Promise<T>, o: RetryOptions): Promise<T> {
  let attempt = 0;
  for (;;) {
    try { return await fn(); } catch (err) {
      if (attempt >= o.retries || (o.shouldRetry && !o.shouldRetry(err))) throw err;
      o.onRetry?.(err, attempt + 1);
      const delay = Math.min(o.maxMs ?? 30_000, o.baseMs * 2 ** attempt);
      await sleep(delay * (0.75 + Math.random() * 0.5));
      attempt++;
    }
  }
}
export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 1000);
