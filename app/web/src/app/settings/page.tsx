"use client";

import React, { useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useNetwork } from "@/components/WalletContextProvider";

export default function SettingsPage() {
  const { publicKey, disconnect } = useWallet();
  const { network, rpcUrl, setNetwork } = useNetwork();
  const [commitment, setCommitment] = useState("confirmed");
  const [notifySettlement, setNotifySettlement] = useState(true);
  const [notifyExpiry, setNotifyExpiry] = useState(true);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-white">Settings</h1>
        <p className="mt-1 text-sm text-silver/70">
          Wallet session, Solana network selection, and transaction preferences.
        </p>
      </div>

      <div className="rounded-xl border border-white/10 bg-surface p-6 space-y-4">
        <h2 className="text-sm font-semibold text-white">Connected Wallet</h2>
        <p className="font-mono text-xs text-silver break-all">
          {publicKey ? publicKey.toBase58() : "No wallet connected"}
        </p>
        {publicKey && (
          <button
            type="button"
            onClick={() => disconnect()}
            className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2 text-xs text-red-200 hover:bg-red-500/20"
          >
            Disconnect Wallet
          </button>
        )}
      </div>

      <div className="rounded-xl border border-white/10 bg-surface p-6 space-y-4">
        <h2 className="text-sm font-semibold text-white">Network & RPC</h2>
        <select
          value={network}
          onChange={(e) => setNetwork(e.target.value)}
          className="w-full rounded-lg border border-white/10 bg-panel px-3 py-2 text-xs text-white"
        >
          <option value="devnet">Solana Devnet</option>
          <option value="localnet">Local Validator (127.0.0.1:8899)</option>
          <option value="testnet">Solana Testnet</option>
        </select>
        <p className="font-mono text-xs text-silver/60">Active RPC: {rpcUrl}</p>
      </div>

      <div className="rounded-xl border border-white/10 bg-surface p-6 space-y-4">
        <h2 className="text-sm font-semibold text-white">Transaction & Notification Preferences</h2>
        <select
          value={commitment}
          onChange={(e) => setCommitment(e.target.value)}
          className="w-full rounded-lg border border-white/10 bg-panel px-3 py-2 text-xs text-white"
        >
          <option value="confirmed">Commitment: confirmed (recommended)</option>
          <option value="finalized">Commitment: finalized</option>
        </select>
        <label className="flex items-center gap-2 text-xs text-silver">
          <input
            type="checkbox"
            checked={notifySettlement}
            onChange={(e) => setNotifySettlement(e.target.checked)}
          />
          Notify when a held claim&apos;s settlement branch resolves
        </label>
        <label className="flex items-center gap-2 text-xs text-silver">
          <input
            type="checkbox"
            checked={notifyExpiry}
            onChange={(e) => setNotifyExpiry(e.target.checked)}
          />
          Notify before a held series approaches expiry slot
        </label>
      </div>
    </div>
  );
}
