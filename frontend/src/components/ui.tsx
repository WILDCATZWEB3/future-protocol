"use client";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { explorerUrl } from "@/lib/config";
import { shortAddress } from "@/lib/format";
import type { CurveStatus, Pagination as P } from "@/lib/types";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

type Variant = "primary" | "secondary" | "ghost" | "danger" | "up" | "down";
const VARIANTS: Record<Variant, string> = {
  primary: "bg-fg text-bg hover:bg-accent border border-transparent",
  secondary: "bg-surface text-fg border border-line-strong hover:border-silver hover:bg-raised",
  ghost: "text-silver border border-transparent hover:text-fg hover:bg-raised",
  danger: "bg-transparent text-down border border-down/50 hover:bg-down/10",
  up: "bg-up text-bg border border-transparent hover:brightness-110",
  down: "bg-down text-bg border border-transparent hover:brightness-110",
};
const SIZES = { sm: "h-8 px-3 text-xs", md: "h-10 px-4 text-sm", lg: "h-12 px-6 text-sm tracking-wide" };
export const buttonClass = (v: Variant = "secondary", s: keyof typeof SIZES = "md", extra?: string) =>
  cx("inline-flex items-center justify-center gap-2 rounded-[4px] font-medium whitespace-nowrap transition-colors duration-150 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer", VARIANTS[v], SIZES[s], extra);

export function Button({ variant = "secondary", size = "md", className, loading, children, disabled, type = "button", ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: keyof typeof SIZES; loading?: boolean }) {
  return (
    <button type={type} className={buttonClass(variant, size, className)} disabled={disabled || loading} {...rest}>
      {loading && <Spinner />}
      {children}
    </button>
  );
}

export function LinkButton({ href, variant = "secondary", size = "md", className, children, external }:
  { href: string; variant?: Variant; size?: keyof typeof SIZES; className?: string; children: ReactNode; external?: boolean }) {
  const c = buttonClass(variant, size, className);
  return external ? <a href={href} target="_blank" rel="noopener noreferrer" className={c}>{children}</a> : <Link href={href} className={c}>{children}</Link>;
}

export function Spinner({ className }: { className?: string }) {
  return <span aria-hidden className={cx("inline-block size-3.5 shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent", className)} />;
}

export function Panel({ title, action, children, className, bodyClassName, id }:
  { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string; id?: string }) {
  return (
    <section id={id} className={cx("min-w-0 rounded-[6px] border border-line bg-panel", className)}>
      {(title || action) && (
        <header className="flex min-h-11 flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2 sm:px-4">
          {title && <h2 className="text-[13px] font-semibold text-fg">{title}</h2>}
          {action}
        </header>
      )}
      <div className={bodyClassName ?? "p-3 sm:p-4"}>{children}</div>
    </section>
  );
}

