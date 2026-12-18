"use client";

import React, { useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { AnchorProvider } from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import { FutureProtocolClient } from "@future-protocol/sdk";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Shield,
  ShieldCheck,
  ArrowLeft,
  ArrowRight,
  Check,
  Wallet,
  Clock,
  Timer,
  KeyRound,
} from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { CopyAddress } from "@/components/CopyAddress";
import Link from "next/link";
import { explorerTxUrl, PROGRAM_IDS, shortAddr } from "@/lib/api";
import { humanTxError, isValidPubkey } from "@/lib/txErrors";
import { DEVNET_COLLATERAL_MINT } from "@/components/DevnetHelper";
import { useNetwork } from "@/components/WalletContextProvider";

type TxState = "idle" | "awaiting_approval" | "submitted" | "confirming" | "confirmed" | "failed";

const STEPS = [
  "Asset Type",
  "Define Asset",
  "Conditions",
  "Outcome Branches",
  "Settlement",
  "Collateral",
  "Review Terms",
  "Submit Onchain",
];


const inputCls = "field mt-2";

const STEP_HINTS = [
  "Choose backed or conditional",
  "Name, symbol, and supply",
  "What triggers settlement",
  "Success and failure outcomes",
  "Expiry and payout",
  "Vault deposit requirements",
  "Check everything before signing",
  "Sign with your wallet",
];

function SummaryRow({ label, value, mono = false }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <dt className="shrink-0 text-[12.5px] text-slate">{label}</dt>
      <dd className={"min-w-0 break-words text-right text-[12.5px] text-white " + (mono ? "font-mono tabular-nums" : "font-medium")}>
        {value}
      </dd>
    </div>
  );
}

