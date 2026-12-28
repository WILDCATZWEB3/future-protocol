"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { config, NETWORK_LABEL } from "@/lib/config";
import { formatSol, isAddress } from "@/lib/format";
import { useDebounced, useResource } from "@/lib/hooks";
import { useAppWallet } from "./WalletProvider";
import { WalletButton, WalletPicker } from "./WalletButton";
import { TokenImage } from "./TokenImage";
import { Icon, Logo, cx } from "./ui";

export const NAV = [
  ["/", "Home"], ["/explore", "Explore"], ["/launch", "Launch"], ["/trending", "Trending"],
  ["/graduated", "Graduated"], ["/portfolio", "Portfolio"], ["/leaderboard", "Leaderboard"], ["/docs", "Documentation"],
] as const;

export function NetworkIndicator() {
  const w = useAppWallet();
  const net = w.detectedNetwork ?? config.network;
  const bad = !!w.networkMismatch;
  const down = !w.health || w.health.status !== "ok";
  const title = bad ? w.networkMismatch! : down ? "API or RPC is degraded" : w.health?.indexer.alive ? "Connected. Indexer is live." : "Connected. Indexer heartbeat is stale.";
  return (
    <span title={title} aria-label={"Network: " + NETWORK_LABEL[net] + ". " + title}
      className={cx("inline-flex h-7 items-center gap-1.5 rounded-[4px] border px-2 font-mono text-[11px]", bad ? "border-down/50 text-down" : "border-line text-silver")}>
      <span className={cx("size-1.5 rounded-full", bad ? "bg-down" : down ? "bg-warn" : "bg-up pulse-dot")} />
      {NETWORK_LABEL[net]}
    </span>
  );
}

export function GlobalSearch({ onDone, autoFocus }: { onDone?: () => void; autoFocus?: boolean }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [idx, setIdx] = useState(-1);
  const term = useDebounced(q.trim(), 250);
  const ref = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const res = useResource(term ? (s) => api.tokens({ q: term.slice(0, 64), limit: 6 }, s) : null, [term]);
  const items = term ? res.data?.items ?? [] : [];

  useEffect(() => {
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(t.tagName) && input.current?.offsetParent) { e.preventDefault(); input.current.focus(); }
    };
    document.addEventListener("mousedown", h); document.addEventListener("keydown", k);
    return () => { document.removeEventListener("mousedown", h); document.removeEventListener("keydown", k); };
  }, []);

  const go = (href: string) => { setOpen(false); setQ(""); setIdx(-1); input.current?.blur(); onDone?.(); router.push(href); };
  const submit = () => {
    const v = q.trim();
    if (!v) return;
    if (idx >= 0 && items[idx]) return go("/token/" + items[idx].mint);
    if (isAddress(v) && items.length === 0 && res.data) return go("/creator/" + v);
    go("/explore?q=" + encodeURIComponent(v));
  };

  return (
    <div ref={ref} className="relative w-full" role="search">
      <Icon name="search" className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted" />
      <input ref={input} autoFocus={autoFocus} value={q} maxLength={64} aria-label="Search tokens" placeholder="Search tokens"
        role="combobox" aria-expanded={open && !!term} aria-controls="global-search-results"
        onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setOpen(true); setIdx(-1); }}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); submit(); }
          else if (e.key === "ArrowDown") { e.preventDefault(); setIdx((i) => Math.min(items.length - 1, i + 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setIdx((i) => Math.max(-1, i - 1)); }
          else if (e.key === "Escape") { setOpen(false); input.current?.blur(); }
        }}
        className="h-9 w-full rounded-[4px] border border-line bg-surface pl-8 pr-2 text-[13px] placeholder:text-faint focus:border-accent focus:outline-none" />
      {open && term && (
        <div id="global-search-results" role="listbox" className="absolute left-0 right-0 top-10 z-40 min-w-full overflow-hidden rounded-[6px] border border-line-strong bg-panel shadow-2xl shadow-black sm:min-w-72">
          {res.loading && !res.data ? <p className="p-3 text-xs text-muted">Searching…</p>
            : res.error ? <p className="p-3 text-xs text-down">{res.error}</p>
            : items.length === 0 ? (
              <div className="p-3 text-xs text-muted">
                No tokens match "{term}".
                {isAddress(term) && <button type="button" className="mt-2 block cursor-pointer text-accent" onClick={() => go("/creator/" + term)}>Open wallet profile</button>}
              </div>
            ) : items.map((t, i) => (
              <button key={t.mint} type="button" role="option" aria-selected={i === idx} onMouseEnter={() => setIdx(i)} onClick={() => go("/token/" + t.mint)}
                className={cx("flex w-full cursor-pointer items-center gap-2.5 px-3 py-2 text-left", i === idx && "bg-raised")}>
                <TokenImage src={t.image} ticker={t.ticker} size={26} />
                <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-medium">{t.ticker}</span><span className="block truncate text-xs text-muted">{t.name}</span></span>
                <span className="num text-xs text-silver">{formatSol(t.marketCap)}</span>
              </button>
            ))}
          {items.length > 0 && <button type="button" onClick={() => go("/explore?q=" + encodeURIComponent(term))} className="block w-full cursor-pointer border-t border-line px-3 py-2 text-left text-xs text-accent hover:bg-raised">See all results</button>}
        </div>
      )}
    </div>
  );
}

