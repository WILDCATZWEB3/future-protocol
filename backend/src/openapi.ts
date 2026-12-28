type Route = [method: string, path: string, summary: string, auth?: "wallet" | "moderator" | "admin"];
export const ROUTES: Route[] = [
  ["get", "/api/health", "Service, database, RPC and indexer health"],
  ["get", "/api/tokens", "List tokens with filter, search and pagination"],
  ["get", "/api/tokens/trending", "Trending tokens over 24h"],
  ["get", "/api/tokens/new", "Newest tokens"],
  ["get", "/api/tokens/graduated", "Graduated tokens"],
  ["get", "/api/tokens/{mint}", "Token details"],
  ["get", "/api/tokens/{mint}/chart", "OHLCV chart from indexed trades"],
  ["get", "/api/tokens/{mint}/trades", "Trade history"],
  ["get", "/api/tokens/{mint}/holders", "Holders aggregated by owner"],
  ["get", "/api/tokens/{mint}/quote", "Buy or sell quote from on-chain curve state"],
  ["get", "/api/launch/config", "Launch defaults, limits, fees and destinations"],
  ["get", "/api/launch/ticker", "Preview the final TURE ticker and check availability"],
  ["post", "/api/uploads/image", "Upload a PNG, JPEG, GIF or WebP image"],
  ["get", "/api/assets/{file}", "Serve a stored image or metadata document"],
  ["post", "/api/launch/prepare", "Validate a launch and build the unsigned transaction"],
  ["post", "/api/launch/verify", "Verify a launch signature on chain and index it"],
  ["post", "/api/auth/nonce", "Request a sign-in message"],
  ["post", "/api/auth/verify", "Exchange a wallet signature for a session token"],
  ["get", "/api/auth/me", "Current session", "wallet"],
  ["post", "/api/auth/logout", "End the session", "wallet"],
  ["get", "/api/portfolio/{wallet}", "Wallet portfolio"],
  ["get", "/api/creator/{wallet}", "Creator profile"],
  ["put", "/api/creator/{wallet}", "Edit your creator profile", "wallet"],
  ["post", "/api/reports", "Report a token or user", "wallet"],
  ["get", "/api/leaderboard", "Leaderboards for a period"],
  ["get", "/api/platform/stats", "Platform statistics"],
  ["get", "/api/stream", "Server-sent events for new indexed transactions"],
  ["get", "/api/admin/me", "Current admin role", "moderator"],
  ["get", "/api/admin/metrics", "Admin metrics", "moderator"],
  ["get", "/api/admin/transactions", "Transaction monitoring", "moderator"],
  ["get", "/api/admin/migrations", "Failed or pending migrations", "moderator"],
  ["post", "/api/admin/migrations/{mint}/retry", "Requeue a migration for the graduation worker", "admin"],
  ["get", "/api/admin/reports", "List reports", "moderator"],
  ["patch", "/api/admin/reports/{id}", "Update a report", "moderator"],
  ["get", "/api/admin/users", "List users", "moderator"],
  ["patch", "/api/admin/users/{wallet}", "Ban or unban a user", "moderator"],
  ["patch", "/api/admin/tokens/{mint}", "Hide or unhide a token", "moderator"],
  ["get", "/api/admin/fees", "Current on-chain fee config", "admin"],
  ["post", "/api/admin/fees/transaction", "Build an unsigned update_config transaction", "admin"],
  ["get", "/api/admin/health", "Protocol health", "moderator"],
  ["get", "/api/admin/logs", "Admin audit log", "admin"],
];

export function openapi(server: string) {
  const paths: Record<string, any> = {};
  for (const [m, p, summary, auth] of ROUTES) {
    const params = [...p.matchAll(/\{(\w+)\}/g)].map((x) => ({ name: x[1], in: "path", required: true, schema: { type: "string" } }));
    (paths[p] ??= {})[m] = { summary, parameters: params, ...(auth ? { security: [{ bearer: [] }], "x-role": auth } : {}), responses: { 200: { description: "OK" } } };
  }
  return { openapi: "3.0.3", info: { title: "FUTURE Launchpad API", version: "0.2.0", description: "See docs/api.md for request and response details." },
    servers: [{ url: server }], components: { securitySchemes: { bearer: { type: "http", scheme: "bearer" } } }, paths };
}
