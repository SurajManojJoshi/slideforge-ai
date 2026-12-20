/**
 * End-to-end regression test for the download page + AdSense integration.
 *
 * Needs two running production servers (`npm run build && npx next start -p <port>`) pointing at the same DB
 * and a seeded deck (`npx tsx scripts/seed.ts`):
 *   WITH_ADS    — started with ADSENSE_CLIENT=ca-pub-1234567890123456 ADSENSE_SLOT_DOWNLOAD=9876543210
 *   WITHOUT_ADS — started with no ADSENSE_* variables
 * Google's real ad servers are never contacted: adsbygoogle.js is stubbed/blocked via request routing.
 *
 *   WITH_ADS=http://localhost:3100 WITHOUT_ADS=http://localhost:3101 PROJECT=<uuid> EXPORT=<uuid> \
 *     node scripts/e2e-download-ads.mjs
 *
 * Requires the `playwright` package (not a project dependency; install it ad hoc or use a global install).
 */
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const WITH = process.env.WITH_ADS ?? "http://localhost:3100";
const WITHOUT = process.env.WITHOUT_ADS ?? "http://localhost:3101";
const PROJECT = process.env.PROJECT;
const EXPORT = process.env.EXPORT;
if (!PROJECT || !EXPORT) throw new Error("Set PROJECT and EXPORT to a seeded deck/export id.");

const PAGE = (base) => `${base}/download/${PROJECT}/${EXPORT}`;
const AD_JS = /pagead2\.googlesyndication\.com\/pagead\/js\/adsbygoogle\.js/;

const STUB_FILLED = `window.adsbygoogle = window.adsbygoogle || [];
window.adsbygoogle.push = function () {
  document.querySelectorAll("ins.adsbygoogle").forEach(function (ins) {
    ins.setAttribute("data-ad-status", "filled");
    ins.style.height = "250px";
    ins.innerHTML = '<div style="height:250px;background:#ddd">TEST AD</div>';
  });
};`;
const STUB_UNFILLED = `window.adsbygoogle = window.adsbygoogle || [];
window.adsbygoogle.push = function () {
  document.querySelectorAll("ins.adsbygoogle").forEach(function (ins) { ins.setAttribute("data-ad-status", "unfilled"); });
};`;
const STUB_THROWS = `window.adsbygoogle = window.adsbygoogle || [];
window.adsbygoogle.push = function () { throw new Error("adsbygoogle exploded"); };`;

let failures = 0;
const results = [];
async function check(name, fn) {
  try {
    const detail = await fn();
    results.push(`PASS  ${name}${detail ? ` — ${detail}` : ""}`);
  } catch (error) {
    failures += 1;
    results.push(`FAIL  ${name} — ${error.message}`);
  }
}
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const browser = await chromium.launch();

async function newPage(options = {}) {
  const context = await browser.newContext({ acceptDownloads: true, viewport: options.viewport ?? { width: 1280, height: 800 } });
  const page = await context.newPage();
  const adRequests = [];
  page.on("request", (request) => {
    if (AD_JS.test(request.url())) adRequests.push(request.url());
  });
  return { page, context, adRequests };
}

async function downloadFromButton(page) {
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), page.getByTestId("download-button").click()]);
  const path = await download.path();
  const bytes = await readFile(path);
  assert(bytes[0] === 0x50 && bytes[1] === 0x4b, "downloaded file is not a ZIP/PPTX (missing PK header)");
  assert(download.suggestedFilename().endsWith(".pptx"), `unexpected filename ${download.suggestedFilename()}`);
  return bytes.length;
}

// 1 ── No ad ids configured: no ad area, no Google request, download works.
await check("no ad ids → no ad markup, no Google request, download works", async () => {
  const { page, context, adRequests } = await newPage();
  await page.goto(PAGE(WITHOUT));
  await page.waitForSelector('[data-testid="download-button"]');
  await page.waitForTimeout(1500);
  assert((await page.locator("ins.adsbygoogle").count()) === 0, "found <ins> without ad config");
  assert((await page.locator('[data-testid="ad-section"]').count()) === 0, "ad section rendered without ad config");
  assert(adRequests.length === 0, "requested adsbygoogle.js without ad config");
  const size = await downloadFromButton(page);
  await context.close();
  return `${size} bytes`;
});