export default function CreateAssetPage() {
  const { connection } = useConnection();
  const wallet = useWallet();
  const { network } = useNetwork();

  const [step, setStep] = useState(1);
  const [assetType, setAssetType] = useState<"backed" | "conditional">("backed");
  const [seriesId, setSeriesId] = useState("");
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [totalSupply, setTotalSupply] = useState("1000");
  const [transferable, setTransferable] = useState(true);
  const [collateralMint, setCollateralMint] = useState("");
  const [operator, setOperator] = useState<"slotReached" | "timestampReached" | "oracleVerified">("slotReached");
  const [targetSlot, setTargetSlot] = useState("");
  const [targetTimestamp, setTargetTimestamp] = useState("");
  const [oracleAuthority, setOracleAuthority] = useState("");
  const [expirySlotsAhead, setExpirySlotsAhead] = useState("50000");
  const [expirationPolicy, setExpirationPolicy] = useState<"refund" | "expireVoid">("refund");
  const [payoutBps, setPayoutBps] = useState("10000");
  const [collateralConfirmed, setCollateralConfirmed] = useState(false);

  const [txState, setTxState] = useState<TxState>("idle");
  const [txSig, setTxSig] = useState<string | null>(null);
  const [createdSeriesPda, setCreatedSeriesPda] = useState<string | null>(null);
  const [txError, setTxError] = useState<string | null>(null);

  async function handleSubmitOnchain() {
    if (!wallet.publicKey || !wallet.signTransaction || !wallet.signAllTransactions) {
      setTxError("Connect Phantom or Solflare before submitting.");
      setTxState("failed");
      return;
    }
    const id = seriesId.trim().toLowerCase();
    if (!/^[a-z0-9-]{3,64}$/.test(id)) {
      setTxError("Series ID must be 3–64 characters using lowercase letters, numbers, and hyphens.");
      setTxState("failed");
      setStep(2);
      return;
    }
    if (!name.trim() || name.trim().length > 64 || !symbol.trim() || symbol.trim().length > 16) {
      setTxError("Enter a name (up to 64 characters) and a symbol (up to 16 characters).");
      setTxState("failed");
      setStep(2);
      return;
    }
    if (!(Number(totalSupply) > 0)) {
      setTxError("Total supply must be greater than zero.");
      setTxState("failed");
      setStep(2);
      return;
    }
    if (assetType === "backed" && !isValidPubkey(collateralMint)) {
      setTxError("Enter a valid SPL collateral mint address. You can copy the Devnet test mint from the Devnet setup bar.");
      setTxState("failed");
      setStep(6);
      return;
    }
    if (operator === "oracleVerified" && !isValidPubkey(oracleAuthority)) {
      setTxError("Enter a valid oracle authority public key.");
      setTxState("failed");
      setStep(3);
      return;
    }
    if (assetType === "backed" && !collateralConfirmed) {
      setTxError("Backed assets require acknowledging the 100% vault collateral deposit prior to activation.");
      setTxState("failed");
      return;
    }

    try {
      setTxError(null);
      setTxState("awaiting_approval");

      const provider = new AnchorProvider(
        connection,
        {
          publicKey: wallet.publicKey,
          signTransaction: wallet.signTransaction,
          signAllTransactions: wallet.signAllTransactions,
        },
        { commitment: "confirmed" }
      );

      const client = new FutureProtocolClient(provider, {
        coreProgramId: new PublicKey(PROGRAM_IDS.core),
        vaultProgramId: new PublicKey(PROGRAM_IDS.vault),
        registryProgramId: new PublicKey(PROGRAM_IDS.registry),
      });

      const lamports = await connection.getBalance(wallet.publicKey, "confirmed");
      if (lamports < 20_000_000) {
        setTxError(
          "This wallet has less than 0.02 Devnet SOL, which isn't enough for fees and account rent. Use “Request 1 Devnet SOL” in the Devnet bar above."
        );
        setTxState("failed");
        return;
      }

      const currentSlot = await connection.getSlot();
      const rawSupply = BigInt(Math.floor(Number(totalSupply || "0") * 1_000_000));
      const expirySlot = BigInt(currentSlot + Number(expirySlotsAhead || "50000"));
      const mintPubkey =
        assetType === "backed" && collateralMint.trim()
          ? new PublicKey(collateralMint.trim())
          : PublicKey.default;

      const conditionNode =
        operator === "slotReached"
          ? { operator, targetSlot: BigInt(targetSlot || String(currentSlot + 200)) }
          : operator === "timestampReached"
            ? { operator, targetTimestamp: BigInt(targetTimestamp || String(Math.floor(Date.now() / 1000) + 3600)) }
            : { operator, oracleAuthority: new PublicKey(oracleAuthority.trim()) };

      const { signature, seriesPda } = await client.createSeries({
        seriesId: seriesId.trim().toLowerCase(),
        name: name.trim(),
        symbol: symbol.trim().toUpperCase(),
        assetType,
        riskClassification: assetType === "backed" ? "fullyCollateralized" : "issuerDependent",
        transferable,
        collateralMint: mintPubkey,
        totalSupply: rawSupply,
        expirySlot,
        expirationPolicy: assetType === "backed" ? "refund" : expirationPolicy,
        combinator: "and",
        conditions: [conditionNode],
      });

      setTxState("confirming");
      setTxSig(signature);
      setCreatedSeriesPda(seriesPda.toBase58());
      setTxState("confirmed");
    } catch (err: any) {
      setTxError(humanTxError(err));
      setTxState("failed");
    }
  }

  const busy = txState === "awaiting_approval" || txState === "submitted" || txState === "confirming";
  const operatorLabel =
    operator === "slotReached" ? "Slot reached" : operator === "timestampReached" ? "Timestamp reached" : "Oracle verified";
  const payoutPct = Number.isFinite(Number(payoutBps)) ? (Number(payoutBps) / 100).toString() : "—";

  const summary = (
    <dl className="divide-y divide-white/[0.05]">
      <SummaryRow
        label="Class"
        value={
          <span className={assetType === "backed" ? "text-emerald-300" : "text-amber-300"}>
            {assetType === "backed" ? "Backed" : "Conditional"}
          </span>
        }
      />
      <SummaryRow label="Series ID" value={seriesId || "—"} mono />
      <SummaryRow label="Name" value={name || "—"} />
      <SummaryRow label="Symbol" value={symbol ? symbol.toUpperCase() : "—"} mono />
      <SummaryRow label="Total supply" value={Number(totalSupply || 0).toLocaleString("en-US")} mono />
      <SummaryRow label="Transferable" value={transferable ? "Yes" : "No"} />
      <SummaryRow label="Condition" value={operatorLabel} />
      <SummaryRow
        label="Expiry"
        value={(Number(expirySlotsAhead || 0)).toLocaleString("en-US") + " slots"}
        mono
      />
      <SummaryRow label="Success payout" value={payoutPct + "%"} mono />
      <SummaryRow
        label="On expiry"
        value={assetType === "backed" || expirationPolicy === "refund" ? "Refund" : "Expire void"}
      />
      {assetType === "backed" && (
        <SummaryRow label="Collateral mint" value={collateralMint ? shortAddr(collateralMint.trim()) : "Not set"} mono />
      )}
    </dl>
  );

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Issuance"
        title="Create a Future Asset"
        description="Set up an FSA-1 series in eight steps. Nothing is written onchain until you sign the final transaction."
      />

      {/* Mobile progress */}
      <div className="card p-4 lg:hidden">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-lavender">
              Step {step} of {STEPS.length}
            </p>
            <p className="mt-1 text-base font-semibold text-white">{STEPS[step - 1]}</p>
          </div>
          <span className="font-mono text-xs tabular-nums text-slate">
            {Math.round((step / STEPS.length) * 100)}%
          </span>
        </div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
          <div
            className="h-full rounded-full bg-[#e6e8ec] transition-all duration-300"
            style={{ width: (step / STEPS.length) * 100 + "%" }}
          />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Desktop step rail */}
        <aside className="hidden lg:col-span-3 lg:block">
          <ol className="card sticky top-24 space-y-1 p-3">
            {STEPS.map((label, i) => {
              const n = i + 1;
              const done = n < step;
              const current = n === step;
              return (
                <li key={label}>
                  <button
                    type="button"
                    onClick={() => setStep(n)}
                    className={
                      "flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left transition " +
                      (current ? "bg-lavender/10" : "hover:bg-white/[0.04]")
                    }
                  >
                    <span
                      className={
                        "grid h-7 w-7 shrink-0 place-items-center rounded-full border font-mono text-[11px] " +
                        (done
                          ? "border-lavender/40 bg-lavender text-white"
                          : current
                            ? "border-lavender bg-lavender/15 text-lavender"
                            : "border-white/[0.1] text-slate")
                      }
                    >
                      {done ? <Check className="h-3.5 w-3.5" /> : n}
                    </span>
                    <span className="min-w-0">
                      <span className={"block text-[13px] font-medium " + (current || done ? "text-white" : "text-slate")}>
                        {label}
                      </span>
                      <span className="block truncate text-[11.5px] text-slate/80">{STEP_HINTS[i]}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </aside>

        {/* Step content */}
        <div className="lg:col-span-6">
          <div className="card p-5 sm:p-7">
            <div className="mb-6 hidden items-center justify-between border-b border-line pb-5 lg:flex">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-lavender">
                  Step {step} of {STEPS.length}
                </p>
                <h2 className="mt-1 text-xl font-semibold text-white">{STEPS[step - 1]}</h2>
              </div>
              <span className="font-mono text-xs tabular-nums text-slate">
                {Math.round((step / STEPS.length) * 100)}%
              </span>
            </div>

            {step === 1 && (
              <div className="space-y-3">
                <p className="text-sm text-slate">Pick the asset class. This decides how the series is backed.</p>
                <button
                  type="button"
                  onClick={() => setAssetType("backed")}
                  className={
                    "w-full rounded-md border p-4 text-left transition sm:p-5 " +
                    (assetType === "backed"
                      ? "border-lavender/70 bg-lavender/[0.08] shadow-glow"
                      : "border-line bg-panel/50 hover:border-white/20")
                  }
                >
                  <div className="flex items-start gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md border border-emerald-400/25 bg-emerald-400/10 text-emerald-300">
                      <Shield className="h-[18px] w-[18px]" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[15px] font-semibold text-white">Backed Future Asset</p>
                        <span
                          className={
                            "grid h-5 w-5 shrink-0 place-items-center rounded-full border " +
                            (assetType === "backed" ? "border-lavender bg-lavender text-white" : "border-white/20")
                          }
                        >
                          {assetType === "backed" && <Check className="h-3 w-3" />}
                        </span>
                      </div>
                      <p className="mt-0.5 font-mono text-[11px] uppercase tracking-[0.14em] text-emerald-300">
                        Type A · Fully collateralized
                      </p>
                      <p className="mt-2 text-[13px] leading-relaxed text-slate">
                        100% of collateral sits in a program-controlled vault before activation, with
                        deterministic redemption and refund paths.
                      </p>
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setAssetType("conditional")}
                  className={
                    "w-full rounded-md border p-4 text-left transition sm:p-5 " +
                    (assetType === "conditional"
                      ? "border-lavender/70 bg-lavender/[0.08] shadow-glow"
                      : "border-line bg-panel/50 hover:border-white/20")
                  }
                >
                  <div className="flex items-start gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md border border-amber-400/25 bg-amber-400/10 text-amber-300">
                      <AlertTriangle className="h-[18px] w-[18px]" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[15px] font-semibold text-white">Conditional Future Asset</p>
                        <span
                          className={
                            "grid h-5 w-5 shrink-0 place-items-center rounded-full border " +
                            (assetType === "conditional" ? "border-lavender bg-lavender text-white" : "border-white/20")
                          }
                        >
                          {assetType === "conditional" && <Check className="h-3 w-3" />}
                        </span>
                      </div>
                      <p className="mt-0.5 font-mono text-[11px] uppercase tracking-[0.14em] text-amber-300">
                        Type B · Issuer-dependent
                      </p>
                      <p className="mt-2 text-[13px] leading-relaxed text-slate">
                        An uncollateralized future allocation, membership, or access right. It&apos;s always
                        labeled issuer-dependent and never shown as guaranteed collateral.
                      </p>
                    </div>
                  </div>
                </button>
              </div>
            )}

            {step === 2 && (
              <div className="grid gap-5 sm:grid-cols-2">
                <label className="block">
                  <span className="label">Series ID</span>
                  <input
                    value={seriesId}
                    onChange={(e) => setSeriesId(e.target.value)}
                    placeholder="usdc-q2-2027"
                    className={inputCls + " font-mono"}
                  />
                  <span className="mt-1.5 block text-[11.5px] text-slate">Lowercase slug, unique per issuer.</span>
                </label>
                <label className="block">
                  <span className="label">Symbol</span>
                  <input
                    value={symbol}
                    onChange={(e) => setSymbol(e.target.value)}
                    placeholder="fUSDC"
                    maxLength={16}
                    className={inputCls + " font-mono"}
                  />
                  <span className="mt-1.5 block text-[11.5px] text-slate">Up to 16 characters.</span>
                </label>
                <label className="block sm:col-span-2">
                  <span className="label">Asset name</span>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Q2 2027 Collateralized Settlement Claim"
                    className={inputCls}
                  />
                </label>
                <label className="block">
                  <span className="label">Total supply</span>
                  <input
                    type="number"
                    min="0"
                    value={totalSupply}
                    onChange={(e) => setTotalSupply(e.target.value)}
                    className={inputCls + " font-mono"}
                  />
                  <span className="mt-1.5 block text-[11.5px] text-slate">Units, stored with 6 decimals.</span>
                </label>
                <label className="flex cursor-pointer items-start gap-3 rounded-md border border-line bg-panel/50 p-3.5 sm:mt-7">
                  <input
                    type="checkbox"
                    checked={transferable}
                    onChange={(e) => setTransferable(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span className="text-[13px] leading-snug text-silver">
                    Transferable
                    <span className="block text-[11.5px] text-slate">Claims can move between wallets before settlement.</span>
                  </span>
                </label>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-5">
                <p className="text-sm text-slate">Choose what has to happen for the series to settle.</p>
                <div className="grid gap-2.5">
                  {(
                    [
                      ["slotReached", Clock, "Slot reached", "Settles once Solana passes a target slot."],
                      ["timestampReached", Timer, "Timestamp reached", "Settles once a Unix timestamp passes."],
                      ["oracleVerified", KeyRound, "Oracle verified", "Settles on an attestation from a trusted authority."],
                    ] as const
                  ).map(([val, Icon, title, desc]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setOperator(val)}
                      className={
                        "flex items-center gap-3 rounded-md border p-3.5 text-left transition " +
                        (operator === val
                          ? "border-lavender/70 bg-lavender/[0.08]"
                          : "border-line bg-panel/50 hover:border-white/20")
                      }
                    >
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-line bg-obsidian/60 text-lavender">
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-white">{title}</span>
                        <span className="block text-[12px] text-slate">{desc}</span>
                      </span>
                      <span
                        className={
                          "grid h-5 w-5 shrink-0 place-items-center rounded-full border " +
                          (operator === val ? "border-lavender bg-lavender text-white" : "border-white/20")
                        }
                      >
                        {operator === val && <Check className="h-3 w-3" />}
                      </span>
                    </button>
                  ))}
                </div>
                {operator === "slotReached" && (
                  <label className="block">
                    <span className="label">Target slot</span>
                    <input
                      value={targetSlot}
                      onChange={(e) => setTargetSlot(e.target.value)}
                      inputMode="numeric"
                      placeholder="Leave blank for current slot + 200"
                      className={inputCls + " font-mono"}
                    />
                  </label>
                )}
                {operator === "timestampReached" && (
                  <label className="block">
                    <span className="label">Target timestamp</span>
                    <input
                      value={targetTimestamp}
                      onChange={(e) => setTargetTimestamp(e.target.value)}
                      inputMode="numeric"
                      placeholder="Unix timestamp in seconds"
                      className={inputCls + " font-mono"}
                    />
                  </label>
                )}
                {operator === "oracleVerified" && (
                  <label className="block">
                    <span className="label">Oracle authority</span>
                    <input
                      value={oracleAuthority}
                      onChange={(e) => setOracleAuthority(e.target.value)}
                      placeholder="Trusted oracle authority public key (base58)"
                      className={inputCls + " font-mono"}
                    />
                  </label>
                )}
              </div>
            )}

            {step === 4 && (
              <div className="space-y-4">
                <p className="text-sm text-slate">
                  Branches lock permanently when the series activates. These are the defaults for this series:
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-md border border-emerald-400/20 bg-emerald-400/[0.05] p-4">
                    <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-emerald-300">Branch 0 · Success</p>
                    <p className="mt-3 text-sm font-medium text-white">
                      {assetType === "backed" ? "Redeem collateral" : "Redeem right"}
                    </p>
                    <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-white">{payoutPct}%</p>
                    <p className="text-[12px] text-slate">of the configured payout</p>
                  </div>
                  <div className="rounded-md border border-amber-400/20 bg-amber-400/[0.05] p-4">
                    <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-amber-300">Branch 1 · Failure</p>
                    <p className="mt-3 text-sm font-medium text-white">
                      {assetType === "backed" ? "Refund collateral" : "Expire void"}
                    </p>
                    <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-white">
                      {assetType === "backed" ? "100%" : "0%"}
                    </p>
                    <p className="text-[12px] text-slate">
                      {assetType === "backed" ? "returned to holders" : "no collateral to return"}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {step === 5 && (
              <div className="grid gap-5 sm:grid-cols-2">
                <label className="block">
                  <span className="label">Expiry</span>
                  <input
                    value={expirySlotsAhead}
                    onChange={(e) => setExpirySlotsAhead(e.target.value)}
                    inputMode="numeric"
                    className={inputCls + " font-mono"}
                  />
                  <span className="mt-1.5 block text-[11.5px] text-slate">Slots after the current slot.</span>
                </label>
                <label className="block">
                  <span className="label">Success payout</span>
                  <input
                    value={payoutBps}
                    onChange={(e) => setPayoutBps(e.target.value)}
                    inputMode="numeric"
                    className={inputCls + " font-mono"}
                  />
                  <span className="mt-1.5 block text-[11.5px] text-slate">Basis points. 10000 = 100%.</span>
                </label>
                {assetType === "conditional" && (
                  <label className="block sm:col-span-2">
                    <span className="label">If the series expires unresolved</span>
                    <select
                      value={expirationPolicy}
                      onChange={(e) => setExpirationPolicy(e.target.value as "refund" | "expireVoid")}
                      className={inputCls}
                    >
                      <option value="refund">Refund</option>
                      <option value="expireVoid">Expire void</option>
                    </select>
                  </label>
                )}
              </div>
            )}

            {step === 6 && (
              <div className="space-y-4">
                {assetType === "backed" ? (
                  <>
                    <label className="block">
                      <span className="label">SPL collateral mint</span>
                      <input
                        value={collateralMint}
                        onChange={(e) => setCollateralMint(e.target.value)}
                        placeholder="Base58 SPL token mint address, e.g. USDC"
                        className={inputCls + " font-mono"}
                      />
                      <button
                        type="button"
                        onClick={() => setCollateralMint(DEVNET_COLLATERAL_MINT)}
                        className="mt-2 text-[12px] text-slate underline hover:text-white"
                      >
                        Use the Devnet test collateral mint
                      </button>
                    </label>
                    <label className="flex cursor-pointer items-start gap-3 rounded-md border border-emerald-400/20 bg-emerald-400/[0.05] p-4">
                      <input
                        type="checkbox"
                        checked={collateralConfirmed}
                        onChange={(e) => setCollateralConfirmed(e.target.checked)}
                        className="mt-0.5"
                      />
                      <span className="text-[13px] leading-relaxed text-silver">
                        I understand this series starts in DRAFT, and future_core rejects activation until
                        100% of the total supply&apos;s collateral is deposited into the series vault PDA.
                      </span>
                    </label>
                  </>
                ) : (
                  <div className="rounded-md border border-amber-400/25 bg-amber-400/[0.07] p-5">
                    <div className="flex items-center gap-2 text-sm font-semibold text-amber-200">
                      <AlertTriangle className="h-4 w-4" />
                      Uncollateralized conditional asset
                    </div>
                    <p className="mt-2 text-[13px] leading-relaxed text-amber-100/80">
                      This series holds no onchain collateral. Holders rely on the issuer to honor the
                      stated right at settlement, and it&apos;s labeled ISSUER_DEPENDENT everywhere.
                    </p>
                  </div>
                )}
              </div>
            )}

            {step === 7 && (
              <div className="space-y-4">
                <p className="text-sm text-slate">Review the terms. Active series terms can&apos;t be changed later.</p>
                <div className="rounded-md border border-line bg-panel/50 px-4 py-1.5">{summary}</div>
              </div>
            )}

            {step === 8 && (
              <div className="space-y-5">
                <div className="flex items-start gap-3 rounded-md border border-line bg-panel/50 p-4">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md border border-lavender/20 bg-lavender/10 text-lavender">
                    <Wallet className="h-[18px] w-[18px]" />
                  </span>
                  <div className="min-w-0 text-[13px] leading-relaxed text-slate">
                    <p className="text-sm font-medium text-white">
                      {wallet.publicKey ? "Wallet connected" : "Connect your wallet"}
                    </p>
                    {wallet.publicKey ? (
                      <p className="font-mono">{shortAddr(wallet.publicKey.toBase58())}</p>
                    ) : (
                      <p>Use the wallet button in the top bar to connect Phantom or Solflare.</p>
                    )}
                    <p className="mt-1">
                      Signing sends a real Solana transaction to future_core. Your private keys never leave
                      your wallet.
                    </p>
                  </div>
                </div>

                <div className="rounded-md border border-line bg-obsidian/60 px-3 py-2">
                  <p className="px-0 font-mono text-[10.5px] uppercase tracking-[0.16em] text-slate">Program</p>
                  <p className="break-all font-mono text-xs text-lavender">{PROGRAM_IDS.core}</p>
                </div>

                <button type="button" onClick={handleSubmitOnchain} disabled={busy} className="btn-accent w-full">
                  {txState === "awaiting_approval"
                    ? "Awaiting wallet approval…"
                    : txState === "submitted"
                      ? "Transaction submitted…"
                      : txState === "confirming"
                        ? "Confirming onchain…"
                        : "Create FSA-1 series onchain"}
                </button>

                {txState === "confirmed" && txSig && (
                  <div className="space-y-3 rounded-md border border-emerald-400/25 bg-emerald-400/[0.07] p-4">
                    <div className="flex items-center gap-2 text-sm font-medium text-emerald-200">
                      <CheckCircle2 className="h-4 w-4" />
                      Confirmed onchain
                    </div>
                    {createdSeriesPda && <CopyAddress label="Series" value={createdSeriesPda} />}
                    <a
                      href={explorerTxUrl(txSig, network)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[13px] text-white underline"
                    >
                      View on Solana Explorer <ExternalLink className="h-3 w-3" />
                    </a>
                    {createdSeriesPda && (
                      <Link
                        href={"/assets/" + createdSeriesPda}
                        className="btn-secondary btn-sm"
                      >
                        Continue setup: vault, branches, activation, minting <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    )}
                    <p className="text-[12px] text-slate">
                      New series start in DRAFT and appear in Explore once the indexer syncs, usually within a minute.
                    </p>
                  </div>
                )}

                {txState === "failed" && txError && (
                  <div className="break-words rounded-md border border-red-400/25 bg-red-400/[0.07] p-4 text-[13px] text-red-100">
                    {txError}
                  </div>
                )}
              </div>
            )}

            <div className="mt-7 flex items-center justify-between gap-3 border-t border-line pt-5">
              <button
                type="button"
                disabled={step === 1}
                onClick={() => setStep((s) => Math.max(1, s - 1))}
                className="btn-secondary btn-sm"
              >
                <ArrowLeft className="h-4 w-4" /> Back
              </button>
              {step < STEPS.length ? (
                <button type="button" onClick={() => setStep((s) => Math.min(STEPS.length, s + 1))} className="btn-primary btn-sm">
                  Continue <ArrowRight className="h-4 w-4" />
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs text-slate">
                  <ShieldCheck className="h-4 w-4 text-emerald-300" /> Final step
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Live preview */}
        <aside className="lg:col-span-3">
          <div className="card sticky top-24 overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-4 py-3.5">
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-slate">Live preview</p>
              <span
                className={
                  "rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] " +
                  (assetType === "backed"
                    ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-300"
                    : "border-amber-400/25 bg-amber-400/10 text-amber-300")
                }
              >
                {assetType === "backed" ? "Backed" : "Conditional"}
              </span>
            </div>
            <div className="px-4 py-4">
              <div className="flex items-center gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-md border border-lavender/20 bg-lavender/10 font-mono text-[11px] font-semibold text-lavender">
                  {(symbol || "FSA").slice(0, 4).toUpperCase()}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-semibold text-white">{name || "Untitled series"}</p>
                  <p className="truncate font-mono text-[11.5px] text-slate">{seriesId || "series-id"}</p>
                </div>
              </div>
              <div className="mt-3">{summary}</div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
