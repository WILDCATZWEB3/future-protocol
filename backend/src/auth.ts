import { createHmac, randomBytes } from "node:crypto";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { PublicKey } from "@solana/web3.js";
import type { FastifyRequest } from "fastify";
import { ensureUser, isPubkey, type Db, type Env, type User } from "@future/core";
import { HttpError } from "./http";

export type Role = "user" | "moderator" | "admin";
export interface Principal { user: User; wallet: string; role: Role; sessionId: string }

export function verifyWalletSignature(wallet: string, message: string, sig: string): boolean {
  try {
    const s = bs58.decode(sig);
    if (s.length !== 64) return false;
    return nacl.sign.detached.verify(new TextEncoder().encode(message), s, new PublicKey(wallet).toBytes());
  } catch { return false; }
}

export class Auth {
  private secret: string;
  private roles = new Map<string, Role>();
  constructor(readonly db: Db, readonly env: Env) {
    if (env.SESSION_SECRET && env.SESSION_SECRET.length >= 32) this.secret = env.SESSION_SECRET;
    else if (env.NODE_ENV === "production") throw new Error("SESSION_SECRET must be at least 32 characters in production");
    else this.secret = randomBytes(32).toString("hex");
    for (const [list, role] of [[env.MODERATOR_WALLETS, "moderator"], [env.ADMIN_WALLETS, "admin"]] as const) {
      for (const w of list) {
        if (!isPubkey(w)) throw new Error(`Invalid wallet in ${role} allowlist`);
        this.roles.set(w, role);
      }
    }
  }
  roleOf(wallet: string): Role { return this.roles.get(wallet) ?? "user"; }
  private hash(t: string) { return createHmac("sha256", this.secret).update(t).digest("hex"); }

  async nonce(wallet: string) {
    const nonce = randomBytes(16).toString("hex");
    const now = new Date();
    const expiresAt = new Date(now.getTime() + this.env.AUTH_NONCE_TTL_SECONDS * 1000);
    const domain = new URL(this.env.FRONTEND_URL).host;
    const message = `${domain} wants you to sign in with your Solana account:\n${wallet}\n\nSign in to FUTURE.\n\nURI: ${this.env.FRONTEND_URL}\nVersion: 1\nChain ID: ${this.env.SOLANA_NETWORK}\nNonce: ${nonce}\nIssued At: ${now.toISOString()}\nExpiration Time: ${expiresAt.toISOString()}`;
    await this.db.authNonce.deleteMany({ where: { expiresAt: { lt: now } } });
    await this.db.authNonce.create({ data: { nonce, wallet, message, expiresAt } });
    return { nonce, message, expiresAt };
  }

  async login(wallet: string, nonce: string, sig: string) {
    const n = await this.db.authNonce.findUnique({ where: { nonce } });
    if (!n || n.wallet !== wallet || n.usedAt || n.expiresAt < new Date()) throw new HttpError(401, "invalid_nonce", "Nonce is invalid or expired");
    if (!verifyWalletSignature(wallet, n.message, sig)) throw new HttpError(401, "invalid_signature", "Signature verification failed");
    const used = await this.db.authNonce.updateMany({ where: { nonce, usedAt: null }, data: { usedAt: new Date() } });
    if (!used.count) throw new HttpError(401, "invalid_nonce", "Nonce already used");
    const user = await ensureUser(this.db, wallet);
    if (user.banned) throw new HttpError(403, "banned", "This wallet is banned");
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + this.env.SESSION_TTL_SECONDS * 1000);
    await this.db.session.deleteMany({ where: { userId: user.id, expiresAt: { lt: new Date() } } });
    await this.db.session.create({ data: { tokenHash: this.hash(token), userId: user.id, expiresAt } });
    await this.db.user.update({ where: { id: user.id }, data: { lastSeenAt: new Date() } });
    return { token, expiresAt, wallet, role: this.roleOf(wallet) };
  }

  async require(req: FastifyRequest, min: Role = "user"): Promise<Principal> {
    const h = req.headers.authorization;
    if (!h?.startsWith("Bearer ")) throw new HttpError(401, "unauthenticated", "Wallet authentication required");
    const s = await this.db.session.findUnique({ where: { tokenHash: this.hash(h.slice(7)) }, include: { user: true } });
    if (!s || s.expiresAt < new Date()) throw new HttpError(401, "unauthenticated", "Session is invalid or expired");
    if (s.user.banned) throw new HttpError(403, "banned", "This wallet is banned");
    const role = this.roleOf(s.user.wallet);
    const rank = { user: 0, moderator: 1, admin: 2 };
    if (rank[role] < rank[min]) throw new HttpError(403, "forbidden", `Requires ${min} role`);
    return { user: s.user, wallet: s.user.wallet, role, sessionId: s.id };
  }
  async logout(p: Principal) { await this.db.session.delete({ where: { id: p.sessionId } }); }
}
