"use client";
import { useEffect, useRef, useState } from "react";
import { chartSeries, pricePrecision, TIMEFRAMES, type ChartMode } from "@/lib/chart";
import { plural, formatPct, formatPrice, formatSol } from "@/lib/format";
import type { Resource } from "@/lib/hooks";
import type { Candle, ChartData, Timeframe } from "@/lib/types";
import { Empty, ErrorState, Skeleton, Tabs, cx } from "./ui";

const UP = "#4cc38a", DOWN = "#ef6461";

export function TokenChart({ res, timeframe, onTimeframe }: { res: Resource<ChartData>; timeframe: Timeframe; onTimeframe: (t: Timeframe) => void }) {
  const [mode, setMode] = useState<ChartMode>("price");
  const [markers, setMarkers] = useState(true);
  const [hover, setHover] = useState<Candle | null>(null);
  const d = res.data;
  const shown = hover ?? d?.candles[d.candles.length - 1] ?? null;
  const buys = d?.candles.reduce((a, c) => a + c.buys, 0) ?? 0;
  const sells = d?.candles.reduce((a, c) => a + c.sells, 0) ?? 0;
  const vol = d?.candles.reduce((a, c) => a + BigInt(c.volume), 0n) ?? 0n;

  return (
    <section aria-label="Price chart" className="min-w-0 rounded-[6px] border border-line bg-panel">
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-2">
        <Tabs label="Chart metric" value={mode} onChange={setMode} items={[["price", "Price"], ["mcap", "Market cap"]]} />
        <Tabs label="Timeframe" value={timeframe} onChange={onTimeframe} items={TIMEFRAMES} />
        <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-xs text-muted">
          <input type="checkbox" checked={markers} onChange={(e) => setMarkers(e.target.checked)} />Trades
        </label>
      </div>
      {res.error && !d ? <div className="flex h-[340px] items-center justify-center"><ErrorState error={res.error} retry={res.reload} /></div>
        : !d ? <div className="h-[340px] p-3"><Skeleton className="h-full w-full" /></div>
        : d.state === "empty" || d.candles.length === 0 ? (
          <div data-testid="chart-empty" className="grid-bg flex h-[340px] items-center justify-center">
            <Empty title={timeframe === "all" ? "No trades yet" : "No trades in this timeframe"}>
              The chart only shows prices from real, indexed trades. {timeframe === "all" ? "It will fill in once someone buys." : "Try a longer timeframe."}
            </Empty>
          </div>
        ) : (
          <>
            <div className="num flex flex-wrap gap-x-4 gap-y-1 px-3 pt-2 text-[11px] text-muted">
              {shown && (mode === "price" ? (
                <>
                  <span>O <b className="font-normal text-silver">{formatPrice(shown.open)}</b></span>
                  <span>H <b className="font-normal text-silver">{formatPrice(shown.high)}</b></span>
                  <span>L <b className="font-normal text-silver">{formatPrice(shown.low)}</b></span>
                  <span>C <b className="font-normal text-fg">{formatPrice(shown.close)}</b></span>
                </>
              ) : <span>Mcap <b className="font-normal text-fg">{formatSol(shown.marketCap)}</b></span>)}
              {shown && <span>Vol <b className="font-normal text-silver">{formatSol(shown.volume)}</b></span>}
              {d.priceChangePct !== null && <span className={d.priceChangePct >= 0 ? "text-up" : "text-down"}>{formatPct(d.priceChangePct, true)}</span>}
            </div>
            {d.state === "limited" && (
              <p data-testid="chart-limited" className="mx-3 mt-2 rounded-[3px] border border-warn/30 bg-warn/5 px-2 py-1 text-[11px] text-warn">
                Limited data: only {d.tradeCount} {d.tradeCount === 1 ? "trade" : "trades"} in this range. Nothing is filled in between real trades.
              </p>
            )}
            <ChartCanvas data={d} mode={mode} markers={markers} onHover={setHover} />
            <div className="num flex flex-wrap gap-x-4 gap-y-1 border-t border-line px-3 py-2 text-[11px] text-muted">
              <span>Volume <span className="text-silver">{formatSol(vol)}</span></span>
              <span className="text-up">{plural(buys, "buy")}</span>
              <span className="text-down">{plural(sells, "sell")}</span>
              <span className={cx("ml-auto")}>Source: indexed trades</span>
            </div>
          </>
        )}
    </section>
  );
}

