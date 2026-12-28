"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Keypair } from "@solana/web3.js";
import { api, errorMessage, waitForLaunch } from "@/lib/api";
import { cleanLaunchName, decodeTransaction, estimateLaunchCost, inspectPrepared, verifyLaunchArgs, type TxState } from "@/lib/chain";
import { explorerUrl } from "@/lib/config";
import { formatBps, formatPrice, formatSol, formatTokens, toBig, unitsToString } from "@/lib/format";
import { useDebounced, useResource } from "@/lib/hooks";
import { previewTicker } from "@/lib/ticker";
import { computeTokenomics, type TokenomicsInput } from "@/lib/tokenomics";
import type { GraduationDestination, LaunchConfig, PreparedLaunch, SocialLink } from "@/lib/types";
import { HOSTS, IMAGE_TYPES, readImage, socialError, urlError } from "@/lib/validate";
import { SocialLinksEditor } from "@/components/SocialLinksEditor";
import { TickerInput, type Availability } from "@/components/TickerInput";
import { TokenImage } from "@/components/TokenImage";
import { Ticker } from "@/components/TokenList";
import { TxStatusView } from "@/components/TxStatus";
import { useAppWallet } from "@/components/WalletProvider";
import { Address, Badge, Button, ErrorState, Field, Icon, Input, LinkButton, LoadingRows, Notice, PageHeader, Panel, Row, Select, Textarea, cx } from "@/components/ui";

const STEPS = ["Details", "Tokenomics", "Graduation", "Preview", "Deploy", "Live"];

const DEX_INFO: Record<GraduationDestination, { option: string; points: string[] }> = {
  Meteora: { option: "Option A", points: ["DAMM v2 compounding constant-product pool", "Fixed 0.25% pool trading fee", "Liquidity position is permanently locked"] },
  Raydium: { option: "Option B", points: ["CPMM constant-product pool", "Pool fee follows the configured Raydium fee tier", "LP tokens are burned, so liquidity can't be withdrawn"] },
};

export function LaunchView() {
  const cfg = useResource((s) => api.launchConfig(s), []);
  return (
    <div className="container-x">
      <PageHeader eyebrow="Create" title="Launch a token" description="Set up your token, review everything, then sign one transaction to put it on chain." />
      <div className="mt-5">
        {cfg.error && !cfg.data ? <Panel><ErrorState error={cfg.error} retry={cfg.reload} /></Panel>
          : !cfg.data ? <Panel><LoadingRows /></Panel> : <Wizard cfg={cfg.data} />}
      </div>
    </div>
  );
}

