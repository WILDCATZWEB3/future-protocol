import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";
import { checkPublicEnv } from "./src/lib/env-check";

// Pick up browser-safe NEXT_PUBLIC_* values from the monorepo root .env.
const rootEnv = path.resolve(process.cwd(), "../.env");
if (existsSync(rootEnv)) {
  for (const line of readFileSync(rootEnv, "utf8").split(/\r?\n/)) {
    const m = /^\s*(NEXT_PUBLIC_[A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}

const envProblems = checkPublicEnv(process.env);
if (envProblems.length) throw new Error("Invalid frontend environment:\n" + envProblems.join("\n"));

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ["@future/shared"],
  outputFileTracingRoot: path.resolve(process.cwd(), ".."),
  eslint: { ignoreDuringBuilds: true },
  webpack(cfg) {
    cfg.resolve.fallback = { ...cfg.resolve.fallback, fs: false, os: false, path: false, crypto: false };
    cfg.resolve.alias = { ...cfg.resolve.alias, "pino-pretty": false, encoding: false };
    return cfg;
  },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    }];
  },
};

export default config;
