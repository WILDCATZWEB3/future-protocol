import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const port = process.env.PORT || "3000";
const nextBin = path.join(dir, "node_modules", "next", "dist", "bin", "next");

console.log(`[FUTURE Web] Starting Next.js on 0.0.0.0:${port}...`);
const child = spawn(process.execPath, [nextBin, "start", dir, "-H", "0.0.0.0", "-p", port], {
  stdio: "inherit",
  env: { ...process.env, HOSTNAME: "0.0.0.0", PORT: port },
});

child.on("exit", (code, signal) => {
  process.exit(code ?? (signal ? 1 : 0));
});
