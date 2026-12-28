"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { decodeTransaction, inspectPrepared, verifyConfigArgs, type TxState } from "@/lib/chain";
import { explorerUrl } from "@/lib/config";
import { formatBps, formatDate, formatInt, formatSol, isAddress, parseUnits, shortAddress, timeAgo, unitsToString } from "@/lib/format";
import { useDebounced, useResource, type Resource } from "@/lib/hooks";
import type { AdminFees, Page, Role } from "@/lib/types";
import { TxStatusView } from "@/components/TxStatus";
import { ConnectPrompt } from "@/components/WalletButton";
import { useAppWallet } from "@/components/WalletProvider";
import { Address, Badge, Button, Empty, ErrorState, Field, Icon, Input, LoadingRows, Notice, PageHeader, Pagination, Panel, Row, Select, Stat, StatStrip, StatusBadge, Table, Tabs } from "@/components/ui";

type Tab = "overview" | "transactions" | "migrations" | "reports" | "users" | "fees" | "health" | "logs";

export function AdminView() {
  const w = useAppWallet();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const token = w.session?.token ?? null;

  useEffect(() => {
    setRole(null);
    if (!token) return;
    let alive = true;
    api.admin.me(token).then((r) => alive && setRole(r.role)).catch((e) => {
      if (!alive) return;
      if (e?.status === 401) w.signOut(); else setError(errorMessage(e));
    });
    return () => { alive = false; };
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  const login = async () => {
    setBusy(true); setError(null);
    try { await w.ensureSession(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <div className="container-x">
      <PageHeader eyebrow="Restricted" title="Admin" description="Monitoring and moderation for the FUTURE protocol. Admins can't move user funds."
        action={token && role && <div className="flex items-center gap-2"><Badge tone="accent">{role}</Badge><Button size="sm" onClick={() => w.signOut()}>Sign out</Button></div>} />
      <div className="mt-5">
        {!w.address ? <Panel><ConnectPrompt title="Connect an admin wallet">Access is limited to wallets on the admin and moderator allowlists.</ConnectPrompt></Panel>
          : !token ? (
            <Panel><div className="flex flex-col items-center py-10 text-center">
              <Icon name="lock" className="mb-3 size-6 text-accent" />
              <p className="text-sm font-medium">Sign in as {shortAddress(w.address)}</p>
              <p className="mt-1 max-w-sm text-[13px] text-muted">Sign a one-time message with your wallet. Your role is checked on the server.</p>
              {error && <Notice tone="down" className="mt-3">{error}</Notice>}
              <Button variant="primary" className="mt-4" loading={busy} onClick={login}>Sign in with wallet</Button>
            </div></Panel>
          ) : error ? <Panel><Empty title="Access denied" action={<Button size="sm" onClick={() => { setError(null); w.signOut(); }}>Sign out</Button>}>{error}</Empty></Panel>
          : !role ? <Panel><LoadingRows /></Panel>
          : <Dashboard token={token} role={role} />}
      </div>
    </div>
  );
}

function Dashboard({ token, role }: { token: string; role: Role }) {
  const [tab, setTab] = useState<Tab>("overview");
  const admin = role === "admin";
  const tabs: [Tab, string][] = [["overview", "Overview"], ["transactions", "Transactions"], ["migrations", "Migrations"], ["reports", "Reports"], ["users", "Users"],
    ...(admin ? [["fees", "Fees"] as [Tab, string]] : []), ["health", "Health"], ...(admin ? [["logs", "Audit log"] as [Tab, string]] : [])];
  return (
    <div className="space-y-4">
      <Tabs label="Admin sections" value={tab} onChange={setTab} items={tabs} className="w-fit" />
      {tab === "overview" && <Overview token={token} />}
      {tab === "transactions" && <Transactions token={token} />}
      {tab === "migrations" && <Migrations token={token} admin={admin} />}
      {tab === "reports" && <Reports token={token} />}
      {tab === "users" && <Users token={token} />}
      {tab === "fees" && admin && <Fees token={token} />}
      {tab === "health" && <Health token={token} />}
      {tab === "logs" && admin && <Logs token={token} />}
    </div>
  );
}

function Paged<T>({ res, onPage, empty, children }: { res: Resource<Page<T>>; onPage: (n: number) => void; empty: string; children: (items: T[]) => React.ReactNode }) {
  if (res.error && !res.data) return <ErrorState error={res.error} retry={res.reload} />;
  if (!res.data) return <LoadingRows />;
  if (!res.data.items.length) return <Empty title={empty} />;
  return <>{children(res.data.items)}<Pagination p={res.data.pagination} onPage={onPage} /></>;
}

function useAction(after: () => void) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id); setError(null);
    try { await fn(); after(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(null); }
  };
  return { busy, error, run };
}

function Overview({ token }: { token: string }) {
  const r = useResource((s) => api.admin.metrics(token, s), [token], { interval: 30_000 });
  const m = r.data;
  if (r.error && !m) return <Panel><ErrorState error={r.error} retry={r.reload} /></Panel>;
  if (!m) return <Panel><LoadingRows /></Panel>;
  return (
    <div className="space-y-4">
      <StatStrip cols="lg:grid-cols-4">
        <Stat label="Total launches" value={formatInt(m.totalLaunches)} />
        <Stat label="Active tokens" value={formatInt(m.activeTokens)} />
        <Stat label="Graduated" value={formatInt(m.graduatedTokens)} />
        <Stat label="Trading volume" value={formatSol(m.totalVolume)} sub={formatSol(m.volume24h) + " 24h"} />
        <Stat label="Platform revenue" value={formatSol(m.platformRevenue, { digits: 4 })} sub={formatSol(m.platformFeesClaimed, { digits: 4 }) + " claimed"} />
        <Stat label="Open reports" value={formatInt(m.openReports)} />
        <Stat label="Failed migrations" value={formatInt(m.failedMigrations)} sub={m.migrating + " in progress"} />
        <Stat label="Failed transactions" value={formatInt(m.failedTransactions)} />
        <Stat label="Users" value={formatInt(m.users)} sub={m.bannedUsers + " banned"} />
        <Stat label="Hidden tokens" value={formatInt(m.hiddenTokens)} />
        <Stat label="Creator fees" value={formatSol(m.creatorFees, { digits: 4 })} />
        <Stat label="Indexer slot" value={formatInt(m.indexer.lastSlot)} sub={"Heartbeat " + timeAgo(m.indexer.heartbeatAt)} />
      </StatStrip>
      <TokenModeration token={token} onDone={r.reload} />
    </div>
  );
}

function TokenModeration({ token, onDone }: { token: string; onDone: () => void }) {
  const [mint, setMint] = useState("");
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const a = useAction(onDone);
  const go = (hidden: boolean) => a.run("t", async () => { await api.admin.hideToken(token, mint.trim(), hidden, reason.trim() || undefined); setMsg(hidden ? "Token hidden from listings." : "Token visible again."); });
  return (
    <Panel title="Token moderation">
      <div className="grid gap-2 md:grid-cols-[1fr_1fr_auto_auto]">
        <Input aria-label="Mint address" placeholder="Mint address" value={mint} onChange={(e) => { setMint(e.target.value); setMsg(null); }} />
        <Input aria-label="Reason" placeholder="Reason (optional)" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
        <Button variant="danger" disabled={!isAddress(mint.trim())} loading={a.busy === "t"} onClick={() => go(true)}>Hide</Button>
        <Button disabled={!isAddress(mint.trim()) || a.busy === "t"} onClick={() => go(false)}>Unhide</Button>
      </div>
      {a.error && <Notice tone="down" className="mt-2">{a.error}</Notice>}
      {msg && <Notice tone="up" className="mt-2">{msg}</Notice>}
    </Panel>
  );
}

function Transactions({ token }: { token: string }) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [ix, setIx] = useState("");
  const r = useResource((s) => api.admin.transactions(token, { page, limit: 25, status, instruction: ix }, s), [token, page, status, ix], { interval: 30_000 });
  return (
    <Panel title="Transactions" bodyClassName="" action={<div className="flex gap-2">
      <Select aria-label="Status" className="h-8 w-32 text-xs" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All</option><option>CONFIRMED</option><option>FAILED</option></Select>
      <Select aria-label="Instruction" className="h-8 w-40 text-xs" value={ix} onChange={(e) => { setIx(e.target.value); setPage(1); }}>
        <option value="">Any instruction</option>
        {["create_launch", "buy", "sell", "begin_graduation", "complete_graduation", "mark_migration_failed", "retry_graduation", "claim_creator_fees", "claim_platform_fees", "update_config"].map((i) => <option key={i}>{i}</option>)}
      </Select></div>}>
      <Paged res={r} onPage={setPage} empty="No transactions">
        {(items) => <Table head={["Time", "Signature", "Status", "Instructions", "Payer", "Mint", "Error"]}>
          {items.map((t) => <tr key={t.signature}>
            <td className="text-xs text-muted" title={formatDate(t.blockTime)}>{timeAgo(t.blockTime)}</td>
            <td><a className="num text-xs hover:text-accent" href={explorerUrl("tx", t.signature)} target="_blank" rel="noopener noreferrer">{shortAddress(t.signature, 6)}</a></td>
            <td><Badge tone={t.status === "CONFIRMED" ? "up" : "down"}>{t.status}</Badge></td>
            <td className="num text-xs">{t.instructions.join(", ")}</td>
            <td><Address value={t.feePayer} copy={false} /></td>
            <td>{t.mint ? <Address value={t.mint} href={"/token/" + t.mint} copy={false} /> : "—"}</td>
            <td className="max-w-64 truncate text-xs text-down" title={t.error ?? ""}>{t.error ?? ""}</td>
          </tr>)}
        </Table>}
      </Paged>
    </Panel>
  );
}

function Migrations({ token, admin }: { token: string; admin: boolean }) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const r = useResource((s) => api.admin.migrations(token, { page, status }, s), [token, page, status]);
  const a = useAction(r.reload);
  return (
    <Panel title="Migrations" bodyClassName="" action={<Select aria-label="Migration status" className="h-8 w-44 text-xs" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
      <option value="">Failed or erroring</option>{["MigrationPending", "Graduating", "MigrationFailed", "Graduated"].map((s) => <option key={s}>{s}</option>)}</Select>}>
      {a.error && <Notice tone="down" className="m-3">{a.error}</Notice>}
      <Paged res={r} onPage={setPage} empty="No migrations to show">
        {(items) => <Table head={["Token", "DEX", "Status", "Attempts", "Worker failures", "Last error", "Updated", ""]}>
          {items.map((m) => <tr key={m.id}>
            <td><Link href={"/token/" + m.token.mint} className="font-mono text-xs hover:text-accent">{m.token.ticker}</Link></td>
            <td className="text-xs">{m.destination}</td>
            <td><StatusBadge status={m.status} /></td>
            <td className="num text-xs">{m.attempts}</td>
            <td className="num text-xs">{m.workerFailures}</td>
            <td className="max-w-72 truncate text-xs text-down" title={m.lastError ?? ""}>{m.lastError ?? "—"}</td>
            <td className="text-xs text-muted">{timeAgo(m.updatedAt)}</td>
            <td>{admin && m.status !== "Graduated" && <Button size="sm" loading={a.busy === m.id} onClick={() => a.run(m.id, () => api.admin.retryMigration(token, m.token.mint))}>Retry</Button>}</td>
          </tr>)}
        </Table>}
      </Paged>
    </Panel>
  );
}

