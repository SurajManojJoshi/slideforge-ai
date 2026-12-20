import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import JSZip from "jszip";
import { writeImagePrompt, colourName, seedFor } from "../../src/lib/images/prompt.ts";
import { smartPlacement, applyPlacement } from "../../src/lib/images/placement.ts";
import { assessImage } from "../../src/lib/images/quality.ts";
import { buildInfographic, wrap } from "../../src/lib/images/infographic.ts";
import { resolveProvider, providerStatus, abstractArt, generateImage, ImageProviderError, comfyWorkflow, __test } from "../../src/lib/images/providers.ts";
import { getImageStyle, suggestImageStyle } from "../../src/lib/images/styles.ts";
import { cropMatchesSlot, slotAspectFor } from "../../src/lib/visuals/image-crop.ts";
import { sanitizeSvg } from "../../src/lib/visuals/svg-sanitize.ts";
import { GuardError } from "../../src/lib/visuals/net-guard.ts";
import { buildBackgroundDataMap } from "../../src/lib/visuals/image-export.ts";
import { buildPptx } from "../../src/lib/pptx/build.ts";
import { getTheme } from "../../src/lib/themes.ts";

const theme = getTheme("minimal-light");
const PID = "11111111-1111-4111-8111-111111111111";
const AID = "22222222-2222-4222-8222-222222222222";

/* ── Test pictures ─────────────────────────────────────────────────────── */

/** Detailed, well-exposed picture: random noise over a mid-grey gradient (sharp, contrasty, not blank). */
async function detailed(width = 1024, height = 768) {
  const noise = await sharp({ create: { width, height, channels: 3, background: { r: 120, g: 130, b: 140 }, noise: { type: "gaussian", mean: 128, sigma: 40 } } }).png().toBuffer();
  return noise;
}
const flat = (width, height, rgb) => sharp({ create: { width, height, channels: 3, background: rgb } }).png().toBuffer();

/* ── Prompt writer ─────────────────────────────────────────────────────── */

const slide = (title, extra = {}) => ({ title, layout: "bullets", content: { bullets: ["One point", "Another point"], ...extra } });
const prompt = (title, opts = {}) =>
  writeImagePrompt({ projectId: PID, slideId: "s1", slide: slide(title), deck: { topic: "Cloud migration for retail banks", title: "Deck" }, theme, style: "corporate", purpose: "illustration", ...opts });

test("prompt: deterministic, styled, palette-aware and always asks for no text", () => {
  const a = prompt("Risks, controls and owners");
  const b = prompt("Risks, controls and owners");
  assert.deepEqual(a, b, "same input → same prompt and seed");
  assert.match(a.prompt, /^professional editorial photograph/, "style prefix first");
  assert.match(a.prompt, /no text, no letters/);
  assert.match(a.prompt, /colour palette of /);
  assert.match(a.negativePrompt, /watermark/);
  assert.match(a.subject, /protective shield/, "abstract title becomes a drawable metaphor");
  assert.match(a.subject, /cloud migration/, "deck topic gives context");
  assert.equal(a.width, 1024);
  assert.equal(a.height, 768);
});

test("prompt: metaphor words only match whole-word starts (regression: 'enterprise' matched 'rise', 'planet' matched 'plan', 'said' matched 'ai')", () => {
  assert.doesNotMatch(prompt("Enterprise adoption").subject, /upward path/);
  assert.doesNotMatch(prompt("Planets of the outer system").subject, /winding road/);
  assert.doesNotMatch(prompt("What the regulator said").subject, /lightbulb/);
  // …while real matches still work
  assert.match(prompt("Revenue growth in 2025").subject, /upward path/);
  assert.match(prompt("Planning the roadmap").subject, /winding road/);
  assert.match(prompt("Where AI helps").subject, /lightbulb/);
});

