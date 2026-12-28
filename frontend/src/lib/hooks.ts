"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { apiUrl, errorMessage } from "./api";

export interface Resource<T> { data: T | undefined; error: string | null; loading: boolean; reload: () => void; setData(d: T): void }

/** Loads data, keeps the previous value while refreshing, and aborts stale requests. */
export function useResource<T>(load: ((signal: AbortSignal) => Promise<T>) | null, deps: unknown[], o: { interval?: number } = {}): Resource<T> {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!load);
  const [tick, setTick] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;
  const key = JSON.stringify(deps);
  const lastKey = useRef(key);

  useEffect(() => {
    const fn = loadRef.current;
    if (lastKey.current !== key) { lastKey.current = key; setData(undefined); }
    if (!fn) { setLoading(false); setData(undefined); setError(null); return; }
    const ac = new AbortController();
    setLoading(true);
    fn(ac.signal).then((d) => { if (!ac.signal.aborted) { setData(d); setError(null); } })
      .catch((e) => { if (!ac.signal.aborted) setError(errorMessage(e)); })
      .finally(() => { if (!ac.signal.aborted) setLoading(false); });
    return () => ac.abort();
  }, [key, tick, !!load]); // eslint-disable-line react-hooks/exhaustive-deps

  const reload = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    if (!o.interval) return;
    const id = setInterval(() => { if (document.visibilityState === "visible") reload(); }, o.interval);
    return () => clearInterval(id);
  }, [o.interval, reload]);
  return { data, error, loading, reload, setData };
}

export interface StreamEvent { signature: string; mint: string | null; instructions: string[] }

/** Subscribes to newly indexed transactions over server-sent events. */
export function useStream(onUpdate: (e: StreamEvent) => void, mint?: string, enabled = true) {
  const cb = useRef(onUpdate);
  cb.current = onUpdate;
  const [live, setLive] = useState(false);
  useEffect(() => {
    if (!enabled || typeof EventSource === "undefined") return;
    let es: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const open = () => {
      if (closed) return;
      es = new EventSource(apiUrl("/api/stream", { mint }));
      es.onopen = () => setLive(true);
      es.addEventListener("update", (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as StreamEvent;
          clearTimeout(debounce);
          debounce = setTimeout(() => cb.current(data), 600);
        } catch { /* ignore malformed events */ }
      });
      es.onerror = () => { setLive(false); es?.close(); if (!closed) retry = setTimeout(open, 15_000); };
    };
    open();
    return () => { closed = true; clearTimeout(retry); clearTimeout(debounce); es?.close(); setLive(false); };
  }, [mint, enabled]);
  return live;
}

export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}
