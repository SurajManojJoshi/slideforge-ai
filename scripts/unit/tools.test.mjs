import test from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import { TOOLS, getTool } from "../../src/lib/tools/catalog.ts";
import { contentFromText, detectMode } from "../../src/lib/tools/infographic-input.ts";
import { diagramFromText, toMermaidSource } from "../../src/lib/tools/diagram-input.ts";
import { summarizeDocument, whereFrom, topKeywords } from "../../src/lib/tools/summary.ts";
import { splitPastedSlides, slideFromText, scriptFromSections } from "../../src/lib/tools/script-from-deck.ts";
import { buildInfographic } from "../../src/lib/images/infographic.ts";
import { chunkContent } from "../../src/lib/documents/extract.ts";
import { buildPptx } from "../../src/lib/pptx/build.ts";
import { THEMES, getTheme } from "../../src/lib/themes.ts";
import { slotForPlacement } from "../../src/lib/adsense.ts";
import { POST as scriptRoute } from "../../src/app/api/tools/script/route.ts";
import { POST as summarizeRoute } from "../../src/app/api/tools/summarize/route.ts";
import { POST as diagramRoute } from "../../src/app/api/tools/diagram/route.ts";

const theme = getTheme("minimal-light");

/* ── Catalogue ─────────────────────────────────────────────────────────── */

test("catalogue: nine tools with unique slugs, valid links, presets and search-friendly metadata", () => {
  assert.equal(TOOLS.length, 9);
  assert.equal(new Set(TOOLS.map((tool) => tool.slug)).size, 9);
  for (const tool of TOOLS) {
    assert.match(tool.slug, /^[a-z0-9-]+$/, tool.slug);
    assert.ok(tool.metaTitle.length <= 60, `${tool.slug} title ${tool.metaTitle.length} chars`);
    assert.ok(tool.metaDescription.length >= 110 && tool.metaDescription.length <= 160, `${tool.slug} description ${tool.metaDescription.length} chars`);
    assert.ok(tool.faq.length >= 3 && tool.steps.length === 3 && tool.features.length >= 4, tool.slug);
    for (const related of tool.related) assert.ok(getTool(related), `${tool.slug} → ${related}`);
    if (tool.kind === "deck") {
      assert.ok(tool.deck, `${tool.slug} has a form preset`);
      if (tool.deck.themeId) assert.ok(THEMES.some((entry) => entry.id === tool.deck.themeId), `${tool.slug} theme ${tool.deck.themeId}`);
    }
  }
  assert.equal(getTool("nope"), null);
});

test("ads: tool pages use their own unit, falling back to the shared site unit", () => {
  assert.equal(slotForPlacement("tools", { ADSENSE_SLOT_TOOLS: "1111111", ADSENSE_SLOT_SITE: "2222222" }), "1111111");
  assert.equal(slotForPlacement("tools", { ADSENSE_SLOT_SITE: "2222222" }), "2222222");
  assert.equal(slotForPlacement("tools", { ADSENSE_SLOT_DOWNLOAD: "3333333" }), undefined);
});

/* ── Infographic input ─────────────────────────────────────────────────── */

test("infographic input: detects statistics, steps, comparisons and points", () => {
  assert.equal(detectMode("42% fewer tickets\n3.1x faster releases\n$1.2M saved"), "stats");
  assert.equal(detectMode("Plan → Build → Ship"), "flow");
  assert.equal(detectMode("1. Discover\n2. Plan\n3. Build"), "flow");
  assert.equal(detectMode("Before:\nManual copying\nAfter:\nAutomatic refresh"), "comparison");
  assert.equal(detectMode("Agree one goal\nShare progress\nCelebrate wins"), "points");
});

