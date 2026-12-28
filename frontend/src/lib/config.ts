import { FUTURE_LAUNCHPAD_PROGRAM_ID } from "@future/shared";

export type Network = "devnet" | "mainnet-beta" | "localnet";

export function parseNetwork(v: string | undefined): Network {
  if (v === "mainnet-beta" || v === "mainnet") return "mainnet-beta";
  if (v === "localnet") return "localnet";
  return "devnet";
}

const DEFAULT_RPC: Record<Network, string> = {
  devnet: "https://api.devnet.solana.com",
  "mainnet-beta": "https://api.mainnet-beta.solana.com",
  localnet: "http://127.0.0.1:8899",
};

const network = parseNetwork(process.env.NEXT_PUBLIC_SOLANA_NETWORK || process.env.NEXT_PUBLIC_SOLANA_CLUSTER);

export const config = {
  network,
  rpcUrl: process.env.NEXT_PUBLIC_SOLANA_RPC_URL || DEFAULT_RPC[network],
  backendUrl: (process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:4000").replace(/\/$/, ""),
  programId: process.env.NEXT_PUBLIC_FUTURE_LAUNCHPAD_PROGRAM_ID || process.env.NEXT_PUBLIC_PROGRAM_ID || FUTURE_LAUNCHPAD_PROGRAM_ID,
};

export const NETWORK_LABEL: Record<Network, string> = { devnet: "Devnet", "mainnet-beta": "Mainnet", localnet: "Localnet" };

export const GENESIS: Record<string, Network> = {
  EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG: "devnet",
  "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d": "mainnet-beta",
};

export function networkFromGenesis(hash: string): Network {
  return GENESIS[hash] ?? "localnet";
}

export function explorerUrl(kind: "tx" | "address", value: string, net: Network = config.network, rpc = config.rpcUrl) {
  const q = net === "mainnet-beta" ? "" : net === "localnet" ? `?cluster=custom&customUrl=${encodeURIComponent(rpc)}` : `?cluster=${net}`;
  return `https://explorer.solana.com/${kind}/${value}${q}`;
}

export function dexUrl(destination: "Meteora" | "Raydium", pool: string, mint: string, net: Network = config.network) {
  if (destination === "Meteora") return net === "mainnet-beta" ? `https://app.meteora.ag/dammv2/${pool}` : explorerUrl("address", pool, net);
  const cluster = net === "mainnet-beta" ? "" : "&cluster=devnet";
  return `https://raydium.io/swap/?inputMint=sol&outputMint=${mint}${cluster}`;
}
