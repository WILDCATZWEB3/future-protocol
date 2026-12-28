import type { CurveStatus, GraduationDestination } from "@future/shared";
export type { CurveStatus, GraduationDestination };

export type Amount = string;
export interface Pagination { page: number; limit: number; total: number; pages: number; hasMore: boolean }
export interface Page<T> { items: T[]; pagination: Pagination }
export interface SocialLink { label: string; url: string }
export interface Links { website: string | null; twitter: string | null; telegram: string | null; social: SocialLink[] }

export interface Token {
  mint: string; name: string; ticker: string; symbol: string; image: string | null; description: string | null;
  status: CurveStatus; graduationDestination: GraduationDestination; decimals: number;
  totalSupply: Amount; circulatingSupply: Amount; price: string; marketCap: Amount; liquidity: Amount;
  volume: Amount; buyVolume: Amount; sellVolume: Amount; buys: number; sells: number; trades: number; holders: number;
  progressBps: number; trendingScore: number; launchedAt: string; lastTradeAt: string | null; graduatedAt: string | null;
  launchSignature: string | null; creator: { wallet: string; username: string | null; avatarUrl: string | null };
  links: Links; explorerUrl: string;
}

export interface TokenDetail extends Token {
  metadataUri: string | null;
  curve: {
    address: string; curveVault: string; solVault: string; status: CurveStatus;
    virtualSol: Amount; virtualToken: Amount; realSol: Amount; realToken: Amount;
    graduationThreshold: Amount; progressBps: number; feesCollected: Amount; lastSlot: string;
  };
  launchConfig: {
    destination: GraduationDestination; totalSupply: Amount; decimals: number; curveAllocation: Amount;
    migrationAllocation: Amount; graduationThreshold: Amount; platformFeeBps: number; creatorFeeBps: number; tickerRegistry: string;
  };
  pool: null | {
    address: string; destination: GraduationDestination; programId: string; tokenVault: string; solVault: string;
    solMigrated: Amount; tokensMigrated: Amount; tokenReserve: Amount; solReserve: Amount;
    verified: boolean; signature: string | null; explorerUrl: string;
  };
  graduation: null | {
    status: CurveStatus; attempts: number; readyAt: string | null; completedAt: string | null;
    completedSignature: string | null; poolAddress: string | null;
  };
}

export interface Trade {
  signature: string; eventIndex: number; mint: string; ticker: string; trader: string; side: "BUY" | "SELL";
  grossSol: Amount; netSol: Amount; tokenAmount: Amount; platformFee: Amount; creatorFee: Amount;
  price: string; marketCap: Amount; slot: string; timestamp: string; explorerUrl: string;
}

export type Timeframe = "5m" | "15m" | "1h" | "4h" | "24h" | "7d" | "all";
export interface Candle {
  time: number; open: number; high: number; low: number; close: number; marketCap: Amount;
  volume: Amount; buyVolume: Amount; sellVolume: Amount; buys: number; sells: number;
}
export interface TradeMarker { time: number; side: "BUY" | "SELL"; price: number; sol: Amount; tokens: Amount; trader: string; signature: string }
export interface ChartData {
  mint: string; timeframe: Timeframe; bucketSeconds: number; from: string | null; to: string;
  state: "empty" | "limited" | "ok"; tradeCount: number; source: string; priceChangePct: number | null;
  candles: Candle[]; markers: TradeMarker[];
}

export interface Holder { rank: number; owner: string; balance: Amount; accountCount: number; sharePct: number; isCreator: boolean }
export interface Holders extends Page<Holder> {
  mint: string; holderCount: number; syncedAt: string | null; methodology: string;
  excluded: { owner: string; balance: Amount; accountCount: number; sharePct: number; reason: string | null }[];
}

export interface QuoteResponse {
  mint: string; side: "buy" | "sell"; source: string;
  grossSol: Amount; netSol: Amount; tokenAmount: Amount; platformFee: Amount; creatorFee: Amount;
  after: { virtualSol: Amount; virtualToken: Amount; realSol: Amount; realToken: Amount };
  graduated: boolean; minOut: Amount; priceImpactPct: number;
}