test("infographic input: title line, bullets and figures are parsed without inventing anything", () => {
  const stats = contentFromText("# Results\n- 42% fewer tickets\n- Hosting saved: $1.2M\n- 3.1x faster releases", "auto");
  assert.equal(stats.kind, "stats");
  assert.equal(stats.title, "Results");
  assert.deepEqual(stats.content.metrics.map((metric) => metric.value), ["42%", "$1.2M", "3.1x"]);
  assert.equal(stats.content.metrics[1].label, "Hosting saved");
  // A leading decimal is a figure, not list numbering ("3.1x" once became "1x").
  const decimals = contentFromText("3.1x faster releases\n2.5 hours saved\n4.8/5 rating", "auto");
  assert.deepEqual(decimals.content.metrics.map((metric) => metric.value), ["3.1x", "2.5", "4.8/5"]);
  assert.deepEqual(contentFromText("1. Discover\n2. Plan\n3. Build", "auto").content.steps.map((step) => step.title), ["Discover", "Plan", "Build"]);
  const flow = contentFromText("Discover: understand goals\nPlan: agree scope\nBuild: integrate\nLaunch: go live", "flow");
  assert.deepEqual(flow.content.steps[0], { title: "Discover", detail: "understand goals" });
  const arrows = contentFromText("Plan -> Build -> Test -> Ship", "auto");
  assert.deepEqual(arrows.content.steps.map((step) => step.title), ["Plan", "Build", "Test", "Ship"]);
  const cmp = contentFromText("Before:\nManual\nSlow\nAfter:\nAutomated", "auto");
  assert.deepEqual(cmp.content.columns, [{ title: "Before", points: ["Manual", "Slow"] }, { title: "After", points: ["Automated"] }]);
});

test("infographic input: a forced type is honoured even when the text contains numbers", () => {
  const text = "Grew to 40 countries\nHired 200 people\nOpened 3 offices";
  const auto = contentFromText(text, "auto");
  assert.equal(buildInfographic({ title: "", content: auto.content }, theme, auto.kind).kind, "stats");
  const points = contentFromText(text, "points");
  assert.equal(buildInfographic({ title: "", content: points.content }, theme, points.kind).kind, "points");
  assert.equal(buildInfographic({ title: "", content: contentFromText("Only one line", "points").content }, theme, "points"), null);
});

/* ── Diagram input ─────────────────────────────────────────────────────── */

test("diagram input: lines become a process, arrows a flowchart with shared nodes, Mermaid passes through", () => {
  const process = diagramFromText("Order placed\nPayment confirmed\nItems picked\nDelivered", "auto", "Fulfilment");
  assert.equal(process.ok, true);
  assert.equal(process.spec.type, "process");
  assert.equal(process.spec.title, "Fulfilment");
  assert.equal(process.spec.nodes.length, 4);
  assert.equal(process.spec.edges.length, 3);

  const arrows = diagramFromText("Browser -> Gateway -> Auth\nGateway -> Orders -> Database", "auto");
  assert.equal(arrows.ok, true);
  assert.equal(arrows.spec.nodes.length, 5, "Gateway is one node shared by both chains");
  assert.equal(arrows.spec.edges.length, 4);
  assert.match(arrows.mermaid, /^flowchart LR/);

  const mermaid = diagramFromText("flowchart LR\n  A[Visit] --> B{Has account?}\n  B -->|Yes| C[Sign in]\n  B -->|No| D[Sign up]", "auto");
  assert.equal(mermaid.ok, true);
  assert.equal(mermaid.spec.nodes.find((node) => node.id === "B").shape, "diamond");
});

test("diagram input: mind maps (with long labels), timelines, limits and errors", () => {
  const long = "A branch label that is much longer than forty characters in total";
  const mind = diagramFromText(`Renewable energy\n${long}\nWind\nHydro`, "mindmap");
  assert.equal(mind.ok, true, mind.error);
  assert.equal(mind.spec.type, "mindmap");
  assert.ok(mind.spec.nodes.some((node) => node.label === long));
  const timeline = diagramFromText("Q1: Research\nQ2: Prototype\nQ3: Pilot", "auto");
  assert.equal(timeline.ok, true);
  assert.equal(timeline.spec.type, "timeline");
  const many = diagramFromText(Array.from({ length: 10 }, (_, i) => `Step ${String.fromCharCode(65 + i)}`).join("\n"), "process");
  assert.equal(many.ok, true);
  assert.equal(many.spec.nodes.length, 7);
  assert.match(many.warning, /first 7 steps/);
  assert.equal(diagramFromText("just one line", "process").ok, false);
  assert.equal(diagramFromText("", "auto").ok, false);
  assert.doesNotMatch(toMermaidSource("Use [brackets] -> and {braces}|pipes", "flowchart"), /\[brackets\]|\{braces\}|\|pipes/);
});

