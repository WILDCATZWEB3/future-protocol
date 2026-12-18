import crypto from "node:crypto";
import bs58 from "bs58";
import nacl from "tweetnacl";
import { env } from "./config.js";

export interface SessionPayload {
  wallet: string;
  userId: string;
  exp: number;
}

export function buildSignInMessage(wallet: string, nonce: string): string {
  return [
    "FUTURE Protocol Authentication",
    "",
    `Wallet: ${wallet}`,
    `Nonce: ${nonce}`,
    "Purpose: Sign in to FUTURE Protocol API (no transaction or funds involved).",
  ].join("\n");
}

export function verifySolanaSignature(walletBase58: string, message: string, signatureBase58: string): boolean {
  try {
    const pubkeyBytes = bs58.decode(walletBase58);
    const sigBytes = bs58.decode(signatureBase58);
    if (pubkeyBytes.length !== 32 || sigBytes.length !== 64) return false;
    const msgBytes = new TextEncoder().encode(message);
    return nacl.sign.detached.verify(msgBytes, sigBytes, pubkeyBytes);
  } catch {
    return false;
  }
}

export function signSessionToken(payload: SessionPayload): string {
  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto
    .createHmac("sha256", env.sessionSecret)
    .update(data)
    .digest("base64url");
  return `${data}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expected = crypto
    .createHmac("sha256", env.sessionSecret)
    .update(data)
    .digest("base64url");
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const payload = JSON.parse(Buffer.from(data, "base64url").toString("utf8")) as SessionPayload;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function serializeBigInts<T>(obj: T): T {
  return JSON.parse(
    JSON.stringify(obj, (_k, v) => (typeof v === "bigint" ? v.toString() : v))
  );
}
