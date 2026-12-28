"use client";
import { Buffer } from "buffer";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { WalletAdapterNetwork, WalletReadyState, type Adapter, type WalletName } from "@solana/wallet-adapter-base";
import { ConnectionProvider, WalletProvider as AdapterProvider, useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom";
import { SolflareWalletAdapter } from "@solana/wallet-adapter-solflare";
import { PublicKey, type Connection, type Keypair, type VersionedTransaction } from "@solana/web3.js";
import { api, ApiError } from "@/lib/api";
import { BackpackWalletAdapter } from "@/lib/backpack";
import { isRejection, signAndSend, tokenBalance, walletErrorMessage, type TxState } from "@/lib/chain";
import { config, networkFromGenesis, type Network } from "@/lib/config";
import { loadSession, saveSession, signIn } from "@/lib/session";
import type { Health, Session } from "@/lib/types";

if (typeof globalThis !== "undefined" && !(globalThis as any).Buffer) (globalThis as any).Buffer = Buffer;

export const SUPPORTED_WALLETS = ["Phantom", "Solflare", "Backpack"] as const;

export interface WalletOption { name: string; icon: string; url: string; installed: boolean; loadable: boolean }

export interface AppWallet {
  connection: Connection;
  address: string | null;
  publicKey: PublicKey | null;
  walletName: string | null;
  walletIcon: string | null;
  connecting: boolean;
  options: WalletOption[];
  error: string | null;
  clearError: () => void;
  connect: (name: string) => void;
  disconnect: () => Promise<void>;
  openPicker: () => void;
  pickerOpen: boolean;
  closePicker: () => void;
  solBalance: bigint | null;
  refreshBalance: () => void;
  balanceVersion: number;
  detectedNetwork: Network | null;
  networkMismatch: string | null;
  health: Health | null;
  session: Session | null;
  ensureSession: () => Promise<Session>;
  signOut: () => Promise<void>;
  withSession: <T>(fn: (token: string) => Promise<T>) => Promise<T>;
  execute: (o: { tx: VersionedTransaction; lastValidBlockHeight: number; extraSigners?: Keypair[]; onState: (s: TxState) => void; verify?: (sig: string) => Promise<void> }) => Promise<TxState>;
}

const Ctx = createContext<AppWallet | null>(null);

export function useAppWallet(): AppWallet {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAppWallet must be used inside WalletProvider");
  return c;
}
export const AppWalletContext = Ctx;

export function WalletProvider({ children }: { children: ReactNode }) {
  const [error, setError] = useState<string | null>(null);
  const wallets = useMemo<Adapter[]>(() => [
    new PhantomWalletAdapter(),
    new SolflareWalletAdapter({ network: config.network === "mainnet-beta" ? WalletAdapterNetwork.Mainnet : WalletAdapterNetwork.Devnet }),
    new BackpackWalletAdapter(),
  ], []);
  const onError = useCallback((e: Error) => { if (e?.name !== "WalletDisconnectedError") setError(walletErrorMessage(e)); }, []);
  const connConfig = useMemo(() => ({ commitment: "confirmed" as const, disableRetryOnRateLimit: true }), []);
  return (
    <ConnectionProvider endpoint={config.rpcUrl} config={connConfig}>
      <AdapterProvider wallets={wallets} autoConnect onError={onError} localStorageKey="future.wallet">
        <Bridge error={error} setError={setError}>{children}</Bridge>
      </AdapterProvider>
    </ConnectionProvider>
  );
}

function Bridge({ children, error, setError }: { children: ReactNode; error: string | null; setError: (e: string | null) => void }) {
  const { connection } = useConnection();
  const w = useWallet();
  const address = w.publicKey?.toBase58() ?? null;
  const [pickerOpen, setPickerOpen] = useState(false);
  const [solBalance, setSol] = useState<bigint | null>(null);
  const [balanceVersion, setVersion] = useState(0);
  const [detectedNetwork, setDetected] = useState<Network | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const pendingAuth = useRef<Promise<Session> | null>(null);

  useEffect(() => {
    let alive = true;
    connection.getGenesisHash().then((h) => alive && setDetected(networkFromGenesis(h))).catch(() => undefined);
    const check = () => api.health().then((h) => alive && setHealth(h)).catch(() => alive && setHealth(null));
    check();
    const id = setInterval(check, 60_000);
    return () => { alive = false; clearInterval(id); };
  }, [connection]);

  useEffect(() => {
    setSession(loadSession(address));
    if (address) { setPickerOpen(false); setError(null); }
  }, [address, setError]);

  useEffect(() => {
    if (!w.publicKey) { setSol(null); return; }
    let alive = true;
    const load = () => connection.getBalance(w.publicKey!, "confirmed").then((b) => alive && setSol(BigInt(b))).catch(() => undefined);
    load();
    const id = setInterval(load, 30_000);
    return () => { alive = false; clearInterval(id); };
  }, [connection, w.publicKey, balanceVersion]);

  const refreshBalance = useCallback(() => setVersion((v) => v + 1), []);

  const options = useMemo<WalletOption[]>(() => {
    const list = w.wallets.map(({ adapter, readyState }) => ({
      name: adapter.name as string, icon: adapter.icon, url: adapter.url,
      installed: readyState === WalletReadyState.Installed, loadable: readyState === WalletReadyState.Loadable,
    }));
    const primary = SUPPORTED_WALLETS.map((n) => list.find((x) => x.name === n)).filter((x): x is WalletOption => !!x);
    const others = list.filter((x) => !(SUPPORTED_WALLETS as readonly string[]).includes(x.name) && (x.installed || x.loadable));
    return [...primary, ...others];
  }, [w.wallets]);

  const connect = useCallback((name: string) => {
    setError(null);
    if (w.wallet?.adapter.name === name) { w.connect().catch(() => undefined); return; }
    w.select(name as WalletName);
  }, [w, setError]);

  const signOut = useCallback(async () => {
    const s = session;
    saveSession(null); setSession(null);
    if (s) await api.logout(s.token).catch(() => undefined);
  }, [session]);

  const disconnect = useCallback(async () => {
    await signOut();
    try { await w.disconnect(); } catch (e) { setError(walletErrorMessage(e)); }
  }, [w, signOut, setError]);

  const ensureSession = useCallback(async () => {
    if (!address) throw new Error("Connect your wallet first.");
    const existing = loadSession(address);
    if (existing) { setSession(existing); return existing; }
    if (!w.signMessage) throw new Error("This wallet doesn't support message signing.");
    if (!pendingAuth.current) {
      pendingAuth.current = signIn(address, w.signMessage).then((s) => { setSession(s); return s; })
        .catch((e) => { throw e instanceof ApiError ? e : new Error(isRejection(e) ? "You rejected the sign-in request." : walletErrorMessage(e)); })
        .finally(() => { pendingAuth.current = null; });
    }
    return pendingAuth.current;
  }, [address, w.signMessage]);

  const withSession = useCallback(async <T,>(fn: (t: string) => Promise<T>) => {
    const s = await ensureSession();
    try { return await fn(s.token); }
    catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        saveSession(null); setSession(null);
        return fn((await ensureSession()).token);
      }
      throw e;
    }
  }, [ensureSession]);

  const networkMismatch = useMemo(() => {
    if (detectedNetwork && detectedNetwork !== config.network) return `The RPC endpoint is on ${detectedNetwork}, but this app is configured for ${config.network}.`;
    if (health && health.network !== config.network) return `The API is on ${health.network}, but this app is configured for ${config.network}.`;
    if (health && health.programId !== config.programId) return "The API and this app use different program IDs.";
    const adapter = w.wallet?.adapter as any;
    const chains: string[] | undefined = adapter?.standard ? adapter.wallet?.accounts?.[0]?.chains : undefined;
    const want = config.network === "mainnet-beta" ? "solana:mainnet" : "solana:" + config.network;
    if (address && chains?.length && config.network !== "localnet" && !chains.includes(want)) return `${adapter.name} doesn't report support for ${config.network}. Switch networks in your wallet.`;
    return null;
  }, [detectedNetwork, health, w.wallet, address]);

  const execute = useCallback<AppWallet["execute"]>(async (o) => {
    if (networkMismatch) { const s: TxState = { status: "failed", message: networkMismatch }; o.onState(s); return s; }
    const sign = w.signTransaction;
    if (!sign) { const s: TxState = { status: "failed", message: "This wallet can't sign transactions here. Try Phantom, Solflare or Backpack." }; o.onState(s); return s; }
    const r = await signAndSend({ ...o, conn: connection, signer: { signTransaction: (tx) => sign(tx) } });
    refreshBalance();
    return r;
  }, [connection, w.signTransaction, networkMismatch, refreshBalance]);

  const value: AppWallet = {
    connection, address, publicKey: w.publicKey, walletName: w.wallet?.adapter.name ?? null, walletIcon: w.wallet?.adapter.icon ?? null,
    connecting: w.connecting, options, error, clearError: () => setError(null), connect, disconnect,
    openPicker: () => { setError(null); setPickerOpen(true); }, pickerOpen, closePicker: () => setPickerOpen(false),
    solBalance, refreshBalance, balanceVersion, detectedNetwork, networkMismatch, health,
    session, ensureSession, signOut, withSession, execute,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTokenBalance(mint: string) {
  const { connection, publicKey, balanceVersion } = useAppWallet();
  const [balance, setBalance] = useState<bigint | null>(null);
  useEffect(() => {
    if (!publicKey) { setBalance(null); return; }
    let alive = true;
    const load = () => tokenBalance(connection, publicKey, new PublicKey(mint)).then((b) => alive && setBalance(b)).catch(() => undefined);
    load();
    const id = setInterval(load, 30_000);
    return () => { alive = false; clearInterval(id); };
  }, [connection, publicKey, mint, balanceVersion]);
  return balance;
}
