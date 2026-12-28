import { createRequire } from "node:module";
const [entry, outfile] = process.argv.slice(2);
const require = createRequire(process.cwd() + "/package.json");
const { build } = require("esbuild");
const pkg = require("./package.json");
// Bundle workspace sources; keep third-party packages external.
const external = Object.keys(pkg.dependencies ?? {}).filter((d) => !d.startsWith("@future/"));
external.push(".prisma/client");
await build({
  entryPoints: [entry], outfile, bundle: true, platform: "node", format: "esm", target: "node22",
  external, sourcemap: true, logLevel: "warning",
});
