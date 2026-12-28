// Headless check of every route at mobile and desktop widths.
// Usage: E2E_BASE_URL=http://localhost:3000 E2E_API_URL=http://localhost:4000 pnpm test:e2e
import { chromium } from "playwright-core";
import { existsSync, mkdirSync } from "node:fs";

const base = process.env.E2E_BASE_URL || "http://localhost:3000";
const api = process.env.E2E_API_URL || "http://localhost:4000";
const shots = process.env.E2E_SCREENSHOTS;
const widths = (process.env.E2E_WIDTHS || "320,360,375,414,1280").split(",").map(Number);
const exe = process.env.CHROME_PATH || ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync);

const tokens = await fetch(api + "/api/tokens?limit=1").then((r) => r.json());
const t = tokens.items?.[0];
if (!t) { console.error("No indexed tokens. Run the indexer first."); process.exit(2); }

const routes = ["/", "/explore", "/explore?filter=trending", "/launch", "/trending", "/graduated", "/portfolio", "/leaderboard", "/docs", "/admin", "/token/" + t.mint, "/creator/" + t.creator.wallet];
if (shots) mkdirSync(shots, { recursive: true });

const browser = await chromium.launch({ executablePath: exe, args: ["--no-sandbox"] });
const failures = [];
let checks = 0;

for (const width of widths) {
  const ctx = await browser.newContext({ viewport: { width, height: width >= 1000 ? 900 : 780 }, deviceScaleFactor: 1 });
  for (const route of routes) {
    const page = await ctx.newPage();
    const errors = [];
    page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
    page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
    page.on("requestfailed", (r) => {
      const f = r.failure()?.errorText ?? "";
      if (!/ERR_ABORTED/.test(f)) errors.push("requestfailed: " + r.url() + " " + f);
    });
    page.on("response", (r) => { if (r.status() >= 400) errors.push("http " + r.status() + ": " + r.url()); });
    const res = await page.goto(base + route, { waitUntil: "domcontentloaded" });
    if (res?.status() !== 200) errors.push("status " + res?.status());
    await page.waitForSelector("main h1", { timeout: 15000 }).catch(() => errors.push("no h1"));
    await page.waitForFunction(() => !document.querySelector("[aria-busy=true]"), null, { timeout: 15000 }).catch(() => errors.push("still loading"));
    await page.waitForTimeout(700);
    const o = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const sw = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
      const offenders = [];
      if (sw > vw) {
        for (const el of document.querySelectorAll("body *")) {
          const r = el.getBoundingClientRect();
          if (r.right > vw + 1 && r.width > 0) {
            let p = el.parentElement, clipped = false;
            while (p && p !== document.body) { const s = getComputedStyle(p).overflowX; if (s !== "visible") { clipped = true; break; } p = p.parentElement; }
            if (!clipped) offenders.push(el.tagName + "." + String(el.className).slice(0, 80) + " right=" + Math.round(r.right));
          }
          if (offenders.length > 5) break;
        }
      }
      return { vw, sw, offenders, failed: document.body.innerText.includes("Couldn't load this data") };
    });
    if (o.sw > o.vw) errors.push("overflow " + o.sw + ">" + o.vw + " " + o.offenders.join(" | "));
    if (o.failed) errors.push("data load error shown");
    if (route === "/" && width < 1280) {
      await page.getByRole("button", { name: "Open menu" }).click();
      const n = await page.locator("#mobile-menu nav a").count();
      if (n !== 8) errors.push("mobile menu has " + n + " links");
      const sw = await page.evaluate(() => document.documentElement.scrollWidth);
      if (sw > width) errors.push("mobile menu overflow");
      if (shots) await page.screenshot({ path: shots + "/" + width + "-menu.png" });
      await page.getByRole("button", { name: "Close menu" }).click();
    }
    if (shots) await page.screenshot({ path: shots + "/" + width + "-" + (route.split("/").filter(Boolean)[0] || "home").replace(/\W/g, "_") + ".png", fullPage: true });
    checks++;
    if (errors.length) failures.push({ width, route, errors });
    await page.close();
  }
  await ctx.close();
}
await browser.close();
for (const f of failures) console.error(f.width + " " + f.route + "\n  " + f.errors.join("\n  "));
console.log(checks + " page checks across " + widths.join(", ") + "px; " + failures.length + " failed");
process.exit(failures.length ? 1 : 0);
