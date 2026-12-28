"use client";
import { MAX_BASE_TICKER_LEN, previewTicker, sanitizeBaseTicker, TICKER_SUFFIX } from "@/lib/ticker";
import { cx } from "./ui";

export type Availability = "idle" | "checking" | "available" | "taken" | "unknown";

export function TickerInput({ value, onChange, availability = "idle" }: { value: string; onChange: (v: string) => void; availability?: Availability }) {
  const p = previewTicker(value);
  const msg = !value ? `1 to ${MAX_BASE_TICKER_LEN} letters or digits. ${TICKER_SUFFIX} is always added.`
    : p.error ? p.error
    : availability === "taken" ? `${p.final} is already taken. Pick another base ticker.`
    : availability === "available" ? `${p.final} is available.`
    : availability === "checking" ? "Checking availability…"
    : availability === "unknown" ? "Couldn't check availability right now. It will be checked again before launch." : "";
  const bad = !!value && (!!p.error || availability === "taken");
  return (
    <div>
      <label htmlFor="base-ticker" className="mb-1.5 block text-xs font-medium text-silver">Base ticker</label>
      <div className={cx("flex h-10 min-w-0 items-stretch overflow-hidden rounded-[4px] border bg-surface focus-within:border-accent", bad ? "border-down" : "border-line-strong")}>
        <input id="base-ticker" value={value} onChange={(e) => onChange(sanitizeBaseTicker(e.target.value))} placeholder="CATZ" autoComplete="off" autoCapitalize="characters" spellCheck={false}
          aria-describedby="ticker-help" aria-invalid={bad} className="min-w-0 flex-1 bg-transparent px-3 font-mono text-sm uppercase placeholder:text-faint focus:outline-none" />
        <span data-testid="ticker-suffix" title="The TURE suffix is required and can't be removed" className="flex select-none items-center border-l border-line-strong bg-raised px-3 font-mono text-sm font-semibold text-accent">{TICKER_SUFFIX}</span>
      </div>
      <p id="ticker-help" role={bad ? "alert" : undefined} className={cx("mt-1 text-xs", bad ? "text-down" : availability === "available" && value ? "text-up" : "text-muted")}>{msg}</p>
      <div className="mt-2 flex items-center justify-between rounded-[4px] border border-dashed border-line-strong px-3 py-2">
        <span className="text-xs text-muted">Final ticker</span>
        <output data-testid="final-ticker" htmlFor="base-ticker" className="font-mono text-base font-semibold">
          {p.final ? <>{p.base}<span className="text-accent">{TICKER_SUFFIX}</span></> : <span className="text-faint">—</span>}
        </output>
      </div>
    </div>
  );
}
