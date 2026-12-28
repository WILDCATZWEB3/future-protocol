import { z } from "zod";
import { cleanText, cleanUrl, isPubkey, isSignature, Prisma } from "@future/core";

export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details?: unknown) { super(message); }
}
export const notFound = (what: string) => new HttpError(404, "not_found", `${what} not found`);
export const badRequest = (code: string, msg: string, details?: unknown) => new HttpError(400, code, msg, details);

export const pubkey = z.string().refine(isPubkey, "Invalid Solana address");
export const signature = z.string().refine(isSignature, "Invalid transaction signature");
export const text = (max: number, min = 0) => z.string().max(max * 2).transform((v) => cleanText(v, max + 1)).pipe(z.string().min(min).max(max));
export const url = (hosts?: string[]) => z.string().max(300).transform((v, ctx) => {
  if (v.trim() === "") return null;
  const u = cleanUrl(v, hosts);
  if (!u) { ctx.addIssue({ code: z.ZodIssueCode.custom, message: hosts ? `Must be a ${hosts.join(" or ")} URL` : "Invalid URL" }); return z.NEVER; }
  return u;
});
export const amount = z.union([z.string().regex(/^\d{1,20}$/, "Must be an integer string in base units"), z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)])
  .transform((v) => BigInt(v));
export const pagination = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export const skip = (p: { page: number; limit: number }) => (p.page - 1) * p.limit;
export const page = <T>(items: T[], total: number, p: { page: number; limit: number }) => ({
  items, pagination: { page: p.page, limit: p.limit, total, pages: Math.ceil(total / p.limit), hasMore: p.page * p.limit < total },
});

/** JSON-safe conversion: bigints and Decimals become strings. */
export function toJson(v: unknown): unknown {
  if (v === null || v === undefined) return v;
  if (typeof v === "bigint") return v.toString();
  if (Prisma.Decimal.isDecimal(v)) return (v as Prisma.Decimal).toFixed();
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) return v.map(toJson);
  if (typeof v === "object") {
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) if (x !== undefined) o[k] = toJson(x);
    return o;
  }
  return v;
}
