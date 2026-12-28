"use client";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { DEX_PROGRAMS } from "@future/shared";
import { api, apiUrl } from "@/lib/api";
import { config, explorerUrl, NETWORK_LABEL } from "@/lib/config";
import { formatBps, formatSol } from "@/lib/format";
import { useResource } from "@/lib/hooks";
import { PageHeader, cx } from "@/components/ui";

const C = ({ children }: { children: ReactNode }) => <code>{children}</code>;
const Pre = ({ children }: { children: string }) => <pre><code>{children}</code></pre>;

const ENDPOINTS: [string, string, string][] = [
  ["GET", "/api/tokens", "List tokens. filter, q, destination, page, limit"],
  ["GET", "/api/tokens/trending", "Trending tokens over 24h"],
  ["GET", "/api/tokens/new", "Newest launches"],
  ["GET", "/api/tokens/graduated", "Graduated tokens"],
  ["GET", "/api/tokens/:mint", "Token, curve, launch config and pool"],
  ["GET", "/api/tokens/:mint/chart", "Candles and trade markers. timeframe=5m|15m|1h|4h|24h|7d|all"],
  ["GET", "/api/tokens/:mint/trades", "Trade history. side, trader"],
  ["GET", "/api/tokens/:mint/holders", "Ranked holders and excluded accounts"],
  ["GET", "/api/tokens/:mint/quote", "Live on-chain quote. side, amount, slippageBps"],
  ["GET", "/api/launch/config", "Ticker rules, defaults, limits, fees, destinations"],
  ["GET", "/api/launch/ticker", "Check a base ticker"],
  ["POST", "/api/uploads/image", "Upload a logo as base64"],
  ["POST", "/api/launch/prepare", "Build a launch transaction"],
  ["POST", "/api/launch/verify", "Verify a launch on chain and index it"],
  ["GET", "/api/portfolio/:wallet", "Balances, positions, PnL, history"],
  ["GET", "/api/creator/:wallet", "Creator profile"],
  ["PUT", "/api/creator/:wallet", "Update your profile (signed in)"],
  ["POST", "/api/reports", "Report a token or wallet (signed in)"],
  ["GET", "/api/leaderboard", "Rankings. period=24h|7d|30d|all"],
  ["GET", "/api/platform/stats", "Platform totals"],
  ["GET", "/api/health", "Service health"],
  ["GET", "/api/stream", "Server-sent updates. Optional mint"],
  ["POST", "/api/auth/nonce", "Get a sign-in message"],
  ["POST", "/api/auth/verify", "Exchange a signed message for a session"],
];

