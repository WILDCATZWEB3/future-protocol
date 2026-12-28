import { config } from "./config";
import type * as T from "./types";

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details?: unknown) {
    super(message);
    this.name = "ApiError";
  }
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (Array.isArray(e.details) && e.details.length && typeof e.details[0]?.message === "string") {
      return e.details.map((d: { path?: string; message: string }) => (d.path ? d.path + ": " : "") + d.message).join("; ");
    }
    return e.message;
  }
  if (e instanceof Error) return e.message;
  return "Something went wrong";
}

type Query = Record<string, string | number | boolean | undefined | null>;

export function apiUrl(path: string, query?: Query, base = config.backendUrl): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
  const s = qs.toString();
  return base + path + (s ? "?" + s : "");
}

export async function request<R>(path: string, o: { method?: string; query?: Query; body?: unknown; token?: string | null; signal?: AbortSignal } = {}): Promise<R> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (o.body !== undefined) headers["content-type"] = "application/json";
  if (o.token) headers.authorization = "Bearer " + o.token;
  let res: Response;
  try {
    res = await fetch(apiUrl(path, o.query), { method: o.method ?? "GET", headers, body: o.body === undefined ? undefined : JSON.stringify(o.body), signal: o.signal, cache: "no-store" });
  } catch (e) {
    if ((e as Error)?.name === "AbortError") throw e;
    throw new ApiError(0, "network_error", "Can't reach the FUTURE API. Check your connection and try again.");
  }
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* handled below */ }
  if (!res.ok) {
    const err = data?.error;
    throw new ApiError(res.status, err?.code ?? "http_" + res.status, err?.message ?? "Request failed (" + res.status + ")", err?.details);
  }
  if (data === null) throw new ApiError(res.status, "invalid_response", "The API returned an unexpected response");
  return data as R;
}

export const FILTERS = [
  ["new", "New"], ["trending", "Trending"], ["most_bought", "Most bought"], ["most_sold", "Most sold"],
  ["highest_volume", "Highest volume"], ["highest_mcap", "Highest market cap"], ["almost_graduating", "Almost graduating"],
  ["graduated", "Graduated"], ["recently_active", "Recently active"],
] as const;
export type Filter = (typeof FILTERS)[number][0];
export const isFilter = (v: unknown): v is Filter => FILTERS.some(([f]) => f === v);

type Paging = { page?: number; limit?: number };
const get = <R>(path: string, query?: Query, signal?: AbortSignal, token?: string | null) => request<R>(path, { query, signal, token });
const send = <R>(method: string, path: string, body?: unknown, token?: string | null) => request<R>(path, { method, body, token });
const e = encodeURIComponent;

