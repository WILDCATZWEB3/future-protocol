import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { Db } from "./db";

export function isPrivateIp(ip: string): boolean {
  const v = ip.toLowerCase().replace(/^::ffff:/, "");
  if (isIP(v) === 4) {
    const [a, b] = v.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  return v === "::" || v === "::1" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe8") || v.startsWith("fe9") || v.startsWith("fea") || v.startsWith("feb") || v.startsWith("ff");
}

export const ASSET_PATH = /\/api\/assets\/([a-f0-9]{64})(?:\.[a-z0-9]+)?$/;

/** Loads metadata JSON for an on-chain URI. Local assets come from the database; remote ones are fetched with SSRF guards. */
export async function loadMetadata(db: Db, uri: string, allowRemote: boolean): Promise<unknown | null> {
  let url: URL;
  try { url = new URL(uri); } catch { throw new Error("Invalid metadata URI"); }
  const m = url.pathname.match(ASSET_PATH);
  const asset = m ? await db.asset.findUnique({ where: { id: m[1] } }) : await db.asset.findFirst({ where: { externalUrl: uri } });
  if (asset) return JSON.parse(Buffer.from(asset.data).toString("utf8"));
  if (!allowRemote) return null;
  if (url.protocol !== "https:") throw new Error("Only https metadata URIs are fetched");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new Error("Metadata host is not allowed");
  const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(8000), headers: { accept: "application/json" } });
  if (!res.ok || !res.body) throw new Error(`Metadata fetch failed: ${res.status}`);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 64 * 1024) { await reader.cancel(); throw new Error("Metadata document too large"); }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