export function PageHeader({ eyebrow, title, description, action }: { eyebrow?: string; title: string; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5 pt-6 sm:pt-8">
      <div className="min-w-0">
        {eyebrow && <p className="eyebrow mb-2">{eyebrow}</p>}
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
        {description && <p className="mt-2 max-w-2xl text-sm text-silver">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function Stat({ label, value, sub, className }: { label: ReactNode; value: ReactNode; sub?: ReactNode; className?: string }) {
  return (
    <div className={cx("min-w-0", className)}>
      <div className="truncate text-[11px] uppercase tracking-wider text-muted">{label}</div>
      <div className="num mt-1 truncate text-[15px] font-medium text-fg">{value}</div>
      {sub && <div className="mt-0.5 truncate text-xs text-muted">{sub}</div>}
    </div>
  );
}

export function StatStrip({ children, cols = "lg:grid-cols-5" }: { children: ReactNode; cols?: string }) {
  return <div className={cx("grid grid-cols-2 gap-px overflow-hidden rounded-[6px] border border-line bg-line [&>*]:bg-panel [&>*]:p-3 sm:[&>*]:p-4", cols)}>{children}</div>;
}

export function Row({ label, value, className }: { label: ReactNode; value: ReactNode; className?: string }) {
  return (
    <div className={cx("flex items-start justify-between gap-3 py-1.5 text-[13px]", className)}>
      <span className="shrink-0 text-muted">{label}</span>
      <span className="num min-w-0 break-words text-right text-fg">{value}</span>
    </div>
  );
}

type Tone = "neutral" | "accent" | "up" | "down" | "warn";
const TONES: Record<Tone, string> = {
  neutral: "border-line-strong text-silver", accent: "border-accent/40 text-accent bg-accent/5",
  up: "border-up/40 text-up bg-up/5", down: "border-down/40 text-down bg-down/5", warn: "border-warn/40 text-warn bg-warn/5",
};
export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cx("inline-flex h-5 items-center gap-1 whitespace-nowrap rounded-[3px] border px-1.5 font-mono text-[10.5px] uppercase tracking-wide", TONES[tone], className)}>{children}</span>;
}

export const STATUS_META: Record<CurveStatus, { label: string; tone: Tone; hint: string }> = {
  Active: { label: "Active", tone: "up", hint: "Trading on the bonding curve." },
  MigrationPending: { label: "Migration pending", tone: "warn", hint: "The curve is full. Trading has stopped and liquidity is waiting to migrate." },
  Graduating: { label: "Graduating", tone: "accent", hint: "Liquidity is being moved into the DEX pool." },
  MigrationFailed: { label: "Migration failed", tone: "down", hint: "The last migration attempt failed. Funds stay locked in the curve vaults and migration will be retried." },
  Graduated: { label: "Graduated", tone: "accent", hint: "Liquidity has migrated to a verified DEX pool." },
};
export function StatusBadge({ status }: { status: CurveStatus }) {
  const m = STATUS_META[status] ?? { label: status, tone: "neutral" as Tone, hint: "" };
  return <span title={m.hint}><Badge tone={m.tone}><span className="size-1.5 rounded-full bg-current" />{m.label}</Badge></span>;
}

export function Progress({ bps, className, label }: { bps: number; className?: string; label?: string }) {
  const pct = Math.max(0, Math.min(100, bps / 100));
  return (
    <div role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={label ?? "Bonding curve progress"}
      className={cx("h-1.5 w-full overflow-hidden rounded-full bg-raised", className)}>
      <div className="h-full rounded-full bg-accent-strong transition-[width] duration-500" style={{ width: pct + "%" }} />
    </div>
  );
}

const field = "w-full min-w-0 rounded-[4px] border border-line-strong bg-surface px-3 text-sm text-fg placeholder:text-faint transition-colors focus:border-accent focus:outline-none disabled:opacity-50";
export function Input({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) { return <input className={cx(field, "h-10", className)} {...p} />; }
export function Textarea({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) { return <textarea className={cx(field, "py-2", className)} {...p} />; }
export function Select({ className, ...p }: SelectHTMLAttributes<HTMLSelectElement>) { return <select className={cx(field, "h-10 pr-8", className)} {...p} />; }

export function Field({ label, hint, error, children, htmlFor }: { label: ReactNode; hint?: ReactNode; error?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="min-w-0">
      <label htmlFor={htmlFor} className="mb-1.5 block text-xs font-medium text-silver">{label}</label>
      {children}
      {error ? <p role="alert" className="mt-1 text-xs text-down">{error}</p> : hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, items, label, className, stretch }:
  { value: T; onChange: (v: T) => void; items: readonly (readonly [T, ReactNode])[]; label: string; className?: string; stretch?: boolean }) {
  return (
    <div role="tablist" aria-label={label} className={cx("no-scrollbar flex max-w-full gap-0.5 overflow-x-auto rounded-[4px] border border-line bg-surface p-0.5", className)}>
      {items.map(([k, l]) => (
        <button key={k} type="button" role="tab" aria-selected={value === k} onClick={() => onChange(k)}
          className={cx("h-7 shrink-0 cursor-pointer whitespace-nowrap rounded-[3px] px-2.5 text-xs font-medium transition-colors", stretch && "flex-1",
            value === k ? "bg-line-strong text-fg" : "text-muted hover:text-fg")}>
          {l}
        </button>
      ))}
    </div>
  );
}

export function Notice({ tone = "neutral", title, children, className }: { tone?: Tone; title?: ReactNode; children?: ReactNode; className?: string }) {
  const border = { neutral: "border-l-line-strong", accent: "border-l-accent", up: "border-l-up", down: "border-l-down", warn: "border-l-warn" }[tone];
  return (
    <div role={tone === "down" ? "alert" : "status"} className={cx("rounded-[4px] border border-line border-l-2 bg-surface px-3 py-2.5 text-[13px] text-silver", border, className)}>
      {title && <div className="font-medium text-fg">{title}</div>}
      {children && <div className={cx("break-words", title ? "mt-0.5" : undefined)}>{children}</div>}
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
      <p className="text-sm font-medium text-fg">{title}</p>
      {children && <p className="mt-1 max-w-md text-[13px] text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, retry }: { error: string; retry?: () => void }) {
  return <Empty title="Couldn't load this data" action={retry && <Button size="sm" onClick={retry}>Try again</Button>}>{error}</Empty>;
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cx("animate-pulse rounded-[3px] bg-raised", className)} />;
}
export function LoadingRows({ rows = 5 }: { rows?: number }) {
  return <div className="space-y-2 p-4" aria-busy="true" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-9 w-full" />)}</div>;
}

export function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" aria-label={label} title={done ? "Copied" : label}
      onClick={async (e) => { e.preventDefault(); e.stopPropagation(); try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1200); } catch { /* clipboard unavailable */ } }}
      className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded text-muted hover:text-fg">
      {done ? <Icon name="check" className="size-3 text-up" /> : <Icon name="copy" className="size-3" />}
    </button>
  );
}

export function Address({ value, kind = "address", n = 4, href, copy = true }: { value: string; kind?: "address" | "tx"; n?: number; href?: string; copy?: boolean }) {
  return (
    <span className="num inline-flex max-w-full items-center gap-1 text-[12.5px]">
      {href ? <Link href={href} className="truncate text-silver hover:text-accent" title={value}>{shortAddress(value, n)}</Link>
        : <a href={explorerUrl(kind, value)} target="_blank" rel="noopener noreferrer" className="truncate text-silver hover:text-accent" title={value}>{shortAddress(value, n)}</a>}
      {copy && <CopyButton value={value} label={"Copy " + (kind === "tx" ? "signature" : "address")} />}
    </span>
  );
}

export function Pagination({ p, onPage }: { p: P | undefined; onPage: (n: number) => void }) {
  if (!p || p.pages <= 1) return null;
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-2 border-t border-line px-3 py-2.5 sm:px-4">
      <span className="num text-xs text-muted">Page {p.page} of {p.pages} · {p.total.toLocaleString("en-US")} total</span>
      <div className="flex gap-1.5">
        <Button size="sm" disabled={p.page <= 1} onClick={() => onPage(p.page - 1)}>Prev</Button>
        <Button size="sm" disabled={!p.hasMore} onClick={() => onPage(p.page + 1)}>Next</Button>
      </div>
    </nav>
  );
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close.current(); };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    ref.current?.focus();
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = overflow; prev?.focus?.(); };
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={id}
        className={cx("fade-in max-h-[90vh] w-full overflow-y-auto rounded-t-[8px] border border-line-strong bg-panel outline-none sm:rounded-[8px]", wide ? "sm:max-w-2xl" : "sm:max-w-md")}>
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-panel px-4 py-3">
          <h2 id={id} className="text-sm font-semibold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="cursor-pointer rounded p-1 text-muted hover:text-fg"><Icon name="x" /></button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

