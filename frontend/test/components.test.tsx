import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Keypair } from "@solana/web3.js";
import { TickerInput } from "@/components/TickerInput";
import { TokenChart } from "@/components/TokenChart";
import { QuoteDetails, SlippageSettings, TradeTerminal } from "@/components/TradeTerminal";
import { TxStatusView } from "@/components/TxStatus";
import { StatusBadge } from "@/components/ui";
import { AppWalletContext, type AppWallet } from "@/components/WalletProvider";
import { mobileWalletLink } from "@/components/WalletButton";
import { Footer, NAV } from "@/components/Navbar";
import type { Resource } from "@/lib/hooks";
import type { ChartData, QuoteResponse, TokenDetail } from "@/lib/types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

function Harness({ availability }: { availability?: "available" | "taken" }) {
  const [v, setV] = useState("");
  return <TickerInput value={v} onChange={setV} availability={availability} />;
}

describe("TickerInput", () => {
  it("uppercases input and always appends TURE", async () => {
    render(<Harness availability="available" />);
    const input = screen.getByLabelText("Base ticker") as HTMLInputElement;
    await userEvent.type(input, "catz");
    expect(input.value).toBe("CATZ");
    expect(screen.getByTestId("final-ticker").textContent).toBe("CATZTURE");
    expect(screen.getByText("CATZTURE is available.")).toBeTruthy();
  });
  it("keeps the suffix fixed and unremovable", async () => {
    render(<Harness />);
    const suffix = screen.getByTestId("ticker-suffix");
    expect(suffix.tagName).toBe("SPAN");
    expect(suffix.getAttribute("contenteditable")).toBeNull();
    const input = screen.getByLabelText("Base ticker") as HTMLInputElement;
    await userEvent.type(input, "moon");
    await userEvent.clear(input);
    expect(screen.getByTestId("ticker-suffix").textContent).toBe("TURE");
    expect(screen.getByTestId("final-ticker").textContent).toBe("—");
  });
  it("strips invalid characters and limits length", () => {
    render(<Harness />);
    const input = screen.getByLabelText("Base ticker") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "a$b-cdefgh" } });
    expect(input.value).toBe("ABCDEF");
    expect(screen.getByTestId("final-ticker").textContent).toBe("ABCDEFTURE");
  });
  it("shows duplicates as errors", async () => {
    render(<Harness availability="taken" />);
    await userEvent.type(screen.getByLabelText("Base ticker"), "SOL");
    expect(screen.getByRole("alert").textContent).toMatch(/SOLTURE is already taken/);
  });
});

const q: QuoteResponse = {
  mint: "m", side: "buy", source: "on_chain", grossSol: "1000000000", netSol: "992500000", tokenAmount: "40000000000000",
  platformFee: "5000000", creatorFee: "2500000", after: { virtualSol: "1", virtualToken: "1", realSol: "1", realToken: "1" },
  graduated: false, minOut: "39600000000000", priceImpactPct: 12,
};
const mint = Keypair.generate().publicKey.toBase58();
const token = {
  mint, ticker: "CATZTURE", decimals: 6, status: "Active", pool: null,
  curve: { lastSlot: "1" }, launchConfig: { platformFeeBps: 50, creatorFeeBps: 25 },
} as unknown as TokenDetail;

