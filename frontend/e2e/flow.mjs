// Drives the real UI through launch, trading, profile, reporting and admin on a local validator.
// The injected wallet only exists in this test harness and signs with throwaway local keys.
import { chromium } from "playwright-core";
import { createPrivateKey, sign } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { Keypair, VersionedTransaction } from "@solana/web3.js";

const base = process.env.E2E_BASE_URL;
const api = process.env.E2E_API_URL;
const exe = process.env.CHROME_PATH || ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync);
const load = (p) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p, "utf8"))));
const user = load(process.env.TEST_USER);
const admin = load(process.env.TEST_ADMIN);
const get = (p) => fetch(api + p).then((r) => r.json());
const until = async (fn, ms = 30000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error("timed out"); await new Promise((r) => setTimeout(r, 500)); } };

const browser = await chromium.launch({ executablePath: exe, args: ["--no-sandbox"] });
const errors = [];

async function session(kp) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const pkcs8 = createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), Buffer.from(kp.secretKey.slice(0, 32))]), format: "der", type: "pkcs8" });
  await ctx.exposeFunction("__signTx", (b64) => { const tx = VersionedTransaction.deserialize(Buffer.from(b64, "base64")); tx.sign([kp]); return Buffer.from(tx.serialize()).toString("base64"); });
  await ctx.exposeFunction("__signMsg", (arr) => Array.from(sign(null, Buffer.from(arr), pkcs8)));
  await ctx.addInitScript((pub) => {
    const key = { toBytes: () => Uint8Array.from(pub) };
    const b64 = (u) => btoa(String.fromCharCode(...u));
    const un = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
    const w = {
      isPhantom: true, isConnected: false, publicKey: null,
      async connect() { w.isConnected = true; w.publicKey = key; return { publicKey: key }; },
      async disconnect() { w.isConnected = false; w.publicKey = null; },
      on() {}, off() {},
      async signTransaction(tx) {
        if (window.__reject) { window.__reject = false; throw Object.assign(new Error("User rejected the request."), { code: 4001 }); }
        const signed = un(await window.__signTx(b64(tx.serialize())));
        return tx.constructor.deserialize(signed);
      },
      async signMessage(m) { return { signature: Uint8Array.from(await window.__signMsg(Array.from(m))) }; },
    };
    window.isPhantomInstalled = true;
    window.phantom = { solana: w };
  }, Array.from(kp.publicKey.toBytes()));
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/status of 403/.test(m.text())) errors.push(m.text()); });
  return page;
}

const step = (s) => console.log("✓ " + s);
async function connect(page) {
  await page.getByRole("button", { name: "Connect wallet" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: /Phantom/ }).click();
  await page.locator("header button[aria-haspopup=menu]").waitFor();
}