export interface PlatformStats {
  totalLaunches: number; activeTokens: number; graduatedTokens: number; migrating: number; failedMigrations: number;
  totalVolume: Amount; volume24h: Amount; totalTrades: number; trades24h: number; buys: number; sells: number;
  totalLiquidity: Amount; totalMarketCap: Amount; platformFees: Amount; creatorFees: Amount; platformFeesClaimed: Amount;
  uniqueTraders: number; creators: number; pools: Record<string, number>;
  config: null | { platformFeeBps: number; creatorFeeBps: number; graduationThreshold: Amount; paused: boolean; onChainLaunches: string };
  indexer: { lastSlot: string; reconciledAt: string | null; heartbeatAt: string | null };
  source: string;
}

export interface Health {
  status: "ok" | "degraded"; database: boolean; rpc: boolean;
  indexer: { alive: boolean; lastHeartbeat: string | null; lastSlot: string };
  network: string; programId: string; time: string;
}

export interface LaunchConfig {
  ticker: { suffix: string; maxBaseLength: number; pattern: string };
  defaults: { decimals: number; totalSupply: Amount; curveAllocation: Amount; creatorFeeEnabled: boolean };
  limits: {
    minDecimals: number; maxDecimals: number; minTotalSupply: Amount; maxTotalSupply: Amount;
    minCurveAllocationBps: string; maxCurveAllocationBps: string; creatorAllocationSupported: boolean;
  };
  fees: { platformFeeBps: number; creatorFeeBps: number; launchFee: Amount };
  graduationThreshold: Amount; paused: boolean;
  destinations: { id: GraduationDestination; name: string; available: boolean; description: string }[];
}

export interface PrepareRequest {
  creator: string; mint?: string; name: string; baseTicker: string; description: string; logoId?: string;
  website?: string; twitter?: string; telegram?: string; socialLinks: SocialLink[];
  graduationDestination: GraduationDestination;
  tokenomics: { decimals: number; totalSupply: string; curveAllocation: string; creatorFeeEnabled: boolean };
}

export interface PreparedLaunch {
  mint: string; finalTicker: string; metadataUri: string; transaction: string; encoding: "base64"; version: 0;
  blockhash: string; lastValidBlockHeight: number; requiredSigners: string[]; mintPresigned: boolean;
  accounts: Record<string, string>;
  preview: {
    name: string; ticker: string; image: string | null; creator: string; totalSupply: Amount; decimals: number;
    curveAllocation: Amount; migrationAllocation: Amount; graduationDestination: GraduationDestination;
    graduationThreshold: Amount; initialPrice: string; initialMarketCap: Amount; platformFeeBps: number; creatorFeeBps: number;
    estimatedCost: { launchFee: Amount; rentLamports: Amount; metadataFeeLamports?: Amount; networkFeeLamports: Amount; totalLamports: Amount };
  };
}

export type VerifyLaunch =
  | { status: "pending"; signature: string }
  | { status: "confirmed"; signature: string; slot: string | number; mint: string; explorerUrl: string; token: TokenDetail };

export interface Activity { kind: string; mint: string; ticker: string; signature: string; amount: Amount | null; timestamp: string }

export interface Position {
  mint: string; name: string; ticker: string; image: string | null; status: CurveStatus; decimals: number;
  balance: Amount; price: string; estimatedValue: Amount; open: boolean; tradeCount: number;
  pnl: { reliable: boolean; reason: string | null; realized: Amount | null; costBasis: Amount | null; totalBought: Amount; totalSold: Amount; unrealized: Amount | null };
}

export interface Portfolio {
  wallet: string; solBalance: Amount; balanceSource: string; holdings: Position[]; positions: Position[];
  totalEstimatedValue: Amount; realizedPnl: { total: Amount; reliablePositions: number; excludedPositions: number };
  trades: Page<Trade>; launched: Token[]; graduated: Token[]; creatorActivity: Activity[];
}