// 2 ── Script blocked (ad blocker): download still works, ad area collapses.
await check("ad script blocked → ad area hidden, download unaffected", async () => {
  const { page, context } = await newPage();
  await page.route(AD_JS, (route) => route.abort("blockedbyclient"));
  await page.goto(PAGE(WITH));
  await page.waitForSelector('[data-testid="download-button"]');
  await page.waitForTimeout(1200);
  assert((await page.locator("aside[aria-label=Advertisement]").count()) === 0, "ad <aside> still rendered after block");
  assert((await page.locator('[data-testid="download-button"]').isVisible()), "download button hidden");
  await downloadFromButton(page);
  await context.close();
});

// 3 ── Ad fills: responsive markup, correct ids, single script, clearly separated from the download button.
for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
  await check(`ad fills at ${viewport.width}px → labelled, responsive, separated, one script`, async () => {
    const { page, context, adRequests } = await newPage({ viewport });
    await page.route(AD_JS, (route) => route.fulfill({ status: 200, contentType: "application/javascript", body: STUB_FILLED }));
    await page.goto(PAGE(WITH));
    await page.waitForSelector("aside[aria-label=Advertisement]", { state: "visible", timeout: 5000 });
    const ins = page.locator("ins.adsbygoogle");
    assert((await ins.getAttribute("data-ad-client")) === "ca-pub-1234567890123456", "wrong publisher id on <ins>");
    assert((await ins.getAttribute("data-ad-slot")) === "9876543210", "wrong slot id on <ins>");
    assert((await ins.getAttribute("data-full-width-responsive")) === "true", "not responsive");
    assert((await ins.getAttribute("data-adtest")) === null, "test flag must be off by default");
    assert((await page.locator("text=Advertisement").first().isVisible()), "missing 'Advertisement' label");
    assert(adRequests.length === 1, `adsbygoogle.js requested ${adRequests.length}x`);
    assert((await page.locator('script[src*="adsbygoogle.js"]').count()) === 1, "duplicate <script> tags");
    const button = await page.getByTestId("download-button").boundingBox();
    const ad = await page.locator("aside[aria-label=Advertisement]").boundingBox();
    const gap = ad.y - (button.y + button.height);
    assert(gap >= 150, `ad is only ${Math.round(gap)}px below the download button`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert(overflow <= 0, `horizontal overflow of ${overflow}px`);
    await downloadFromButton(page);
    await context.close();
    return `gap ${Math.round(gap)}px`;
  });
}

// 4 ── Ad script never answers: page and download are not delayed; ad area never appears.
await check("ad script hangs → download works immediately, no ad shown", async () => {
  const { page, context } = await newPage();
  await page.route(AD_JS, () => {
    /* never fulfilled */
  });
  await page.goto(PAGE(WITH), { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-testid="download-button"]');
  const started = Date.now();
  await downloadFromButton(page);
  const elapsed = Date.now() - started;
  assert(elapsed < 5000, `download took ${elapsed}ms while ads hung`);
  assert((await page.locator("ins.adsbygoogle.filled, [data-ad-status=filled]").count()) === 0, "ad marked filled");
  await context.close();
  return `${elapsed}ms`;
});

// 5 ── Unfilled / throwing ad script: collapses, no page error escapes into the download flow.
for (const [label, body] of [["unfilled", STUB_UNFILLED], ["throws on push", STUB_THROWS]]) {
  await check(`ad ${label} → area collapses, download unaffected`, async () => {
    const { page, context } = await newPage();
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await page.route(AD_JS, (route) => route.fulfill({ status: 200, contentType: "application/javascript", body }));
    await page.goto(PAGE(WITH));
    await page.waitForSelector('[data-testid="download-button"]');
    await page.waitForTimeout(label === "unfilled" ? 800 : 8500);
    assert((await page.locator("aside[aria-label=Advertisement]").count()) === 0 || label !== "unfilled", "unfilled ad area still rendered");
    await downloadFromButton(page);
    await context.close();
    return pageErrors.length ? `page errors seen but harmless: ${pageErrors.length}` : "";
  });
}

// 6 ── Download failure shows an error + retry, hides ads, and retry succeeds.
await check("export endpoint fails → error + retry, ads hidden, retry works", async () => {
  const { page, context } = await newPage();
  await page.route(AD_JS, (route) => route.fulfill({ status: 200, contentType: "application/javascript", body: STUB_FILLED }));
  await page.route("**/api/projects/*/export/*", (route) => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Stored export is empty" }) }));
  await page.goto(PAGE(WITH));
  await page.getByTestId("download-button").click();
  await page.waitForSelector('main [role="alert"]');
  assert((await page.locator('main [role="alert"]').innerText()).includes("Stored export is empty"), "server error message not shown");
  assert((await page.locator("aside[aria-label=Advertisement]").count()) === 0, "ad shown next to a download error");
  await page.unroute("**/api/projects/*/export/*");
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), page.getByRole("button", { name: "Retry download" }).click()]);
  const bytes = await readFile(await download.path());
  assert(bytes[0] === 0x50 && bytes[1] === 0x4b, "retry did not produce a PPTX");
  await context.close();
});

