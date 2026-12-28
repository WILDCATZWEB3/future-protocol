/** Checks the browser-exposed Solana settings before a build. Returns a list of problems. */
export function checkPublicEnv(env: Record<string, string | undefined>): string[] {
  const problems: string[] = [];
  const known = ["devnet", "mainnet-beta", "mainnet", "localnet"];
  const norm = (v: string) => (v === "mainnet" ? "mainnet-beta" : v);
  const a = env.NEXT_PUBLIC_SOLANA_NETWORK || undefined;
  const b = env.NEXT_PUBLIC_SOLANA_CLUSTER || undefined;
  for (const [k, v] of [["NEXT_PUBLIC_SOLANA_NETWORK", a], ["NEXT_PUBLIC_SOLANA_CLUSTER", b]] as const) {
    if (v && !known.includes(v)) problems.push(`${k} must be one of ${known.join(", ")}`);
  }
  if (a && b && norm(a) !== norm(b)) problems.push("NEXT_PUBLIC_SOLANA_NETWORK and NEXT_PUBLIC_SOLANA_CLUSTER disagree");
  const p1 = env.NEXT_PUBLIC_FUTURE_LAUNCHPAD_PROGRAM_ID, p2 = env.NEXT_PUBLIC_PROGRAM_ID;
  if (p1 && p2 && p1 !== p2) problems.push("NEXT_PUBLIC_FUTURE_LAUNCHPAD_PROGRAM_ID and NEXT_PUBLIC_PROGRAM_ID disagree");
  const net = norm(a ?? b ?? "devnet");
  const rpc = env.NEXT_PUBLIC_SOLANA_RPC_URL;
  if (net === "mainnet-beta") {
    if (!rpc) problems.push("NEXT_PUBLIC_SOLANA_RPC_URL must be set for mainnet-beta");
    else if (/\b(devnet|testnet)\b/i.test(rpc)) problems.push("NEXT_PUBLIC_SOLANA_RPC_URL points at a test cluster while the network is mainnet-beta");
    else if (/^https:\/\/api\.mainnet-beta\.solana\.com\/?$/.test(rpc)) problems.push("The public mainnet RPC rejects browser traffic; use a dedicated NEXT_PUBLIC_SOLANA_RPC_URL");
    if (!env.NEXT_PUBLIC_BACKEND_URL) problems.push("NEXT_PUBLIC_BACKEND_URL must be set for mainnet-beta");
  }
  return problems;
}
