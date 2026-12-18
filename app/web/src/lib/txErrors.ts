import { AnchorError } from "@coral-xyz/anchor";

/** Turn raw wallet / Anchor / RPC errors into short, plain messages. */
export function humanTxError(err: unknown): string {
  const anyErr = err as any;
  const raw: string =
    (typeof err === "string" ? err : anyErr?.message) ||
    anyErr?.error?.message ||
    String(err ?? "");
  const logs: string[] = Array.isArray(anyErr?.logs) ? anyErr.logs : [];
  const text = [raw, anyErr?.error?.message ?? "", ...logs].join(" \n ");
  const lower = text.toLowerCase();

  if (
    lower.includes("user rejected") ||
    lower.includes("rejected the request") ||
    lower.includes("user declined") ||
    lower.includes("wallet declined") ||
    lower.includes("cancelled") ||
    lower.includes("canceled") ||
    anyErr?.code === 4001
  ) {
    return "You rejected the request in your wallet. Nothing was sent.";
  }
  if (
    lower.includes("attempt to debit an account but found no record of a prior credit") ||
    lower.includes("insufficient lamports") ||
    lower.includes("insufficient funds for rent") ||
    lower.includes("insufficient funds for fee")
  ) {
    return "This wallet doesn't have enough Devnet SOL to pay for the transaction and account rent. Request 1 Devnet SOL from the Devnet bar and try again.";
  }
  if (lower.includes("insufficient funds") || lower.includes("insufficient token")) {
    return "This wallet doesn't hold enough of the required token for this amount.";
  }
  if (lower.includes("blockhash not found") || lower.includes("block height exceeded") || lower.includes("transaction expired")) {
    return "The transaction expired before it was confirmed on Devnet. Please try again.";
  }
  if (lower.includes("wallet not connected") || lower.includes("not connected")) {
    return "Connect Phantom or Solflare before signing.";
  }
  if (lower.includes("429") || lower.includes("too many requests")) {
    return "The Devnet RPC is rate-limiting requests right now. Wait a few seconds and try again.";
  }
  if (lower.includes("failed to fetch") || lower.includes("network error") || lower.includes("fetch failed")) {
    return "Couldn't reach the Solana Devnet RPC. Check your connection and try again.";
  }
  if (lower.includes("already in use")) {
    return "That account already exists onchain. This step may already be complete, or the ID is taken. Refresh the page to check.";
  }

  // Anchor program errors carry a readable #[msg]
  try {
    const parsed = AnchorError.parse(logs);
    if (parsed) return parsed.error.errorMessage;
  } catch {
    /* ignore */
  }
  const anchorMsg = text.match(/Error Message: ([^.\n]+(?:\.[^.\n]+)*?)\.?\s*(?:\n|$)/);
  if (anchorMsg?.[1]) return anchorMsg[1].trim();

  const custom = text.match(/custom program error: (0x[0-9a-fA-F]+)/);
  if (custom) {
    return `The program rejected this transaction (error ${custom[1]}). Check the series status and amounts, then try again.`;
  }

  // Strip noisy prefixes and cap length
  const cleaned = raw
    .replace(/^Error:\s*/i, "")
    .replace(/^Simulation failed\.\s*/i, "")
    .split("\n")[0]
    .trim();
  if (!cleaned) return "The transaction failed. Please try again.";
  return cleaned.length > 220 ? cleaned.slice(0, 217) + "…" : cleaned;
}

export function isValidPubkey(value: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value.trim());
}

/** Parse a human token amount (up to 6 decimals) into base units. Returns null if invalid. */
export function parseUnits(value: string, decimals = 6): bigint | null {
  const v = value.trim().replace(/,/g, "");
  if (!/^\d+(\.\d+)?$/.test(v)) return null;
  const [whole, frac = ""] = v.split(".");
  if (frac.length > decimals) return null;
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt((frac + "0".repeat(decimals)).slice(0, decimals) || "0");
}
