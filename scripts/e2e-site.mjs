// Integration test for the public site: information pages, footer, home page, and the AdSense setup.
// Usage: node scripts/e2e-site.mjs [baseUrl] [--edge "C:\path\to\msedge.exe"]
//
// Part 1 checks the running server (baseUrl). Part 2 starts a SECOND production server on port 3011 with AdSense
// switched on (a dummy publisher id, Auto ads, consent banner) and a scratch database, so the real deck list is never
// touched, and drives headless Edge/Chrome against it with every request to Google blocked. Run `npm run build` first.
import { spawn, execSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = process.argv.find((arg) => arg.startsWith("http")) ?? "http://localhost:3000";
const edgeArg = process.argv.indexOf("--edge");
const BROWSER =
  (edgeArg > 0 && process.argv[edgeArg + 1]) ||
  ["C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe", "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((file) => existsSync(file));
const ADS_PORT = 3011;
const ADS_BASE = `http://localhost:${ADS_PORT}`;
const CLIENT = "ca-pub-0000000000000000";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let failures = 0;
const ok = (cond, label, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${extra ? `  - ${extra}` : ""}`);
  if (!cond) failures += 1;
};
const get = async (base, url) => {
  const res = await fetch(base + url, { redirect: "manual" });
  return { status: res.status, text: await res.text() };
};
const META = /<meta name="google-adsense-account" content="([^"]+)"/;
const TOOL_SLUGS = ["pdf-to-ppt", "ai-ppt-redesign", "ai-presentation-script-writer", "ai-diagram-generator", "ai-infographic-generator", "ai-presentation-summarizer", "ai-pitch-deck-generator", "ai-lesson-presentation-generator"];

/* ── Part 1: the running server ─────────────────────────────────────── */
console.log(`Part 1: ${BASE}`);
for (const [url, heading] of [["/about", "About SlideForge AI"], ["/contact", "Contact"], ["/terms", "Terms of use"], ["/privacy", "Privacy &amp; advertising"]]) {
  const page = await get(BASE, url);
  const h1 = [...page.text.matchAll(/<h1[^>]*>(.*?)<\/h1>/gs)].map((match) => match[1]);
  const footer = page.text.slice(page.text.lastIndexOf("<footer"));
  const footerOk = ["/about", "/contact", "/terms", "/privacy"].every((link) => footer.includes(`href="${link}"`)) && footer.includes("Built by") && !footer.includes("/tools/");
  ok(page.status === 200 && h1.length === 1 && h1[0] === heading && footerOk && page.text.includes('rel="canonical"'), `${url} page`, `h1="${h1[0]}"`);
}
const home = await get(BASE, "/");
const header = home.text.slice(0, home.text.indexOf("Create a presentation"));
const menuStart = home.text.indexOf('id="sf-plus-menu"');
const menu = menuStart > 0 ? home.text.slice(menuStart, home.text.indexOf("</ul>", menuStart)) : "";
const footer = home.text.slice(home.text.lastIndexOf("<footer"));
ok(!/href="\/tools"|href="\/templates"|Portfolio/.test(header), "home header has no Portfolio / LinkedIn / Free tools / Templates links");
ok(!home.text.includes('id="free-tools-heading"'), "home has no Free tools card section");
ok(menuStart > 0 && TOOL_SLUGS.every((slug) => menu.includes(`/tools/${slug}"`)) && !menu.includes("/tools/ai-ppt-generator"), "home topic box has a + menu with the 8 other tools");
ok(!home.text.includes("I designed and built SlideForge end to end"), "creator sentence removed");
ok(/role="tablist"[^>]*aria-label="What do you want to do\?"/.test(home.text) && home.text.includes("Create presentation</button>") && home.text.includes("Edit presentation</button>"), "home: Create presentation / Edit presentation tabs at the title");
ok(!home.text.includes("See a presentation being made") && !home.text.includes("How it works"), "home: no always-on demo or How it works panel (the animation only plays while creating or editing)");
ok((home.text.match(/aria-pressed="(true|false)"[^>]*title="[^"]+"[^>]*class="[^"]*aspect-square/g) ?? []).length === 6, "Who is it for? = 6 square tiles");
ok(footer.includes("Built by") && !footer.includes("/tools/") && ["/about", "/contact", "/terms", "/privacy"].every((link) => footer.includes(`href="${link}"`)), "footer: Built by + About/Contact/Terms/Privacy, no tool list");
ok(!META.test(home.text), "no AdSense meta tag when no publisher id is configured");
const sitemap = await get(BASE, "/sitemap.xml");
ok(["/about", "/contact", "/terms"].every((url) => sitemap.text.includes(`${url}</loc>`)), "sitemap lists About, Contact and Terms");

/* ── Part 2: a second server with AdSense on ────────────────────────── */
console.log(`\nPart 2: ${ADS_BASE} (AdSense on, scratch database)`);
const dataDir = mkdtempSync(path.join(os.tmpdir(), "sf-e2e-site-"));
const server = spawn(`npx next start -p ${ADS_PORT}`, {
  shell: true,
  stdio: "ignore",
  env: { ...process.env, ADSENSE_CLIENT: CLIENT, ADSENSE_SLOT_SITE: "1234567890", ADSENSE_AUTO_ADS: "1", ADSENSE_CONSENT: "banner", ADSENSE_ENABLED: "", SLIDEFORGE_DATA_DIR: dataDir, PORT: String(ADS_PORT) },
});
const stopServer = () => {
  try {
    if (process.platform === "win32") execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: "ignore" });
    else server.kill("SIGTERM");
  } catch {
    /* already gone */
  }
};
let browser;
try {
  for (let i = 0; i < 120; i += 1) {
    try {
      if ((await fetch(`${ADS_BASE}/about`)).ok) break;
    } catch {
      /* starting */
    }
    await sleep(500);
  }
  for (const url of ["/", "/tools", "/tools/pdf-to-ppt", "/templates", "/about", "/contact", "/terms", "/privacy"]) {
    const page = await get(ADS_BASE, url);
    const head = page.text.slice(0, page.text.indexOf("</head>"));
    ok(page.status === 200 && head.match(META)?.[1] === CLIENT, `meta tag in <head> on ${url}`);
  }
  const adsTxt = await get(ADS_BASE, "/ads.txt");
  ok(adsTxt.text.trim() === "google.com, pub-0000000000000000, DIRECT, f08c47fec0942fa0", "ads.txt");
  const created = await fetch(`${ADS_BASE}/api/projects`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ topic: "Water cycle for class 6", slideTarget: 5, settings: { research: false } }) }).then((res) => res.json());
  const deckId = created.project?.id;
  ok(Boolean(deckId), "scratch deck created");
  for (const url of [`/studio/${deckId}`, `/present/${deckId}`]) {
    const page = await get(ADS_BASE, url);
    ok(page.status === 200 && !META.test(page.text) && !page.text.includes("adsbygoogle.js"), `no AdSense on ${url.split("/")[1]}`);
    ok(!/speaker notes|Notes \(N\)/i.test(page.text), `no speaker notes on ${url.split("/")[1]}`);
  }

  if (!BROWSER) {
    console.log("SKIP  browser checks (no Edge/Chrome found; pass --edge <path>)");
  } else {
    const profile = mkdtempSync(path.join(os.tmpdir(), "sf-e2e-browser-"));
    browser = spawn(BROWSER, ["--headless=new", "--disable-gpu", "--remote-debugging-port=9335", `--user-data-dir=${profile}`, "--window-size=1280,900", "about:blank"], { stdio: "ignore" });
    let targets = [];
    for (let i = 0; i < 40 && !targets.some((t) => t.type === "page"); i += 1) {
      await sleep(250);
      targets = await fetch("http://127.0.0.1:9335/json").then((res) => res.json()).catch(() => []);
    }
    const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
    await new Promise((resolve) => ws.addEventListener("open", resolve));
    let seq = 0;
    const pending = new Map();
    ws.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (message.id && pending.has(message.id)) {
        pending.get(message.id)(message);
        pending.delete(message.id);
      }
    });
    const send = (method, params = {}) => new Promise((resolve) => { const id = ++seq; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
    const evaluate = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
    const go = async (url) => { await send("Page.navigate", { url: ADS_BASE + url }); await sleep(3000); };
    const scripts = () => evaluate(`[...document.querySelectorAll('script[src*="adsbygoogle.js"]')].map((s) => s.parentElement.tagName).join(",")`);
    const banner = () => evaluate(`Boolean(document.querySelector('[aria-label="Cookie choices"]'))`);
    const click = (text) => evaluate(`(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === ${JSON.stringify(text)}); if (!b) return false; b.click(); return true; })()`);

    await send("Page.enable");
    await send("Network.enable");
    // Never contact Google from a test: the dummy publisher id would only produce errors anyway.
    await send("Network.setBlockedURLs", { urls: ["*googlesyndication.com*", "*doubleclick.net*", "*google.com/adsense*"] });
    await go("/");
    ok((await banner()) && (await scripts()) === "", "before a choice: banner shown, no AdSense script");
    ok(await click("Accept"), "click Accept");
    await sleep(800);
    ok((await scripts()) === "HEAD" && (await evaluate(`localStorage.getItem("sf-ad-consent")`)) === "granted" && !(await banner()), "after Accept: exactly one script, in <head>; banner gone");
    ok((await evaluate(`window.adsbygoogle?.requestNonPersonalizedAds ?? 0`)) === 0, "personalised ads allowed after Accept");
    await go("/tools/pdf-to-ppt");
    ok((await scripts()) === "HEAD" && !(await banner()), "next page: choice remembered, one script");
    ok(await click("Cookie settings"), "footer Cookie settings reopens the banner");
    await sleep(300);
    ok(await banner(), "banner visible again");
    await click("Only non-personalised ads");
    await sleep(3500); // the change of mind reloads the page
    ok((await evaluate(`localStorage.getItem("sf-ad-consent")`)) === "denied" && (await evaluate(`window.adsbygoogle?.requestNonPersonalizedAds ?? 0`)) === 1, "after declining: non-personalised flag set before the script");
    await go("/");
    await evaluate(`window.__sfMarker = 1`);
    const clicked = await evaluate(`(() => { const a = document.querySelector('a[href="/studio/${deckId}"]'); if (!a) return false; a.click(); return true; })()`);
    await sleep(5000);
    ok(clicked && (await evaluate(`location.pathname`)) === `/studio/${deckId}` && (await evaluate(`window.__sfMarker ?? 0`)) === 0 && (await scripts()) === "", "in-app link to the editor: page reloads ad-free");
    ws.close();
    try {
      rmSync(profile, { recursive: true, force: true });
    } catch {
      /* the browser may still hold files */
    }
  }
} finally {
  browser?.kill();
  stopServer();
  await sleep(500);
  try {
    rmSync(dataDir, { recursive: true, force: true });
  } catch {
    /* PGlite may still hold a lock for a moment */
  }
}

console.log(failures ? `\n${failures} check(s) failed` : "\nAll site checks passed");
process.exit(failures ? 1 : 0);