function Reports({ token }: { token: string }) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("OPEN");
  const r = useResource((s) => api.admin.reports(token, { page, status }, s), [token, page, status]);
  const a = useAction(r.reload);
  const resolve = (id: string, s: "REVIEWING" | "RESOLVED" | "DISMISSED") => {
    let resolution: string | undefined;
    if (s !== "REVIEWING") { const v = window.prompt("Resolution note (optional)"); if (v === null) return; resolution = v.trim() || undefined; }
    a.run(id, () => api.admin.updateReport(token, id, { status: s, ...(resolution ? { resolution } : {}) }));
  };
  return (
    <Panel title="Reports" bodyClassName="" action={<Select aria-label="Report status" className="h-8 w-36 text-xs" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
      <option value="">All</option>{["OPEN", "REVIEWING", "RESOLVED", "DISMISSED"].map((s) => <option key={s}>{s}</option>)}</Select>}>
      {a.error && <Notice tone="down" className="m-3">{a.error}</Notice>}
      <Paged res={r} onPage={setPage} empty="No reports">
        {(items) => <ul className="divide-y divide-line/70">{items.map((x) => (
          <li key={x.id} className="space-y-2 p-3 sm:p-4">
            <div className="flex flex-wrap items-center gap-2 text-[13px]">
              <Badge tone={x.status === "OPEN" ? "warn" : x.status === "REVIEWING" ? "accent" : "neutral"}>{x.status}</Badge>
              <span className="font-medium capitalize">{x.reason}</span>
              {x.token ? <Link href={"/token/" + x.token.mint} className="font-mono text-xs text-accent">{x.token.ticker}</Link> : x.reportedUser && <Address value={x.reportedUser.wallet} href={"/creator/" + x.reportedUser.wallet} />}
              <span className="ml-auto text-xs text-muted">by <Address value={x.reporter.wallet} copy={false} /> · {timeAgo(x.createdAt)}</span>
            </div>
            {x.details && <p className="break-words text-[13px] text-silver">{x.details}</p>}
            {x.resolution && <p className="text-xs text-muted">Resolution: {x.resolution}</p>}
            <div className="flex flex-wrap gap-1.5">
              {x.status === "OPEN" && <Button size="sm" disabled={!!a.busy} onClick={() => resolve(x.id, "REVIEWING")}>Review</Button>}
              {(x.status === "OPEN" || x.status === "REVIEWING") && <>
                <Button size="sm" disabled={!!a.busy} onClick={() => resolve(x.id, "RESOLVED")}>Resolve</Button>
                <Button size="sm" variant="ghost" disabled={!!a.busy} onClick={() => resolve(x.id, "DISMISSED")}>Dismiss</Button>
              </>}
              {x.token && <Button size="sm" variant={x.token.hidden ? "secondary" : "danger"} disabled={!!a.busy}
                onClick={() => a.run(x.id, () => api.admin.hideToken(token, x.token!.mint, !x.token!.hidden, x.token!.hidden ? undefined : "Report: " + x.reason))}>{x.token.hidden ? "Unhide token" : "Hide token"}</Button>}
              {x.reportedUser && <Button size="sm" variant="danger" disabled={!!a.busy} onClick={() => a.run(x.id, () => api.admin.banUser(token, x.reportedUser!.wallet, true, "Report: " + x.reason))}>Ban wallet</Button>}
            </div>
          </li>))}</ul>}
      </Paged>
    </Panel>
  );
}