function Wizard({ cfg }: { cfg: LaunchConfig }) {
  const router = useRouter();
  const w = useAppWallet();
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [base, setBase] = useState("");
  const [description, setDescription] = useState("");
  const [logo, setLogo] = useState<{ data: string; id?: string } | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [website, setWebsite] = useState("");
  const [twitter, setTwitter] = useState("");
  const [telegram, setTelegram] = useState("");
  const [social, setSocial] = useState<SocialLink[]>([]);
  const [touched, setTouched] = useState(false);
  const defaultPct = Number((toBig(cfg.defaults.curveAllocation) * 10_000n) / toBig(cfg.defaults.totalSupply)) / 100;
  const [tk, setTk] = useState<TokenomicsInput>({ supply: unitsToString(cfg.defaults.totalSupply, cfg.defaults.decimals), decimals: cfg.defaults.decimals, curvePct: defaultPct, creatorFeeEnabled: cfg.defaults.creatorFeeEnabled });
  const available = cfg.destinations.filter((d) => d.available);
  const [dest, setDest] = useState<GraduationDestination | null>(available[0]?.id ?? null);
  const [approved, setApproved] = useState(false);
  const [tx, setTx] = useState<TxState>({ status: "idle" });
  const [phase, setPhase] = useState<string | null>(null);
  const [prepared, setPrepared] = useState<PreparedLaunch | null>(null);
  const [launched, setLaunched] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const ticker = previewTicker(base);
  const dBase = useDebounced(ticker.final ? ticker.base : "", 400);
  const avail = useResource(dBase ? (s) => api.ticker(dBase, s) : null, [dBase]);
  const availability: Availability = !ticker.final ? "idle" : dBase !== ticker.base || avail.loading ? "checking" : avail.error ? "unknown" : avail.data ? (avail.data.available ? "available" : "taken") : "idle";

  const econ = useMemo(() => computeTokenomics(tk, cfg), [tk, cfg]);
  const cost = useResource(step >= 3 ? () => estimateLaunchCost(w.connection) : null, [step >= 3]);

  const nameBytes = new TextEncoder().encode(name.trim()).length;
  const errors = {
    name: !name.trim() ? "Enter a token name" : nameBytes > 32 ? "Name must be 32 bytes or fewer" : /[<>]/.test(name) ? "Name can't contain < or >" : null,
    ticker: ticker.error ?? (availability === "taken" ? "That ticker is taken" : null),
    website: urlError(website), twitter: urlError(twitter, HOSTS.twitter), telegram: urlError(telegram, HOSTS.telegram), social: socialError(social),
  };
  const detailsOk = Object.values(errors).every((e) => !e);
  const valid = [detailsOk, econ.ok, !!dest, approved && !!w.address, false, false];

  useEffect(() => {
    if (!launched) return;
    const t = setTimeout(() => router.push("/token/" + launched), 2500);
    return () => clearTimeout(t);
  }, [launched, router]);

  const next = () => {
    if (step === 0 && !detailsOk) { setTouched(true); return; }
    if (!valid[step]) return;
    setStep((s) => s + 1);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const back = () => { setApproved(false); setTx({ status: "idle" }); setStep((s) => Math.max(0, s - 1)); };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setLogoError(null);
    try { setLogo({ data: await readImage(f) }); } catch (e) { setLogoError(errorMessage(e)); }
  };

  const finish = (mint: string) => { setLaunched(mint); setStep(5); };

  const deploy = async () => {
    if (!w.address || !econ.ok || !dest || !ticker.final) return;
    setTx({ status: "idle" });
    setPrepared(null);
    try {
      let logoId = logo?.id;
      if (logo && !logoId) {
        setPhase("Uploading logo…");
        logoId = (await api.uploadImage(logo.data)).id;
        setLogo({ ...logo, id: logoId });
      }
      setPhase("Preparing the launch transaction…");
      // The mint keypair exists only in memory for this one transaction.
      const mintKey = Keypair.generate();
      const mint = mintKey.publicKey.toBase58();
      const p = await api.prepareLaunch({
        creator: w.address, mint, name: name.trim(), baseTicker: ticker.base, description: description.trim(),
        ...(logoId ? { logoId } : {}),
        ...(website.trim() ? { website: website.trim() } : {}), ...(twitter.trim() ? { twitter: twitter.trim() } : {}), ...(telegram.trim() ? { telegram: telegram.trim() } : {}),
        socialLinks: social.map((l) => ({ label: l.label.trim(), url: l.url.trim() })),
        graduationDestination: dest,
        tokenomics: { decimals: tk.decimals, totalSupply: econ.supply.toString(), curveAllocation: econ.curve.toString(), creatorFeeEnabled: tk.creatorFeeEnabled },
      });
      if (p.mint !== mint || p.finalTicker !== ticker.final) throw new Error("The prepared launch doesn't match what you approved.");
      const vtx = decodeTransaction(p.transaction);
      const call = inspectPrepared(vtx, { payer: w.address, instruction: "create_launch", mustInclude: [mint] });
      if (call.account("creator") !== w.address || call.account("mint") !== mint) throw new Error("The prepared launch doesn't match what you approved.");
      verifyLaunchArgs(call.args, {
        name: cleanLaunchName(name), baseTicker: ticker.base, uri: p.metadataUri, destination: dest,
        totalSupply: econ.supply, decimals: tk.decimals, curveAllocation: econ.curve, creatorFeeEnabled: tk.creatorFeeEnabled,
      });
      setPrepared(p);
      setPhase(null);
      const r = await w.execute({
        tx: vtx, lastValidBlockHeight: p.lastValidBlockHeight, extraSigners: [mintKey], onState: setTx,
        verify: async (sig) => {
          setTx({ status: "pending", signature: sig, message: "Confirmed on chain. Verifying and indexing the launch…" });
          await waitForLaunch(sig, mint);
        },
      });
      if (r.status === "confirmed") finish(mint);
    } catch (e) {
      setPhase(null);
      setTx({ status: "failed", message: errorMessage(e) });
    }
  };

  const reverify = async () => {
    if (!tx.signature || !prepared) return;
    const sig = tx.signature;
    setTx({ status: "pending", signature: sig, message: "Verifying the launch on chain…" });
    try { await waitForLaunch(sig, prepared.mint); setTx({ status: "confirmed", signature: sig }); finish(prepared.mint); }
    catch (e) { setTx({ status: "failed", signature: sig, message: errorMessage(e) }); }
  };

  const busy = !!phase || tx.status === "signing" || tx.status === "pending";
  const err = (k: keyof typeof errors) => (touched ? errors[k] : null);
  const minPct = Number(cfg.limits.minCurveAllocationBps) / 100, maxPct = Number(cfg.limits.maxCurveAllocationBps) / 100;
  const destInfo = cfg.destinations.find((d) => d.id === dest);
  const launchCost = cost.data ? cost.data.total + toBig(cfg.fees.launchFee) : null;
  const lowBalance = launchCost !== null && w.solBalance !== null && w.solBalance < launchCost;

  return (
    <div className="grid gap-5 lg:grid-cols-[220px_1fr]">
      <ol aria-label="Launch steps" className="no-scrollbar flex gap-1 overflow-x-auto lg:flex-col">
        {STEPS.map((s, i) => (
          <li key={s} aria-current={i === step ? "step" : undefined}
            className={cx("flex shrink-0 items-center gap-2 rounded-[4px] border px-2.5 py-2 text-xs lg:text-[13px]", i === step ? "border-accent/60 bg-accent/5 text-fg" : i < step ? "border-transparent text-silver" : "border-transparent text-faint")}>
            <span className={cx("num flex size-5 items-center justify-center rounded-full border text-[10px]", i < step ? "border-accent bg-accent text-bg" : i === step ? "border-accent text-accent" : "border-line-strong")}>
              {i < step ? <Icon name="check" className="size-3" /> : i + 1}
            </span>{s}
          </li>
        ))}
      </ol>

      <div className="min-w-0 space-y-4">
        {cfg.paused && <Notice tone="warn" title="Launches are paused">The protocol admin has paused new launches. You can still fill in the form, but deployment is disabled.</Notice>}

        {step === 0 && (
          <Panel title="1. Token details">
            <div className="grid gap-5 md:grid-cols-[1fr_220px]">
              <div className="min-w-0 space-y-4">
                <Field label="Token name" htmlFor="token-name" error={err("name")} hint={nameBytes + "/32 bytes"}>
                  <Input id="token-name" value={name} maxLength={32} onChange={(e) => setName(e.target.value)} placeholder="Catz Coin" />
                </Field>
                <TickerInput value={base} onChange={setBase} availability={availability} />
                {touched && !base && <p role="alert" className="-mt-3 text-xs text-down">Enter a base ticker</p>}
                <Field label="Description" htmlFor="token-desc" hint={description.length + "/1000"}>
                  <Textarea id="token-desc" rows={4} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What is this token about?" />
                </Field>
              </div>
              <div className="min-w-0">
                <span className="mb-1.5 block text-xs font-medium text-silver">Logo</span>
                <button type="button" onClick={() => fileRef.current?.click()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); onFile(e.dataTransfer.files[0]); }}
                  className="flex aspect-square w-full max-w-[220px] cursor-pointer flex-col items-center justify-center gap-2 overflow-hidden rounded-[6px] border border-dashed border-line-strong bg-surface text-xs text-muted hover:border-accent">
                  {logo ? <TokenImage src={logo.data} ticker={ticker.final ?? "TURE"} size={218} /> : <><Icon name="upload" className="size-5" />Upload logo<span className="text-[11px] text-faint">PNG, JPG, GIF, WebP · 2 MB</span></>}
                </button>
                <input ref={fileRef} type="file" accept={IMAGE_TYPES.join(",")} className="hidden" aria-label="Logo file" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
                {logo && <Button size="sm" variant="ghost" className="mt-1" onClick={() => setLogo(null)}>Remove logo</Button>}
                {logoError && <p role="alert" className="mt-1 text-xs text-down">{logoError}</p>}
              </div>
            </div>
            <div className="mt-5 grid gap-4 border-t border-line pt-5 md:grid-cols-3">
              <Field label="Website" htmlFor="website" error={err("website") ?? (website && errors.website)}><Input id="website" type="url" placeholder="https://example.com" value={website} onChange={(e) => setWebsite(e.target.value)} /></Field>
              <Field label="X profile" htmlFor="twitter" error={err("twitter") ?? (twitter && errors.twitter)}><Input id="twitter" type="url" placeholder="https://x.com/handle" value={twitter} onChange={(e) => setTwitter(e.target.value)} /></Field>
              <Field label="Telegram" htmlFor="telegram" error={err("telegram") ?? (telegram && errors.telegram)}><Input id="telegram" type="url" placeholder="https://t.me/group" value={telegram} onChange={(e) => setTelegram(e.target.value)} /></Field>
            </div>
            <div className="mt-4">
              <span className="mb-1.5 block text-xs font-medium text-silver">Other social links (optional)</span>
              <SocialLinksEditor value={social} onChange={setSocial} />
              {err("social") && <p role="alert" className="mt-1 text-xs text-down">{err("social")}</p>}
            </div>
          </Panel>
        )}

        {step === 1 && (
          <Panel title="2. Tokenomics" action={<Button size="sm" variant="ghost" onClick={() => setTk({ supply: unitsToString(cfg.defaults.totalSupply, cfg.defaults.decimals), decimals: cfg.defaults.decimals, curvePct: defaultPct, creatorFeeEnabled: cfg.defaults.creatorFeeEnabled })}>Reset to defaults</Button>}>
            <div className="grid gap-6 md:grid-cols-2">
              <div className="min-w-0 space-y-4">
                <div className="grid grid-cols-[1fr_96px] gap-3">
                  <Field label="Total supply" htmlFor="supply" hint="Fixed forever. Mint authority is revoked at launch.">
                    <Input id="supply" inputMode="decimal" className="num" value={tk.supply} onChange={(e) => setTk({ ...tk, supply: e.target.value.replace(/[^0-9.,]/g, "") })} />
                  </Field>
                  <Field label="Decimals" htmlFor="decimals">
                    <Select id="decimals" value={tk.decimals} onChange={(e) => setTk({ ...tk, decimals: Number(e.target.value) })}>
                      {Array.from({ length: cfg.limits.maxDecimals - cfg.limits.minDecimals + 1 }, (_, i) => cfg.limits.minDecimals + i).map((d) => <option key={d} value={d}>{d}</option>)}
                    </Select>
                  </Field>
                </div>
                <Field label={`Bonding curve allocation: ${tk.curvePct}%`} htmlFor="alloc" hint={`Allowed range ${minPct}% to ${maxPct}%. The rest seeds the DEX pool at graduation.`}>
                  <input id="alloc" type="range" min={minPct} max={maxPct} step={1} value={tk.curvePct} onChange={(e) => setTk({ ...tk, curvePct: Number(e.target.value) })} className="w-full" />
                </Field>
                <div className="rounded-[4px] border border-line bg-surface p-3">
                  <div className="flex items-center justify-between text-[13px]"><span className="font-medium">Creator allocation</span><Badge><Icon name="lock" className="size-3" />Disabled</Badge></div>
                  <p className="mt-1 text-xs text-muted">Creator token allocations are disabled by protocol design. Every token starts in the curve, so creators buy on the same terms as everyone else.</p>
                </div>
                <fieldset className="rounded-[4px] border border-line bg-surface p-3">
                  <legend className="px-1 text-xs font-medium text-silver">Trading fees</legend>
                  <Row label="Platform fee" value={formatBps(cfg.fees.platformFeeBps)} />
                  <label className="mt-1 flex cursor-pointer items-start gap-2.5 text-[13px]">
                    <input type="checkbox" className="mt-0.5" checked={tk.creatorFeeEnabled} onChange={(e) => setTk({ ...tk, creatorFeeEnabled: e.target.checked })} />
                    <span>Keep the {formatBps(cfg.fees.creatorFeeBps)} creator fee<span className="block text-xs text-muted">You earn this on every curve trade. Uncheck to waive it for this token.</span></span>
                  </label>
                  <p className="mt-2 text-xs text-muted">Fees are fixed on this launch at creation.</p>
                </fieldset>
              </div>
              <div className="min-w-0">
                {!econ.ok ? <Notice tone="down">{econ.error}</Notice> : (
                  <div className="space-y-4">
                    <div>
                      <div className="mb-2 text-xs font-medium text-silver">Distribution</div>
                      <div className="flex h-3 overflow-hidden rounded-[2px]">
                        <div className="bg-accent-strong" style={{ width: tk.curvePct + "%" }} />
                        <div className="flex-1 bg-silver/60" />
                      </div>
                      <div className="mt-2 space-y-1 text-xs">
                        <div className="flex justify-between gap-2"><span className="flex items-center gap-1.5"><span className="size-2 bg-accent-strong" />Bonding curve</span><span className="num">{formatTokens(econ.curve, tk.decimals)} · {tk.curvePct}%</span></div>
                        <div className="flex justify-between gap-2"><span className="flex items-center gap-1.5"><span className="size-2 bg-silver/60" />DEX liquidity</span><span className="num">{formatTokens(econ.migration, tk.decimals)} · {100 - tk.curvePct}%</span></div>
                        <div className="flex justify-between gap-2 text-muted"><span className="flex items-center gap-1.5"><span className="size-2 border border-line-strong" />Creator</span><span className="num">0 · 0%</span></div>
                      </div>
                    </div>
                    <div className="divide-y divide-line/70 border-y border-line">
                      <Row label="Starting price" value={formatPrice(econ.initialPrice) + " SOL"} />
                      <Row label="Starting market cap" value={formatSol(econ.initialMarketCap)} />
                      <Row label="Graduation target" value={formatSol(econ.threshold)} />
                      <Row label="Market cap at graduation" value={"≈ " + formatSol(econ.graduationMarketCap)} />
                      <Row label="Total trading fee" value={formatBps(econ.platformFeeBps + econ.creatorFeeBps)} />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </Panel>
        )}

        {step === 2 && (
          <Panel title="3. Graduation destination">
            <p className="mb-4 text-[13px] text-silver">When the curve reaches {formatSol(cfg.graduationThreshold)}, liquidity moves into the pool you choose here. This choice is stored on chain and can't be changed later.</p>
            {available.length === 0 ? <Notice tone="down">No graduation destination is available right now.</Notice> : (
              <div role="radiogroup" aria-label="Graduation destination" className="grid gap-3 md:grid-cols-2">
                {available.map((d) => (
                  <button key={d.id} type="button" role="radio" aria-checked={dest === d.id} onClick={() => setDest(d.id)}
                    className={cx("cursor-pointer rounded-[6px] border p-4 text-left transition-colors", dest === d.id ? "border-accent bg-accent/5" : "border-line-strong bg-surface hover:border-silver")}>
                    <div className="flex items-center justify-between"><span className="eyebrow">{DEX_INFO[d.id].option}</span>{dest === d.id && <Icon name="check" className="size-4 text-accent" />}</div>
                    <div className="mt-1 text-base font-semibold">{d.name}</div>
                    <p className="mt-1 text-[13px] text-silver">{d.description}</p>
                    <ul className="mt-3 space-y-1 text-xs text-muted">{DEX_INFO[d.id].points.map((p) => <li key={p} className="flex gap-2"><span className="text-accent">—</span>{p}</li>)}</ul>
                  </button>
                ))}
              </div>
            )}
          </Panel>
        )}

        {step === 3 && econ.ok && dest && ticker.final && (
          <Panel title="4. Launch preview">
            <div className="flex items-center gap-3 border-b border-line pb-4">
              <TokenImage src={logo?.data} ticker={ticker.final} size={56} />
              <div className="min-w-0"><div className="truncate text-lg font-semibold">{name.trim()}</div><Ticker ticker={ticker.final} className="text-sm" /></div>
            </div>
            {description.trim() && <p className="mt-3 whitespace-pre-line break-words text-[13px] text-silver">{description.trim()}</p>}
            <div className="mt-4 grid gap-x-8 gap-y-4 md:grid-cols-2">
              <div>
                <h3 className="eyebrow mb-1">Token</h3>
                <Row label="Name" value={name.trim()} />
                <Row label="Final ticker" value={ticker.final} />
                <Row label="Supply" value={formatTokens(econ.supply, tk.decimals, true)} />
                <Row label="Decimals" value={tk.decimals} />
                <Row label="Curve allocation" value={formatTokens(econ.curve, tk.decimals) + " (" + tk.curvePct + "%)"} />
                <Row label="Pool allocation" value={formatTokens(econ.migration, tk.decimals) + " (" + (100 - tk.curvePct) + "%)"} />
                <Row label="Creator allocation" value="None" />
                <Row label="Graduation" value={destInfo?.name} />
              </div>
              <div>
                <h3 className="eyebrow mb-1">Bonding curve</h3>
                <Row label="Model" value="Constant product" />
                <Row label="Virtual SOL" value={formatSol(econ.reserves.virtualSol)} />
                <Row label="Virtual tokens" value={formatTokens(econ.reserves.virtualToken, tk.decimals)} />
                <Row label="Starting price" value={formatPrice(econ.initialPrice) + " SOL"} />
                <Row label="Starting market cap" value={formatSol(econ.initialMarketCap)} />
                <Row label="Graduation target" value={formatSol(econ.threshold)} />
                <Row label="Platform fee" value={formatBps(econ.platformFeeBps)} />
                <Row label="Creator fee" value={econ.creatorFeeBps ? formatBps(econ.creatorFeeBps) : "Waived"} />
              </div>
              <div>
                <h3 className="eyebrow mb-1">Estimated launch cost</h3>
                <Row label="Launch fee" value={formatSol(cfg.fees.launchFee)} />
                <Row label="Account rent" value={cost.data ? formatSol(cost.data.rent, { digits: 6 }) : cost.error ? "Unavailable" : "…"} />
                <Row label="Metaplex metadata fee" value={cost.data ? formatSol(cost.data.metadataFee, { digits: 6 }) : cost.error ? "Unavailable" : "…"} />
                <Row label="Network fee" value={cost.data ? formatSol(cost.data.network, { digits: 9 }) : cost.error ? "Unavailable" : "…"} />
                <Row label="Total" value={launchCost !== null ? formatSol(launchCost, { digits: 6 }) : "—"} className="border-t border-line" />
                {cost.error && <Button size="sm" variant="ghost" onClick={cost.reload}>Retry estimate</Button>}
              </div>
              <div>
                <h3 className="eyebrow mb-1">Creator wallet</h3>
                {w.address ? <>
                  <Row label="Wallet" value={<Address value={w.address} n={6} />} />
                  <Row label="Balance" value={w.solBalance === null ? "…" : formatSol(w.solBalance, { digits: 4 })} />
                </> : <Button variant="primary" className="mt-2" onClick={w.openPicker}>Connect wallet</Button>}
              </div>
            </div>
            {lowBalance && <Notice tone="warn" className="mt-4">Your wallet balance is below the estimated launch cost.</Notice>}
            <label className="mt-5 flex cursor-pointer items-start gap-2.5 rounded-[4px] border border-line-strong bg-surface p-3 text-[13px]">
              <input type="checkbox" className="mt-0.5" checked={approved} onChange={(e) => setApproved(e.target.checked)} />
              <span>I approve this configuration. I understand the name, ticker, metadata, supply and graduation destination can't be changed after launch.</span>
            </label>
          </Panel>
        )}

        {step === 4 && ticker.final && (
          <Panel title="5. Deploy">
            <div className="space-y-4">
              <p className="text-[13px] text-silver">FUTURE builds the launch transaction and your wallet signs it. The transaction creates the mint and immutable metadata for <Ticker ticker={ticker.final} />, opens the bonding curve and registers the token.</p>
              {!w.address ? <Button variant="primary" onClick={w.openPicker}>Connect wallet</Button> : (
                <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">Signing as <Address value={w.address} n={6} /> with {w.walletName}</div>
              )}
              {prepared && (
                <div className="rounded-[4px] border border-line bg-surface px-3 py-1">
                  <Row label="Mint address" value={<Address value={prepared.mint} n={6} />} />
                  <Row label="Estimated cost" value={formatSol(prepared.preview.estimatedCost.totalLamports, { digits: 6 })} />
                </div>
              )}
              {phase && <Notice tone="accent">{phase}</Notice>}
              <TxStatusView state={tx} success="Your token is live on chain." />
              <div className="flex flex-wrap gap-2">
                {tx.status === "failed" && tx.signature && prepared && <Button onClick={reverify}>Check again</Button>}
                {tx.status !== "confirmed" && (
                  <Button variant="primary" size="lg" loading={busy} disabled={!w.address || cfg.paused || !!w.networkMismatch} onClick={deploy}>
                    {tx.status === "failed" || tx.status === "rejected" ? "Try again" : "Sign and launch"}
                  </Button>
                )}
              </div>
            </div>
          </Panel>
        )}

        {step === 5 && launched && ticker.final && (
          <Panel title="6. Live">
            <div className="flex flex-col items-center py-8 text-center">
              <TokenImage src={logo?.data} ticker={ticker.final} size={64} />
              <h2 className="mt-4 text-xl font-semibold"><Ticker ticker={ticker.final} /> is live</h2>
              <p className="mt-1 text-[13px] text-silver">The launch was confirmed on chain. Taking you to the token page…</p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <LinkButton href={"/token/" + launched} variant="primary">Open token page</LinkButton>
                {tx.signature && <LinkButton href={explorerUrl("tx", tx.signature)} external>View transaction</LinkButton>}
              </div>
            </div>
          </Panel>
        )}

        {step < 5 && (
          <div className="flex items-center justify-between gap-2">
            <Button variant="ghost" disabled={step === 0 || busy} onClick={back}><Icon name="back" />Back</Button>
            {step < 4 && <Button variant="primary" onClick={next} disabled={step !== 0 && !valid[step]}>Continue<Icon name="arrow" /></Button>}
          </div>
        )}
      </div>
    </div>
  );
}
