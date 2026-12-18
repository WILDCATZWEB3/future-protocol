export const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api/v1";

export const SOLANA_NETWORK =
  process.env.NEXT_PUBLIC_SOLANA_NETWORK ?? "devnet";

export const SOLANA_RPC_URL =
  process.env.NEXT_PUBLIC_SOLANA_RPC_URL ?? "https://api.devnet.solana.com";

export const PROGRAM_IDS = {
  core: process.env.NEXT_PUBLIC_FUTURE_CORE_PROGRAM_ID ?? "3r5AajVLvu82sjEMCbqa96ZFZS2p7EZPuk33PrTTMFgR",
  vault: process.env.NEXT_PUBLIC_FUTURE_VAULT_PROGRAM_ID ?? "Efg3mSuzrYvzNwVtFK82pNi4K69XuHSVMERT2T1EYVrb",
  registry: process.env.NEXT_PUBLIC_FUTURE_REGISTRY_PROGRAM_ID ?? "82hGPm8XhBur7nYKAGkw4aNeUayKsutAKLGEz4k3xoC9",
};

export function explorerTxUrl(signature: string, network = SOLANA_NETWORK): string {
  const cluster = network === "mainnet-beta" ? "" : `?cluster=${network === "localnet" ? "custom&customUrl=http%3A%2F%2F127.0.0.1%3A8899" : network}`;
  return `https://explorer.solana.com/tx/${signature}${cluster}`;
}

export function explorerAccountUrl(address: string, network = SOLANA_NETWORK): string {
  const cluster = network === "mainnet-beta" ? "" : `?cluster=${network === "localnet" ? "custom&customUrl=http%3A%2F%2F127.0.0.1%3A8899" : network}`;
  return `https://explorer.solana.com/address/${address}${cluster}`;
}

export function shortAddr(addr?: string | null): string {
  if (!addr) return "—";
  if (addr.length <= 12) return addr;
  return `${addr.slice(0, 4)}…${addr.slice(-4)}`;
}

export function formatUnits(raw?: string | number | null, decimals = 6): string {
  if (raw === undefined || raw === null) return "0";
  const str = String(raw);
  if (!/^[0-9]+$/.test(str)) return str;
  const val = BigInt(str);
  const divisor = 10n ** BigInt(decimals);
  const whole = val / divisor;
  const frac = (val % divisor).toString().padStart(decimals, "0").slice(0, 2);
  return `${whole.toLocaleString("en-US")}.${frac}`;
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    cache: "no-store",
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `API request failed (${res.status})`);
  }
  return res.json();
}