/* ── Summary ───────────────────────────────────────────────────────────── */

const SLIDES = [
  "Photosynthesis\nHow plants make food",
  "What is photosynthesis\nPhotosynthesis is the process by which green plants use sunlight to turn water and carbon dioxide into glucose and oxygen.",
  "Why it matters\nPhotosynthesis is essential because it provides the oxygen that animals breathe.\nIt is the basis of almost every food chain on Earth.",
  "The steps\nFirst, chlorophyll absorbs light energy in the leaves.\nThen water molecules are split and oxygen is released.\nFinally, carbon dioxide is fixed into glucose in the Calvin cycle.",
  "Questions?",
];

test("summary: key points keep their slide, every slide gets a line, and nothing new is written", () => {
  const filename = "photosynthesis.pptx";
  const content = SLIDES.map((text, index) => `Slide ${index + 1}: ${text}`).join("\n\n");
  const locators = SLIDES.map((_, index) => ({ start: index, end: index, label: `${filename} slide ${index + 1}` }));
  const summary = summarizeDocument({ filename, kind: "pptx", content, chunks: chunkContent(content, `${filename} slide 1`, locators), sections: SLIDES });
  assert.ok(summary.overview && /photosynthesis/i.test(summary.overview));
  assert.ok(summary.keyPoints.length >= 2);
  for (const point of summary.keyPoints) {
    assert.match(point.where, /^Slide \d+$/);
    assert.doesNotMatch(point.text, /Slide \d+:/, "slide markers and titles are not fused into sentences");
    const words = point.text.replace(/[….]+$/, "").split(/\s+/).slice(0, 4).join(" ");
    assert.ok(content.includes(words), `“${words}” comes from the slides`);
  }
  assert.equal(summary.sections.length, 5);
  assert.equal(summary.sections[3].title, "The steps");
  assert.match(summary.markdown, /^# Summary: photosynthesis/);
  assert.match(summary.markdown, /## Slide by slide/);
  assert.equal(summary.title, "photosynthesis");
});

test("summary helpers: locations and keywords", () => {
  assert.equal(whereFrom("deck.pptx slide 12", "deck.pptx"), "Slide 12");
  assert.equal(whereFrom("report.pdf p.3", "report.pdf"), "Page 3");
  assert.equal(whereFrom("Your text", "Your text"), "Document");
  assert.deepEqual(topKeywords("Solar panels and solar cells; panels convert light. Solar wins.").slice(0, 2), ["solar", "panels"]);
});

/* ── Script from slides ────────────────────────────────────────────────── */

test("script: pasted text splits into slides by blank lines, rules or 'Slide n:' markers", () => {
  assert.equal(splitPastedSlides("A\nx\n\nB\ny\n\n\nC").length, 3);
  assert.deepEqual(splitPastedSlides("Slide 1: Intro\nhello\nSlide 2: Body\nworld"), ["Intro\nhello", "Body\nworld"]);
  assert.equal(splitPastedSlides("One\n---\nTwo").length, 2);
});

test("script: the first slide is a cover, a closing 'Questions?' slide keeps only real questions", () => {
  assert.equal(slideFromText("My talk\nBy Sam", 0, 3).layout, "title");
  const qa = slideFromText("Questions?\nWhich source suits us?\nThank you all", 2, 3);
  assert.equal(qa.layout, "qa");
  assert.deepEqual(qa.content.bullets, ["Which source suits us?"]);
  assert.deepEqual(slideFromText("Benefits\n- Cheaper\n• Cleaner", 1, 3).content.bullets, ["Cheaper", "Cleaner"]);
});

test("script: a full timed speech is written from the slides", () => {
  const script = scriptFromSections({ title: "", sections: SLIDES, style: "student" });
  assert.equal(script.title, "Photosynthesis");
  assert.equal(script.sections.length, 5);
  assert.match(script.sections[0].script, /Hello everyone/);
  assert.match(script.sections[3].script, /chlorophyll absorbs light/i, "the slide's own points are spoken");
  assert.ok(script.minutes >= 1);
  assert.equal(scriptFromSections({ title: "x", sections: ["", "  "], style: "general" }), null);
});

/* ── Routes (called directly, as the server would) ─────────────────────── */

async function deckFile() {
  const slides = [
    { layout: "title", title: "Solar Power for Schools", content: { title: "Solar Power for Schools", subtitle: "A proposal" }, notes: "" },
    { layout: "bullets", title: "Why solar", content: { title: "Why solar", bullets: ["Solar panels cut the electricity bill of a typical school by a third.", "Panels on the roof are a daily science lesson for every student."] }, notes: "" },
    { layout: "bullets", title: "The plan", content: { title: "The plan", bullets: ["First, survey the roof.", "Then install the panels during the summer break.", "Finally, connect the meters and track savings."] }, notes: "" },
  ];
  const { buffer } = await buildPptx({ title: "Solar", slides, theme });
  return new File([buffer], "solar-for-schools.pptx", { type: "application/vnd.openxmlformats-officedocument.presentationml.presentation" });
}

const formRequest = (url, fields) => {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  return new Request(url, { method: "POST", body: form });
};
const jsonRequest = (url, body) => new Request(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

test("route /api/tools/script: an uploaded PowerPoint becomes a script, one section per slide", async () => {
  const response = await scriptRoute(formRequest("http://t/api/tools/script", { file: await deckFile(), style: "business" }));
  assert.equal(response.status, 200);
  const { script } = await response.json();
  assert.equal(script.sections.length, 3);
  assert.equal(script.title, "solar for schools");
  assert.match(script.sections[1].script, /electricity bill/);
  assert.match(script.sections[0].script, /thank you for your time/i, "business greeting");
});

test("route /api/tools/script: pasted text works; wrong files and empty input are refused clearly", async () => {
  const ok = await scriptRoute(jsonRequest("http://t/api/tools/script", { text: "Intro\nWelcome\n\nMain point\nIt works well", style: "nonsense" }));
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).script.audienceStyle, "general", "unknown styles fall back to general");
  const csv = await scriptRoute(formRequest("http://t/api/tools/script", { file: new File(["a,b\n1,2\n"], "data.csv", { type: "text/csv" }) }));
  assert.equal(csv.status, 422);
  assert.match((await csv.json()).error, /PowerPoint/);
  const empty = await scriptRoute(jsonRequest("http://t/api/tools/script", { text: "hi" }));
  assert.equal(empty.status, 422);
  const broken = await scriptRoute(formRequest("http://t/api/tools/script", { file: new File(["not a zip"], "broken.pptx") }));
  assert.equal(broken.status, 422);
});

test("route /api/tools/summarize: PowerPoint and pasted text are summarised with locations", async () => {
  const response = await summarizeRoute(formRequest("http://t/api/tools/summarize", { file: await deckFile() }));
  assert.equal(response.status, 200);
  const { summary } = await response.json();
  assert.equal(summary.kind, "pptx");
  assert.equal(summary.sections.length, 3);
  assert.ok(summary.keyPoints.every((point) => /^Slide \d$/.test(point.where)));
  const text = await summarizeRoute(jsonRequest("http://t/api/tools/summarize", { text: SLIDES.slice(1).join("\n\n") }));
  assert.equal(text.status, 200);
  assert.ok((await text.json()).summary.keyPoints.length >= 2);
});

test("route /api/tools/diagram: returns a one-slide PowerPoint with native shapes; bad input is refused", async () => {
  const response = await diagramRoute(jsonRequest("http://t/api/tools/diagram", { text: "Plan\nBuild\nShip", mode: "process", title: "Release flow", themeId: "startup-pitch" }));
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /presentationml/);
  assert.match(response.headers.get("content-disposition"), /release-flow\.pptx/);
  const zip = await JSZip.loadAsync(Buffer.from(await response.arrayBuffer()));
  const xml = await zip.file("ppt/slides/slide1.xml").async("string");
  for (const label of ["Plan", "Build", "Ship"]) assert.ok(xml.includes(`>${label}<`), `${label} is real text`);
  assert.equal(xml.includes("<p:pic>"), false, "shapes, not a picture");
  assert.equal(zip.file("ppt/slides/slide2.xml"), null);
  const bad = await diagramRoute(jsonRequest("http://t/api/tools/diagram", { text: "one line" }));
  assert.equal(bad.status, 422);
  const huge = await diagramRoute(jsonRequest("http://t/api/tools/diagram", { text: "x".repeat(5000) }));
  assert.equal(huge.status, 422);
});