function Users({ token }: { token: string }) {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [banned, setBanned] = useState("");
  const dq = useDebounced(q.trim());
  const r = useResource((s) => api.admin.users(token, { page, q: dq, banned }, s), [token, page, dq, banned]);
  const a = useAction(r.reload);
  const toggle = (wallet: string, ban: boolean) => {
    let reason: string | undefined;
    if (ban) { const v = window.prompt("Ban reason"); if (v === null) return; reason = v.trim() || undefined; }
    a.run(wallet, () => api.admin.banUser(token, wallet, ban, reason));
  };
  return (
    <Panel title="Users" bodyClassName="" action={<div className="flex w-full gap-2 sm:w-auto">
      <Input aria-label="Search users" placeholder="Wallet or username" className="h-8 text-xs sm:w-48" value={q} maxLength={64} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      <Select aria-label="Filter users" className="h-8 w-28 text-xs" value={banned} onChange={(e) => { setBanned(e.target.value); setPage(1); }}><option value="">All</option><option value="true">Banned</option><option value="false">Active</option></Select></div>}>
      {a.error && <Notice tone="down" className="m-3">{a.error}</Notice>}
      <Paged res={r} onPage={setPage} empty="No users found">
        {(items) => <Table head={["Wallet", "Username", "Role", "Tokens", "Trades", "Reports", "Status", ""]}>
          {items.map((u) => <tr key={u.wallet}>
            <td><Address value={u.wallet} href={"/creator/" + u.wallet} /></td>
            <td className="text-xs">{u.username ?? "—"}</td>
            <td className="text-xs">{u.role}</td>
            <td className="num text-xs">{u.tokens}</td><td className="num text-xs">{u.trades}</td><td className="num text-xs">{u.reports}</td>
            <td>{u.banned ? <span title={u.banReason ?? ""}><Badge tone="down">Banned</Badge></span> : <Badge tone="up">Active</Badge>}</td>
            <td>{u.role === "user" && <Button size="sm" variant={u.banned ? "secondary" : "danger"} loading={a.busy === u.wallet} onClick={() => toggle(u.wallet, !u.banned)}>{u.banned ? "Unban" : "Ban"}</Button>}</td>
          </tr>)}
        </Table>}
      </Paged>
    </Panel>
  );
}