test("prompt: a title that only repeats the topic still gets a metaphor; IT words are never drawn literally (regression: 'cloud migration' → sky)", () => {
  const repeat = prompt("Why cloud migration for retail banks is on the agenda now");
  assert.match(repeat.subject, /data centre/);
  assert.match(repeat.subject, /in the context of cloud migration/);
  const cover = writeImagePrompt({ projectId: PID, slideId: "s0", slide: { title: "Cloud migration for retail banks", layout: "title", content: {} }, deck: { topic: "Cloud migration for retail banks", title: "Deck" }, theme, style: "corporate", purpose: "illustration" });
  assert.match(cover.subject, /data centre/);
  // specific metaphors still win over the IT fallback
  assert.match(prompt("Risks of the cloud move").subject, /protective shield/);
});

test("prompt: backgrounds are calm and wide; variations change only the seed; a subject override wins", () => {
  const bg = prompt("Agenda", { purpose: "background" });
  assert.equal(bg.width, 1280);
  assert.equal(bg.height, 720);
  assert.match(bg.prompt, /large calm empty areas/);
  const v0 = prompt("Agenda", { variation: 0 });
  const v1 = prompt("Agenda", { variation: 1 });
  assert.notEqual(v0.seed, v1.seed);
  assert.equal(v0.prompt, v1.prompt);
  const custom = prompt("Agenda", { subjectOverride: "  a lighthouse at dusk  " });
  assert.equal(custom.subject, "a lighthouse at dusk");
  assert.match(custom.prompt, /a lighthouse at dusk/);
  assert.match(custom.prompt, /no text/, "the no-text rule survives an override");
  assert.ok(prompt("x".repeat(2000), { subjectOverride: "y".repeat(2000) }).prompt.length <= 900);
});

test("prompt: colour names and seeds", () => {
  assert.equal(colourName("#1f3a5f"), "navy blue");
  assert.equal(colourName("#ffffff"), "off-white");
  assert.equal(colourName("#222222"), "charcoal");
  assert.equal(colourName("#e07a2f"), "orange");
  assert.equal(colourName("nonsense"), "neutral");
  const seed = seedFor(PID, "s1");
  assert.ok(Number.isInteger(seed) && seed >= 1000);
  assert.notEqual(seedFor(PID, "s1"), seedFor(PID, "s2"));
});

test("styles: unknown ids fall back to the default; audience suggests a style", () => {
  assert.equal(getImageStyle("nope").id, "corporate");
  assert.equal(getImageStyle("abstract").offline, true);
  assert.equal(suggestImageStyle({ audience: "High school students" }), "illustration");
  assert.equal(suggestImageStyle({ audience: "Seed investors", tone: "persuasive" }), "cinematic");
  assert.equal(suggestImageStyle({ audience: "Platform engineers", tone: "technical" }), "isometric");
});

/* ── Placement ─────────────────────────────────────────────────────────── */

test("placement: side for light text slides, background for heavy/structural ones, none for data slides", () => {
  assert.equal(smartPlacement("bullets", { bullets: ["a", "b", "c"] }).placement, "side");
  assert.equal(smartPlacement("bullets", { bullets: ["a", "b", "c", "d", "e", "f"] }).placement, "background");
  assert.equal(smartPlacement("bullets", { body: "word ".repeat(120) }).placement, "background");
  assert.equal(smartPlacement("image-focus", {}).placement, "main");
  for (const layout of ["title", "section", "quote", "cards", "product-showcase"]) assert.equal(smartPlacement(layout, {}).placement, "background", layout);
  for (const layout of ["chart", "table", "kpi", "timeline", "diagram"]) assert.equal(smartPlacement(layout, {}).placement, "none", layout);
});

const asset = { id: AID, url: `/api/projects/${PID}/assets/${AID}`, width: 1024, height: 768, alt: "Illustration", credit: "c", licence: "l" };

