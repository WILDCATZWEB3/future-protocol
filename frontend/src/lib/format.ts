export const SOL_DECIMALS = 9;

export function toBig(v: string | number | bigint | null | undefined): bigint {
  if (v === null || v === undefined || v === "") return 0n;
  if (typeof v === "bigint") return v;
  if (typeof v === "number") return BigInt(Math.trunc(v));
  return BigInt(v.split(".")[0]);
}

/** Parses a user-entered decimal amount into base units. Returns null when invalid. */
export function parseUnits(input: string, decimals: number): bigint | null {
  const s = input.trim().replace(/,/g, "");
  if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  if (frac.length > decimals && /[1-9]/.test(frac.slice(decimals))) return null;
  const f = frac.slice(0, decimals).padEnd(decimals, "0");
  return BigInt(whole || "0") * 10n ** BigInt(decimals) + BigInt(f || "0");
}

/** Exact decimal representation of base units. */
export function unitsToString(v: string | number | bigint, decimals: number): string {
  const n = toBig(v);
  const neg = n < 0n;
  const a = neg ? -n : n;
  const base = 10n ** BigInt(decimals);
  const whole = (a / base).toString();
  const frac = decimals ? (a % base).toString().padStart(decimals, "0").replace(/0+$/, "") : "";
  return (neg ? "-" : "") + whole + (frac ? "." + frac : "");
}

export function unitsToNumber(v: string | number | bigint | null | undefined, decimals: number): number {
  return Number(unitsToString(toBig(v), decimals));
}

export const lamportsToSol = (v: string | number | bigint | null | undefined) => unitsToNumber(v, SOL_DECIMALS);

export function compact(n: number, digits = 2): string {
  if (!Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  if (abs >= 1e12) return (n / 1e12).toFixed(digits) + "T";
  if (abs >= 1e9) return (n / 1e9).toFixed(digits) + "B";
  if (abs >= 1e6) return (n / 1e6).toFixed(digits) + "M";
  if (abs >= 1e4) return (n / 1e3).toFixed(1) + "K";
  return n.toLocaleString("en-US", { maximumFractionDigits: abs >= 100 ? 1 : digits });
}

export function formatSol(v: string | number | bigint | null | undefined, opts: { unit?: boolean; digits?: number } = {}): string {
  const n = lamportsToSol(v);
  const abs = Math.abs(n);
  let s: string;
  if (abs === 0) s = "0";
  else if (opts.digits !== undefined) s = n.toLocaleString("en-US", { maximumFractionDigits: opts.digits });
  else if (abs >= 1e4) s = compact(n);
  else if (abs >= 1) s = n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  else if (abs >= 0.001) s = n.toLocaleString("en-US", { maximumFractionDigits: 4 });
  else s = n.toLocaleString("en-US", { maximumFractionDigits: 9 });
  return opts.unit === false ? s : s + " SOL";
}

export function formatTokens(v: string | number | bigint | null | undefined, decimals: number, exact = false): string {
  const n = unitsToNumber(v, decimals);
  if (exact) return n.toLocaleString("en-US", { maximumFractionDigits: Math.min(decimals, 4) });
  if (n > 0 && n < 0.01) return n.toLocaleString("en-US", { maximumFractionDigits: Math.min(decimals, 6) });
  return compact(n);
}

/** Small prices use significant digits. */
export function formatPrice(p: string | number | null | undefined): string {
  const n = Number(p ?? 0);
  if (!Number.isFinite(n) || n === 0) return "0";
  if (n >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 4 });
  if (n >= 0.0001) return n.toFixed(6).replace(/0+$/, "");
  const zeros = Math.floor(-Math.log10(n));
  return n.toFixed(Math.min(20, zeros + 4)).replace(/0+$/, "");
}

export function formatBps(bps: string | number | bigint | null | undefined): string {
  const n = Number(bps ?? 0) / 100;
  return (Number.isInteger(n) ? n.toString() : n.toFixed(2).replace(/0+$/, "")) + "%";
}

export function formatPct(n: number | null | undefined, signed = false): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  const s = Math.abs(n) < 0.01 && n !== 0 ? n.toFixed(4) : n.toFixed(2);
  return (signed && n > 0 ? "+" : "") + s + "%";
}

export function formatInt(n: number | string | null | undefined): string {
  return Number(n ?? 0).toLocaleString("en-US");
}

export function shortAddress(a: string, n = 4): string {
  return a.length <= n * 2 + 1 ? a : a.slice(0, n) + "…" + a.slice(-n);
}

export function timeAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "—";
  const s = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return s + "s ago";
  if (s < 3600) return Math.floor(s / 60) + "m ago";
  if (s < 86400) return Math.floor(s / 3600) + "h ago";
  if (s < 30 * 86400) return Math.floor(s / 86400) + "d ago";
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function safeUrl(u: string | null | undefined): string | null {
  if (!u) return null;
  try {
    const x = new URL(u);
    return x.protocol === "https:" || x.protocol === "http:" ? x.toString() : null;
  } catch { return null; }
}

export const isAddress = (v: string) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v);

export const plural = (n: number, word: string) => formatInt(n) + " " + word + (n === 1 ? "" : "s");
