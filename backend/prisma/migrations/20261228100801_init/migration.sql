-- CreateEnum
CREATE TYPE "CurveStatus" AS ENUM ('Active', 'Graduating', 'Graduated', 'MigrationPending', 'MigrationFailed');

-- CreateEnum
CREATE TYPE "Destination" AS ENUM ('Meteora', 'Raydium');

-- CreateEnum
CREATE TYPE "TradeSide" AS ENUM ('BUY', 'SELL');

-- CreateEnum
CREATE TYPE "TxStatus" AS ENUM ('CONFIRMED', 'FAILED');

-- CreateEnum
CREATE TYPE "FeeKind" AS ENUM ('PLATFORM', 'CREATOR', 'PLATFORM_CLAIM', 'CREATOR_CLAIM');

-- CreateEnum
CREATE TYPE "ActivityKind" AS ENUM ('LAUNCH', 'GRADUATION_READY', 'GRADUATED', 'MIGRATION_FAILED', 'FEES_CLAIMED');

-- CreateEnum
CREATE TYPE "ReportStatus" AS ENUM ('OPEN', 'REVIEWING', 'RESOLVED', 'DISMISSED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "wallet" TEXT NOT NULL,
    "banned" BOOLEAN NOT NULL DEFAULT false,
    "banReason" TEXT,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Profile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "username" TEXT,
    "avatarUrl" TEXT,
    "bio" TEXT,
    "website" TEXT,
    "twitter" TEXT,
    "telegram" TEXT,
    "socialLinks" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Profile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Token" (
    "id" TEXT NOT NULL,
    "mint" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "ticker" TEXT NOT NULL,
    "creatorId" TEXT NOT NULL,
    "status" "CurveStatus" NOT NULL DEFAULT 'Active',
    "destination" "Destination" NOT NULL,
    "decimals" INTEGER NOT NULL,
    "totalSupply" DECIMAL(40,0) NOT NULL,
    "circulatingSupply" DECIMAL(40,0) NOT NULL,
    "launchSignature" TEXT,
    "launchSlot" BIGINT NOT NULL DEFAULT 0,
    "launchedAt" TIMESTAMP(3) NOT NULL,
    "price" DECIMAL(60,24) NOT NULL DEFAULT 0,
    "marketCap" DECIMAL(40,0) NOT NULL DEFAULT 0,
    "liquidity" DECIMAL(40,0) NOT NULL DEFAULT 0,
    "progressBps" INTEGER NOT NULL DEFAULT 0,
    "volume" DECIMAL(40,0) NOT NULL DEFAULT 0,
    "buyVolume" DECIMAL(40,0) NOT NULL DEFAULT 0,
    "sellVolume" DECIMAL(40,0) NOT NULL DEFAULT 0,
    "buyCount" INTEGER NOT NULL DEFAULT 0,
    "sellCount" INTEGER NOT NULL DEFAULT 0,
    "tradeCount" INTEGER NOT NULL DEFAULT 0,
    "holderCount" INTEGER NOT NULL DEFAULT 0,
    "holdersSyncedAt" TIMESTAMP(3),
    "lastTradeAt" TIMESTAMP(3),
    "graduatedAt" TIMESTAMP(3),
    "trendingScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "trendingUpdatedAt" TIMESTAMP(3),
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "hiddenReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Token_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TokenMetadata" (
    "id" TEXT NOT NULL,
    "tokenId" TEXT NOT NULL,
    "uri" TEXT NOT NULL,
    "description" TEXT,
    "imageUrl" TEXT,
    "website" TEXT,
    "twitter" TEXT,
    "telegram" TEXT,
    "socialLinks" JSONB NOT NULL DEFAULT '[]',
    "raw" JSONB,
    "fetchedAt" TIMESTAMP(3),
    "fetchError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TokenMetadata_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LaunchConfig" (
    "id" TEXT NOT NULL,
    "tokenId" TEXT NOT NULL,
    "destination" "Destination" NOT NULL,
    "totalSupply" DECIMAL(40,0) NOT NULL,
    "decimals" INTEGER NOT NULL,
    "curveAllocation" DECIMAL(40,0) NOT NULL,
    "migrationAllocation" DECIMAL(40,0) NOT NULL,
    "graduationThreshold" DECIMAL(40,0) NOT NULL,
    "initialVirtualSol" DECIMAL(40,0) NOT NULL,
    "initialVirtualToken" DECIMAL(40,0) NOT NULL,
    "platformFeeBps" INTEGER NOT NULL,
    "creatorFeeBps" INTEGER NOT NULL,
    "tickerRegistry" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LaunchConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BondingCurve" (
    "id" TEXT NOT NULL,
    "tokenId" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "curveVault" TEXT NOT NULL,
    "solVault" TEXT NOT NULL,
    "status" "CurveStatus" NOT NULL DEFAULT 'Active',
    "virtualSol" DECIMAL(40,0) NOT NULL,
    "virtualToken" DECIMAL(40,0) NOT NULL,
    "realSol" DECIMAL(40,0) NOT NULL,
    "realToken" DECIMAL(40,0) NOT NULL,
    "graduationThreshold" DECIMAL(40,0) NOT NULL,
    "progressBps" INTEGER NOT NULL DEFAULT 0,
    "feesCollected" DECIMAL(40,0) NOT NULL DEFAULT 0,
    "creatorFeesAccrued" DECIMAL(40,0) NOT NULL DEFAULT 0,
    "lastSlot" BIGINT NOT NULL DEFAULT 0,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BondingCurve_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Transaction" (
    "signature" TEXT NOT NULL,
    "slot" BIGINT NOT NULL,
    "blockTime" TIMESTAMP(3) NOT NULL,
    "status" "TxStatus" NOT NULL,
    "feePayer" TEXT NOT NULL,
    "networkFee" DECIMAL(40,0) NOT NULL,
    "instructions" TEXT[],
    "mint" TEXT,
    "error" TEXT,
    "eventCount" INTEGER NOT NULL DEFAULT 0,
    "indexedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Transaction_pkey" PRIMARY KEY ("signature")
);

-- CreateTable
CREATE TABLE "Trade" (
    "id" TEXT NOT NULL,
    "signature" TEXT NOT NULL,
    "eventIndex" INTEGER NOT NULL,
    "tokenId" TEXT NOT NULL,
    "traderId" TEXT NOT NULL,
    "side" "TradeSide" NOT NULL,
    "grossSol" DECIMAL(40,0) NOT NULL,
    "netSol" DECIMAL(40,0) NOT NULL,
    "tokenAmount" DECIMAL(40,0) NOT NULL,
    "platformFee" DECIMAL(40,0) NOT NULL,
    "creatorFee" DECIMAL(40,0) NOT NULL,
    "virtualSol" DECIMAL(40,0) NOT NULL,
    "virtualToken" DECIMAL(40,0) NOT NULL,
    "realSol" DECIMAL(40,0) NOT NULL,
    "realToken" DECIMAL(40,0) NOT NULL,
    "price" DECIMAL(60,24) NOT NULL,
    "marketCap" DECIMAL(40,0) NOT NULL,
    "slot" BIGINT NOT NULL,
    "timestamp" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Trade_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Candle" (
    "tokenId" TEXT NOT NULL,
    "bucket" TIMESTAMP(3) NOT NULL,
    "open" DECIMAL(60,24) NOT NULL,
    "high" DECIMAL(60,24) NOT NULL,
    "low" DECIMAL(60,24) NOT NULL,
    "close" DECIMAL(60,24) NOT NULL,
    "volume" DECIMAL(40,0) NOT NULL,
    "buyVolume" DECIMAL(40,0) NOT NULL,
    "sellVolume" DECIMAL(40,0) NOT NULL,
    "buys" INTEGER NOT NULL,
    "sells" INTEGER NOT NULL,

    CONSTRAINT "Candle_pkey" PRIMARY KEY ("tokenId","bucket")
);

-- CreateTable
CREATE TABLE "Holder" (
    "id" TEXT NOT NULL,
    "tokenId" TEXT NOT NULL,
    "owner" TEXT NOT NULL,
    "balance" DECIMAL(40,0) NOT NULL,
    "accountCount" INTEGER NOT NULL DEFAULT 1,
    "excluded" BOOLEAN NOT NULL DEFAULT false,
    "excludeReason" TEXT,
    "slot" BIGINT NOT NULL DEFAULT 0,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Holder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LiquidityPool" (
    "id" TEXT NOT NULL,
    "tokenId" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "destination" "Destination" NOT NULL,
    "programId" TEXT NOT NULL,
    "tokenVault" TEXT NOT NULL,
    "solVault" TEXT NOT NULL,
    "vaultAuthority" TEXT NOT NULL,
    "solMigrated" DECIMAL(40,0) NOT NULL,
    "tokensMigrated" DECIMAL(40,0) NOT NULL,
    "tokenReserve" DECIMAL(40,0) NOT NULL,
    "solReserve" DECIMAL(40,0) NOT NULL,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "signature" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LiquidityPool_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GraduationRecord" (
    "id" TEXT NOT NULL,
    "tokenId" TEXT NOT NULL,
    "destination" "Destination" NOT NULL,
    "status" "CurveStatus" NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "operator" TEXT,
    "solToMigrate" DECIMAL(40,0) NOT NULL DEFAULT 0,
    "tokensToMigrate" DECIMAL(40,0) NOT NULL DEFAULT 0,
    "tokensBurned" DECIMAL(40,0) NOT NULL DEFAULT 0,
    "poolAddress" TEXT,
    "readySignature" TEXT,
    "completedSignature" TEXT,
    "readyAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "workerFailures" INTEGER NOT NULL DEFAULT 0,
    "nextRetryAt" TIMESTAMP(3),
    "lockedUntil" TIMESTAMP(3),
    "history" JSONB NOT NULL DEFAULT '[]',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GraduationRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformFee" (
    "id" TEXT NOT NULL,
    "signature" TEXT NOT NULL,
    "eventIndex" INTEGER NOT NULL,
    "tokenId" TEXT,
    "kind" "FeeKind" NOT NULL,
    "amount" DECIMAL(40,0) NOT NULL,
    "recipient" TEXT,
    "timestamp" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformFee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CreatorActivity" (
    "id" TEXT NOT NULL,
    "creatorId" TEXT NOT NULL,
    "tokenId" TEXT NOT NULL,
    "kind" "ActivityKind" NOT NULL,
    "signature" TEXT NOT NULL,
    "eventIndex" INTEGER NOT NULL,
    "amount" DECIMAL(40,0),
    "timestamp" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CreatorActivity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Report" (
    "id" TEXT NOT NULL,
    "reporterId" TEXT NOT NULL,
    "tokenId" TEXT,
    "reportedUserId" TEXT,
    "reason" TEXT NOT NULL,
    "details" TEXT,
    "status" "ReportStatus" NOT NULL DEFAULT 'OPEN',
    "resolution" TEXT,
    "resolvedBy" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Report_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminLog" (
    "id" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "target" TEXT,
    "details" JSONB NOT NULL DEFAULT '{}',
    "ip" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LaunchDraft" (
    "id" TEXT NOT NULL,
    "creatorId" TEXT NOT NULL,
    "mint" TEXT NOT NULL,
    "ticker" TEXT NOT NULL,
    "metadataUri" TEXT NOT NULL,
    "params" JSONB NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    "signature" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LaunchDraft_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Asset" (
    "id" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "externalUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Asset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthNonce" (
    "nonce" TEXT NOT NULL,
    "wallet" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuthNonce_pkey" PRIMARY KEY ("nonce")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IndexerState" (
    "id" TEXT NOT NULL,
    "lastSignature" TEXT,
    "lastSlot" BIGINT NOT NULL DEFAULT 0,
    "heartbeatAt" TIMESTAMP(3),
    "reconciledAt" TIMESTAMP(3),
    "lastError" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IndexerState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProtocolConfig" (
    "id" TEXT NOT NULL,
    "admin" TEXT NOT NULL,
    "feeRecipient" TEXT NOT NULL,
    "platformFeeBps" INTEGER NOT NULL,
    "creatorFeeBps" INTEGER NOT NULL,
    "graduationThreshold" DECIMAL(40,0) NOT NULL,
    "paused" BOOLEAN NOT NULL,
    "raydiumAmmConfig" TEXT,
    "meteoraFallbackConfig" TEXT,
    "totalLaunches" BIGINT NOT NULL DEFAULT 0,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProtocolConfig_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_wallet_key" ON "User"("wallet");

-- CreateIndex
CREATE INDEX "User_banned_idx" ON "User"("banned");

-- CreateIndex
CREATE UNIQUE INDEX "Profile_userId_key" ON "Profile"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Profile_username_key" ON "Profile"("username");

-- CreateIndex
CREATE UNIQUE INDEX "Token_mint_key" ON "Token"("mint");

-- CreateIndex
CREATE UNIQUE INDEX "Token_ticker_key" ON "Token"("ticker");

-- CreateIndex
CREATE INDEX "Token_creatorId_idx" ON "Token"("creatorId");

-- CreateIndex
CREATE INDEX "Token_status_graduatedAt_idx" ON "Token"("status", "graduatedAt");

-- CreateIndex
CREATE INDEX "Token_launchedAt_idx" ON "Token"("launchedAt" DESC);

-- CreateIndex
CREATE INDEX "Token_trendingScore_idx" ON "Token"("trendingScore" DESC);

-- CreateIndex
CREATE INDEX "Token_volume_idx" ON "Token"("volume" DESC);

-- CreateIndex
CREATE INDEX "Token_buyVolume_idx" ON "Token"("buyVolume" DESC);

-- CreateIndex
CREATE INDEX "Token_sellVolume_idx" ON "Token"("sellVolume" DESC);

-- CreateIndex
CREATE INDEX "Token_marketCap_idx" ON "Token"("marketCap" DESC);

-- CreateIndex
CREATE INDEX "Token_progressBps_idx" ON "Token"("progressBps" DESC);

-- CreateIndex
CREATE INDEX "Token_lastTradeAt_idx" ON "Token"("lastTradeAt" DESC);

-- CreateIndex
CREATE INDEX "Token_name_idx" ON "Token"("name");

-- CreateIndex
CREATE INDEX "Token_hidden_idx" ON "Token"("hidden");

-- CreateIndex
CREATE UNIQUE INDEX "TokenMetadata_tokenId_key" ON "TokenMetadata"("tokenId");

-- CreateIndex
CREATE UNIQUE INDEX "LaunchConfig_tokenId_key" ON "LaunchConfig"("tokenId");

-- CreateIndex
CREATE UNIQUE INDEX "BondingCurve_tokenId_key" ON "BondingCurve"("tokenId");

-- CreateIndex
CREATE UNIQUE INDEX "BondingCurve_address_key" ON "BondingCurve"("address");

-- CreateIndex
CREATE INDEX "BondingCurve_status_idx" ON "BondingCurve"("status");

-- CreateIndex
CREATE INDEX "Transaction_slot_idx" ON "Transaction"("slot");

-- CreateIndex
CREATE INDEX "Transaction_status_blockTime_idx" ON "Transaction"("status", "blockTime" DESC);

-- CreateIndex
CREATE INDEX "Transaction_mint_idx" ON "Transaction"("mint");

-- CreateIndex
CREATE INDEX "Transaction_feePayer_idx" ON "Transaction"("feePayer");

-- CreateIndex
CREATE INDEX "Trade_tokenId_timestamp_idx" ON "Trade"("tokenId", "timestamp");

-- CreateIndex
CREATE INDEX "Trade_tokenId_slot_eventIndex_idx" ON "Trade"("tokenId", "slot", "eventIndex");

-- CreateIndex
CREATE INDEX "Trade_traderId_timestamp_idx" ON "Trade"("traderId", "timestamp" DESC);

-- CreateIndex
CREATE INDEX "Trade_timestamp_idx" ON "Trade"("timestamp");

-- CreateIndex
CREATE INDEX "Trade_side_timestamp_idx" ON "Trade"("side", "timestamp");

-- CreateIndex
CREATE UNIQUE INDEX "Trade_signature_eventIndex_key" ON "Trade"("signature", "eventIndex");

-- CreateIndex
CREATE INDEX "Holder_tokenId_excluded_balance_idx" ON "Holder"("tokenId", "excluded", "balance" DESC);

-- CreateIndex
CREATE INDEX "Holder_owner_idx" ON "Holder"("owner");

-- CreateIndex
CREATE UNIQUE INDEX "Holder_tokenId_owner_key" ON "Holder"("tokenId", "owner");

-- CreateIndex
CREATE UNIQUE INDEX "LiquidityPool_tokenId_key" ON "LiquidityPool"("tokenId");

-- CreateIndex
CREATE UNIQUE INDEX "LiquidityPool_address_key" ON "LiquidityPool"("address");

-- CreateIndex
CREATE INDEX "LiquidityPool_destination_idx" ON "LiquidityPool"("destination");

-- CreateIndex
CREATE UNIQUE INDEX "GraduationRecord_tokenId_key" ON "GraduationRecord"("tokenId");

-- CreateIndex
CREATE INDEX "GraduationRecord_status_nextRetryAt_idx" ON "GraduationRecord"("status", "nextRetryAt");

-- CreateIndex
CREATE INDEX "PlatformFee_kind_timestamp_idx" ON "PlatformFee"("kind", "timestamp");

-- CreateIndex
CREATE INDEX "PlatformFee_tokenId_idx" ON "PlatformFee"("tokenId");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformFee_signature_eventIndex_kind_key" ON "PlatformFee"("signature", "eventIndex", "kind");

-- CreateIndex
CREATE INDEX "CreatorActivity_creatorId_timestamp_idx" ON "CreatorActivity"("creatorId", "timestamp" DESC);

-- CreateIndex
CREATE INDEX "CreatorActivity_tokenId_idx" ON "CreatorActivity"("tokenId");

-- CreateIndex
CREATE UNIQUE INDEX "CreatorActivity_signature_eventIndex_kind_key" ON "CreatorActivity"("signature", "eventIndex", "kind");

-- CreateIndex
CREATE INDEX "Report_status_createdAt_idx" ON "Report"("status", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "Report_tokenId_idx" ON "Report"("tokenId");

-- CreateIndex
CREATE INDEX "Report_reporterId_idx" ON "Report"("reporterId");

-- CreateIndex
CREATE INDEX "Report_reportedUserId_idx" ON "Report"("reportedUserId");

-- CreateIndex
CREATE INDEX "AdminLog_createdAt_idx" ON "AdminLog"("createdAt" DESC);

-- CreateIndex
CREATE INDEX "AdminLog_adminId_createdAt_idx" ON "AdminLog"("adminId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "AdminLog_action_idx" ON "AdminLog"("action");

-- CreateIndex
CREATE UNIQUE INDEX "LaunchDraft_mint_key" ON "LaunchDraft"("mint");

-- CreateIndex
CREATE INDEX "LaunchDraft_ticker_idx" ON "LaunchDraft"("ticker");

-- CreateIndex
CREATE INDEX "LaunchDraft_creatorId_idx" ON "LaunchDraft"("creatorId");

-- CreateIndex
CREATE INDEX "Asset_externalUrl_idx" ON "Asset"("externalUrl");

-- CreateIndex
CREATE INDEX "AuthNonce_wallet_idx" ON "AuthNonce"("wallet");

-- CreateIndex
CREATE INDEX "AuthNonce_expiresAt_idx" ON "AuthNonce"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");

-- AddForeignKey
ALTER TABLE "Profile" ADD CONSTRAINT "Profile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Token" ADD CONSTRAINT "Token_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TokenMetadata" ADD CONSTRAINT "TokenMetadata_tokenId_fkey" FOREIGN KEY ("tokenId") REFERENCES "Token"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LaunchConfig" ADD CONSTRAINT "LaunchConfig_tokenId_fkey" FOREIGN KEY ("tokenId") REFERENCES "Token"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BondingCurve" ADD CONSTRAINT "BondingCurve_tokenId_fkey" FOREIGN KEY ("tokenId") REFERENCES "Token"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_signature_fkey" FOREIGN KEY ("signature") REFERENCES "Transaction"("signature") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_tokenId_fkey" FOREIGN KEY ("tokenId") REFERENCES "Token"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_traderId_fkey" FOREIGN KEY ("traderId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Candle" ADD CONSTRAINT "Candle_tokenId_fkey" FOREIGN KEY ("tokenId") REFERENCES "Token"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Holder" ADD CONSTRAINT "Holder_tokenId_fkey" FOREIGN KEY ("tokenId") REFERENCES "Token"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiquidityPool" ADD CONSTRAINT "LiquidityPool_tokenId_fkey" FOREIGN KEY ("tokenId") REFERENCES "Token"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GraduationRecord" ADD CONSTRAINT "GraduationRecord_tokenId_fkey" FOREIGN KEY ("tokenId") REFERENCES "Token"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformFee" ADD CONSTRAINT "PlatformFee_signature_fkey" FOREIGN KEY ("signature") REFERENCES "Transaction"("signature") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformFee" ADD CONSTRAINT "PlatformFee_tokenId_fkey" FOREIGN KEY ("tokenId") REFERENCES "Token"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreatorActivity" ADD CONSTRAINT "CreatorActivity_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreatorActivity" ADD CONSTRAINT "CreatorActivity_tokenId_fkey" FOREIGN KEY ("tokenId") REFERENCES "Token"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_tokenId_fkey" FOREIGN KEY ("tokenId") REFERENCES "Token"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_reportedUserId_fkey" FOREIGN KEY ("reportedUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminLog" ADD CONSTRAINT "AdminLog_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LaunchDraft" ADD CONSTRAINT "LaunchDraft_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Every token ticker must end in TURE.
ALTER TABLE "Token" ADD CONSTRAINT "Token_ticker_ture_check" CHECK ("ticker" ~ '^[A-Z0-9]{1,6}TURE$');
ALTER TABLE "LaunchDraft" ADD CONSTRAINT "LaunchDraft_ticker_ture_check" CHECK ("ticker" ~ '^[A-Z0-9]{1,6}TURE$');

-- Admin logs are append-only.
CREATE OR REPLACE FUNCTION future_admin_log_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'AdminLog is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "AdminLog_immutable"
BEFORE UPDATE OR DELETE ON "AdminLog"
FOR EACH ROW EXECUTE FUNCTION future_admin_log_immutable();

CREATE TRIGGER "AdminLog_no_truncate"
BEFORE TRUNCATE ON "AdminLog"
FOR EACH STATEMENT EXECUTE FUNCTION future_admin_log_immutable();
