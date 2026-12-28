"use client";
import { useEffect, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { api, errorMessage } from "@/lib/api";
import { buildTransaction, tradeInstruction, type TxState } from "@/lib/chain";
import { dexUrl } from "@/lib/config";
import { formatBps, formatSol, formatTokens, parseUnits, toBig, unitsToString } from "@/lib/format";
import { useDebounced } from "@/lib/hooks";
import { BUY_PRESETS, checkedMinOut, parseSlippage, percentOf, QUOTE_ERRORS, SELL_PRESETS, SLIPPAGE_PRESETS, summarizeQuote } from "@/lib/trade";
import type { QuoteResponse, TokenDetail } from "@/lib/types";
import { TxStatusView } from "./TxStatus";
import { useAppWallet, useTokenBalance } from "./WalletProvider";
import { Button, Icon, Input, LinkButton, Notice, Row, STATUS_META, cx } from "./ui";

type Side = "buy" | "sell";
const ATA_RENT = 2_039_280n;

export function SlippageSettings({ value, onChange }: { value: number; onChange: (bps: number) => void }) {
  const [custom, setCustom] = useState(String(value / 100));
  const parsed = parseSlippage(custom);
  return (
    <div className="space-y-2 rounded-[4px] border border-line bg-surface p-2.5">
      <div className="text-xs text-muted">Max slippage</div>
      <div className="flex flex-wrap gap-1">
        {SLIPPAGE_PRESETS.map((b) => (
          <button key={b} type="button" onClick={() => { onChange(b); setCustom(String(b / 100)); }}
            className={cx("h-7 cursor-pointer rounded-[3px] border px-2 text-xs", value === b ? "border-accent text-fg" : "border-line-strong text-muted hover:text-fg")}>{formatBps(b)}</button>
        ))}
        <div className="relative min-w-20 flex-1">
          <input aria-label="Custom slippage percent" inputMode="decimal" value={custom}
            onChange={(e) => { setCustom(e.target.value); const p = parseSlippage(e.target.value); if (p !== null) onChange(p); }}
            className="num h-7 w-full rounded-[3px] border border-line-strong bg-panel pl-2 pr-5 text-xs focus:border-accent focus:outline-none" />
          <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted">%</span>
        </div>
      </div>
      {parsed === null && <p role="alert" className="text-xs text-down">Enter a value from 0 to 50.</p>}
      {value > 1000 && <p className="text-xs text-warn">High slippage. Your trade could fill at a much worse price.</p>}
    </div>
  );
}

export function QuoteDetails({ quote, token, slippageBps, input }: { quote: QuoteResponse; token: Pick<TokenDetail, "decimals" | "ticker" | "launchConfig">; slippageBps: number; input: bigint }) {
  const s = summarizeQuote(quote, { decimals: token.decimals, ticker: token.ticker, slippageBps, platformFeeBps: token.launchConfig.platformFeeBps, creatorFeeBps: token.launchConfig.creatorFeeBps, input });
  return (
    <div data-testid="quote-details" className="divide-y divide-line/60 rounded-[4px] border border-line bg-surface px-3 py-1 [&_.num]:text-xs">
      <Row label={quote.side === "buy" ? "You pay" : "You sell"} value={s.spent} />
      <Row label="You receive" value={s.receive} />
      <Row label="Min received" value={s.minReceived} />
      <Row label="Slippage" value={s.slippage} />
      <Row label="Price impact" value={<span className={s.highImpact ? "text-warn" : ""}>{s.priceImpact}</span>} />
      <Row label="Platform fee" value={s.platformFee} />
      <Row label="Creator fee" value={s.creatorFee} />
      <Row label="Network fee" value={"≈ " + s.networkFee} />
      <Row label="Total fees" value={"≈ " + s.totalFees} />
      {s.capped && <p className="py-1.5 text-xs text-warn">This buy fills the rest of the curve. You'll only be charged for the filled amount.</p>}
    </div>
  );
}

export function TradeTerminal({ token, onTraded }: { token: TokenDetail; onTraded: () => void }) {
  const w = useAppWallet();
  const balance = useTokenBalance(token.mint);
  const [side, setSide] = useState<Side>("buy");
  const [amount, setAmount] = useState("");
  const [slippage, setSlippage] = useState(100);
  const [showSlip, setShowSlip] = useState(false);
  const [quote, setQuote] = useState<{ key: string; q: QuoteResponse } | null>(null);
  const [quoteErr, setQuoteErr] = useState<string | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [tx, setTx] = useState<TxState>({ status: "idle" });
  const [refresh, setRefresh] = useState(0);

  const decimals = side === "buy" ? 9 : token.decimals;
  const parsed = amount ? parseUnits(amount, decimals) : null;
  const input = parsed && parsed > 0n ? parsed : null;
  const key = input ? `${side}:${input}:${slippage}:${token.curve.lastSlot}:${refresh}` : "";
  const dKey = useDebounced(key, 300);
  const active = token.status === "Active";

  useEffect(() => {
    if (!dKey || !active) { setQuote(null); setQuoteErr(null); setQuoting(false); return; }
    const [sd, amt, sl] = dKey.split(":");
    const ac = new AbortController();
    setQuoting(true);
    api.quote(token.mint, sd as Side, BigInt(amt), Number(sl), ac.signal)
      .then((q) => { setQuote({ key: dKey, q }); setQuoteErr(null); })
      .catch((e) => { if (ac.signal.aborted) return; setQuote(null); const m = errorMessage(e); setQuoteErr(QUOTE_ERRORS[m] ?? m); })
      .finally(() => { if (!ac.signal.aborted) setQuoting(false); });
    return () => ac.abort();
  }, [dKey, active, token.mint]);

  useEffect(() => {
    if (!input || !active) return;
    const id = setInterval(() => { if (document.visibilityState === "visible") setRefresh((r) => r + 1); }, 15_000);
    return () => clearInterval(id);
  }, [!!input, active]); // eslint-disable-line react-hooks/exhaustive-deps

  const switchSide = (s: Side) => { setSide(s); setAmount(""); setQuote(null); setQuoteErr(null); setTx({ status: "idle" }); };
  const q = quote && input && quote.key.startsWith(`${side}:${input}:${slippage}:`) ? quote.q : null;
  const busy = tx.status === "signing" || tx.status === "pending";

  let problem: string | null = null;
  if (amount && parsed === null) problem = `Enter a valid amount with up to ${decimals} decimals.`;
  else if (w.address && input) {
    if (side === "buy" && w.solBalance !== null) {
      const need = (q ? toBig(q.grossSol) : input) + 10_000n + (balance === 0n ? ATA_RENT : 0n);
      if (need > w.solBalance) problem = "Not enough SOL for this buy plus network fees.";
    }
    if (side === "sell" && balance !== null && input > balance) problem = "You don't hold that many " + token.ticker + ".";
  }

  const submit = async () => {
    if (!w.publicKey || !input || !q) return;
    setTx({ status: "signing" });
    try {
      // Enforce exactly the minimum output the user was shown.
      const minOut = checkedMinOut(q, side, token.mint, slippage);
      const ix = tradeInstruction(side, w.publicKey, new PublicKey(token.mint), input, minOut);
      const { tx: vtx, lastValidBlockHeight } = await buildTransaction(w.connection, w.publicKey, [ix]);
      const r = await w.execute({ tx: vtx, lastValidBlockHeight, onState: setTx });
      if (r.status === "confirmed") { setAmount(""); setQuote(null); onTraded(); }
    } catch (e) {
      const m = errorMessage(e);
      setTx({ status: "failed", message: QUOTE_ERRORS[m] ?? m });
    }
  };

  if (!active) {
    const pool = token.pool?.verified ? token.pool : null;
    return (
      <section aria-label="Trading" className="rounded-[6px] border border-line bg-panel p-4">
        <h2 className="text-[13px] font-semibold">Trading</h2>
        <p className="mt-2 text-[13px] text-silver">{STATUS_META[token.status].hint}</p>
        {token.status === "Graduated" && pool && (
          <LinkButton external href={dexUrl(pool.destination, pool.address, token.mint)} variant="primary" className="mt-4 w-full">
            {pool.destination === "Meteora" && dexUrl(pool.destination, pool.address, token.mint).includes("explorer") ? "View Meteora pool" : "Trade on " + pool.destination}<Icon name="external" />
          </LinkButton>
        )}
        {tx.status !== "idle" && <div className="mt-3"><TxStatusView state={tx} /></div>}
      </section>
    );
  }

  const outLabel = side === "buy" ? token.ticker : "SOL";
  const out = q ? (side === "buy" ? formatTokens(q.tokenAmount, token.decimals, true) : formatSol(q.netSol, { unit: false, digits: 6 })) : "0";

  return (
    <section aria-label="Trading terminal" className="min-w-0 rounded-[6px] border border-line bg-panel">
      <div className="flex items-center gap-2 border-b border-line p-2">
        <div role="tablist" aria-label="Trade side" className="grid flex-1 grid-cols-2 gap-1">
          {(["buy", "sell"] as const).map((s) => (
            <button key={s} type="button" role="tab" aria-selected={side === s} disabled={busy} onClick={() => switchSide(s)}
              className={cx("h-9 cursor-pointer rounded-[4px] text-sm font-semibold capitalize transition-colors",
                side === s ? (s === "buy" ? "bg-up/15 text-up" : "bg-down/15 text-down") : "text-muted hover:text-fg")}>{s}</button>
          ))}
        </div>
        <button type="button" aria-label="Slippage settings" aria-expanded={showSlip} onClick={() => setShowSlip((v) => !v)}
          className="flex h-9 cursor-pointer items-center gap-1 rounded-[4px] border border-line px-2 text-xs text-silver hover:text-fg">
          <Icon name="settings" className="size-3.5" /><span className="num">{formatBps(slippage)}</span>
        </button>
      </div>
      <div className="space-y-3 p-3">
        {showSlip && <SlippageSettings value={slippage} onChange={setSlippage} />}
        <div>
          <div className="mb-1.5 flex justify-between gap-2 text-xs text-muted">
            <label htmlFor="trade-amount">{side === "buy" ? "You pay" : "You sell"}</label>
            <span className="num truncate">Balance: {!w.address ? "—" : side === "buy" ? (w.solBalance === null ? "…" : formatSol(w.solBalance, { digits: 4 })) : balance === null ? "…" : formatTokens(balance, token.decimals) + " " + token.ticker}</span>
          </div>
          <div className="relative">
            <Input id="trade-amount" inputMode="decimal" autoComplete="off" placeholder="0.0" value={amount} disabled={busy}
              onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} className="num h-12 pr-28 text-base" />
            <span className="pointer-events-none absolute right-3 top-1/2 max-w-24 -translate-y-1/2 truncate font-mono text-xs text-silver">{side === "buy" ? "SOL" : token.ticker}</span>
          </div>
          <div className="mt-2 grid grid-cols-4 gap-1">
            {side === "buy" ? BUY_PRESETS.map((p) => (
              <button key={p} type="button" disabled={busy} onClick={() => setAmount(p)} className="num h-7 cursor-pointer rounded-[3px] border border-line bg-surface text-xs text-silver hover:border-line-strong hover:text-fg">{p}</button>
            )) : SELL_PRESETS.map((p) => (
              <button key={p} type="button" disabled={busy || !balance} onClick={() => balance && setAmount(unitsToString(percentOf(balance, p), token.decimals))}
                className="num h-7 cursor-pointer rounded-[3px] border border-line bg-surface text-xs text-silver hover:border-line-strong hover:text-fg disabled:cursor-not-allowed disabled:opacity-40">{p}%</button>
            ))}
          </div>
        </div>
        <div>
          <div className="mb-1.5 flex justify-between text-xs text-muted"><span>You receive</span>{quoting && <span>Quoting…</span>}</div>
          <div className="flex h-12 items-center justify-between gap-2 rounded-[4px] border border-line bg-bg px-3">
            <output aria-live="polite" className={cx("num min-w-0 truncate text-base", !q && "text-faint")}>{out}</output>
            <span className="shrink-0 font-mono text-xs text-silver">{outLabel}</span>
          </div>
        </div>
        {problem && <Notice tone="warn">{problem}</Notice>}
        {quoteErr && input && <Notice tone="down">{quoteErr}</Notice>}
        {q && input && <QuoteDetails quote={q} token={token} slippageBps={slippage} input={input} />}
        {!w.address ? <Button variant="primary" size="lg" className="w-full" onClick={w.openPicker}>Connect wallet to trade</Button> : (
          <Button variant={side === "buy" ? "up" : "down"} size="lg" className="w-full" loading={busy} disabled={!q || !!problem || !!w.networkMismatch} onClick={submit}>
            {side === "buy" ? "Buy " : "Sell "}{token.ticker}
          </Button>
        )}
        <TxStatusView state={tx} success="Trade confirmed on chain. The page updates as soon as it's indexed." />
        <p className="text-[11px] text-faint">Quotes come from the live on-chain curve. Fees and slippage are enforced by the program.</p>
      </div>
    </section>
  );
}