test("placement: a background keeps the layout and content, with a stronger default on cover slides", () => {
  const content = { subtitle: "Hello" };
  const cover = applyPlacement({ layout: "title", content, asset, placement: "background", focal: { x: 0.3, y: 0.4 } });
  assert.equal(cover.layout, "title");
  assert.equal(cover.content.subtitle, "Hello");
  assert.equal(cover.content.background.opacity, 0.45);
  assert.deepEqual(cover.content.background.focal, { x: 0.3, y: 0.4 });
  assert.equal(content.background, undefined, "input content is not mutated");
  const quote = applyPlacement({ layout: "quote", content: { background: { assetId: AID, opacity: 0.7 } }, asset, placement: "background", focal: { x: 0.5, y: 0.5 } });
  assert.equal(quote.content.background.opacity, 0.7, "an existing strength is kept");
});

test("placement: side picture on a bullets slide gets a focal crop with the slot's exact shape", () => {
  const out = applyPlacement({ layout: "bullets", content: { bullets: ["a", "b"] }, asset, placement: "side", focal: { x: 0.8, y: 0.5 } });
  assert.equal(out.layout, "bullets");
  assert.equal(out.content.image.assetId, AID);
  assert.ok(out.content.image.crop);
  assert.ok(cropMatchesSlot(out.content.image.crop, 1024, 768, slotAspectFor("bullets")));
  assert.ok(out.content.image.crop.x > 0, "crop shifted toward the right-hand subject");
});

test("placement: 'main' switches to Image focus; a slide that cannot hold a picture falls back to a background", () => {
  const main = applyPlacement({ layout: "bullets", content: { bullets: ["a", "b"] }, asset, placement: "main", focal: { x: 0.5, y: 0.5 } });
  assert.equal(main.layout, "image-focus");
  assert.equal(main.content.image.assetId, AID);
  const chart = { chart: { type: "bar", labels: ["a", "b"], series: [{ name: "s", values: [1, 2] }] } };
  const side = applyPlacement({ layout: "chart", content: chart, asset, placement: "side", focal: { x: 0.5, y: 0.5 } });
  if (side.layout === "chart") {
    assert.equal(side.placement, "background");
    assert.ok(side.content.chart, "chart data kept intact");
  } else {
    assert.equal(side.layout, "bullets");
  }
});

/* ── Quality checker ───────────────────────────────────────────────────── */

const want = { width: 1024, height: 768, purpose: "illustration" };

test("quality: a detailed, well-exposed picture of the right shape passes", async () => {
  const report = await assessImage(await detailed(), want);
  assert.equal(report.ok, true, JSON.stringify(report.checks.filter((c) => !c.pass)));
  assert.equal(report.score, 100);
  assert.match(report.limits, /cannot be verified/);
});

test("quality: blank, dark, bright, small, distorted, blurry and undecodable pictures are rejected", async () => {
  const failed = async (bytes, expected = want) => (await assessImage(bytes, expected)).checks.filter((check) => !check.pass).map((check) => check.id);
  assert.ok((await failed(await flat(1024, 768, { r: 128, g: 128, b: 128 }))).includes("blank"));
  assert.ok((await failed(await flat(1024, 768, { r: 5, g: 5, b: 5 }))).includes("exposure"));
  assert.ok((await failed(await flat(1024, 768, { r: 250, g: 250, b: 250 }))).includes("exposure"));
  assert.ok((await failed(await detailed(300, 225))).includes("size"));
  assert.ok((await failed(await detailed(1024, 400))).includes("shape"));
  const blurred = await sharp(await detailed()).blur(12).toBuffer();
  assert.ok((await failed(blurred)).includes("focus"));
  const garbage = await assessImage(Buffer.from("not an image"), want);
  assert.equal(garbage.ok, false);
  assert.equal(garbage.checks[0].id, "decodes");
});

