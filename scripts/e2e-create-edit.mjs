// Real end-to-end test of the two home-page actions, in a real browser, with nothing mocked:
//   1. "Create presentation" from a topic   -> the studio opens at once (/studio/new), builds the deck on screen and
//      then becomes the editor.
//   2. "Edit presentation" with a PowerPoint, a PDF and a Word file -> each upload is rebuilt the same way into an
//      editable deck whose slides contain that file's content.
// While each deck is being made it samples the studio's build view (the real steps, the crew's cursors, each real
// slide being assembled piece by piece and then appearing, the PowerPoint file, the ~30 s total) and saves screenshots. Runs against a SECOND production server on port 3012
// with a scratch database, so the real deck list is never touched. Run `npm run build` first.
// Usage: node scripts/e2e-create-edit.mjs [--edge "C:\path\to\msedge.exe"] [--shots <dir>]
import { spawn, execSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const PptxGenJS = require("pptxgenjs");
const JSZip = require("jszip");

const PORT = 3012;
const BASE = `http://localhost:${PORT}`;
const edgeArg = process.argv.indexOf("--edge");
const shotsArg = process.argv.indexOf("--shots");
const BROWSER =
  (edgeArg > 0 && process.argv[edgeArg + 1]) ||
  ["C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe", "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((file) => existsSync(file));
const work = mkdtempSync(path.join(os.tmpdir(), "sf-e2e-create-"));
const SHOTS = shotsArg > 0 ? process.argv[shotsArg + 1] : path.join(work, "shots");
mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let failures = 0;
const ok = (cond, label, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${extra ? `  - ${extra}` : ""}`);
  if (!cond) failures += 1;
};
if (!BROWSER) {
  console.log("SKIP  no Edge/Chrome found (pass --edge <path>)");
  process.exit(0);
}

/* ── Source files for "Edit presentation" (each with words that only it contains) ─────────────── */
async function buildFixtures(dir) {
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  for (const [title, bullets] of [
    ["Riverbend Community Garden Plan", ["Prepared for the neighbourhood council", "A shared garden on the empty lot"]],
    ["Why the garden matters", ["Fresh vegetables for 120 families", "A shared space for schools and elders", "Rainwater capture reduces street flooding"]],
    ["How we will build it", ["Clear the lot in March", "Install raised beds and a tool shed in April", "Open planting days every Saturday from May"]],
    ["What we need from the council", ["Approve a five-year lease of the empty lot", "Connect a water meter", "Name a council contact for safety checks"]],
  ]) {
    const slide = pptx.addSlide();
    slide.addText(title, { x: 0.6, y: 0.4, w: 12, h: 1, fontSize: 32, bold: true, color: "1F3A2B" });
    slide.addText(bullets.map((text) => ({ text, options: { bullet: true } })), { x: 0.8, y: 1.7, w: 11.5, h: 4.5, fontSize: 20, color: "333333" });
  }
  writeFileSync(path.join(dir, "riverbend-garden.pptx"), await pptx.write({ outputType: "nodebuffer" }));

  const lines = [
    ["Solar Lantern Library Handbook", 20],
    ["Purpose", 15],
    ["The library lends solar lanterns to families without reliable electricity so children can study after dark.", 11],
    ["How lending works", 15],
    ["Families borrow a lantern for four weeks. Volunteers check the battery and panel when it comes back.", 11],
    ["Each lantern charges in six hours of sunlight and gives about eight hours of light.", 11],
    ["Results so far", 15],
    ["Teachers report that homework completion rose after the first term of lending.", 11],
    ["Next steps", 15],
    ["Train two more volunteers per village and add a repair day every month.", 11],
  ];
  const esc = (text) => text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  let y = 780;
  const stream = lines.map(([text, size]) => ((y -= size + 12), `BT /F1 ${size} Tf 56 ${y} Td (${esc(text)}) Tj ET`)).join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [];
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  writeFileSync(path.join(dir, "solar-lantern-handbook.pdf"), pdf, "latin1");

  const paragraphs = [
    ["Title", "Night Market Food Safety Briefing"],
    ["Heading1", "Why this briefing"],
    ["Normal", "Twenty stalls joined the night market this year and most are run by first-time vendors."],
    ["Heading1", "Rules every stall follows"],
    ["Normal", "Keep cold food below five degrees and hot food above sixty degrees."],
    ["Normal", "Wash hands at the shared station before serving and after handling money."],
    ["Heading1", "Inspection plan"],
    ["Normal", "A volunteer inspector visits each stall twice a night and records temperatures on a shared sheet."],
  ];
  const xmlEsc = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const body = paragraphs.map(([style, text]) => `<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr><w:r><w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r></w:p>`).join("");
  const docx = new JSZip();
  docx.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
  docx.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  docx.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr/></w:body></w:document>`);
  writeFileSync(path.join(dir, "night-market-briefing.docx"), await docx.generateAsync({ type: "nodebuffer" }));
}

/* ── Scratch server + browser ─────────────────────────────────────────────────────────────────── */
const fixtures = path.join(work, "files");
mkdirSync(fixtures);
await buildFixtures(fixtures);
const dataDir = path.join(work, "data");
mkdirSync(dataDir);
const server = spawn(`npx next start -p ${PORT}`, { shell: true, stdio: "ignore", env: { ...process.env, SLIDEFORGE_DATA_DIR: dataDir, ADSENSE_ENABLED: "0", PORT: String(PORT) } });
const profile = path.join(work, "browser");
let browser;
let ws;

// Read in the page while a deck is being made: what the studio's build view is showing right now. The form opens the
// studio with a client-side navigation, so this sampler (started on the home page) keeps running there.
const SAMPLER = `(() => {
  window.__sfSamples = [];
  const started = performance.now();
  const q = (name) => [...document.querySelectorAll('[data-sf-demo="' + name + '"]')];
  const shown = (el) => parseFloat(getComputedStyle(el).opacity) > 0.5;
  window.__sfSampler = setInterval(() => {
    const build = document.querySelector("[data-sf-build]");
    if (!build) return;
    const slide = q("slide")[0];
    const title = q("title")[0];
    const steps = [...document.querySelectorAll("[data-sf-build-steps] [data-step]")];
    window.__sfSamples.push({
      ms: Math.round(performance.now() - started),
      path: location.pathname,
      animation: Boolean(slide && shown(slide)),
      titleChars: title ? title.textContent.replace(/\\u00a0/g, "").trim().length : 0,
      planned: document.querySelectorAll('[data-sf-build-slide="planned"]').length,
      landing: document.querySelectorAll('[data-sf-build-slide="landing"]').length,
      crew: [...document.querySelectorAll(".sf-crew")].filter(shown).map((el) => el.dataset.crew),
      busy: document.querySelectorAll('.sf-crew[data-busy="true"]').length,
      stageNo: Number(((document.querySelector("[data-sf-stage-label]") || {}).textContent || "").match(/^Slide (\\d+) of/)?.[1] || 0),
      real: document.querySelectorAll('[data-sf-build-slide="real"]').length,
      canvas: (document.querySelector("[data-sf-build-canvas]") || {}).dataset?.sfBuildCanvas || "",
      file: Boolean(document.querySelector("[data-sf-build-file]")),
      caret: [...document.querySelectorAll(".sf-caret")].some(shown),
      fly: Boolean(document.querySelector(".sf-fly-ghost")),
      pictures: (document.querySelector('[data-sf-build-steps] [data-step="pictures"]') || {}).textContent || "",
      active: steps.filter((el) => el.dataset.state === "active").map((el) => el.dataset.step),
      done: steps.filter((el) => el.dataset.state === "done" || el.dataset.state === "skipped").map((el) => el.dataset.step),
      failed: steps.filter((el) => el.dataset.state === "failed").map((el) => el.dataset.step + ": " + el.textContent),
    });
  }, 120);
})()`;

try {
  for (let i = 0; i < 120; i += 1) {
    try {
      if ((await fetch(`${BASE}/about`)).ok) break;
    } catch {
      /* starting */
    }
    await sleep(500);
  }
  browser = spawn(BROWSER, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--remote-debugging-port=9341", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
  let targets = [];
  for (let i = 0; i < 40 && !targets.some((t) => t.type === "page"); i += 1) {
    await sleep(250);
    targets = await fetch("http://127.0.0.1:9341/json").then((res) => res.json()).catch(() => []);
  }
  ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((resolve) => ws.addEventListener("open", resolve));
  let seq = 0;
  const pending = new Map();
  const pageErrors = [];
  ws.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
    }
    if (message.method === "Runtime.exceptionThrown") pageErrors.push(message.params.exceptionDetails?.exception?.description ?? message.params.exceptionDetails?.text);
  });
  const send = (method, params = {}) => new Promise((resolve) => { const id = ++seq; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
  const clickButton = (text) => evaluate(`(() => { const b = [...document.querySelectorAll("#create button")].find((x) => x.textContent.trim() === ${JSON.stringify(text)}); if (!b) return false; b.click(); return true; })()`);
  const shot = async (name) => {
    const result = await send("Page.captureScreenshot", { format: "png" });
    if (result.result?.data) writeFileSync(path.join(SHOTS, name), Buffer.from(result.result.data, "base64"));
  };

  await send("Page.enable");
  await send("Runtime.enable");
  await send("DOM.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });

  /** Submits the form, follows the build in the studio until the editor opens, then checks the deck through the API. */
  /** `need`: how many of `expectWords` must appear (a rebuilt file must keep every heading; a new deck only needs the topic). */
  async function runAndCheck(label, slug, expectWords, need = 2, { rebuild = false, upload = false, pictures = false, slides = null, banned = [] } = {}) {
    await evaluate(SAMPLER);
    const started = Date.now();
    ok(await evaluate(`(() => { const b = document.querySelector('#create button[type="submit"]'); if (!b) return false; b.click(); return true; })()`), `${label}: pressed the main button`);
    let shotIndex = 0;
    let pathname = "/";
    let formError = null;
    let studioAfter = null;
    while (Date.now() - started < 180000) {
      await sleep(150);
      pathname = (await evaluate("location.pathname")) ?? pathname;
      if (pathname === "/studio/new" && studioAfter === null) studioAfter = Date.now() - started;
      if (pathname.startsWith("/studio/") && pathname !== "/studio/new" && (await evaluate(`Boolean(document.querySelector(".sf-studio") && !document.querySelector("[data-sf-build]"))`))) break;
      formError = await evaluate(`document.querySelector('#create [role="alert"]')?.textContent ?? null`);
      if (formError) break;
      if (await evaluate(`Boolean(document.querySelector('[data-sf-build-steps] [data-state="failed"]'))`)) break;
      if (pathname === "/studio/new" && shotIndex < 7 && Date.now() - started > 400 + shotIndex * 4500) {
        await shot(`${slug}-${shotIndex}.png`);
        shotIndex += 1;
      }
    }
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    await sleep(600);
    await shot(`${slug}-editor.png`);
    const samples = (await evaluate("(clearInterval(window.__sfSampler), window.__sfSamples || [])")) ?? [];
    const max = (key) => samples.reduce((best, sample) => Math.max(best, Number(sample[key]) || 0), 0);
    const any = (key) => samples.some((sample) => sample[key]);
    const activeOrder = [...new Set(samples.flatMap((sample) => sample.active || []))];
    const failed = samples.flatMap((sample) => sample.failed);
    const doneAtEnd = samples.at(-1)?.done ?? [];
    const realCounts = [...new Set(samples.map((sample) => sample.real).filter(Boolean))];
    const firstReal = samples.findIndex((sample) => sample.real > 0);
    const crewSeen = [...new Set(samples.flatMap((sample) => sample.crew || []))];
    const maxCrew = samples.reduce((best, sample) => Math.max(best, (sample.crew || []).length), 0);
    // The stage never goes back to a slide it already showed (no replay of finished slides).
    const stageOrder = samples.map((sample) => sample.stageNo).filter(Boolean);
    const replayed = stageOrder.some((no, index) => index > 0 && no < stageOrder[index - 1]);
    ok(studioAfter !== null && studioAfter < 2500, `${label}: the studio opened at once`, studioAfter === null ? "never reached /studio/new" : `${(studioAfter / 1000).toFixed(1)}s after pressing`);
    ok(pathname.startsWith("/studio/") && pathname !== "/studio/new", `${label}: the editor opened with the new deck`, `${seconds}s${formError ? ` | form said: ${formError}` : ""}${failed.length ? ` | failed: ${failed[0]}` : ""}`);
    console.log(`      steps (in the order they ran): ${activeOrder.join(" → ")}   · finished: ${doneAtEnd.join(", ")}`);
    const expected = [...(rebuild ? ["upload", "read", "plan"] : [...(upload ? ["upload"] : []), "read", "research", "plan"]), "write", ...(pictures ? ["pictures"] : []), "design", "check", "build", "open"];
    ok(expected.every((step) => doneAtEnd.includes(step) || activeOrder.includes(step)) && !failed.length, `${label}: every real step ran in the studio`, `expected ${expected.join(", ")}`);
    ok(samples.length > 3 && any("animation") && max("titleChars") > 0, `${label}: the creation animation played in the studio while it worked`, `${samples.length} samples over ${samples.at(-1)?.ms ?? 0}ms`);
    ok(max("planned") === 0 && samples.slice(0, firstReal < 0 ? samples.length : firstReal).every((sample) => sample.real === 0), `${label}: the slide rail shows no slide before it is made`, `planned placeholders seen: ${max("planned")}`);
    ok(any("landing"), `${label}: the slide being made has its "being made" spot in the rail`);
    ok(maxCrew >= 2 && crewSeen.length >= 2, `${label}: 2–5 named cursors built the slides together`, `up to ${maxCrew} at once; seen: ${crewSeen.join(", ")}`);
    ok(stageOrder.length > 3 && !replayed, `${label}: each slide was built once, in order (no replay of finished slides)`, `stage order: ${[...new Set(stageOrder)].join(",")}`);
    if (pictures) ok(activeOrder.indexOf("pictures") >= 0 && (activeOrder.indexOf("design") < 0 || activeOrder.indexOf("pictures") < activeOrder.indexOf("design")), `${label}: pictures were found before the slides were built`, activeOrder.join(" → "));
    ok(realCounts.length >= 2 && max("real") >= 3, `${label}: the real slides appeared one by one`, `counts seen: ${realCounts.join(", ")}`);
    const assembling = samples.filter((sample) => sample.canvas === "assembling");
    ok(assembling.length > 5 && samples.some((sample) => sample.busy > 0), `${label}: each slide was put together piece by piece on the canvas`, `${assembling.length} samples while assembling, selections seen: ${max("busy")} at once`);
    ok(any("file"), `${label}: the PowerPoint file appeared before the editor opened`);
    ok(any("caret"), `${label}: titles were typed (caret seen)`);
    ok(any("fly"), `${label}: finished slides flew into the slide rail`);
    ok(Number(seconds) >= 18 && Number(seconds) <= 36, `${label}: the whole build took about 30 seconds, not longer`, `${seconds}s`);
    if (!pathname.startsWith("/studio/") || pathname === "/studio/new") return null;
    const id = pathname.split("/")[2];
    const { project } = await fetch(`${BASE}/api/projects/${id}`).then((res) => res.json());
    const text = JSON.stringify(project.slides.map((slide) => [slide.title, slide.content])).toLowerCase();
    const found = expectWords.filter((word) => text.includes(word.toLowerCase()));
    const missing = expectWords.filter((word) => !found.includes(word));
    ok(project.slides.length >= 3 && found.length >= Math.min(need, expectWords.length), `${label}: deck has ${project.slides.length} slides built from the right content`, `"${project.title}" | ${found.length}/${expectWords.length} found${missing.length ? ` | missing: ${missing.join(", ")}` : ""}`);
    // No form fields or notes about how the deck was made printed on the slides.
    const meta = ["no external sources", "planning synthesis", "planner synthesis", "read directly from", "extracts retained", "bring your own baseline", ...banned].filter((phrase) => text.includes(phrase.toLowerCase()));
    ok(meta.length === 0, `${label}: no form or meta text on the slides`, meta.join(" | "));
    if (slides) ok(Math.abs(project.slides.length - slides) <= 2, `${label}: about the ${slides} slides chosen`, `${project.slides.length} slides`);
    if (pictures) {
      console.log(`      pictures step: ${samples.map((sample) => sample.pictures).filter(Boolean).at(-1) ?? "(not shown)"}`);
      const pictured = project.slides.filter((slide) => slide.content?.image?.assetId || slide.content?.background?.assetId).length;
      ok(pictured >= 1, `${label}: your pictures were placed on the slides that need one`, `${pictured} slide(s) with a picture`);
    }
    console.log(`      slides: ${project.slides.map((slide) => slide.title).join(" | ")}`);
    await sleep(1200);
    return project;
  }

  // 1. Create presentation
  console.log("\n1. Create presentation (from a topic)");
  await send("Page.navigate", { url: `${BASE}/` });
  await sleep(2500);
  await evaluate(`(() => { const ta = document.querySelector("#sf-topic"); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set; set.call(ta, "Photosynthesis for class 8 students"); ta.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  await clickButton("Students");
  ok((await evaluate(`document.querySelector('#create button[type="submit"]').textContent.trim()`)) === "Create presentation", 'main button reads "Create presentation"');
  // Lines that were asked to go: the style count chip, "Try:" ideas, the audience hint and the footnote under the button.
  const gone = await evaluate(`(() => { const text = document.querySelector("#create").textContent; return ["editable PowerPoint", "Try:", "Explain step by step, with a quiz", "you watch every step", "usually ready in"].filter((phrase) => text.includes(phrase)); })()`);
  ok(Array.isArray(gone) && gone.length === 0, "home form: the removed lines are gone", JSON.stringify(gone));
  ok((await evaluate(`!document.querySelector("#create").textContent.includes("Documents (optional")`)) === true, "home form: no Documents field in More options");
  // Files dropped straight on the topic box: a notes file becomes reference material, a picture goes on the slides.
  const dropped = await evaluate(`(async () => {
    const canvas = document.createElement("canvas"); canvas.width = 1200; canvas.height = 800;
    const g = canvas.getContext("2d"); const grad = g.createLinearGradient(0, 0, 1200, 800);
    grad.addColorStop(0, "#2f7d32"); grad.addColorStop(1, "#c8e6c9"); g.fillStyle = grad; g.fillRect(0, 0, 1200, 800);
    g.fillStyle = "#fff59d"; g.beginPath(); g.arc(950, 180, 110, 0, Math.PI * 2); g.fill();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    const notes = [
      "Photosynthesis is the process green plants use to make their own food. It happens in the chloroplasts of leaf cells, where the green pigment chlorophyll absorbs sunlight.",
      "Plants take in carbon dioxide from the air through tiny pores called stomata and water from the soil through their roots. Using the energy of sunlight they turn these into glucose and release oxygen.",
      "The word equation is: carbon dioxide + water, with light and chlorophyll, gives glucose + oxygen. The glucose is used for energy and to build starch and cellulose.",
      "Light intensity, carbon dioxide concentration and temperature all change the rate of photosynthesis. Almost all the oxygen in the air comes from photosynthesis.",
    ].join("\\n\\n");
    const dt = new DataTransfer();
    dt.items.add(new File([notes], "photosynthesis-notes.txt", { type: "text/plain" }));
    dt.items.add(new File([blob], "green-leaf.png", { type: "image/png" }));
    const zone = document.querySelector("#sf-topic").parentElement;
    zone.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
    await new Promise((resolve) => setTimeout(resolve, 80));
    const highlighted = document.querySelector("#create").textContent.includes("Drop your files here");
    zone.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
    await new Promise((resolve) => setTimeout(resolve, 120));
    const text = document.querySelector("#create").textContent;
    return { highlighted, doc: text.includes("photosynthesis-notes.txt"), picture: text.includes("green-leaf.png"), mine: Boolean(document.querySelector('[data-sf-pictures="mine"][aria-pressed="true"]')) };
  })()`);
  ok(dropped?.highlighted, "topic box: dragging files over it shows the drop zone");
  ok(dropped?.doc && dropped?.picture, "topic box: dropped document and picture both added", JSON.stringify(dropped));
  ok(dropped?.mine, 'topic box: a dropped picture switches Pictures to "My pictures"');
  ok(await evaluate(`(() => { const b = [...document.querySelectorAll('#create [aria-label="Number of slides"] button')].find((x) => x.textContent.trim() === "8"); if (!b) return false; b.click(); return true; })()`), "step 4: chose 8 slides");
  await sleep(200);
  await runAndCheck("Create", "create", ["photosynthesis", "chlorophyll", "sunlight", "plants"], 2, { upload: true, pictures: true, slides: 8, banned: ["Teach the topic clearly", "Students · "] });

  // 2. Edit presentation, once per file type
  for (const [file, words] of [
    // Every heading and a fact from every section of the file must survive the rebuild.
    ["riverbend-garden.pptx", ["Riverbend Community Garden Plan", "Why the garden matters", "How we will build it", "What we need from the council", "rainwater", "raised beds", "water meter"]],
    ["solar-lantern-handbook.pdf", ["Solar Lantern Library Handbook", "How lending works", "Results so far", "Next steps", "four weeks", "homework", "repair day"]],
    ["night-market-briefing.docx", ["Night Market Food Safety Briefing", "Why this briefing", "Rules every stall follows", "Inspection plan", "first-time vendors", "sixty degrees", "twice a night"]],
  ]) {
    const kind = path.extname(file).slice(1).toUpperCase();
    console.log(`\n2. Edit presentation (${kind}: ${file})`);
    await send("Page.navigate", { url: `${BASE}/` });
    await sleep(2500);
    ok(await clickButton("Edit presentation"), `${kind}: switched to Edit presentation`);
    await sleep(300);
    const { root } = (await send("DOM.getDocument", { depth: 0 })).result;
    const { nodeId } = (await send("DOM.querySelector", { nodeId: root.nodeId, selector: 'input[type="file"][accept=".pptx,.pdf,.docx"]' })).result;
    await send("DOM.setFileInputFiles", { nodeId, files: [path.join(fixtures, file)] });
    await sleep(300);
    ok((await evaluate("document.querySelector('#create').textContent.includes(" + JSON.stringify(file) + ")")) === true, `${kind}: file chosen`);
    ok((await evaluate(`document.querySelector('#create button[type="submit"]').textContent.trim()`)) === "Edit presentation", 'main button reads "Edit presentation"');
    await runAndCheck(`Edit ${kind}`, `edit-${kind.toLowerCase()}`, words, words.length, { rebuild: true });
  }
  ok(pageErrors.length === 0, "no errors in the browser", pageErrors.slice(0, 2).join(" | "));
  console.log(`\nScreenshots: ${SHOTS}`);
} finally {
  try {
    ws?.close();
  } catch {
    /* closed */
  }
  browser?.kill();
  try {
    if (process.platform === "win32") execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: "ignore" });
    else server.kill("SIGTERM");
  } catch {
    /* already gone */
  }
  await sleep(800);
  try {
    rmSync(dataDir, { recursive: true, force: true });
    rmSync(profile, { recursive: true, force: true });
  } catch {
    /* a lock may linger for a moment */
  }
}

console.log(failures ? `\n${failures} check(s) failed` : "\nAll create/edit checks passed");
process.exit(failures ? 1 : 0);