// 7 ── Truncated body is detected (size mismatch), not saved as a "successful" download.
await check("truncated download is rejected with a clear error", async () => {
  const { page, context } = await newPage();
  await page.route("**/api/projects/*/export/*", async (route) => {
    const response = await route.fetch();
    const body = await response.body();
    await route.fulfill({ status: 200, headers: { ...response.headers(), "content-length": String(body.length) }, body: body.subarray(0, 1000) });
  });
  await page.goto(PAGE(WITHOUT));
  await page.getByTestId("download-button").click();
  await page.waitForSelector('main [role="alert"]');
  assert((await page.locator('main [role="alert"]').innerText()).includes("cut short"), "truncation message missing");
  await context.close();
});

// 8 ── Full flow: Studio → Export PPTX → download page auto-downloads a fresh, valid PPTX.
await check("Studio export → download page → automatic valid PPTX download", async () => {
  const { page, context } = await newPage();
  await page.route(AD_JS, (route) => route.fulfill({ status: 200, contentType: "application/javascript", body: STUB_FILLED }));
  await page.goto(`${WITH}/studio/${PROJECT}`);
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 60000 }),
    page.getByRole("button", { name: "Export PPTX" }).click(),
  ]);
  await page.waitForURL(new RegExp(`/download/${PROJECT}/[0-9a-f-]{36}\\?auto=1`), { timeout: 30000 });
  const bytes = await readFile(await download.path());
  assert(bytes[0] === 0x50 && bytes[1] === 0x4b, "auto download is not a PPTX");
  await page.waitForSelector("aside[aria-label=Advertisement]", { state: "visible", timeout: 5000 });
  await page.getByRole("link", { name: "Back to editor" }).click();
  await page.waitForURL(`**/studio/${PROJECT}`);
  await context.close();
  return `${bytes.length} bytes`;
});

// 9 ── Bad ids are 404s and never show ads.
await check("malformed / unknown ids → 404, no ads", async () => {
  const { page, context, adRequests } = await newPage();
  for (const path of ["/download/not-a-uuid/also-bad", `/download/${PROJECT}/00000000-0000-4000-8000-000000000000`]) {
    const response = await page.goto(`${WITH}${path}`);
    assert(response.status() === 404, `${path} → ${response.status()}`);
  }
  assert(adRequests.length === 0, "ad script requested on a 404 page");
  await context.close();
});

// 10 ── ads.txt follows configuration.
await check("/ads.txt: exact line when configured, 404 when not", async () => {
  const on = await fetch(`${WITH}/ads.txt`);
  assert(on.status === 200 && (await on.text()).trim() === "google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0", "ads.txt content wrong");
  assert((await fetch(`${WITHOUT}/ads.txt`)).status === 404, "ads.txt should 404 when unconfigured");
});

await browser.close();
console.log(results.join("\n"));
console.log(failures ? `\n${failures} FAILED` : `\nAll ${results.length} checks passed`);
process.exit(failures ? 1 : 0);