test("quality: backgrounds may be soft; a watermark is a warning, not a failure", async () => {
  const gradient = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><defs><linearGradient id="g"><stop offset="0" stop-color="#1f3a5f"/><stop offset="1" stop-color="#f4f2ec"/></linearGradient></defs><rect width="1280" height="720" fill="url(#g)"/><circle cx="900" cy="300" r="220" fill="#e07a2f" fill-opacity="0.5"/></svg>`;
  const soft = await sharp(Buffer.from(gradient)).blur(20).png().toBuffer();
  const report = await assessImage(soft, { width: 1280, height: 720, purpose: "background", watermark: true });
  assert.equal(report.checks.some((check) => check.id === "focus"), false, "no focus check for backgrounds");
  assert.equal(report.ok, true);
  assert.equal(report.checks.find((check) => check.id === "watermark").severity, "warn");
  assert.ok(report.score < 100);
});

test("quality: the focal point follows the subject", async () => {
  const base = await flat(1024, 768, { r: 200, g: 200, b: 200 });
  const subject = await detailed(220, 220);
  const topLeft = await sharp(base).composite([{ input: subject, left: 80, top: 60 }]).png().toBuffer();
  const bottomRight = await sharp(base).composite([{ input: subject, left: 720, top: 480 }]).png().toBuffer();
  const a = (await assessImage(topLeft, want)).focal;
  const b = (await assessImage(bottomRight, want)).focal;
  assert.ok(a.x < 0.4 && a.y < 0.45, `top-left focal ${JSON.stringify(a)}`);
  assert.ok(b.x > 0.6 && b.y > 0.55, `bottom-right focal ${JSON.stringify(b)}`);
});

/* ── Infographics ──────────────────────────────────────────────────────── */

const svgText = (svg) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]).join(" ");

test("infographic: numbers come only from the slide (metrics first, then points with figures)", () => {
  const fromMetrics = buildInfographic({ title: "Results", content: { metrics: [{ value: "42%", label: "Fewer incidents" }, { value: "3.1x", label: "Faster releases" }, { value: "n/a", label: "Ignored" }] } }, theme);
  assert.equal(fromMetrics.kind, "stats");
  assert.equal(fromMetrics.items, 2);
  assert.match(svgText(fromMetrics.svg), /42%/);
  assert.match(svgText(fromMetrics.svg), /3\.1x/);
  const fromBullets = buildInfographic({ title: "Impact", content: { bullets: ["Costs fell 18% in the first year", "Onboarding takes 3 days instead of 2 weeks", "Teams are happier"] } }, theme);
  assert.equal(fromBullets.kind, "stats");
  const digits = svgText(fromBullets.svg).match(/\d+/g);
  for (const number of digits) assert.ok(["18", "3", "2"].includes(number), `number ${number} appears on the slide`);
});

test("infographic: steps → flow, columns → comparison, points → grid, too little → null", () => {
  const flow = buildInfographic({ title: "How", content: { steps: [{ title: "Plan" }, { title: "Build" }, { title: "Ship", detail: "Weekly" }] } }, theme);
  assert.equal(flow.kind, "flow");
  assert.equal(flow.items, 3);
  const cmp = buildInfographic({ title: "Then vs now", content: { columns: [{ title: "Before", points: ["Manual"] }, { title: "After", body: "Automated" }] } }, theme);
  assert.equal(cmp.kind, "comparison");
  const grid = buildInfographic({ title: "Keys", content: { bullets: ["Focus on outcomes", "Measure weekly", "Share results", "Keep it simple", "Fifth is dropped"] } }, theme);
  assert.equal(grid.kind, "points");
  assert.equal(grid.items, 4);
  assert.equal(buildInfographic({ title: "Hi", content: { bullets: ["Only one"] } }, theme), null);
});

test("infographic: slide text is escaped and the SVG passes the sanitiser", () => {
  const graphic = buildInfographic({ title: "A <b> & \"c\"", content: { bullets: ["<script>alert(1)</script> risk", "Use a & b", "Third point here"] } }, theme);
  assert.doesNotMatch(graphic.svg, /<script/);
  assert.match(graphic.svg, /&lt;script&gt;/);
  const clean = sanitizeSvg(graphic.svg);
  assert.equal(clean.ok, true, clean.reason);
});

test("infographic: wrap keeps lines short and marks cut text", () => {
  const lines = wrap("one two three four five six seven eight nine ten", 10, 2);
  assert.equal(lines.length, 2);
  assert.ok(lines.every((line) => line.length <= 11));
  assert.match(lines[1], /…$/);
  assert.deepEqual(wrap("short", 10, 2), ["short"]);
});

/* ── Providers ─────────────────────────────────────────────────────────── */

const ENV_KEYS = ["SLIDEFORGE_IMAGE_PROVIDER", "SLIDEFORGE_SD_URL", "SLIDEFORGE_COMFYUI_URL", "SLIDEFORGE_DISABLE_WEB_IMAGES", "SLIDEFORGE_POLLINATIONS_TOKEN", "SLIDEFORGE_SD_MAX_SIDE"];
function withEnv(values, fn) {
  const saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  for (const key of ENV_KEYS) delete process.env[key];
  Object.assign(process.env, values);
  const restore = () => {
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  };
  try {
    const result = fn();
    if (result && typeof result.then === "function") return result.finally(restore);
    restore();
    return result;
  } catch (error) {
    restore();
    throw error;
  }
}

test("providers: a configured local server wins, the web can be switched off, and a forced choice is honoured", () => {
  withEnv({}, () => assert.equal(resolveProvider(), "pollinations"));
  withEnv({ SLIDEFORGE_SD_URL: "http://127.0.0.1:7860" }, () => assert.equal(resolveProvider(), "sdwebui"));
  withEnv({ SLIDEFORGE_SD_URL: "http://127.0.0.1:7860", SLIDEFORGE_COMFYUI_URL: "http://127.0.0.1:8188" }, () => assert.equal(resolveProvider(), "comfyui"));
  withEnv({ SLIDEFORGE_SD_URL: "ftp://bad" }, () => assert.equal(resolveProvider(), "pollinations"));
  withEnv({ SLIDEFORGE_DISABLE_WEB_IMAGES: "1" }, () => assert.equal(resolveProvider(), "offline"));
  withEnv({ SLIDEFORGE_IMAGE_PROVIDER: "OFFLINE", SLIDEFORGE_SD_URL: "http://127.0.0.1:7860" }, () => assert.equal(resolveProvider(), "offline"));
  withEnv({}, () => assert.equal(providerStatus().watermark, true));
  withEnv({ SLIDEFORGE_POLLINATIONS_TOKEN: "t" }, () => assert.equal(providerStatus().watermark, false));
});

test("providers: offline abstract art is local, deterministic, the requested size and passes the background checks", async () => {
  const input = { width: 640, height: 360, seed: 7, colours: ["#1f3a5f", "#e07a2f", "#f4f2ec"] };
  const a = await abstractArt(input);
  const b = await abstractArt(input);
  assert.equal(a.provider, "offline");
  assert.equal(a.watermark, false);
  assert.equal(a.mimeType, "image/jpeg");
  const big = await abstractArt({ ...input, width: 1280, height: 720 });
  assert.ok(big.bytes.length < 600_000, `stored size stays small (${big.bytes.length} bytes; was 2.3 MB as PNG)`);
  const meta = await sharp(a.bytes).metadata();
  assert.equal(meta.width, 640);
  assert.equal(meta.height, 360);
  const [ra, rb] = await Promise.all([a, b].map((img) => sharp(img.bytes).resize(32, 18).raw().toBuffer()));
  assert.ok(ra.equals(rb) || ra.reduce((sum, value, index) => sum + Math.abs(value - rb[index]), 0) / ra.length < 12, "same seed → same composition (grain aside)");
  const report = await assessImage(a.bytes, { width: 640, height: 360, purpose: "background" });
  assert.equal(report.checks.find((check) => check.id === "blank").pass, true);
  assert.equal(report.checks.find((check) => check.id === "exposure").pass, true);
});

test("providers: the abstract style never touches the network; online styles fail clearly when the web is off", async () => {
  await withEnv({ SLIDEFORGE_DISABLE_WEB_IMAGES: "1" }, async () => {
    const art = await generateImage({ prompt: "x", negativePrompt: "", width: 512, height: 288, seed: 1, style: "abstract" }, { colours: [] });
    assert.equal(art.provider, "offline");
    await assert.rejects(generateImage({ prompt: "x", negativePrompt: "", width: 512, height: 288, seed: 1, style: "corporate" }, { colours: [] }), (error) => error instanceof ImageProviderError && error.status === 503);
  });
});

test("providers: Pollinations request carries the prompt, size, seed and token; non-busy errors are not retried", async () => {
  const png = await detailed(1024, 768);
  const calls = [];
  const ok = async (url, options) => {
    calls.push({ url, options });
    return { body: png, contentType: "image/png", finalUrl: url, hops: 0 };
  };
  const request = { prompt: "a calm lake, no text", negativePrompt: "", width: 1024, height: 768, seed: 4242, style: "corporate" };
  const anon = await withEnv({}, () => __test.pollinations(request, ok));
  assert.equal(anon.watermark, true);
  assert.equal(anon.width, 1024);
  const url = new URL(calls[0].url);
  assert.equal(url.hostname, "image.pollinations.ai");
  assert.equal(decodeURIComponent(url.pathname), "/prompt/a calm lake, no text");
  assert.equal(url.searchParams.get("seed"), "4242");
  assert.equal(url.searchParams.get("width"), "1024");
  assert.equal(calls[0].options.headers, undefined);
  const signed = await withEnv({ SLIDEFORGE_POLLINATIONS_TOKEN: "secret" }, () => __test.pollinations(request, ok));
  assert.equal(signed.watermark, false);
  assert.equal(calls[1].options.headers.Authorization, "Bearer secret");

  let attempts = 0;
  const broken = async () => {
    attempts += 1;
    throw new GuardError("The server answered HTTP 404.");
  };
  await assert.rejects(withEnv({}, () => __test.pollinations(request, broken)), ImageProviderError);
  assert.equal(attempts, 1);
});

test("providers: local Stable Diffusion is scaled down for small GPUs and upscaled back; failures explain themselves", async () => {
  withEnv({}, () => assert.deepEqual(__test.localSize({ width: 1280, height: 720 }), { width: 768, height: 432 }));
  withEnv({ SLIDEFORGE_SD_MAX_SIDE: "512" }, () => assert.deepEqual(__test.localSize({ width: 1024, height: 768 }), { width: 512, height: 384 }));
  const small = await detailed(768, 576);
  const realFetch = globalThis.fetch;
  let sent;
  try {
    globalThis.fetch = async (url, init) => {
      sent = { url: String(url), body: JSON.parse(init.body) };
      return new Response(JSON.stringify({ images: [small.toString("base64")] }), { status: 200 });
    };
    const request = { prompt: "p", negativePrompt: "n", width: 1024, height: 768, seed: 9, style: "corporate" };
    const image = await withEnv({ SLIDEFORGE_SD_URL: "http://127.0.0.1:7860" }, () => __test.sdWebUi(request));
    assert.equal(sent.url, "http://127.0.0.1:7860/sdapi/v1/txt2img");
    assert.equal(sent.body.negative_prompt, "n");
    assert.equal(sent.body.width, 768);
    assert.equal(image.provider, "sdwebui");
    const meta = await sharp(image.bytes).metadata();
    assert.equal(meta.width, 1024);
    assert.equal(meta.height, 768);

    globalThis.fetch = async () => new Response("nope", { status: 500 });
    await assert.rejects(withEnv({ SLIDEFORGE_SD_URL: "http://127.0.0.1:7860" }, () => __test.sdWebUi(request)), /HTTP 500/);
    globalThis.fetch = async () => {
      throw new TypeError("fetch failed");
    };
    await assert.rejects(withEnv({ SLIDEFORGE_SD_URL: "http://127.0.0.1:7860" }, () => __test.sdWebUi(request)), (error) => error instanceof ImageProviderError && error.status === 503 && /not reachable/.test(error.message));
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("providers: the ComfyUI graph wires prompt, negative prompt, size and checkpoint", () => {
  const graph = comfyWorkflow({ prompt: "p", negativePrompt: "n", width: 1, height: 1, seed: 5, style: "x" }, { width: 768, height: 576 }, "model.safetensors");
  assert.equal(graph["4"].inputs.ckpt_name, "model.safetensors");
  assert.equal(graph["6"].inputs.text, "p");
  assert.equal(graph["7"].inputs.text, "n");
  assert.equal(graph["5"].inputs.width, 768);
  assert.equal(graph["3"].inputs.seed, 5);
});

/* ── Backgrounds in the exported PowerPoint ────────────────────────────── */

test("export: a slide background lands in the PPTX as a full-slide picture under a veil, behind the text", async () => {
  const art = await abstractArt({ width: 1280, height: 720, seed: 3, colours: [theme.colors.primary, theme.colors.accent, theme.colors.bg] });
  const slides = [
    { id: "a", layout: "title", title: "Cover with picture", content: { subtitle: "Sub", background: { assetId: AID, opacity: 0.3, focal: { x: 0.5, y: 0.5 } } }, notes: "" },
    { id: "b", layout: "bullets", title: "Plain slide", content: { bullets: ["One", "Two"] }, notes: "" },
  ];
  const assets = new Map([[AID, { id: AID, mimeType: "image/png", dataBase64: art.bytes.toString("base64"), altText: "Background picture: test", credit: null, licence: null }]]);
  const backgrounds = await buildBackgroundDataMap(slides, assets);
  assert.equal(backgrounds.size, 1);
  const bg = backgrounds.get("a");
  assert.match(bg.dataUrl, /^data:image\/jpeg;base64,/);
  const bgMeta = await sharp(Buffer.from(bg.dataUrl.split(",")[1], "base64")).metadata();
  assert.equal(bgMeta.width, 1920);
  assert.equal(bgMeta.height, 1080);

  const { buffer } = await buildPptx({ title: "bg", slides: slides.map((s) => ({ ...s, backgroundData: backgrounds.get(s.id) ?? null })), theme });
  const zip = await JSZip.loadAsync(buffer);
  const first = await zip.file("ppt/slides/slide1.xml").async("string");
  const second = await zip.file("ppt/slides/slide2.xml").async("string");
  const picAt = first.indexOf("<p:pic>");
  const titleAt = first.indexOf("Cover with picture");
  assert.ok(picAt > -1, "background picture embedded");
  assert.ok(picAt < titleAt, "picture is drawn before (behind) the title");
  assert.match(first, /<a:alpha val="70000"\/>/, "veil at 70% so 30% of the picture shows, as on the canvas");
  assert.match(first, /descr="Background picture: test"/);
  assert.equal(second.includes("<p:pic>"), false, "slides without a background get none");
});

test("export: an unreadable background is skipped, never failing the export", async () => {
  const slides = [{ id: "a", content: { background: { assetId: AID } } }];
  const assets = new Map([[AID, { id: AID, mimeType: "image/png", dataBase64: Buffer.from("junk").toString("base64"), altText: "", credit: null, licence: null }]]);
  const map = await buildBackgroundDataMap(slides, assets);
  assert.equal(map.size, 0);
});

test("a slide photo names the slide's own subject in its title; event flyers never pass", async () => {
  const { photoFit } = await import("../../src/lib/images/service.ts");
  const hit = (title, tags = []) => ({ id: title, title, tags, url: "", thumbnail: "", creator: null, creatorUrl: null, licence: "cc0", licenceUrl: null, attribution: null, landing: null, source: "flickr", width: 2000, height: 1200, orientation: "landscape", category: "photograph" });
  const words = ["deep", "learning", "artificial"];
  const own = ["deep", "learning"];
  // Real hits from 2026-12-11: a Latin treatise tagged with the words, a film still and a painting named after the topic
  // only, and a conference flyer.
  assert.equal(photoFit(hit("Appendix de antiqua et nupera Purpura Dissertatio", ["deep", "learning", "artificial"]), words, new Set(), own), 0);
  assert.equal(photoFit(hit("A.I. - Artificial Intelligence - (2001)", ["deep"]), words, new Set(), own), 0);
  assert.equal(photoFit(hit("Artificial intelligence", ["machine", "learning"]), ["machine", "learning", "artificial"], new Set(), ["machine", "learning"]), 0);
  assert.equal(photoFit(hit("#ACRM2022 Symposia: Using Open-Source Machine Learning, Artificial Intelligence"), ["machine", "learning"], new Set()), 0);
  assert.ok(photoFit(hit("Deep learning server rack", ["artificial"]), words, new Set(), own) > 0);
  // The cover may still match on tags: it is about the whole topic.
  assert.ok(photoFit(hit("Synthetic", ["artificial", "intelligence"]), ["artificial", "intelligence"], new Set()) > 0);
  // Artwork uploaded as a photograph (a lighthouse painting titled "Artificial intelligence", 2026-12-11), unless the deck is about art.
  const aiArt = hit("Artificial intelligence", ["ai", "art", "artificial", "intelligence"]);
  assert.equal(photoFit(aiArt, ["artificial", "intelligence"], new Set(), ["artificial", "intelligence"]), 0);
  assert.ok(photoFit(hit("Art nouveau facade", ["art", "architecture"]), ["art", "nouveau"], new Set()) > 0);
});
test("a slide's Wikipedia photo is a free JPEG from an article that names its subject", async () => {
  const { searchWikipediaImage } = await import("../../src/lib/visuals/wikipedia-image.ts");
  const pages = [
    { title: "Turing test", index: 1, pageimage: "Turing_test_diagram.png", original: { source: "x", width: 661, height: 504 } },
    { title: "Intelligent agent", index: 2, pageimage: "Agent.jpg", original: { source: "x", width: 1200, height: 800 } },
    { title: "Multi-agent system", index: 3, pageimage: "Logo.jpg", original: { source: "x", width: 1200, height: 800 } },
  ];
  const info = { "File:Agent.jpg": { LicenseShortName: { value: "CC BY-SA 4.0" }, Artist: { value: "<a href='#'>Jane Roe</a>" } }, "File:Logo.jpg": { LicenseShortName: { value: "Fair use" }, NonFree: { value: "true" } } };
  const fetchJson = async (url) => {
    const params = new URL(url).searchParams;
    if (params.get("generator")) return { query: { pages } };
    const title = params.get("titles");
    return { query: { pages: [{ title, imageinfo: [{ mime: "image/jpeg", thumburl: `https://upload.wikimedia.org/${title}`, extmetadata: info[title] }] }] } };
  };
  const hit = await searchWikipediaImage("agents artificial", ["agents"], fetchJson);
  assert.equal(hit?.title, "Intelligent agent"); // the PNG diagram is skipped
  assert.equal(hit?.creator, "Jane Roe");
  assert.equal(hit?.licence, "BY-SA 4.0");
  pages.splice(1, 1);
  assert.equal(await searchWikipediaImage("agents artificial", ["agents"], fetchJson), null); // the non-free logo never
  assert.equal(await searchWikipediaImage("agents artificial", ["healthcare"], fetchJson), null); // nor an off-subject article
  // Another sense of the word: a mule from "Hybrid (biology)" was the cover of "Hybrid work policy" (2026-12-13).
  pages.splice(0, pages.length, { title: "Hybrid (biology)", index: 1, pageimage: "Agent.jpg", original: { source: "x", width: 1200, height: 800 } });
  assert.equal(await searchWikipediaImage("hybrid work", ["hybrid"], fetchJson), null);
  assert.equal((await searchWikipediaImage("hybrid biology", ["hybrid"], fetchJson))?.title, "Hybrid (biology)");
});

test("a film still is never a slide's photo", async () => {
  const { photoFit } = await import("../../src/lib/images/service.ts");
  const still = { id: "f", title: "A.I. - Artificial Intelligence - (2001)", url: "u", thumbnail: "u", creator: "x", tags: ["film"], orientation: "landscape", width: 2000, category: "photograph" };
  assert.equal(photoFit(still, ["artificial", "intelligence"], new Set(), ["artificial", "intelligence"]), 0);
});
