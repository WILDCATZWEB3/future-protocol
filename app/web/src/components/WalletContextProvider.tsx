"use client";

import React, { useMemo, createContext, useContext, useState } from "react";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom";
import { SolflareWalletAdapter } from "@solana/wallet-adapter-solflare";
import "@solana/wallet-adapter-react-ui/styles.css";
import { SOLANA_NETWORK, SOLANA_RPC_URL } from "@/lib/api";

interface NetworkContextValue {
  network: string;
  rpcUrl: string;
  setNetwork: (net: string) => void;
}

const NetworkContext = createContext<NetworkContextValue>({
  network: SOLANA_NETWORK,
  rpcUrl: SOLANA_RPC_URL,
  setNetwork: () => {},
});

export function useNetwork() {
  return useContext(NetworkContext);
}

const RPC_BY_NETWORK: Record<string, string> = {
  devnet: process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.devnet.solana.com",
  localnet: "http://127.0.0.1:8899",
  testnet: "https://api.testnet.solana.com",
};

export function WalletContextProvider({ children }: { children: React.ReactNode }) {
  const [network, setNetworkState] = useState<string>(SOLANA_NETWORK);
  const rpcUrl = RPC_BY_NETWORK[network] ?? SOLANA_RPC_URL;

  const wallets = useMemo(
    () => [new PhantomWalletAdapter(), new SolflareWalletAdapter()],
    []
  );

  return (
    <NetworkContext.Provider value={{ network, rpcUrl, setNetwork: setNetworkState }}>
      <ConnectionProvider endpoint={rpcUrl}>
        <WalletProvider wallets={wallets} autoConnect>
          <WalletModalProvider>{children}</WalletModalProvider>
        </WalletProvider>
      </ConnectionProvider>
    </NetworkContext.Provider>
  );
}
