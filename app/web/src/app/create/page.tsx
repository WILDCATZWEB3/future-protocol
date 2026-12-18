"use client";

import React, { useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { AnchorProvider } from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import { FutureProtocolClient } from "@future-protocol/sdk";
import { AlertTriangle, CheckCircle2, ExternalLink, Shield } from "lucide-react";
import { explorerTxUrl, PROGRAM_IDS } from "@/lib/api";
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

      setTxState("submitted");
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
      setTxError(err?.message ?? "Transaction failed or was rejected by wallet.");
      setTxState("failed");
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-white">Create Future Asset (FSA-1)</h1>
        <p className="mt-1 text-sm text-silver/70">
          Step {step} of 8 — {STEPS[step - 1]}
        </p>
      </div>

      {/* Progress Bar */}
      <div className="grid grid-cols-8 gap-1.5">
        {STEPS.map((label, i) => (
          <button
            key={label}
            type="button"
            onClick={() => setStep(i + 1)}
            className={`h-1.5 rounded-full transition ${
              i + 1 <= step ? "bg-lavender" : "bg-white/10"
            }`}
            title={label}
          />
        ))}
      </div>

      <div className="rounded-xl border border-white/10 bg-surface p-6 space-y-5">
        {step === 1 && (
          <div className="space-y-4">
            <h2 className="text-base font-medium text-white">1. Select Asset Class</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setAssetType("backed")}
                className={`rounded-xl border p-4 text-left transition ${
                  assetType === "backed"
                    ? "border-lavender bg-lavender/10"
                    : "border-white/10 bg-panel hover:border-white/25"
                }`}
              >
                <div className="flex items-center gap-2 text-sm font-medium text-white">
                  <Shield className="h-4 w-4 text-emerald-400" />
                  Type A: Backed Future Asset
                </div>
                <p className="mt-2 text-xs text-silver/75">
                  100% collateralized in a program-controlled FUTURE Vault before activation.
                  Supports deterministic redemption and refund paths.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setAssetType("conditional")}
                className={`rounded-xl border p-4 text-left transition ${
                  assetType === "conditional"
                    ? "border-lavender bg-lavender/10"
                    : "border-white/10 bg-panel hover:border-white/25"
                }`}
              >
                <div className="flex items-center gap-2 text-sm font-medium text-white">
                  <AlertTriangle className="h-4 w-4 text-amber-400" />
                  Type B: Conditional Future Asset
                </div>
                <p className="mt-2 text-xs text-silver/75">
                  Uncollateralized future allocation, membership, or access right. Visibly
                  labeled issuer-dependent; never presented as guaranteed collateral.
                </p>
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <h2 className="text-base font-medium text-white">2. Define Asset Identity</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1.5 text-xs">
                <span className="text-silver/70">Series ID (lowercase slug, e.g. usdc-q2-2027)</span>
                <input
                  value={seriesId}
                  onChange={(e) => setSeriesId(e.target.value)}
                  placeholder="usdc-q2-2027"
                  className="w-full rounded-lg border border-white/10 bg-panel px-3 py-2 font-mono text-white"
                />
              </label>
              <label className="space-y-1.5 text-xs">
                <span className="text-silver/70">Symbol (max 16 chars)</span>
                <input
                  value={symbol}
                  onChange={(e) => setSymbol(e.target.value)}
                  placeholder="fUSDC"
                  className="w-full rounded-lg border border-white/10 bg-panel px-3 py-2 font-mono text-white"
                />
              </label>
              <label className="space-y-1.5 text-xs sm:col-span-2">
                <span className="text-silver/70">Asset Name</span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Q2 2027 Collateralized Settlement Claim"
                  className="w-full rounded-lg border border-white/10 bg-panel px-3 py-2 text-white"
                />
              </label>
              <label className="space-y-1.5 text-xs">
                <span className="text-silver/70">Total Supply (units, 6 decimals)</span>
                <input
                  type="number"
                  value={totalSupply}
                  onChange={(e) => setTotalSupply(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-panel px-3 py-2 font-mono text-white"
                />
              </label>
              <label className="flex items-center gap-2 pt-5 text-xs text-silver">
                <input
                  type="checkbox"
                  checked={transferable}
                  onChange={(e) => setTransferable(e.target.checked)}
                />
                Claims transferable between wallets before settlement
              </label>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <h2 className="text-base font-medium text-white">3. Define Settlement Condition</h2>
            <select
              value={operator}
              onChange={(e) => setOperator(e.target.value as any)}
              className="w-full rounded-lg border border-white/10 bg-panel px-3 py-2 text-xs text-white"
            >
              <option value="slotReached">SLOT_REACHED (Deterministic onchain slot)</option>
              <option value="timestampReached">TIMESTAMP_REACHED (Deterministic Unix timestamp)</option>
              <option value="oracleVerified">ORACLE_VERIFIED (Authenticated oracle authority)</option>
            </select>
            {operator === "slotReached" && (
              <input
                value={targetSlot}
                onChange={(e) => setTargetSlot(e.target.value)}
                placeholder="Target Solana slot (leave blank for current + 200)"
                className="w-full rounded-lg border border-white/10 bg-panel px-3 py-2 font-mono text-xs text-white"
              />
            )}
            {operator === "timestampReached" && (
              <input
                value={targetTimestamp}
                onChange={(e) => setTargetTimestamp(e.target.value)}
                placeholder="Target Unix timestamp in seconds"
                className="w-full rounded-lg border border-white/10 bg-panel px-3 py-2 font-mono text-xs text-white"
              />
            )}
            {operator === "oracleVerified" && (
              <input
                value={oracleAuthority}
                onChange={(e) => setOracleAuthority(e.target.value)}
                placeholder="Trusted Oracle Authority Pubkey (base58)"
                className="w-full rounded-lg border border-white/10 bg-panel px-3 py-2 font-mono text-xs text-white"
              />
            )}
          </div>
        )}

        {step === 4 && (
          <div className="space-y-4">
            <h2 className="text-base font-medium text-white">4. Outcome Branches</h2>
            <p className="text-xs text-silver/70">
              Branches are locked permanently upon activation. Default branches configured for
              this series:
            </p>
            <div className="space-y-2 text-xs">
              <div className="rounded-lg border border-white/10 bg-panel p-3 flex justify-between">
                <span className="font-mono text-emerald-400">Branch 0 · SUCCESS</span>
                <span className="text-silver">
                  {assetType === "backed" ? "REDEEM_COLLATERAL" : "REDEEM_RIGHT"} ({Number(payoutBps) / 100}%)
                </span>
              </div>
              <div className="rounded-lg border border-white/10 bg-panel p-3 flex justify-between">
                <span className="font-mono text-amber-400">Branch 1 · FAILURE</span>
                <span className="text-silver">
                  {assetType === "backed" ? "REFUND_COLLATERAL (100%)" : "EXPIRE_VOID"}
                </span>
              </div>
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="space-y-4">
            <h2 className="text-base font-medium text-white">5. Configure Settlement & Expiry</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1.5 text-xs">
                <span className="text-silver/70">Expiry (slots from current slot)</span>
                <input
                  value={expirySlotsAhead}
                  onChange={(e) => setExpirySlotsAhead(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-panel px-3 py-2 font-mono text-white"
                />
              </label>
              <label className="space-y-1.5 text-xs">
                <span className="text-silver/70">Success Payout (basis points, 10000 = 100%)</span>
                <input
                  value={payoutBps}
                  onChange={(e) => setPayoutBps(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-panel px-3 py-2 font-mono text-white"
                />
              </label>
            </div>
          </div>
        )}

        {step === 6 && (
          <div className="space-y-4">
            <h2 className="text-base font-medium text-white">6. Collateral Configuration</h2>
            {assetType === "backed" ? (
              <div className="space-y-3">
                <label className="block space-y-1.5 text-xs">
                  <span className="text-silver/70">SPL Collateral Mint Address (e.g., USDC)</span>
                  <input
                    value={collateralMint}
                    onChange={(e) => setCollateralMint(e.target.value)}
                    placeholder="Base58 SPL Token Mint address"
                    className="w-full rounded-lg border border-white/10 bg-panel px-3 py-2 font-mono text-white"
                  />
                </label>
                <label className="flex items-start gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3 text-xs text-silver">
                  <input
                    type="checkbox"
                    checked={collateralConfirmed}
                    onChange={(e) => setCollateralConfirmed(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    I understand this series starts in DRAFT status and future_core will reject
                    activation until 100% of total supply collateral is deposited into the
                    series Vault PDA.
                  </span>
                </label>
              </div>
            ) : (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200 space-y-1">
                <p className="font-medium">Uncollateralized Conditional Asset Risk Disclosure</p>
                <p>
                  This series holds zero onchain collateral. Holders rely on the issuer to
                  honor the stated right upon settlement. It will be labeled ISSUER_DEPENDENT
                  across all interfaces.
                </p>
              </div>
            )}
          </div>
        )}

        {step === 7 && (
          <div className="space-y-3 text-xs">
            <h2 className="text-base font-medium text-white">7. Review All Terms</h2>
            <div className="grid grid-cols-2 gap-2 rounded-lg border border-white/10 bg-panel p-4 font-mono">
              <span className="text-silver/60">Class:</span>
              <span className="text-white uppercase">{assetType}</span>
              <span className="text-silver/60">Series ID:</span>
              <span className="text-white">{seriesId || "—"}</span>
              <span className="text-silver/60">Name / Symbol:</span>
              <span className="text-white">{name || "—"} ({symbol || "—"})</span>
              <span className="text-silver/60">Total Supply:</span>
              <span className="text-white">{totalSupply}</span>
              <span className="text-silver/60">Condition Operator:</span>
              <span className="text-white">{operator}</span>
              <span className="text-silver/60">Transferable:</span>
              <span className="text-white">{transferable ? "Yes" : "No"}</span>
            </div>
          </div>
        )}

        {step === 8 && (
          <div className="space-y-4">
            <h2 className="text-base font-medium text-white">8. Submit & Confirm Onchain</h2>
            <p className="text-xs text-silver/70">
              Signing sends a real Solana transaction to <code className="text-lavender">{PROGRAM_IDS.core}</code>.
              No private keys ever leave your wallet.
            </p>
            <button
              type="button"
              onClick={handleSubmitOnchain}
              disabled={txState === "awaiting_approval" || txState === "submitted" || txState === "confirming"}
              className="w-full rounded-lg bg-white py-2.5 text-sm font-medium text-obsidian transition hover:bg-silver disabled:opacity-50"
            >
              {txState === "awaiting_approval"
                ? "Awaiting Wallet Approval..."
                : txState === "submitted"
                  ? "Transaction Submitted..."
                  : txState === "confirming"
                    ? "Confirming Onchain..."
                    : "Create FSA-1 Series Onchain"}
            </button>

            {txState === "confirmed" && txSig && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs text-emerald-200 space-y-2">
                <div className="flex items-center gap-2 font-medium">
                  <CheckCircle2 className="h-4 w-4" />
                  Confirmed Onchain
                </div>
                <p className="font-mono break-all">Series PDA: {createdSeriesPda}</p>
                <a
                  href={explorerTxUrl(txSig, network)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-white underline"
                >
                  View on Solana Explorer <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            )}

            {txState === "failed" && txError && (
              <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-xs text-red-200">
                {txError}
              </div>
            )}
          </div>
        )}

        <div className="flex justify-between border-t border-white/10 pt-4">
          <button
            type="button"
            disabled={step === 1}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            className="rounded-lg border border-white/10 px-4 py-2 text-xs text-silver hover:text-white disabled:opacity-40"
          >
            Back
          </button>
          {step < 8 && (
            <button
              type="button"
              onClick={() => setStep((s) => Math.min(8, s + 1))}
              className="rounded-lg bg-white px-4 py-2 text-xs font-medium text-obsidian hover:bg-silver"
            >
              Continue
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