function ChartCanvas({ data, mode, markers, onHover }: { data: ChartData; mode: ChartMode; markers: boolean; onHover: (c: Candle | null) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const hoverRef = useRef(onHover);
  hoverRef.current = onHover;
  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};
    import("lightweight-charts").then(({ createChart, CandlestickSeries, LineSeries, HistogramSeries, createSeriesMarkers, CrosshairMode, ColorType }) => {
      if (disposed || !el.current) return;
      const s = chartSeries(data, mode);
      const values = mode === "price" ? s.candles.flatMap((c) => [c.low, c.high]) : s.mcap.map((m) => m.value);
      const priceFormat = { type: "price" as const, ...pricePrecision(values) };
      const chart = createChart(el.current, {
        autoSize: true,
        layout: { background: { type: ColorType.Solid, color: "#0b0c10" }, textColor: "#858a96", fontSize: 11, attributionLogo: true },
        grid: { vertLines: { color: "#15171d" }, horzLines: { color: "#15171d" } },
        rightPriceScale: { borderColor: "#22252d", scaleMargins: { top: 0.1, bottom: 0.28 } },
        timeScale: { borderColor: "#22252d", timeVisible: true, secondsVisible: data.bucketSeconds < 60, maxBarSpacing: 28, rightOffset: 2 },
        crosshair: { mode: CrosshairMode.Normal },
        localization: { priceFormatter: (p: number) => (mode === "price" ? formatPrice(p) : p.toLocaleString("en-US", { maximumFractionDigits: 2 })) },
      });
      type T = import("lightweight-charts").UTCTimestamp;
      const t = (x: number) => x as T;
      const main = mode === "price"
        ? (() => { const c = chart.addSeries(CandlestickSeries, { upColor: UP, downColor: DOWN, wickUpColor: UP, wickDownColor: DOWN, borderVisible: false, priceFormat }); c.setData(s.candles.map((x) => ({ ...x, time: t(x.time) }))); return c; })()
        : (() => { const l = chart.addSeries(LineSeries, { color: "#b8a8f8", lineWidth: 2, priceFormat, pointMarkersVisible: s.mcap.length < 30 }); l.setData(s.mcap.map((x) => ({ time: t(x.time), value: x.value }))); return l; })();
      const vol = chart.addSeries(HistogramSeries, { priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
      chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.78, bottom: 0 } });
      vol.setData(s.volume.map((v) => ({ time: t(v.time), value: v.value, color: v.buy >= v.sell ? "rgba(76,195,138,0.35)" : "rgba(239,100,97,0.35)" })));
      if (markers) {
        createSeriesMarkers(main as any, s.markers.map((m) => ({
          time: t(m.time), position: m.side === "BUY" ? "belowBar" as const : "aboveBar" as const, color: m.side === "BUY" ? UP : DOWN,
          shape: m.side === "BUY" ? "arrowUp" as const : "arrowDown" as const, size: 0.6,
          text: s.markers.length <= 24 ? (m.side === "BUY" ? "B" : "S") + (m.count > 1 ? "×" + m.count : "") : undefined,
        })));
      }
      chart.timeScale().fitContent();
      const byTime = new Map(data.candles.map((c) => [c.time, c]));
      chart.subscribeCrosshairMove((p) => hoverRef.current(p.time ? byTime.get(p.time as number) ?? null : null));
      cleanup = () => chart.remove();
    });
    return () => { disposed = true; cleanup(); hoverRef.current(null); };
  }, [data, mode, markers]);
  return <div ref={el} className="h-[300px] w-full sm:h-[360px]" />;
}