export function Table({ head, children, className }: { head: ReactNode[]; children: ReactNode; className?: string }) {
  return (
    <div className={cx("w-full overflow-x-auto", className)}>
      <table className="w-full border-collapse text-left text-[13px]">
        <thead>
          <tr className="border-b border-line">
            {head.map((h, i) => <th key={i} scope="col" className="whitespace-nowrap px-3 py-2 text-[11px] font-medium uppercase tracking-wider text-muted first:pl-3 sm:first:pl-4 last:pr-3 sm:last:pr-4">{h}</th>)}
          </tr>
        </thead>
        <tbody className="[&>tr]:border-b [&>tr]:border-line/70 [&>tr:last-child]:border-0 [&_td]:whitespace-nowrap [&_td]:px-3 [&_td]:py-2.5 [&_td:first-child]:sm:pl-4 [&_td:last-child]:sm:pr-4">{children}</tbody>
      </table>
    </div>
  );
}

const ICONS: Record<string, string> = {
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm10 2-4.35-4.35",
  menu: "M4 6h16M4 12h16M4 18h16",
  x: "M18 6 6 18M6 6l12 12",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  check: "m5 12 5 5L20 7",
  external: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-8 9a8 8 0 0 1 16 0",
  wallet: "M3 7h18v13H3zM3 7l12-4v4M16 13.5h2",
  flag: "M5 21V4h12l-2 4 2 4H5",
  settings: "M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M6 14v6",
  arrow: "M5 12h14M13 6l6 6-6 6",
  back: "M19 12H5M11 6l-6 6 6 6",
  globe: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM3 12h18M12 3c2.5 2.7 3.5 5.7 3.5 9s-1 6.3-3.5 9c-2.5-2.7-3.5-5.7-3.5-9s1-6.3 3.5-9Z",
  upload: "M12 16V4M7 9l5-5 5 5M4 20h16",
  refresh: "M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7",
  lock: "M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4",
  plus: "M12 5v14M5 12h14",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
};
export function Icon({ name, className = "size-4" }: { name: keyof typeof ICONS | string; className?: string }) {
  return <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={cx("shrink-0", className)}><path d={ICONS[name]} /></svg>;
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-2", className)}>
      <svg aria-hidden viewBox="0 0 24 24" className="size-6">
        <rect x="1" y="1" width="22" height="22" rx="4" fill="#111318" stroke="#30343e" />
        <path d="M7 17V7h10M7 12h7" stroke="#f4f5f7" strokeWidth="2.2" fill="none" strokeLinecap="square" />
        <rect x="15" y="14" width="3" height="3" fill="#b8a8f8" />
      </svg>
      <span className="text-[15px] font-bold tracking-[0.18em]">FUTURE</span>
    </span>
  );
}
