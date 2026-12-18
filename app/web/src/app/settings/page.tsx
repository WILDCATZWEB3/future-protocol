"use client";

import React, { useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { Wallet, Globe, Bell, LogOut } from "lucide-react";
import { useNetwork } from "@/components/WalletContextProvider";
import { PageHeader } from "@/components/PageHeader";
import { CopyAddress } from "@/components/CopyAddress";
import { StatusBadge } from "@/components/StatusBadge";

function Section({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: React.ElementType;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="card p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-lavender/20 bg-lavender/10 text-lavender">
          <Icon className="h-[18px] w-[18px]" />
        </span>
        <div>
          <h2 className="text-base font-semibold text-white">{title}</h2>
          {description && <p className="mt-0.5 text-[13px] text-slate">{description}</p>}
        </div>
      </div>
      <div className="mt-5 space-y-4">{children}</div>
    </section>
  );
}

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-white/[0.06] bg-panel/40 px-4 py-3">
      <span className="text-[13px] leading-snug text-silver">{label}</span>
      <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="relative h-6 w-11 shrink-0 rounded-full bg-white/[0.1] transition peer-checked:bg-lavender-deep after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition peer-checked:after:translate-x-5" />
    </label>
  );
}

export default function SettingsPage() {
  const { publicKey, disconnect, wallet } = useWallet();
  const { network, rpcUrl, setNetwork } = useNetwork();
  const [commitment, setCommitment] = useState("confirmed");
  const [notifySettlement, setNotifySettlement] = useState(true);
  const [notifyExpiry, setNotifyExpiry] = useState(true);

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <PageHeader
        eyebrow="Preferences"
        title="Settings"
        description="Manage your wallet session, Solana network, and transaction preferences."
      />

      <Section icon={Wallet} title="Connected wallet" description="Your signing wallet for onchain actions.">
        {publicKey ? (
          <>
            <div className="flex items-center gap-2">
              <StatusBadge tone="emerald" dot>{wallet?.adapter.name ?? "Connected"}</StatusBadge>
            </div>
            <CopyAddress value={publicKey.toBase58()} />
            <button
              type="button"
              onClick={() => disconnect()}
              className="btn btn-sm border border-red-400/30 bg-red-400/10 text-red-200 hover:bg-red-400/20"
            >
              <LogOut className="h-4 w-4" /> Disconnect wallet
            </button>
          </>
        ) : (
          <p className="rounded-xl border border-dashed border-white/[0.1] px-4 py-4 text-[13px] text-slate">
            No wallet connected. Use the wallet button in the top bar to connect Phantom or Solflare.
          </p>
        )}
      </Section>

      <Section icon={Globe} title="Network and RPC" description="Choose which Solana cluster the app talks to.">
        <label className="block">
          <span className="label">Cluster</span>
          <select value={network} onChange={(e) => setNetwork(e.target.value)} className="field mt-2">
            <option value="devnet">Solana Devnet</option>
            <option value="localnet">Local validator (127.0.0.1:8899)</option>
            <option value="testnet">Solana Testnet</option>
          </select>
        </label>
        <p className="break-all font-mono text-xs text-slate">Active RPC: {rpcUrl}</p>
      </Section>

      <Section icon={Bell} title="Transactions and notifications" description="Confirmation level and in-app alerts.">
        <label className="block">
          <span className="label">Commitment</span>
          <select value={commitment} onChange={(e) => setCommitment(e.target.value)} className="field mt-2">
            <option value="confirmed">Confirmed (recommended)</option>
            <option value="finalized">Finalized</option>
          </select>
        </label>
        <Toggle
          checked={notifySettlement}
          onChange={setNotifySettlement}
          label="Notify me when a held claim's settlement branch resolves"
        />
        <Toggle
          checked={notifyExpiry}
          onChange={setNotifyExpiry}
          label="Notify me before a held series approaches its expiry slot"
        />
      </Section>
    </div>
  );
}