function Fees({ token }: { token: string }) {
  const r = useResource((s) => api.admin.fees(token, s), [token]);
  if (r.error && !r.data) return <Panel><ErrorState error={r.error} retry={r.reload} /></Panel>;
  if (!r.data) return <Panel><LoadingRows /></Panel>;
  return <FeeForm key={JSON.stringify(r.data.config)} token={token} data={r.data} reload={r.reload} />;
}

function FeeForm({ token, data, reload }: { token: string; data: AdminFees; reload: () => void }) {
  const w = useAppWallet();
  const c = data.config, l = data.limits;
  const [platform, setPlatform] = useState(String(c.platformFeeBps));
  const [creator, setCreator] = useState(String(c.creatorFeeBps));
  const [threshold, setThreshold] = useState(unitsToString(c.graduationThreshold, 9));
  const [recipient, setRecipient] = useState(c.feeRecipient);
  const [paused, setPaused] = useState(c.paused);
  const [tx, setTx] = useState<TxState>({ status: "idle" });
  const [busy, setBusy] = useState(false);
  const p = Number(platform), cr = Number(creator), th = parseUnits(threshold, 9);
  const errs = {
    p: !/^\d+$/.test(platform) || p > Number(l.maxPlatformFeeBps) ? "0 to " + l.maxPlatformFeeBps + " bps" : null,
    c: !/^\d+$/.test(creator) || cr > Number(l.maxCreatorFeeBps) ? "0 to " + l.maxCreatorFeeBps + " bps" : null,
    t: th === null || th < BigInt(l.minGraduationThreshold) || th > BigInt(l.maxGraduationThreshold) ? "Between " + formatSol(l.minGraduationThreshold) + " and " + formatSol(l.maxGraduationThreshold) : null,
    r: isAddress(recipient.trim()) ? null : "Invalid address",
  };
  const changes = {
    ...(p !== c.platformFeeBps ? { platformFeeBps: p } : {}), ...(cr !== c.creatorFeeBps ? { creatorFeeBps: cr } : {}),
    ...(th !== null && th !== BigInt(c.graduationThreshold) ? { graduationThreshold: th.toString() } : {}),
    ...(recipient.trim() !== c.feeRecipient ? { feeRecipient: recipient.trim() } : {}), ...(paused !== c.paused ? { paused } : {}),
  };
  const onchain = w.address === c.admin;
  const submit = async () => {
    if (!w.address) return;
    setBusy(true); setTx({ status: "idle" });
    try {
      const f = await api.admin.feeTx(token, changes);
      const vtx = decodeTransaction(f.transaction);
      const call = inspectPrepared(vtx, { payer: w.address, instruction: "update_config" });
      verifyConfigArgs(call, { feeRecipient: recipient.trim(), platformFeeBps: p, creatorFeeBps: cr, graduationThreshold: th ?? BigInt(c.graduationThreshold), paused });
      const r = await w.execute({ tx: vtx, lastValidBlockHeight: f.lastValidBlockHeight, onState: setTx });
      if (r.status === "confirmed") setTimeout(reload, 1500);
    } catch (e) { setTx({ status: "failed", message: errorMessage(e) }); } finally { setBusy(false); }
  };
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="On-chain configuration">
        <Row label="Admin" value={<Address value={c.admin} />} />
        <Row label="Fee recipient" value={<Address value={c.feeRecipient} />} />
        <Row label="Platform fee" value={formatBps(c.platformFeeBps)} />
        <Row label="Creator fee" value={formatBps(c.creatorFeeBps)} />
        <Row label="Graduation threshold" value={formatSol(c.graduationThreshold)} />
        <Row label="Paused" value={c.paused ? "Yes" : "No"} />
        <Row label="Raydium config" value={c.raydiumAmmConfig ? <Address value={c.raydiumAmmConfig} /> : "Not set"} />
        <Row label="Meteora fallback" value={c.meteoraFallbackConfig ? <Address value={c.meteoraFallbackConfig} /> : "Not set"} />
      </Panel>
      <Panel title="Update fees">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          {!onchain && <Notice tone="warn">Only the on-chain admin wallet can sign fee changes.</Notice>}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Platform fee (bps)" htmlFor="f-p" error={errs.p} hint={formatBps(p || 0)}><Input id="f-p" inputMode="numeric" value={platform} onChange={(e) => setPlatform(e.target.value)} /></Field>
            <Field label="Creator fee (bps)" htmlFor="f-c" error={errs.c} hint={formatBps(cr || 0)}><Input id="f-c" inputMode="numeric" value={creator} onChange={(e) => setCreator(e.target.value)} /></Field>
          </div>
          <Field label="Graduation threshold (SOL)" htmlFor="f-t" error={errs.t}><Input id="f-t" inputMode="decimal" value={threshold} onChange={(e) => setThreshold(e.target.value)} /></Field>
          <Field label="Fee recipient" htmlFor="f-r" error={errs.r}><Input id="f-r" className="num text-xs" value={recipient} onChange={(e) => setRecipient(e.target.value)} /></Field>
          <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={paused} onChange={(e) => setPaused(e.target.checked)} />Pause launches and buys</label>
          <p className="text-xs text-muted">New fees and thresholds apply to future launches only.</p>
          <Button type="submit" variant="primary" loading={busy} disabled={!onchain || Object.values(errs).some(Boolean) || !Object.keys(changes).length}>Sign update</Button>
          <TxStatusView state={tx} success="Configuration updated on chain." />
        </form>
      </Panel>
    </div>
  );
}

