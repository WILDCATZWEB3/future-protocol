"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { explorerUrl, config, NETWORK_LABEL } from "@/lib/config";
import { formatSol, formatTokens, shortAddress } from "@/lib/format";
import { useResource } from "@/lib/hooks";
import { useAppWallet } from "./WalletProvider";
import { Button, CopyButton, Icon, Modal, Notice, cx } from "./ui";
import { TokenImage } from "./TokenImage";

export function mobileWalletLink(name: string, href: string): string | null {
  const u = encodeURIComponent(href);
  const ref = encodeURIComponent(new URL(href).origin);
  if (name === "Phantom") return `https://phantom.app/ul/browse/${u}?ref=${ref}`;
  if (name === "Solflare") return `https://solflare.com/ul/v1/browse/${u}?ref=${ref}`;
  if (name === "Backpack") return `https://backpack.app/ul/v1/browse/${u}?ref=${ref}`;
  return null;
}

export function WalletPicker() {
  const w = useAppWallet();
  const [mobile, setMobile] = useState(false);
  useEffect(() => { setMobile(/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)); }, []);
  return (
    <Modal open={w.pickerOpen} onClose={w.closePicker} title="Connect a wallet">
      <p className="mb-3 text-[13px] text-muted">Connect a Solana wallet on {NETWORK_LABEL[config.network]}. FUTURE never asks for your seed phrase or private key.</p>
      {w.error && <Notice tone="down" className="mb-3">{w.error}</Notice>}
      <ul className="space-y-1.5">
        {w.options.map((o) => {
          const ready = o.installed || o.loadable;
          const deep = mobile && !o.installed && typeof window !== "undefined" ? mobileWalletLink(o.name, window.location.href) : null;
          const inner = (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={o.icon} alt="" className="size-7 rounded-[6px]" />
              <span className="flex-1 text-left text-sm font-medium">{o.name === "Mobile Wallet Adapter" ? "Mobile wallet" : o.name}</span>
              <span className={cx("text-xs", o.installed ? "text-up" : "text-muted")}>
                {w.connecting && w.walletName === o.name ? "Connecting…" : o.installed ? "Detected" : deep ? "Open in app" : o.loadable ? "Available" : "Install"}
              </span>
            </>
          );
          const cls = "flex w-full cursor-pointer items-center gap-3 rounded-[4px] border border-line bg-surface px-3 py-2.5 transition-colors hover:border-accent/60";
          return (
            <li key={o.name}>
              {deep ? <a className={cls} href={deep}>{inner}</a>
                : ready ? <button type="button" className={cls} disabled={w.connecting} onClick={() => w.connect(o.name)}>{inner}</button>
                : <a className={cls} href={o.url} target="_blank" rel="noopener noreferrer">{inner}</a>}
            </li>
          );
        })}
      </ul>
      {config.network === "devnet" && <p className="mt-3 text-xs text-muted">On Devnet, turn on your wallet's test network setting so balances show up there too.</p>}
    </Modal>
  );
}

export function WalletButton() {
  const w = useAppWallet();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", h); document.addEventListener("keydown", k);
    return () => { document.removeEventListener("mousedown", h); document.removeEventListener("keydown", k); };
  }, [open]);
  const holdings = useResource(open && w.address ? (s) => api.portfolio(w.address!, { limit: 1 }, s) : null, [open, w.address, w.balanceVersion]);

  if (!w.address) {
    return <Button variant="primary" size="sm" onClick={w.openPicker} loading={w.connecting} className="h-9">
      {!w.connecting && <Icon name="wallet" className="size-3.5" />}<span className="sm:hidden">Connect</span><span className="hidden sm:inline">Connect wallet</span>
    </Button>;
  }
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((v) => !v)}
        className="flex h-9 cursor-pointer items-center gap-2 rounded-[4px] border border-line-strong bg-surface px-2.5 text-xs hover:border-silver">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {w.walletIcon && <img src={w.walletIcon} alt="" className="size-4 rounded" />}
        <span className="num">{shortAddress(w.address)}</span>
        {w.solBalance !== null && <span className="num hidden border-l border-line-strong pl-2 text-muted xl:inline">{formatSol(w.solBalance)}</span>}
      </button>
      {open && (
        <div role="menu" className="fade-in absolute right-0 top-11 z-40 w-[min(18rem,calc(100vw-24px))] rounded-[6px] border border-line-strong bg-panel shadow-2xl shadow-black">
          <div className="border-b border-line p-3">
            <div className="text-[11px] uppercase tracking-wider text-muted">{w.walletName} · {NETWORK_LABEL[config.network]}</div>
            <div className="mt-1 flex items-center gap-1"><span className="num truncate text-xs">{w.address}</span><CopyButton value={w.address} label="Copy address" /></div>
            <div className="num mt-2 text-lg">{w.solBalance === null ? "…" : formatSol(w.solBalance, { digits: 4 })}</div>
          </div>
          <div className="max-h-48 overflow-y-auto border-b border-line p-3">
            <div className="mb-1.5 text-[11px] uppercase tracking-wider text-muted">FUTURE tokens</div>
            {holdings.loading && !holdings.data ? <p className="text-xs text-muted">Loading…</p>
              : holdings.error ? <p className="text-xs text-down">{holdings.error}</p>
              : !holdings.data?.holdings.length ? <p className="text-xs text-muted">No FUTURE tokens yet.</p>
              : holdings.data.holdings.slice(0, 6).map((h) => (
                <Link key={h.mint} href={"/token/" + h.mint} onClick={() => setOpen(false)} className="flex items-center gap-2 py-1 text-xs hover:text-accent">
                  <TokenImage src={h.image} ticker={h.ticker} size={18} /><span className="flex-1 truncate">{h.ticker}</span>
                  <span className="num text-silver">{formatTokens(h.balance, h.decimals)}</span>
                </Link>
              ))}
          </div>
          <div className="p-1.5 text-[13px]">
            {[["/portfolio", "Portfolio"], ["/creator/" + w.address, "Profile"], ...(w.session && w.session.role !== "user" ? [["/admin", "Admin"]] : [])].map(([h, l]) => (
              <Link key={h} role="menuitem" href={h} onClick={() => setOpen(false)} className="block rounded px-2 py-1.5 text-silver hover:bg-raised hover:text-fg">{l}</Link>
            ))}
            <a role="menuitem" href={explorerUrl("address", w.address)} target="_blank" rel="noopener noreferrer" className="block rounded px-2 py-1.5 text-silver hover:bg-raised hover:text-fg">View on explorer</a>
            <button role="menuitem" type="button" onClick={() => { setOpen(false); w.disconnect(); }} className="block w-full cursor-pointer rounded px-2 py-1.5 text-left text-down hover:bg-raised">Disconnect</button>
          </div>
        </div>
      )}
    </div>
  );
}

export function ConnectPrompt({ title, children }: { title: string; children?: React.ReactNode }) {
  const w = useAppWallet();
  return (
    <div className="flex flex-col items-center px-4 py-14 text-center">
      <Icon name="wallet" className="mb-3 size-6 text-accent" />
      <p className="text-sm font-medium">{title}</p>
      {children && <p className="mt-1 max-w-md text-[13px] text-muted">{children}</p>}
      <Button variant="primary" className="mt-4" onClick={w.openPicker}>Connect wallet</Button>
    </div>
  );
}
