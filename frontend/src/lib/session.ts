import bs58 from "bs58";
import { api } from "./api";
import type { Session } from "./types";

const KEY = "future.session";

export function loadSession(wallet: string | null, now = Date.now()): Session | null {
  if (!wallet || typeof sessionStorage === "undefined") return null;
  try {
    const s = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Session | null;
    if (!s || s.wallet !== wallet || new Date(s.expiresAt).getTime() <= now + 30_000) return null;
    return s;
  } catch { return null; }
}
export function saveSession(s: Session | null) {
  if (typeof sessionStorage === "undefined") return;
  if (s) sessionStorage.setItem(KEY, JSON.stringify(s)); else sessionStorage.removeItem(KEY);
}

/** Signs a one-time server nonce with the wallet and exchanges it for a session token. */
export async function signIn(wallet: string, signMessage: (m: Uint8Array) => Promise<Uint8Array>): Promise<Session> {
  const { nonce, message } = await api.nonce(wallet);
  if (!message.includes(nonce)) throw new Error("The sign-in message doesn't match the nonce");
  const sig = await signMessage(new TextEncoder().encode(message));
  const session = await api.verifyAuth(wallet, nonce, bs58.encode(sig));
  saveSession(session);
  return session;
}