function Health({ token }: { token: string }) {
  const r = useResource((s) => api.admin.health(token, s), [token], { interval: 30_000 });
  const h = r.data;
  if (r.error && !h) return <Panel><ErrorState error={r.error} retry={r.reload} /></Panel>;
  if (!h) return <Panel><LoadingRows /></Panel>;
  const yn = (b: boolean) => <Badge tone={b ? "up" : "down"}>{b ? "OK" : "Issue"}</Badge>;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="Protocol" action={<Button size="sm" variant="ghost" onClick={r.reload}>Refresh</Button>}>
        <Row label="Network" value={h.network} />
        <Row label="Program" value={<Address value={h.programId} />} />
        <Row label="RPC" value={<span className="inline-flex items-center gap-2">{yn(h.rpc.ok)}{h.rpc.slot ?? ""}</span>} />
        {h.protocol ? <>
          <Row label="Paused" value={h.protocol.paused ? "Yes" : "No"} />
          <Row label="On-chain launches" value={h.protocol.onChainLaunches} />
          <Row label="Indexed launches" value={h.protocol.indexedLaunches} />
          <Row label="Launch drift" value={<span className={h.protocol.launchDrift ? "text-warn" : ""}>{h.protocol.launchDrift}</span>} />
          <Row label="Raydium configured" value={yn(h.protocol.raydiumConfigured)} />
          <Row label="Meteora fallback" value={yn(h.protocol.meteoraFallbackConfigured)} />
          <Row label="Fee vault" value={h.protocol.feeVaultBalance === null ? "—" : formatSol(h.protocol.feeVaultBalance, { digits: 6 })} />
        </> : <Notice tone="down">Protocol config couldn't be read.</Notice>}
      </Panel>
      <Panel title="Indexer and workers">
        <Row label="Last slot" value={h.indexer?.lastSlot ?? "—"} />
        <Row label="Heartbeat" value={timeAgo(h.indexer?.heartbeatAt)} />
        <Row label="Last reconcile" value={timeAgo(h.indexer?.reconciledAt)} />
        <Row label="Last signature" value={h.indexer?.lastSignature ? <Address value={h.indexer.lastSignature} kind="tx" /> : "—"} />
        <Row label="Stuck migrations" value={h.stuckMigrations} />
        <Row label="Metadata errors" value={h.metadataErrors} />
        {h.indexer?.lastError && <Notice tone="down" className="mt-2">{h.indexer.lastError}</Notice>}
      </Panel>
    </div>
  );
}