describe("trading terminal", () => {
  it("renders the fee and slippage breakdown", () => {
    render(<QuoteDetails quote={q} token={token} slippageBps={100} input={1_000_000_000n} />);
    const text = screen.getByTestId("quote-details").textContent!;
    expect(text).toContain("0.005 SOL (0.5%)");
    expect(text).toContain("0.0025 SOL (0.25%)");
    expect(text).toContain("≈ 0.000005 SOL");
    expect(text).toContain("39,600,000 CATZTURE");
    expect(text).toContain("12.00%");
    expect(text).toContain("1%");
  });
  it("updates slippage", async () => {
    const on = vi.fn();
    render(<SlippageSettings value={100} onChange={on} />);
    await userEvent.click(screen.getByText("3%"));
    expect(on).toHaveBeenLastCalledWith(300);
    fireEvent.change(screen.getByLabelText("Custom slippage percent"), { target: { value: "2.5" } });
    expect(on).toHaveBeenLastCalledWith(250);
    fireEvent.change(screen.getByLabelText("Custom slippage percent"), { target: { value: "80" } });
    expect(screen.getByRole("alert").textContent).toMatch(/0 to 50/);
  });

  function wallet(over: Partial<AppWallet> = {}): AppWallet {
    const kp = Keypair.generate();
    return {
      connection: { getParsedTokenAccountsByOwner: async () => ({ value: [{ account: { data: { parsed: { info: { tokenAmount: { amount: "1000000" } } } } } }] }),
        getLatestBlockhash: async () => ({ blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 100 }) } as any,
      address: kp.publicKey.toBase58(), publicKey: kp.publicKey, solBalance: 10_000_000_000n, balanceVersion: 0, networkMismatch: null,
      openPicker: vi.fn(), execute: vi.fn(async (o: any) => { const s = { status: "rejected" as const, message: "You rejected the request in your wallet." }; o.onState(s); return s; }),
      ...over,
    } as unknown as AppWallet;
  }

  it("quotes a preset buy and shows rejection without success", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ...q, mint }))));
    const w = wallet();
    const traded = vi.fn();
    render(<AppWalletContext.Provider value={w}><TradeTerminal token={token} onTraded={traded} /></AppWalletContext.Provider>);
    await userEvent.click(screen.getByText("1"));
    await screen.findByTestId("quote-details");
    await userEvent.click(screen.getByRole("button", { name: "Buy CATZTURE" }));
    await waitFor(() => expect(screen.getByTestId("tx-status").getAttribute("data-status")).toBe("rejected"));
    expect(traded).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("refuses a quote whose minimum output ignores the slippage setting", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ...q, mint, minOut: "0" }))));
    const w = wallet();
    render(<AppWalletContext.Provider value={w}><TradeTerminal token={token} onTraded={vi.fn()} /></AppWalletContext.Provider>);
    await userEvent.click(screen.getByText("1"));
    await screen.findByTestId("quote-details");
    await userEvent.click(screen.getByRole("button", { name: "Buy CATZTURE" }));
    await waitFor(() => expect(screen.getByTestId("tx-status").getAttribute("data-status")).toBe("failed"));
    expect(w.execute).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("fills sell percentages from the wallet balance", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ...q, side: "sell" }))));
    render(<AppWalletContext.Provider value={wallet()}><TradeTerminal token={token} onTraded={() => {}} /></AppWalletContext.Provider>);
    await userEvent.click(screen.getByRole("tab", { name: "sell" }));
    const half = screen.getByText("50%") as HTMLButtonElement;
    await waitFor(() => expect(half.disabled).toBe(false));
    await userEvent.click(half);
    expect((screen.getByLabelText("You sell") as HTMLInputElement).value).toBe("0.5");
    vi.unstubAllGlobals();
  });

  it("asks to connect when no wallet is present", () => {
    const w = wallet({ address: null, publicKey: null });
    render(<AppWalletContext.Provider value={w}><TradeTerminal token={token} onTraded={() => {}} /></AppWalletContext.Provider>);
    fireEvent.click(screen.getByText("Connect wallet to trade"));
    expect(w.openPicker).toHaveBeenCalled();
  });

  it("shows each transaction status", () => {
    for (const [s, label] of [["pending", "Pending"], ["confirmed", "Confirmed"], ["failed", "Failed"], ["rejected", "Rejected"]] as const) {
      const { unmount } = render(<TxStatusView state={{ status: s, message: "x" }} />);
      expect(screen.getByText(label)).toBeTruthy();
      unmount();
    }
  });
});

const res = <T,>(data: T): Resource<T> => ({ data, error: null, loading: false, reload: () => {}, setData: () => {} });
const empty: ChartData = { mint, timeframe: "all", bucketSeconds: 60, from: null, to: "", state: "empty", tradeCount: 0, source: "indexed_trades", priceChangePct: null, candles: [], markers: [] };

describe("chart", () => {
  it("shows an empty state instead of invented prices", () => {
    render(<TokenChart res={res(empty)} timeframe="all" onTimeframe={() => {}} />);
    expect(screen.getByTestId("chart-empty").textContent).toMatch(/No trades yet/);
    expect(document.querySelector("canvas")).toBeNull();
  });
  it("offers every timeframe", async () => {
    const on = vi.fn();
    render(<TokenChart res={res({ ...empty, timeframe: "5m" })} timeframe="5m" onTimeframe={on} />);
    expect(screen.getByTestId("chart-empty").textContent).toMatch(/No trades in this timeframe/);
    for (const t of ["5m", "15m", "1h", "4h", "24h", "7d", "All"]) expect(screen.getByRole("tab", { name: t })).toBeTruthy();
    await userEvent.click(screen.getByRole("tab", { name: "7d" }));
    expect(on).toHaveBeenCalledWith("7d");
  });
});

describe("navigation and wallet", () => {
  it("has all eight pages", () => {
    expect(NAV.map((n) => n[1])).toEqual(["Home", "Explore", "Launch", "Trending", "Graduated", "Portfolio", "Leaderboard", "Documentation"]);
  });
  it("keeps site-level X and Telegram links out of the footer", () => {
    const { container } = render(<Footer />);
    const hrefs = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href") ?? "");
    expect(hrefs.length).toBeGreaterThan(0);
    expect(hrefs.every((h) => h.startsWith("/"))).toBe(true);
  });
  it("builds mobile wallet links", () => {
    expect(mobileWalletLink("Phantom", "https://futurelaunch.live/explore")).toContain("phantom.app/ul/browse/https%3A%2F%2Ffuturelaunch.live%2Fexplore");
    expect(mobileWalletLink("Other", "https://a.b")).toBeNull();
  });
  it("labels every status", () => {
    render(<><StatusBadge status="MigrationPending" /><StatusBadge status="MigrationFailed" /><StatusBadge status="Graduating" /></>);
    expect(screen.getByText("Migration pending")).toBeTruthy();
    expect(screen.getByText("Migration failed")).toBeTruthy();
    expect(screen.getByText("Graduating")).toBeTruthy();
  });
});
