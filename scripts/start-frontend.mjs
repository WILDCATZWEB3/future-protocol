// Serves the built frontend on the port the host assigns.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../frontend");
const next = createRequire(path.join(dir, "package.json")).resolve("next/dist/bin/next");
const port = process.env.PORT || "3000";
const child = spawn(process.execPath, [next, "start", dir, "-H", "0.0.0.0", "-p", port], {
  cwd: dir, stdio: "inherit", env: { ...process.env, HOSTNAME: "0.0.0.0", PORT: port },
});
for (const s of ["SIGTERM", "SIGINT"]) process.on(s, () => child.kill(s));
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
