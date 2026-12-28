// Runs the API and the indexer together in one web service.
// Applies migrations to a dedicated schema, serves HTTP on PORT and supervises the indexer.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const log = (msg, extra = {}) => console.log(JSON.stringify({ level: 30, time: Date.now(), service: "supervisor", msg, ...extra }));
const fail = (msg) => { console.error(JSON.stringify({ level: 60, time: Date.now(), service: "supervisor", msg })); process.exit(1); };

const rawUrl = process.env.DATABASE_URL;
const schema = process.env.DATABASE_SCHEMA;
if (!rawUrl) fail("DATABASE_URL is required");
if (!schema || !/^[a-z_][a-z0-9_]{0,62}$/.test(schema) || schema === "public") fail("DATABASE_SCHEMA must name a dedicated schema");

function databaseUrl(limit) {
  const i = rawUrl.indexOf("?");
  const base = i < 0 ? rawUrl : rawUrl.slice(0, i);
  const params = new URLSearchParams(i < 0 ? "" : rawUrl.slice(i + 1));
  params.set("schema", schema);
  if (limit && !params.has("connection_limit")) params.set("connection_limit", String(limit));
  return base + "?" + params.toString();
}

const children = new Map();
let stopping = false;
let restartTimer;

function run(name, args, cwd, env) {
  const child = spawn(process.execPath, args, { cwd: path.join(root, cwd), env, stdio: "inherit" });
  children.set(name, child);
  child.on("exit", () => { if (children.get(name) === child) children.delete(name); });
  child.on("error", (e) => { log(name + " failed to spawn", { err: e.message }); });
  return child;
}

function shutdown(code, signal = "SIGTERM") {
  if (stopping) return;
  stopping = true;
  clearTimeout(restartTimer);
  log("shutting down", { signal });
  const live = [...children.values()];
  if (!live.length) process.exit(code);
  let left = live.length;
  for (const c of live) {
    c.once("exit", () => { if (--left === 0) process.exit(code); });
    c.kill(signal);
  }
  setTimeout(() => { for (const c of children.values()) c.kill("SIGKILL"); process.exit(code); }, 20_000).unref();
}
process.on("SIGTERM", () => shutdown(0, "SIGTERM"));
process.on("SIGINT", () => shutdown(0, "SIGINT"));

const require = createRequire(path.join(root, "backend/package.json"));
const prisma = require.resolve("prisma/build/index.js");
log("applying migrations", { schema });
const migrate = run("migrate", [prisma, "migrate", "deploy", "--schema", "prisma/schema.prisma"], "backend", { ...process.env, DATABASE_URL: databaseUrl() });
const migrateCode = await new Promise((r) => migrate.on("exit", (c) => r(c ?? 1)));
if (stopping) process.exit(0);
if (migrateCode !== 0) fail("migration failed");

const apiEnv = { ...process.env, DATABASE_URL: databaseUrl(8), BACKEND_HOST: "0.0.0.0" };
delete apiEnv.GRADUATION_CRANK_SECRET;
const api = run("backend", ["dist/main.mjs"], "backend", apiEnv);
api.on("exit", (code, signal) => {
  if (stopping) return;
  log("backend exited", { code, signal });
  shutdown(code || 1);
});

const indexerEnv = { ...process.env, DATABASE_URL: databaseUrl(6), INDEXER_HEALTH_HOST: "127.0.0.1", INDEXER_HEALTH_PORT: process.env.INDEXER_HEALTH_PORT || "4100" };
delete indexerEnv.PORT;
delete indexerEnv.SESSION_SECRET;
if (indexerEnv.INDEXER_HEALTH_PORT === String(process.env.PORT)) indexerEnv.INDEXER_HEALTH_PORT = "0";

let failures = 0;
function startIndexer() {
  if (stopping) return;
  const started = Date.now();
  const child = run("indexer", ["dist/main.mjs"], "indexer", indexerEnv);
  child.on("exit", (code, signal) => {
    if (stopping) return;
    failures = Date.now() - started > 60_000 ? 1 : failures + 1;
    const delay = Math.min(60_000, 1000 * 2 ** Math.min(failures, 6));
    log("indexer exited; restarting", { code, signal, delay });
    restartTimer = setTimeout(startIndexer, delay);
  });
}
startIndexer();
