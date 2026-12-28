import { PrismaClient, Prisma } from "@prisma/client";
export * from "@prisma/client";
export type Db = PrismaClient;
export type Tx = Prisma.TransactionClient;

export function createDb(url?: string): Db {
  return new PrismaClient(url ? { datasources: { db: { url } } } : undefined);
}

/** Converts a stored integer Decimal to bigint. */
export const toBig = (v: Prisma.Decimal | bigint | number | string | null | undefined): bigint =>
  v === null || v === undefined ? 0n : typeof v === "bigint" ? v : BigInt(typeof v === "object" ? v.toFixed(0) : String(v));
export const dec = (v: bigint | number | string) => v.toString();

export function ensureUser(db: Tx | Db, wallet: string) {
  return db.user.upsert({ where: { wallet }, create: { wallet }, update: {} });
}