export const api = {
  health: (s?: AbortSignal) => get<T.Health>("/api/health", undefined, s),
  stats: (s?: AbortSignal) => get<T.PlatformStats>("/api/platform/stats", undefined, s),
  tokens: (q: Paging & { filter?: Filter; q?: string; destination?: T.GraduationDestination | "" } = {}, s?: AbortSignal) =>
    get<T.Page<T.Token> & { filter: Filter }>("/api/tokens", q, s),
  trending: (q: Paging = {}, s?: AbortSignal) => get<T.Page<T.Token> & { period: string; weights: Record<string, number> }>("/api/tokens/trending", q, s),
  newest: (q: Paging = {}, s?: AbortSignal) => get<T.Page<T.Token>>("/api/tokens/new", q, s),
  graduated: (q: Paging = {}, s?: AbortSignal) => get<T.Page<T.Token>>("/api/tokens/graduated", q, s),
  token: (mint: string, s?: AbortSignal) => get<T.TokenDetail>("/api/tokens/" + e(mint), undefined, s),
  chart: (mint: string, timeframe: T.Timeframe, s?: AbortSignal) => get<T.ChartData>("/api/tokens/" + e(mint) + "/chart", { timeframe }, s),
  trades: (mint: string, q: Paging & { side?: "BUY" | "SELL" | "" } = {}, s?: AbortSignal) => get<T.Page<T.Trade>>("/api/tokens/" + e(mint) + "/trades", q, s),
  holders: (mint: string, q: Paging = {}, s?: AbortSignal) => get<T.Holders>("/api/tokens/" + e(mint) + "/holders", q, s),
  quote: (mint: string, side: "buy" | "sell", amount: bigint, slippageBps: number, s?: AbortSignal) =>
    get<T.QuoteResponse>("/api/tokens/" + e(mint) + "/quote", { side, amount: amount.toString(), slippageBps }, s),

  launchConfig: (s?: AbortSignal) => get<T.LaunchConfig>("/api/launch/config", undefined, s),
  ticker: (base: string, s?: AbortSignal) => get<{ baseTicker: string; finalTicker: string; available: boolean }>("/api/launch/ticker", { base }, s),
  uploadImage: (data: string) => send<{ id: string; url: string }>("POST", "/api/uploads/image", { data }),
  prepareLaunch: (body: T.PrepareRequest) => send<T.PreparedLaunch>("POST", "/api/launch/prepare", body),
  verifyLaunch: (signature: string, mint: string) => send<T.VerifyLaunch>("POST", "/api/launch/verify", { signature, mint }),

  portfolio: (wallet: string, q: Paging = {}, s?: AbortSignal) => get<T.Portfolio>("/api/portfolio/" + e(wallet), q, s),
  creator: (wallet: string, s?: AbortSignal) => get<T.Creator>("/api/creator/" + e(wallet), undefined, s),
  updateCreator: (wallet: string, body: T.ProfileUpdate, token: string) => send<T.Creator>("PUT", "/api/creator/" + e(wallet), body, token),
  report: (body: { mint?: string; wallet?: string; reason: string; details?: string }, token: string) => send<{ id: string; status: string }>("POST", "/api/reports", body, token),
  leaderboard: (period: T.Period, s?: AbortSignal) => get<T.Leaderboard>("/api/leaderboard", { period, limit: 10 }, s),

  nonce: (wallet: string) => send<{ nonce: string; message: string; expiresAt: string }>("POST", "/api/auth/nonce", { wallet }),
  verifyAuth: (wallet: string, nonce: string, signature: string) => send<T.Session>("POST", "/api/auth/verify", { wallet, nonce, signature }),
  me: (token: string) => get<{ wallet: string; role: T.Role }>("/api/auth/me", undefined, undefined, token),
  logout: (token: string) => send<{ ok: boolean }>("POST", "/api/auth/logout", undefined, token),

  admin: {
    me: (t: string) => get<{ wallet: string; role: T.Role }>("/api/admin/me", undefined, undefined, t),
    metrics: (t: string, s?: AbortSignal) => get<T.AdminMetrics>("/api/admin/metrics", undefined, s, t),
    transactions: (t: string, q: Paging & { status?: string; instruction?: string }, s?: AbortSignal) => get<T.Page<T.AdminTx>>("/api/admin/transactions", q, s, t),
    migrations: (t: string, q: Paging & { status?: string }, s?: AbortSignal) => get<T.Page<T.AdminMigration>>("/api/admin/migrations", q, s, t),
    retryMigration: (t: string, mint: string) => send<{ scheduled: boolean }>("POST", "/api/admin/migrations/" + e(mint) + "/retry", undefined, t),
    reports: (t: string, q: Paging & { status?: string }, s?: AbortSignal) => get<T.Page<T.AdminReport>>("/api/admin/reports", q, s, t),
    updateReport: (t: string, id: string, body: { status: "REVIEWING" | "RESOLVED" | "DISMISSED"; resolution?: string }) => send<T.AdminReport>("PATCH", "/api/admin/reports/" + e(id), body, t),
    users: (t: string, q: Paging & { q?: string; banned?: string }, s?: AbortSignal) => get<T.Page<T.AdminUser>>("/api/admin/users", q, s, t),
    banUser: (t: string, wallet: string, banned: boolean, reason?: string) => send<unknown>("PATCH", "/api/admin/users/" + e(wallet), { banned, ...(reason ? { reason } : {}) }, t),
    hideToken: (t: string, mint: string, hidden: boolean, reason?: string) => send<unknown>("PATCH", "/api/admin/tokens/" + e(mint), { hidden, ...(reason ? { reason } : {}) }, t),
    fees: (t: string, s?: AbortSignal) => get<T.AdminFees>("/api/admin/fees", undefined, s, t),
    feeTx: (t: string, body: { platformFeeBps?: number; creatorFeeBps?: number; graduationThreshold?: string; feeRecipient?: string; paused?: boolean }) => send<T.FeeTx>("POST", "/api/admin/fees/transaction", body, t),
    health: (t: string, s?: AbortSignal) => get<T.AdminHealth>("/api/admin/health", undefined, s, t),
    logs: (t: string, q: Paging & { action?: string }, s?: AbortSignal) => get<T.Page<T.AdminLog>>("/api/admin/logs", q, s, t),
  },
};

/** Polls launch verification until the chain confirms it. */
export async function waitForLaunch(signature: string, mint: string, o: { attempts?: number; delayMs?: number } = {}) {
  const attempts = o.attempts ?? 8;
  for (let i = 0; i < attempts; i++) {
    try {
      const r = await api.verifyLaunch(signature, mint);
      if (r.status === "confirmed") return r;
    } catch (err) {
      const retryable = err instanceof ApiError && (err.status === 0 || err.status === 429 || err.status === 503);
      if (!retryable) throw err;
    }
    await new Promise((r) => setTimeout(r, o.delayMs ?? 5000));
  }
  throw new ApiError(504, "verify_timeout", "The launch transaction hasn't been verified yet. Check the explorer and retry verification.");
}