function ProfileLink({ onClick, full }: { onClick?: () => void; full?: boolean }) {
  const w = useAppWallet();
  const cls = full ? "flex w-full items-center gap-2 rounded-[4px] px-3 py-2.5 text-sm text-silver hover:bg-raised" : "inline-flex size-9 cursor-pointer items-center justify-center rounded-[4px] border border-line text-silver hover:border-silver hover:text-fg";
  if (w.address) return <Link href={"/creator/" + w.address} onClick={onClick} aria-label="Your profile" title="Your profile" className={cls}><Icon name="user" />{full && "Your profile"}</Link>;
  return <button type="button" aria-label="Connect to view your profile" title="Connect to view your profile" onClick={() => { onClick?.(); w.openPicker(); }} className={cx(cls, "cursor-pointer")}><Icon name="user" />{full && "Profile"}</button>;
}

export function Navbar() {
  const path = usePathname();
  const w = useAppWallet();
  const [menu, setMenu] = useState(false);
  useEffect(() => setMenu(false), [path]);
  const active = (h: string) => (h === "/" ? path === "/" : path.startsWith(h));

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-bg/95 backdrop-blur">
      <div className="container-x flex h-14 items-center gap-2 xl:gap-4">
        <Link href="/" aria-label="FUTURE home" className="shrink-0"><Logo /></Link>
        <nav aria-label="Main" className="hidden min-w-0 items-center xl:flex">
          {NAV.map(([h, l]) => (
            <Link key={h} href={h} aria-current={active(h) ? "page" : undefined}
              className={cx("relative whitespace-nowrap px-2 py-1.5 text-[13px] transition-colors", active(h) ? "text-fg after:absolute after:inset-x-2 after:-bottom-[11px] after:h-px after:bg-accent" : "text-muted hover:text-fg")}>
              {l}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex min-w-0 items-center gap-1.5 sm:gap-2">
          <div className="hidden w-44 md:block xl:w-48"><GlobalSearch /></div>
          <span className="hidden sm:inline-flex"><NetworkIndicator /></span>
          <span className="hidden sm:inline-flex"><ProfileLink /></span>
          <WalletButton />
          <button type="button" aria-label={menu ? "Close menu" : "Open menu"} aria-expanded={menu} aria-controls="mobile-menu" onClick={() => setMenu((m) => !m)}
            className="inline-flex size-9 cursor-pointer items-center justify-center rounded-[4px] border border-line text-silver xl:hidden">
            <Icon name={menu ? "x" : "menu"} />
          </button>
        </div>
      </div>
      {menu && (
        <div id="mobile-menu" className="max-h-[calc(100dvh-56px)] overflow-y-auto border-t border-line bg-bg xl:hidden">
          <div className="container-x space-y-3 py-3">
            <div className="md:hidden"><GlobalSearch onDone={() => setMenu(false)} /></div>
            <nav aria-label="Mobile" className="grid grid-cols-2 gap-1">
              {NAV.map(([h, l]) => (
                <Link key={h} href={h} onClick={() => setMenu(false)} aria-current={active(h) ? "page" : undefined}
                  className={cx("rounded-[4px] border px-3 py-2.5 text-sm", active(h) ? "border-accent/50 bg-accent/5 text-fg" : "border-line text-silver")}>{l}</Link>
              ))}
            </nav>
            <div className="flex items-center justify-between gap-2 border-t border-line pt-3">
              <div className="min-w-0 flex-1"><ProfileLink full onClick={() => setMenu(false)} /></div>
              <NetworkIndicator />
            </div>
          </div>
        </div>
      )}
      {w.networkMismatch && <div role="alert" className="border-t border-down/40 bg-down/10 px-3 py-1.5 text-center text-xs text-down">{w.networkMismatch}</div>}
      <WalletPicker />
    </header>
  );
}

export function Footer() {
  return (
    <footer className="mt-16 border-t border-line">
      <div className="container-x flex flex-col gap-4 py-6 text-xs text-muted md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-3"><Logo className="text-fg" /><span>Solana token launchpad. Every ticker ends in TURE.</span></div>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-4 gap-y-2">
          <Link className="hover:text-fg" href="/docs#fees">Fees</Link>
          <Link className="hover:text-fg" href="/docs#security">Security</Link>
          <Link className="hover:text-fg" href="/docs#api">API</Link>
          <Link className="hover:text-fg" href="/docs">Documentation</Link>
          <Link className="hover:text-fg" href="/admin">Admin</Link>
        </nav>
      </div>
      <div className="container-x pb-6 text-[11px] text-faint">Tokens launched on FUTURE are created by users. Nothing here is investment advice. The smart contracts haven't had an independent audit yet.</div>
    </footer>
  );
}