export function DocsView() {
  const stats = useResource((s) => api.stats(s), []);
  const cfg = stats.data?.config;
  const pf = cfg ? formatBps(cfg.platformFeeBps) : "0.5% (default)";
  const cf = cfg ? formatBps(cfg.creatorFeeBps) : "0.25% (default)";
  const gt = cfg ? formatSol(cfg.graduationThreshold) : "75 SOL (default)";
  const [active, setActive] = useState("overview");

  const sections: { id: string; title: string; body: ReactNode }[] = [
    { id: "overview", title: "Project overview", body: <>
      <p>FUTURE is a Solana token launchpad. Anyone can create a token, trade it on a bonding curve and, once the curve fills, have its liquidity moved into a Meteora or Raydium pool.</p>
      <ul>
        <li>Every ticker ends in <C>TURE</C>.</li>
        <li>There's no launch fee. You only pay Solana rent and network fees.</li>
        <li>The creator picks the graduation DEX at launch.</li>
        <li>Prices, charts, holders and stats all come from indexed on-chain data.</li>
      </ul>
      <p>This deployment runs on <strong>{NETWORK_LABEL[config.network]}</strong>. Program ID: <a href={explorerUrl("address", config.programId)} target="_blank" rel="noopener noreferrer"><C>{config.programId}</C></a>.</p>
    </> },
    { id: "launch", title: "How to launch a token", body: <ol>
      <li>Open <Link href="/launch">Launch</Link> and enter a name, base ticker, description, logo and links.</li>
      <li>Keep the default tokenomics or adjust supply, decimals and curve allocation. Choose whether to keep or waive your creator fee.</li>
      <li>Pick Meteora DAMM v2 or Raydium CPMM as the graduation destination.</li>
      <li>Review the preview and approve the configuration.</li>
      <li>Sign the transaction in your wallet. One transaction creates the mint, writes immutable metadata, opens the curve and registers the token.</li>
      <li>After the launch is verified on chain, you're taken to the new token page.</li>
    </ol> },
    { id: "buy", title: "How to buy", body: <ol>
      <li>Connect your wallet and open a token page.</li>
      <li>On the Buy tab, enter a SOL amount or pick a preset.</li>
      <li>Check the tokens you'll receive, the minimum received, price impact and fees. Adjust slippage if needed.</li>
      <li>Press Buy and approve in your wallet. The trade shows as Confirmed only after Solana confirms it.</li>
    </ol> },
    { id: "sell", title: "How to sell", body: <ol>
      <li>Open the token page and switch to Sell.</li>
      <li>Choose 25%, 50%, 75% or 100% of your balance, or type an amount.</li>
      <li>Review the SOL you'll get back after fees, then sign.</li>
      <li>Selling on the curve is possible while the token is Active. After graduation, trade on the DEX pool.</li>
    </ol> },
    { id: "bonding-curves", title: "How bonding curves work", body: <>
      <p>Each token has its own constant-product curve over virtual reserves: <C>k = virtual_sol × virtual_token</C>. Buying adds SOL and raises the price. Selling removes SOL and lowers it.</p>
      <p>Defaults are 1,000,000,000 tokens with 6 decimals, 80% sold on the curve and 20% held back for the pool. The graduation target is {gt}.</p>
      <Pre>{"M  = S - C                 // pool allocation\nV0 = floor(M × G / (C - M))  // initial virtual SOL\nT0 = floor(C × (V0 + G) / G) // initial virtual tokens\n\nbuy:  tokens_out = floor(vt × net_sol / (vs + net_sol))\nsell: gross_sol  = floor(vs × tokens_in / (vt + tokens_in))"}</Pre>
      <p>With the defaults, virtual SOL starts at 25 SOL. Market cap starts near 23.4 SOL and reaches about 375 SOL at graduation. Outputs round down and fees round up, so the curve can't be drained by rounding.</p>
      <p>Allowed ranges: 6 to 9 decimals and 70% to 85% of supply on the curve. Creator allocations aren't supported.</p>
    </> },
    { id: "graduation", title: "How graduation works", body: <>
      <p>When real SOL in the curve reaches the target, the token moves to <strong>Migration pending</strong> and curve trading stops. A worker then begins graduation and completes it in one atomic transaction that creates the pool, verifies it, locks the liquidity and records the pool address.</p>
      <Pre>{"Active → MigrationPending → Graduating → Graduated\n                              ↕\n                        MigrationFailed"}</Pre>
      <p>If migration fails, nothing moves. The funds stay in the curve vaults and the worker retries. Tokens the pool doesn't need are burned.</p>
    </> },
    { id: "meteora", title: "Meteora integration", body: <>
      <p>FUTURE creates a Meteora DAMM v2 pool in compounding (constant-product) mode through a cross-program call to <C>{DEX_PROGRAMS.meteoraDammV2}</C>.</p>
      <ul>
        <li>Flat 0.25% pool fee, with fees compounding into the pool.</li>
        <li>The program checks that at least 99% of each side landed in the pool.</li>
        <li>The liquidity position is permanently locked.</li>
        <li>If the default pool address is already taken, an admin-approved fallback config with a fee of at most 1% can be used.</li>
      </ul>
    </> },
    { id: "raydium", title: "Raydium integration", body: <>
      <p>FUTURE creates a Raydium CPMM pool through a cross-program call to <C>{config.network === "mainnet-beta" ? DEX_PROGRAMS.raydiumCpmmMainnet : DEX_PROGRAMS.raydiumCpmmDevnet}</C>.</p>
      <ul>
        <li>The pool address is derived from the FUTURE program, so it can't be front-run.</li>
        <li>The pool uses the Raydium fee config approved on chain. The program rejects configs whose pool creation fee is above 1 SOL.</li>
        <li>LP tokens are burned, so the liquidity can never be withdrawn.</li>
      </ul>
    </> },
    { id: "fees", title: "Fees", body: <>
      <ul>
        <li><strong>Launch fee:</strong> 0 SOL. You pay account rent and the network fee.</li>
        <li><strong>Platform fee:</strong> {pf} of each curve trade. Capped on chain at 2%.</li>
        <li><strong>Creator fee:</strong> {cf} of each curve trade, paid to the creator. Capped at 1%. Creators can waive it at launch.</li>
        <li><strong>Liquidity protocol fee:</strong> after graduation the DEX pool charges its own fee, 0.25% on Meteora or the configured Raydium tier.</li>
        <li><strong>Network fee:</strong> Solana's base fee is 0.000005 SOL per signature. Your first buy of a token also creates a token account, which costs about 0.002 SOL in rent.</li>
      </ul>
      <p>Fees are enforced by the program and fixed for each token when it launches. Changing the global config only affects new launches.</p>
    </> },
    { id: "ticker", title: "TURE ticker standard", body: <>
      <p>You enter a base ticker of 1 to 6 characters from <C>A-Z</C> and <C>0-9</C>. The program appends <C>TURE</C>, so <C>CATZ</C> becomes <C>CATZTURE</C>.</p>
      <ul>
        <li>The suffix is added on chain. The launch instruction only accepts a base ticker.</li>
        <li>The final ticker is written into immutable Metaplex metadata.</li>
        <li>Each final ticker gets a registry account, so it can only be used once.</li>
      </ul>
    </> },
    { id: "wallets", title: "Wallets", body: <>
      <p>FUTURE works with Phantom, Solflare and Backpack. Other Wallet Standard wallets appear when they're installed. On a phone, the connect menu opens FUTURE inside your wallet app.</p>
      <ul>
        <li>FUTURE never asks for your seed phrase or private key.</li>
        <li>Every transaction is signed in your wallet.</li>
        <li>Profile edits, reports and admin access use a signed message. Signing a message costs nothing and doesn't move funds.</li>
        <li>The network indicator checks the connected RPC and warns if it doesn't match the configured network.</li>
      </ul>
    </> },
    { id: "developer", title: "Developer documentation", body: <>
      <p>The repository is a pnpm monorepo with the Anchor program in <C>programs/future_launchpad</C>, the API in <C>backend</C>, the indexer in <C>indexer</C> and this app in <C>frontend</C>.</p>
      <Pre>{"pnpm install\ncp .env.example .env\ndocker compose up -d postgres\npnpm db:migrate\npnpm dev:backend\npnpm dev:indexer\npnpm dev:frontend"}</Pre>
      <p>To integrate directly, use the program IDL and the curve math in <C>@future/shared</C>. Trades take <C>buy(sol_in, min_tokens_out)</C> and <C>sell(tokens_in, min_sol_out)</C>.</p>
    </> },
    { id: "api", title: "API documentation", body: <>
      <p>Base URL: <C>{config.backendUrl}</C>. An OpenAPI index is at <a href={apiUrl("/api/openapi.json")} target="_blank" rel="noopener noreferrer">/api/openapi.json</a>.</p>
      <p>SOL amounts are lamports and token amounts are base units, both as strings. Lists take <C>page</C> and <C>limit</C>. Errors return <C>{"{ error: { code, message } }"}</C>. Protected routes need <C>Authorization: Bearer &lt;token&gt;</C>.</p>
      <div className="overflow-x-auto rounded-[4px] border border-line">
        <table className="w-full text-left text-xs">
          <tbody>{ENDPOINTS.map(([m, p, d]) => <tr key={m + p} className="border-b border-line/70 last:border-0">
            <td className="num px-2 py-1.5 text-accent">{m}</td><td className="num whitespace-nowrap px-2 py-1.5">{p}</td><td className="px-2 py-1.5 text-silver">{d}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </> },
    { id: "architecture", title: "Smart contract architecture", body: <>
      <p>FUTURE is a single Anchor program. State lives in program-derived accounts:</p>
      <ul>
        <li><C>GlobalConfig</C> (<C>config</C>): admin, fees, threshold, pause and DEX configs.</li>
        <li><C>TickerRegistry</C> (<C>ticker</C>, final ticker): one per ticker.</li>
        <li><C>LaunchCurve</C> (<C>curve</C>, mint): reserves, status and fees for one token.</li>
        <li><C>curve_vault</C> and <C>sol_vault</C>: the token and SOL held by the curve.</li>
        <li><C>fee_vault</C>: platform fees. <C>migration</C>: the authority that creates the DEX pool.</li>
      </ul>
      <p>Instructions: <C>initialize_config</C>, <C>update_config</C>, <C>create_launch</C>, <C>buy</C>, <C>sell</C>, <C>begin_graduation</C>, <C>complete_graduation</C>, <C>mark_migration_failed</C>, <C>retry_graduation</C>, <C>claim_platform_fees</C>, <C>claim_creator_fees</C>.</p>
    </> },
    { id: "security", title: "Security", body: <>
      <p><strong>The FUTURE smart contracts have not yet undergone an independent third-party audit.</strong> Use them with that in mind.</p>
      <ul>
        <li>Every account is checked for the right PDA, signer and owner.</li>
        <li>Mint authority is revoked at launch and no freeze authority is set.</li>
        <li>No instruction lets the admin withdraw curve SOL or tokens.</li>
        <li>Pausing stops launches and buys but leaves sells open.</li>
        <li>Graduation is atomic and verifies the new pool before recording it.</li>
        <li>The API verifies transactions on chain and never trusts a confirmation sent by the browser.</li>
        <li>Before your wallet signs a server-built transaction, the app checks that it only calls the expected FUTURE instruction.</li>
        <li>Admin actions are role-checked and written to an append-only audit log.</li>
      </ul>
    </> },
  ];

  useEffect(() => {
    const els = sections.map((s) => document.getElementById(s.id)).filter(Boolean) as HTMLElement[];
    const io = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) setActive(e.target.id); }, { rootMargin: "-80px 0px -70% 0px" });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="container-x">
      <PageHeader eyebrow="Docs" title="Documentation" description="How FUTURE works, from launching a token to the contract internals." />
      <div className="mt-5 grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        <nav aria-label="Documentation topics" className="min-w-0 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:self-start lg:overflow-y-auto">
          <ul className="no-scrollbar flex gap-1 overflow-x-auto lg:flex-col lg:gap-0">
            {sections.map((s) => <li key={s.id} className="shrink-0">
              <a href={"#" + s.id} className={cx("block whitespace-nowrap rounded-[4px] border px-2.5 py-1.5 text-xs lg:whitespace-normal lg:rounded-none lg:border-0 lg:border-l lg:text-[13px]",
                active === s.id ? "border-accent text-fg" : "border-line text-muted hover:text-fg")}>{s.title}</a>
            </li>)}
          </ul>
        </nav>
        <div className="prose-doc min-w-0 max-w-3xl space-y-10">
          {sections.map((s) => <section key={s.id} id={s.id} className="scroll-mt-20 border-b border-line pb-8 last:border-0"><h2>{s.title}</h2>{s.body}</section>)}
        </div>
      </div>
    </div>
  );
}
