"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { AnchorProvider } from "@coral-xyz/anchor";
import { PublicKey, Transaction } from "@solana/web3.js";
import {
  createAssociatedTokenAccountInstruction,
  getAccount,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import {
  FutureProtocolClient,
  findVaultStatePda,
  findOutcomeBranchPda,
} from "@future-protocol/sdk";
import { CheckCircle2, ExternalLink, Loader2 } from "lucide-react";
import { apiFetch, explorerTxUrl, formatUnits, PROGRAM_IDS } from "@/lib/api";
import { humanTxError, isValidPubkey, parseUnits } from "@/lib/txErrors";
import { useNetwork } from "./WalletContextProvider";

type Step = { key: string; label: string; done: boolean; detail?: string };

function unitsToInput(raw: bigint): string {
  const whole = raw / 1_000_000n;
  const frac = (raw % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole.toString();
}

export function SeriesActions({ series, onChanged }: { series: any; onChanged: () => void }) {
  const { connection } = useConnection();
  const wallet = useWallet();
  const { network } = useNetwork();

  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<{ label: string; sig: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [vaultExists, setVaultExists] = useState<boolean | null>(null);
  const [collateralBalance, setCollateralBalance] = useState<bigint | null>(null);
  const [claimBalance, setClaimBalance] = useState<bigint | null>(null);
  const [claims, setClaims] = useState<any[]>([]);

  const [depositAmount, setDepositAmount] = useState("");
  const [mintAmount, setMintAmount] = useState("");
  const [mintRecipient, setMintRecipient] = useState("");
  const [transferTo, setTransferTo] = useState("");
  const [transferAmount, setTransferAmount] = useState("");
  const [settleAmount, setSettleAmount] = useState("");

  const seriesPda = useMemo(() => new PublicKey(series.seriesPda), [series.seriesPda]);
  const backed = series.assetType === "BACKED";
  const status: string = series.status;
  const me = wallet.publicKey?.toBase58() ?? null;
  const isIssuer = !!me && me === series.issuer;
  const collateralMint =
    backed && series.collateralMint && series.collateralMint !== PublicKey.default.toBase58()
      ? new PublicKey(series.collateralMint)
      : null;

  const refreshWalletState = useCallback(async () => {
    if (backed) {
      try {
        const [vaultState] = findVaultStatePda(seriesPda, new PublicKey(PROGRAM_IDS.vault));
        const info = await connection.getAccountInfo(vaultState, "confirmed");
        setVaultExists(!!info);
      } catch {
        setVaultExists(null);
      }
    }
    if (!wallet.publicKey) {
      setCollateralBalance(null);
      setClaimBalance(null);
      return;
    }
    if (collateralMint) {
      try {
        const ata = getAssociatedTokenAddressSync(collateralMint, wallet.publicKey, false, TOKEN_PROGRAM_ID);
        const acc = await getAccount(connection, ata, "confirmed", TOKEN_PROGRAM_ID);
        setCollateralBalance(acc.amount);
      } catch {
        setCollateralBalance(0n);
      }
    }
    if (series.claimMint) {
      try {
        const ata = getAssociatedTokenAddressSync(new PublicKey(series.claimMint), wallet.publicKey, false, TOKEN_PROGRAM_ID);
        const acc = await getAccount(connection, ata, "confirmed", TOKEN_PROGRAM_ID);
        setClaimBalance(acc.amount);
      } catch {
        setClaimBalance(0n);
      }
    }
  }, [backed, collateralMint?.toBase58(), connection, series.claimMint, seriesPda, wallet.publicKey]);

  const refreshClaims = useCallback(async () => {
    try {
      const res = await apiFetch<{ data: any[] }>("/claims?seriesPda=" + series.seriesPda + "&limit=100");
      setClaims(res.data ?? []);
    } catch {
      setClaims([]);
    }
  }, [series.seriesPda]);

  useEffect(() => {
    refreshWalletState();
    refreshClaims();
  }, [refreshWalletState, refreshClaims, series.updatedAt, series.status]);

  function getClient() {
    if (!wallet.publicKey || !wallet.signTransaction || !wallet.signAllTransactions) {
      throw new Error("Connect Phantom or Solflare before signing.");
    }
    const provider = new AnchorProvider(
      connection,
      {
        publicKey: wallet.publicKey,
        signTransaction: wallet.signTransaction,
        signAllTransactions: wallet.signAllTransactions,
      },
      { commitment: "confirmed" }
    );
    return new FutureProtocolClient(provider, {
      coreProgramId: new PublicKey(PROGRAM_IDS.core),
      vaultProgramId: new PublicKey(PROGRAM_IDS.vault),
      registryProgramId: new PublicKey(PROGRAM_IDS.registry),
    });
  }

  /** Make sure an associated token account exists, creating it with a real wallet-signed tx if needed. */
  async function ensureAta(mint: PublicKey, owner: PublicKey): Promise<PublicKey> {
    const ata = getAssociatedTokenAddressSync(mint, owner, true, TOKEN_PROGRAM_ID);
    const info = await connection.getAccountInfo(ata, "confirmed");
    if (info) return ata;
    if (!wallet.publicKey || !wallet.sendTransaction) throw new Error("Connect Phantom or Solflare before signing.");
    const tx = new Transaction().add(
      createAssociatedTokenAccountInstruction(wallet.publicKey, ata, owner, mint, TOKEN_PROGRAM_ID)
    );
    const sig = await wallet.sendTransaction(tx, connection);
    const latest = await connection.getLatestBlockhash("confirmed");
    const res = await connection.confirmTransaction({ signature: sig, ...latest }, "confirmed");
    if (res.value.err) throw new Error("Creating the token account failed onchain.");
    return ata;
  }

  async function run(key: string, label: string, fn: () => Promise<string>) {
    setError(null);
    setResult(null);
    if (!wallet.publicKey) {
      setError("Connect Phantom or Solflare with the wallet button in the top bar first.");
      return;
    }
    setBusy(key);
    try {
      const lamports = await connection.getBalance(wallet.publicKey, "confirmed");
      if (lamports < 5_000_000) {
        throw new Error("insufficient lamports");
      }
      const sig = await fn();
      setResult({ label, sig });
      await refreshWalletState();
      await refreshClaims();
      onChanged();
    } catch (err) {
      setError(humanTxError(err));
    } finally {
      setBusy(null);
    }
  }

  const branches: any[] = series.branches ?? [];
  const hasBranch = (id: number) => branches.some((b) => Number(b.branchId) === id);
  const conditions: any[] = series.conditions ?? [];
  const totalSupply = BigInt(series.totalSupply ?? "0");
  const mintedSupply = BigInt(series.mintedSupply ?? "0");
  const reserved = BigInt(series.vault?.reservedAmount ?? "0");
  const needed = totalSupply > reserved ? totalSupply - reserved : 0n;
  const activeBranch = branches.find((b) => Number(b.branchId) === Number(series.activeBranch));
  const settledPolicy: string | null = status === "SETTLED" ? activeBranch?.settlementPolicy ?? null : null;
  const refundable =
    backed &&
    ((status === "EXPIRED" && series.expirationPolicy === "REFUND") ||
      (status === "SETTLED" && settledPolicy === "REFUND_COLLATERAL"));
  const redeemable =
    status === "SETTLED" && (settledPolicy === "REDEEM_COLLATERAL" || settledPolicy === "REDEEM_RIGHT");
  const holdsClaims = (claimBalance ?? 0n) > 0n;

  const nextClaimId = claims.reduce((m, c) => Math.max(m, Number(c.claimIndex ?? 0)), 0) + 1;

  // Issuer checklist
  const steps: Step[] = [];
  if (backed) {
    steps.push({ key: "vault", label: "Initialize collateral vault", done: vaultExists === true });
    steps.push({
      key: "deposit",
      label: "Deposit collateral to cover 100% of supply",
      done: reserved >= totalSupply && totalSupply > 0n,
      detail: `Reserved ${formatUnits(reserved.toString())} of ${formatUnits(totalSupply.toString())}`,
    });
  }
  steps.push({ key: "branches", label: "Add outcome branches", done: hasBranch(0) && hasBranch(1) });
  steps.push({ key: "activate", label: "Activate series", done: status !== "DRAFT" });
  steps.push({
    key: "mint",
    label: "Mint claims to holders",
    done: mintedSupply >= totalSupply && totalSupply > 0n,
    detail: `Minted ${formatUnits(mintedSupply.toString())} of ${formatUnits(totalSupply.toString())}`,
  });

  const btn = (key: string, label: string, onClick: () => void, disabled = false, primary = false) => (
    <button
      type="button"
      onClick={onClick}
      disabled={!!busy || disabled}
      className={(primary ? "btn-primary" : "btn-secondary") + " btn-sm w-full sm:w-auto"}
    >
      {busy === key && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
      {busy === key ? "Waiting for wallet…" : label}
    </button>
  );

  const inputCls = "field font-mono tabular-nums";

  return (
    <div className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-white">Wallet actions</h2>
        <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-slate">
          {!me ? "Wallet not connected" : isIssuer ? "You are the issuer" : "Holder"}
        </span>
      </div>

      {!me ? (
        <p className="mt-3 text-[13px] leading-relaxed text-slate">
          Connect Phantom or Solflare with the wallet button in the top bar to deposit collateral, mint, transfer,
          or settle claims. Every action is a real Solana Devnet transaction signed in your wallet.
        </p>
      ) : (
        <div className="mt-4 space-y-6">
          {isIssuer && (
            <div className="space-y-4">
              <ol className="divide-y divide-line rounded-md border border-line">
                {steps.map((s, i) => (
                  <li key={s.key} className="flex items-center gap-3 px-3.5 py-2.5 text-[13px]">
                    <span
                      className={
                        "grid h-5 w-5 shrink-0 place-items-center rounded-[3px] border font-mono text-[10px] " +
                        (s.done ? "border-white bg-white text-obsidian" : "border-line text-slate")
                      }
                    >
                      {s.done ? "✓" : i + 1}
                    </span>
                    <span className={s.done ? "text-silver" : "text-white"}>{s.label}</span>
                    {s.detail && <span className="ml-auto font-mono text-[11.5px] tabular-nums text-slate">{s.detail}</span>}
                  </li>
                ))}
              </ol>

              <div className="flex flex-wrap gap-2">
                {backed &&
                  vaultExists === false &&
                  btn("vault", "Initialize vault", () =>
                    run("vault", "Vault initialized", async () => {
                      if (!collateralMint) throw new Error("This series has no collateral mint.");
                      const r = await getClient().initializeVault(seriesPda, collateralMint);
                      return r.signature;
                    })
                  )}
                {(!hasBranch(0) || !hasBranch(1)) &&
                  status === "DRAFT" &&
                  btn("branches", "Add outcome branches", () =>
                    run("branches", "Outcome branches added", async () => {
                      const client = getClient();
                      let sig = "";
                      if (!hasBranch(0)) {
                        sig = (
                          await client.addOutcomeBranch({
                            seriesPda,
                            branchId: 0,
                            outcomeType: "success",
                            conditionReference: 0,
                            settlementPolicy: backed ? "redeemCollateral" : "redeemRight",
                            payoutBps: 10000,
                          })
                        ).signature;
                      }
                      if (!hasBranch(1)) {
                        sig = (
                          await client.addOutcomeBranch({
                            seriesPda,
                            branchId: 1,
                            outcomeType: "failure",
                            conditionReference: 0,
                            settlementPolicy: backed ? "refundCollateral" : "expireVoid",
                            payoutBps: backed ? 10000 : 0,
                          })
                        ).signature;
                      }
                      return sig;
                    })
                  )}
                {status === "DRAFT" &&
                  btn(
                    "activate",
                    "Activate series",
                    () =>
                      run("activate", "Series activated", async () => {
                        const vaultState = backed
                          ? findVaultStatePda(seriesPda, new PublicKey(PROGRAM_IDS.vault))[0]
                          : null;
                        return getClient().activateSeries(seriesPda, vaultState);
                      }),
                    (backed && (vaultExists !== true || reserved < totalSupply)) || !hasBranch(0)
                  )}
              </div>

              {backed && status === "DRAFT" && vaultExists && (
                <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
                  <label className="block">
                    <span className="label">Deposit collateral</span>
                    <input
                      value={depositAmount}
                      onChange={(e) => setDepositAmount(e.target.value)}
                      placeholder={needed > 0n ? unitsToInput(needed) : "0"}
                      inputMode="decimal"
                      className={inputCls + " mt-2"}
                    />
                    <span className="mt-1.5 block text-[11.5px] text-slate">
                      Your collateral balance:{" "}
                      <span className="font-mono tabular-nums text-silver">
                        {collateralBalance === null ? "…" : formatUnits(collateralBalance.toString())}
                      </span>
                      {collateralMint && collateralBalance === 0n && (
                        <> · This wallet holds none of the collateral token, so a deposit can&apos;t succeed.</>
                      )}
                    </span>
                  </label>
                  {btn("deposit", "Deposit", () =>
                    run("deposit", "Collateral deposited", async () => {
                      if (!collateralMint || !wallet.publicKey) throw new Error("This series has no collateral mint.");
                      const amt = parseUnits(depositAmount || (needed > 0n ? unitsToInput(needed) : ""));
                      if (!amt || amt <= 0n) throw new Error("Enter a deposit amount greater than zero.");
                      const ata = getAssociatedTokenAddressSync(collateralMint, wallet.publicKey, false, TOKEN_PROGRAM_ID);
                      try {
                        await getAccount(connection, ata, "confirmed", TOKEN_PROGRAM_ID);
                      } catch {
                        throw new Error("This wallet has no token account for the series collateral mint.");
                      }
                      return getClient().depositCollateral({
                        seriesPda,
                        collateralMint,
                        depositorTokenAccount: ata,
                        amount: amt,
                      });
                    })
                  )}
                </div>
              )}

              {(status === "DRAFT" || status === "ACTIVE") && mintedSupply < totalSupply && (
                <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                  <label className="block">
                    <span className="label">Mint amount</span>
                    <input
                      value={mintAmount}
                      onChange={(e) => setMintAmount(e.target.value)}
                      placeholder={unitsToInput(totalSupply - mintedSupply)}
                      inputMode="decimal"
                      className={inputCls + " mt-2"}
                    />
                  </label>
                  <label className="block">
                    <span className="label">Recipient wallet</span>
                    <input
                      value={mintRecipient}
                      onChange={(e) => setMintRecipient(e.target.value)}
                      placeholder="Blank = your wallet"
                      className={inputCls + " mt-2"}
                    />
                  </label>
                  {btn("mint", "Mint claim", () =>
                    run("mint", "Claim minted", async () => {
                      const amt = parseUnits(mintAmount || unitsToInput(totalSupply - mintedSupply));
                      if (!amt || amt <= 0n) throw new Error("Enter a mint amount greater than zero.");
                      const recipientStr = mintRecipient.trim() || wallet.publicKey!.toBase58();
                      if (!isValidPubkey(recipientStr)) throw new Error("The recipient isn't a valid Solana address.");
                      const recipient = new PublicKey(recipientStr);
                      const ata = await ensureAta(new PublicKey(series.claimMint), recipient);
                      const vaultState = backed ? findVaultStatePda(seriesPda, new PublicKey(PROGRAM_IDS.vault))[0] : null;
                      const r = await getClient().mintClaim({
                        seriesPda,
                        claimId: nextClaimId,
                        recipientTokenAccount: ata,
                        amount: amt,
                        vaultState: vaultState ?? undefined,
                      });
                      return r.signature;
                    })
                  )}
                </div>
              )}
            </div>
          )}

          {/* Settlement (permissionless once conditions are met) */}
          {status === "ACTIVE" && (
            <div className="space-y-2 border-t border-line pt-5">
              <p className="text-[13px] font-medium text-white">Settlement</p>
              <p className="text-[12.5px] leading-relaxed text-slate">
                Anyone can record a condition once it&apos;s true onchain, then select the matching outcome branch.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                {conditions
                  .filter((c) => !c.verified && c.operator !== "ORACLE_VERIFIED" && c.operator !== "ACCOUNT_STATE")
                  .map((c) =>
                    btn("verify-" + c.conditionIndex, `Verify condition #${c.conditionIndex}`, () =>
                      run("verify-" + c.conditionIndex, `Condition #${c.conditionIndex} verified`, () =>
                        getClient().verifyCondition(seriesPda, Number(c.conditionIndex))
                      )
                    )
                  )}
                {branches
                  .filter((b) => b.status === "PENDING")
                  .map((b) =>
                    btn("branch-" + b.branchId, `Select branch #${b.branchId} (${String(b.outcomeType).toLowerCase()})`, () =>
                      run("branch-" + b.branchId, `Branch #${b.branchId} selected`, () =>
                        getClient().selectSettlementBranch(seriesPda, Number(b.branchId))
                      )
                    )
                  )}
              </div>
            </div>
          )}

          {/* Holder actions */}
          <div className="space-y-3 border-t border-line pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[13px] font-medium text-white">Your claims</p>
              <span className="font-mono text-[12px] tabular-nums text-slate">
                Balance {claimBalance === null ? "…" : formatUnits(claimBalance.toString())} {series.symbol}
              </span>
            </div>

            {series.transferable && (status === "ACTIVE" || status === "DRAFT") && (
              <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                <label className="block">
                  <span className="label">Transfer to</span>
                  <input
                    value={transferTo}
                    onChange={(e) => setTransferTo(e.target.value)}
                    placeholder="Recipient wallet address"
                    className={inputCls + " mt-2"}
                  />
                </label>
                <label className="block">
                  <span className="label">Amount</span>
                  <input
                    value={transferAmount}
                    onChange={(e) => setTransferAmount(e.target.value)}
                    placeholder={claimBalance ? unitsToInput(claimBalance) : "0"}
                    inputMode="decimal"
                    className={inputCls + " mt-2"}
                  />
                </label>
                {btn(
                  "transfer",
                  "Transfer claim",
                  () =>
                    run("transfer", "Claim transferred", async () => {
                      const to = transferTo.trim();
                      if (!isValidPubkey(to)) throw new Error("Enter a valid recipient wallet address.");
                      const amt = parseUnits(transferAmount || (claimBalance ? unitsToInput(claimBalance) : ""));
                      if (!amt || amt <= 0n) throw new Error("Enter a transfer amount greater than zero.");
                      if (claimBalance !== null && amt > claimBalance) throw new Error("insufficient token balance");
                      const from = getAssociatedTokenAddressSync(
                        new PublicKey(series.claimMint),
                        wallet.publicKey!,
                        false,
                        TOKEN_PROGRAM_ID
                      );
                      const toAta = await ensureAta(new PublicKey(series.claimMint), new PublicKey(to));
                      return getClient().transferClaim({ seriesPda, fromTokenAccount: from, toTokenAccount: toAta, amount: amt });
                    }),
                  !holdsClaims
                )}
              </div>
            )}

            {(redeemable || refundable) && (
              <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                <label className="block">
                  <span className="label">{refundable ? "Refund amount" : "Redeem amount"}</span>
                  <input
                    value={settleAmount}
                    onChange={(e) => setSettleAmount(e.target.value)}
                    placeholder={claimBalance ? unitsToInput(claimBalance) : "0"}
                    inputMode="decimal"
                    className={inputCls + " mt-2"}
                  />
                </label>
                {btn(
                  "settle",
                  refundable ? "Refund claim" : "Redeem claim",
                  () =>
                    run("settle", refundable ? "Claim refunded" : "Claim redeemed", async () => {
                      const amt = parseUnits(settleAmount || (claimBalance ? unitsToInput(claimBalance) : ""));
                      if (!amt || amt <= 0n) throw new Error("Enter an amount greater than zero.");
                      const claimAta = getAssociatedTokenAddressSync(
                        new PublicKey(series.claimMint),
                        wallet.publicKey!,
                        false,
                        TOKEN_PROGRAM_ID
                      );
                      const collateralAta = collateralMint ? await ensureAta(collateralMint, wallet.publicKey!) : undefined;
                      const nonce = BigInt(Date.now());
                      const client = getClient();
                      if (refundable) {
                        if (!collateralMint || !collateralAta) throw new Error("This series has no collateral mint.");
                        const branchPda =
                          status === "SETTLED"
                            ? findOutcomeBranchPda(seriesPda, Number(series.activeBranch), new PublicKey(PROGRAM_IDS.core))[0]
                            : undefined;
                        const r = await client.refundClaim({
                          seriesPda,
                          amount: amt,
                          transactionNonce: nonce,
                          claimantClaimTokenAccount: claimAta,
                          collateralMint,
                          claimantCollateralAccount: collateralAta,
                          outcomeBranchPda: branchPda,
                        });
                        return r.signature;
                      }
                      const r = await client.redeemClaim({
                        seriesPda,
                        amount: amt,
                        transactionNonce: nonce,
                        claimantClaimTokenAccount: claimAta,
                        collateralMint: collateralMint ?? undefined,
                        claimantCollateralAccount: collateralAta,
                      });
                      return r.signature;
                    }),
                  !holdsClaims,
                  true
                )}
              </div>
            )}

            {!holdsClaims && (
              <p className="text-[12.5px] text-slate">This wallet doesn&apos;t hold claims from this series.</p>
            )}
          </div>
        </div>
      )}

      {result && (
        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-md border border-emerald-400/25 bg-emerald-400/[0.05] p-3 text-[13px] text-emerald-200">
          <CheckCircle2 className="h-4 w-4" />
          {result.label}.
          <a
            href={explorerTxUrl(result.sig, network)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-white underline"
          >
            View on Solana Explorer <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      )}
      {error && (
        <div className="mt-4 break-words rounded-md border border-red-400/25 bg-red-400/[0.05] p-3 text-[13px] text-red-100">
          {error}
        </div>
      )}
    </div>
  );
}
