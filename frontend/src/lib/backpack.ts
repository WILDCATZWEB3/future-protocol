import {
  BaseMessageSignerWalletAdapter, scopePollingDetectionStrategy, WalletConnectionError, WalletDisconnectedError, WalletError,
  WalletNotConnectedError, WalletNotReadyError, WalletReadyState, WalletSignMessageError, WalletSignTransactionError, type WalletName,
} from "@solana/wallet-adapter-base";
import { PublicKey, type Transaction, type TransactionVersion, type VersionedTransaction } from "@solana/web3.js";

export const BackpackWalletName = "Backpack" as WalletName<"Backpack">;

export const BACKPACK_ICON = "data:image/svg+xml;base64," + btoa(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#e33e3f"/><path d="M11 12a5 5 0 0 1 10 0v11H11z" fill="#fff"/><rect x="13.5" y="16" width="5" height="3" rx="1" fill="#e33e3f"/></svg>');

interface Injected {
  publicKey?: { toBytes(): Uint8Array } | null;
  isConnected?: boolean;
  connect(o?: { onlyIfTrusted?: boolean }): Promise<{ publicKey: { toBytes(): Uint8Array } }>;
  disconnect(): Promise<void>;
  signTransaction<T>(tx: T): Promise<T>;
  signAllTransactions?<T>(txs: T[]): Promise<T[]>;
  signMessage(m: Uint8Array): Promise<{ signature: Uint8Array } | Uint8Array>;
  on?(e: string, f: (...a: any[]) => void): void;
  off?(e: string, f: (...a: any[]) => void): void;
}

function injected(): Injected | null {
  if (typeof window === "undefined") return null;
  const w = window as any;
  return w.backpack?.solana ?? (w.backpack?.connect ? w.backpack : null) ?? (w.xnft?.solana ?? null);
}

/** Fallback adapter for Backpack's injected provider. Wallet Standard is preferred when present. */
export class BackpackWalletAdapter extends BaseMessageSignerWalletAdapter {
  name = BackpackWalletName;
  url = "https://backpack.app/download";
  icon = BACKPACK_ICON;
  supportedTransactionVersions: ReadonlySet<TransactionVersion> = new Set(["legacy", 0]);
  private _connecting = false;
  private _wallet: Injected | null = null;
  private _publicKey: PublicKey | null = null;
  private _ready: WalletReadyState = typeof window === "undefined" ? WalletReadyState.Unsupported : WalletReadyState.NotDetected;

  constructor() {
    super();
    if (this._ready !== WalletReadyState.Unsupported) {
      scopePollingDetectionStrategy(() => {
        if (!injected()) return false;
        this._ready = WalletReadyState.Installed;
        this.emit("readyStateChange", this._ready);
        return true;
      });
    }
  }
  get publicKey() { return this._publicKey; }
  get connecting() { return this._connecting; }
  get readyState() { return this._ready; }

  async autoConnect() { if (this._ready === WalletReadyState.Installed) await this.connect(true).catch(() => undefined); }

  async connect(onlyIfTrusted = false) {
    if (this.connected || this._connecting) return;
    const w = injected();
    if (!w) throw new WalletNotReadyError();
    this._connecting = true;
    try {
      const r = await w.connect(onlyIfTrusted ? { onlyIfTrusted: true } : undefined);
      const pk = r?.publicKey ?? w.publicKey;
      if (!pk) throw new WalletConnectionError("Backpack did not return an account");
      this._wallet = w;
      this._publicKey = new PublicKey(pk.toBytes());
      w.on?.("disconnect", this.onDisconnect);
      w.on?.("accountChanged", this.onAccount);
      this.emit("connect", this._publicKey);
    } catch (e: any) {
      const err = e instanceof WalletError ? e : new WalletConnectionError(e?.message, e);
      if (!onlyIfTrusted) this.emit("error", err);
      throw err;
    } finally { this._connecting = false; }
  }

  async disconnect() {
    const w = this._wallet;
    this.cleanup();
    try { await w?.disconnect(); } catch { /* already disconnected */ }
    this.emit("disconnect");
  }

  private cleanup() {
    this._wallet?.off?.("disconnect", this.onDisconnect);
    this._wallet?.off?.("accountChanged", this.onAccount);
    this._wallet = null;
    this._publicKey = null;
  }
  private onDisconnect = () => { if (!this._wallet) return; this.cleanup(); this.emit("error", new WalletDisconnectedError()); this.emit("disconnect"); };
  private onAccount = (pk: { toBytes(): Uint8Array } | null) => {
    if (!pk) return this.onDisconnect();
    this._publicKey = new PublicKey(pk.toBytes());
    this.emit("connect", this._publicKey);
  };

  async signTransaction<T extends Transaction | VersionedTransaction>(tx: T): Promise<T> {
    if (!this._wallet) throw new WalletNotConnectedError();
    try { return await this._wallet.signTransaction(tx); }
    catch (e: any) { throw new WalletSignTransactionError(e?.message, e); }
  }
  async signAllTransactions<T extends Transaction | VersionedTransaction>(txs: T[]): Promise<T[]> {
    if (!this._wallet) throw new WalletNotConnectedError();
    try { return this._wallet.signAllTransactions ? await this._wallet.signAllTransactions(txs) : await Promise.all(txs.map((t) => this._wallet!.signTransaction(t))); }
    catch (e: any) { throw new WalletSignTransactionError(e?.message, e); }
  }
  async signMessage(m: Uint8Array): Promise<Uint8Array> {
    if (!this._wallet) throw new WalletNotConnectedError();
    try { const r = await this._wallet.signMessage(m); return r instanceof Uint8Array ? r : r.signature; }
    catch (e: any) { throw new WalletSignMessageError(e?.message, e); }
  }
}