export interface Creator {
  wallet: string; username: string | null; avatarUrl: string | null; bio: string | null; links: Links; joinedAt: string | null;
  stats: { tokensLaunched: number; tokensGraduated: number; totalVolume: Amount; totalTrades: number; creatorFeesEarned: Amount; creatorFeesClaimable: Amount };
  tokens: Token[]; graduations: { mint: string; ticker: string; destination: GraduationDestination; graduatedAt: string | null }[];
  activity: Activity[];
}

export interface ProfileUpdate {
  username: string | null; avatarUrl: string | null; bio: string | null; website: string | null;
  twitter: string | null; telegram: string | null; socialLinks: SocialLink[];
}

export type Period = "24h" | "7d" | "30d" | "all";
export interface RankedToken { rank: number; token: Token; periodVolume: Amount; periodTrades: number; score?: number; uniqueTraders?: number }
export interface Leaderboard {
  period: Period; periodLabel: string; from: string | null; to: string; disclaimer: string;
  topTokens: RankedToken[];
  topCreators: { rank: number; wallet: string; username: string | null; avatarUrl: string | null; periodVolume: Amount; periodTrades: number; activeTokens: number; tokensLaunched: number; tokensGraduated: number }[];
  highestVolume: RankedToken[]; mostActive: RankedToken[]; recentlyGraduated: { rank: number; token: Token }[];
}

export type Role = "user" | "moderator" | "admin";
export interface Session { token: string; expiresAt: string; wallet: string; role: Role }

export interface AdminMetrics extends PlatformStats {
  platformRevenue: Amount; openReports: number; failedTransactions: number; users: number; bannedUsers: number; hiddenTokens: number;
}
export interface AdminTx { signature: string; slot: string; blockTime: string; status: "CONFIRMED" | "FAILED"; feePayer: string; networkFee: Amount; instructions: string[]; mint: string | null; error: string | null; explorerUrl: string }
export interface AdminMigration {
  id: string; destination: GraduationDestination; status: CurveStatus; attempts: number; workerFailures: number;
  lastError: string | null; nextRetryAt: string | null; poolAddress: string | null; updatedAt: string;
  token: { mint: string; ticker: string; name: string };
}
export interface AdminReport {
  id: string; reason: string; details: string | null; status: "OPEN" | "REVIEWING" | "RESOLVED" | "DISMISSED";
  resolution: string | null; createdAt: string; reporter: { wallet: string }; reportedUser: { wallet: string } | null;
  token: { mint: string; ticker: string; name: string; hidden: boolean } | null;
}
export interface AdminUser { wallet: string; username: string | null; role: Role; banned: boolean; banReason: string | null; firstSeenAt: string; lastSeenAt: string | null; tokens: number; trades: number; reports: number }
export interface ChainConfig { admin: string; feeRecipient: string; platformFeeBps: number; creatorFeeBps: number; graduationThreshold: Amount; paused: boolean; raydiumAmmConfig: string | null; meteoraFallbackConfig: string | null; totalLaunches: string }
export interface AdminFees { config: ChainConfig; limits: { maxPlatformFeeBps: string; maxCreatorFeeBps: string; minGraduationThreshold: Amount; maxGraduationThreshold: Amount } }
export interface FeeTx { transaction: string; blockhash: string; lastValidBlockHeight: number; requiredSigners: string[]; previous: ChainConfig; next: Partial<ChainConfig> }
export interface AdminHealth {
  rpc: { ok: boolean; slot: number | null }; programId: string; network: string;
  protocol: null | { paused: boolean; admin: string; onChainLaunches: string; indexedLaunches: number; launchDrift: number; raydiumConfigured: boolean; meteoraFallbackConfigured: boolean; feeVaultBalance: Amount | null };
  indexer: null | { lastSignature: string | null; lastSlot: string; heartbeatAt: string | null; reconciledAt: string | null; lastError: string | null };
  stuckMigrations: number; metadataErrors: number;
}
export interface AdminLog { id: string; admin: string; role: string; action: string; target: string | null; details: unknown; ip: string | null; createdAt: string }