try {
  const page = await session(user);
  await page.goto(base + "/launch");
  await connect(page);
  step("wallet connected");

  await page.getByLabel("Token name").fill("Flow Token");
  await page.getByLabel("Base ticker").fill("flow");
  assert.equal(await page.getByTestId("final-ticker").textContent(), "FLOWTURE");
  await page.getByText("FLOWTURE is available.").waitFor();
  await page.getByLabel("Description").fill("Browser flow test");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await page.getByLabel("Logo file").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: png });
  await page.getByLabel("Website").fill("https://example.com");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByText("Creator token allocations are disabled").waitFor();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("radio", { name: /Meteora DAMM v2/ }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByText("4. Launch preview").waitFor();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Sign and launch" }).click();
  await page.waitForURL(/\/token\//, { timeout: 60000 });
  const mint = page.url().split("/token/")[1];
  const tok = await get("/api/tokens/" + mint);
  assert.equal(tok.ticker, "FLOWTURE");
  assert.equal(tok.graduationDestination, "Meteora");
  assert.ok(tok.image);
  step("launched FLOWTURE " + mint);

  await page.getByTestId("chart-empty").waitFor();
  await page.getByLabel("You pay").fill("0.5");
  await page.getByTestId("quote-details").waitFor();
  await page.evaluate(() => { window.__reject = true; });
  await page.getByRole("button", { name: "Buy FLOWTURE" }).click();
  await page.locator("[data-testid=tx-status][data-status=rejected]").waitFor();
  step("rejected trade shown as Rejected");
  await page.getByRole("button", { name: "Buy FLOWTURE" }).click();
  await page.locator("[data-testid=tx-status][data-status=confirmed]").waitFor({ timeout: 30000 });
  await until(async () => (await get("/api/tokens/" + mint + "/trades")).items.length === 1);
  step("buy confirmed and indexed");

  await page.getByRole("tab", { name: "sell", exact: true }).click();
  await page.getByRole("button", { name: "50%", exact: true }).click({ timeout: 15000 });
  await page.getByTestId("quote-details").waitFor();
  await page.getByRole("button", { name: "Sell FLOWTURE" }).click();
  await page.locator("[data-testid=tx-status][data-status=confirmed]").waitFor({ timeout: 30000 });
  await until(async () => (await get("/api/tokens/" + mint + "/trades")).items.length === 2);
  await page.locator("canvas").first().waitFor({ timeout: 15000 });
  step("sell confirmed and chart rendered");

  await page.getByRole("button", { name: "Claim creator fees" }).click();
  await page.getByText("Creator fees claimed.").waitFor({ timeout: 30000 });
  step("creator fees claimed");

  await page.getByRole("button", { name: "Report", exact: true }).click();
  await page.getByLabel("Details (optional)").fill("flow test report");
  await page.getByRole("button", { name: "Submit report" }).click();
  await page.getByText("Your report was sent").waitFor();
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).last().click();
  step("report submitted");

  await page.goto(base + "/portfolio");
  await page.getByText("Trade history").waitFor();
  await page.getByRole("tab", { name: "Open 1" }).waitFor();
  step("portfolio shows holding");

  await page.goto(base + "/creator/" + user.publicKey.toBase58());
  await page.getByRole("button", { name: "Edit profile" }).click();
  await page.getByLabel("Username").fill("flowuser");
  await page.getByLabel("Bio").fill("Hello");
  await page.getByRole("button", { name: /save/i }).click();
  await page.getByRole("heading", { name: "flowuser" }).waitFor();
  step("profile edited with wallet signature");

  await page.goto(base + "/admin");
  await page.getByText("Access denied").waitFor();
  step("non-admin denied");

  await page.goto(base + "/token/" + mint);
  await page.getByLabel("You pay").fill("5");
  await page.getByText("This buy fills the rest of the curve").waitFor();
  await page.getByRole("button", { name: "Buy FLOWTURE" }).click();
  await page.locator("[data-testid=tx-status][data-status=confirmed]").waitFor({ timeout: 30000 });
  await until(async () => (await get("/api/tokens/" + mint)).status === "Graduated", 90000);
  await page.reload();
  await page.getByText("Verified pool", { exact: true }).waitFor();
  step("graduated to verified Meteora pool");

  await page.locator("header button[aria-haspopup=menu]").click();
  await page.getByRole("menuitem", { name: "Disconnect" }).click();
  await page.getByRole("button", { name: "Connect wallet" }).first().waitFor();
  step("wallet disconnected");

  const ap = await session(admin);
  await ap.goto(base + "/admin");
  await connect(ap);
  await ap.getByRole("button", { name: "Sign in with wallet" }).click();
  await ap.getByText("Platform revenue").waitFor();
  for (const t of ["Transactions", "Migrations", "Reports", "Users", "Health", "Audit log"]) {
    await ap.getByRole("tab", { name: t }).click();
    await ap.waitForFunction(() => !document.querySelector("[aria-busy=true]"));
    assert.equal(await ap.getByText("Couldn't load this data").count(), 0, t);
  }
  await ap.getByRole("tab", { name: "Reports" }).click();
  await ap.getByRole("button", { name: "Review", exact: true }).click();
  await ap.getByText("No reports").waitFor();
  await ap.getByRole("tab", { name: "Fees" }).click();
  await ap.getByLabel("Platform fee (bps)").fill("40");
  await ap.getByRole("button", { name: "Sign update" }).click();
  await until(async () => (await get("/api/launch/config")).fees.platformFeeBps === 40);
  await ap.getByRole("tab", { name: "Audit log" }).click();
  await ap.locator("td", { hasText: "fees.transaction_built" }).waitFor();
  step("admin dashboard, moderation, fee update and audit log");

  if (errors.length) throw new Error("Browser errors: " + errors.join(" | "));
  console.log("flow passed");
} catch (e) {
  for (const c of browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: "/tmp/future-flow-fail.png", fullPage: true }).catch(() => {});
  console.error(e);
  if (errors.length) console.error(errors);
  process.exitCode = 1;
} finally { await browser.close(); }