function Logs({ token }: { token: string }) {
  const [page, setPage] = useState(1);
  const [action, setAction] = useState("");
  const r = useResource((s) => api.admin.logs(token, { page, limit: 25, action }, s), [token, page, action]);
  return (
    <Panel title="Audit log" bodyClassName="" action={<Select aria-label="Action" className="h-8 w-48 text-xs" value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }}>
      <option value="">All actions</option>
      {["migration.retry", "report.update", "user.ban", "user.unban", "token.hide", "token.unhide", "fees.transaction_built"].map((a) => <option key={a}>{a}</option>)}</Select>}>
      <Paged res={r} onPage={setPage} empty="No audit entries">
        {(items) => <Table head={["Time", "Admin", "Role", "Action", "Target", "Details"]}>
          {items.map((l) => <tr key={l.id}>
            <td className="text-xs text-muted">{formatDate(l.createdAt)}</td>
            <td><Address value={l.admin} copy={false} /></td>
            <td className="text-xs">{l.role}</td>
            <td className="num text-xs text-accent">{l.action}</td>
            <td className="num text-xs">{l.target ? shortAddress(l.target, 6) : "—"}</td>
            <td className="max-w-80 truncate font-mono text-[11px] text-muted" title={JSON.stringify(l.details)}>{JSON.stringify(l.details)}</td>
          </tr>)}
        </Table>}
      </Paged>
    </Panel>
  );
}
