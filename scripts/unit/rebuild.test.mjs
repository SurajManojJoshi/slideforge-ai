import test from "node:test";
import assert from "node:assert/strict";
import { outlineFromDocument, rebuildFromSources } from "../../src/lib/generate/rebuild.ts";
import { buildBlueprint } from "../../src/lib/generate/blueprint.ts";

const doc = (filename, content) => ({ filename, content, chunks: [{ id: "c1", text: content, locator: `${filename} p.1`, tokens: 10 }], numericSeries: [] });

const PPTX = doc(
  "garden.pptx",
  [
    "Slide 1: Riverbend Community Garden Plan\nPrepared for the neighbourhood council",
    "Slide 2: Why the garden matters\nFresh vegetables for 120 families\nRainwater capture reduces street flooding",
    "Slide 3: How we will build it\nClear the lot in March\nInstall raised beds in April\nOpen planting days from May",
    "Slide 4: Thank you",
  ].join("\n\n"),
);

const DOCX = doc(
  "briefing.docx",
  [
    "Night Market Food Safety Briefing",
    "Why this briefing",
    "Twenty stalls joined the night market this year and most are run by first-time vendors.",
    "Rules every stall follows",
    "Keep cold food below five degrees.",
    "Wash hands before serving.",
    "What to bring",
    "• Thermometer",
    "• Gloves",
    "• Hand gel",
    "Inspection plan",
    "A volunteer inspector visits each stall twice a night.",
  ].join("\n"),
);

test("rebuild: a PowerPoint keeps one slide per source slide, in order, with its own words", () => {
  const outline = outlineFromDocument(PPTX);
  assert.equal(outline.title, "Riverbend Community Garden Plan");
  assert.equal(outline.subtitle, "Prepared for the neighbourhood council");
  assert.deepEqual(outline.sections.map((section) => section.heading), ["Why the garden matters", "How we will build it", "Thank you"]);
  assert.deepEqual(outline.sections[0].points, ["Fresh vegetables for 120 families", "Rainwater capture reduces street flooding"]);
  assert.equal(outline.sections[1].locator, "garden.pptx slide 3");

  const { slides, title } = rebuildFromSources({ documents: [PPTX], topic: "", audience: "Council" });
  assert.equal(title, "Riverbend Community Garden Plan");
  assert.deepEqual(slides.map((slide) => slide.layout), ["title", "bullets", "process", "section"]);
  assert.deepEqual(slides[2].content.steps.map((step) => step.title), ["Clear the lot in March", "Install raised beds in April", "Open planting days from May"]);
  assert.equal(slides[1].sources[0].locator, "garden.pptx slide 2");
});

test("rebuild: a Word file splits at its headings; list items stay points of their heading", () => {
  const outline = outlineFromDocument(DOCX);
  assert.equal(outline.title, "Night Market Food Safety Briefing");
  assert.deepEqual(outline.sections.map((section) => section.heading), ["Why this briefing", "Rules every stall follows", "What to bring", "Inspection plan"]);
  assert.deepEqual(outline.sections[2].points, ["Thermometer", "Gloves", "Hand gel"]);
  assert.deepEqual(outline.sections[1].points, ["Keep cold food below five degrees.", "Wash hands before serving."]);
});

test("rebuild: long sections continue on a second slide; a typed title wins; at most 24 slides", () => {
  const long = doc("long.docx", ["Big Report", "Findings", ...Array.from({ length: 9 }, (_, i) => `Finding number ${i + 1} is described here in a full sentence.`)].join("\n"));
  const { slides, title } = rebuildFromSources({ documents: [long], topic: "My own title", audience: "Board" });
  assert.equal(title, "My own title");
  assert.deepEqual(slides.map((slide) => slide.title), ["My own title", "Findings (1/2)", "Findings (2/2)"]);
  assert.equal(slides[1].content.bullets.length, 6);
  assert.equal(slides[2].content.bullets.length, 3);

  const many = doc("many.pptx", Array.from({ length: 40 }, (_, i) => `Slide ${i + 1}: Topic ${i + 1}\nPoint for slide ${i + 1}`).join("\n\n"));
  const capped = rebuildFromSources({ documents: [many], topic: "", audience: "x" });
  assert.equal(capped.slides.length, 24);
  assert.equal(capped.sectionsFound, 39);
  assert.equal(capped.sectionsDropped, 16);
});

test("rebuild through the blueprint: arc 'rebuild', file words kept, no speaker notes", () => {
  const deck = buildBlueprint({ topic: "Riverbend Community Garden Plan", audience: "Council", purpose: "Inform", tone: "professional", slideTarget: 10, documents: [PPTX], rebuild: true });
  assert.equal(deck.arc, "rebuild");
  assert.equal(deck.slides.length, 4);
  assert.ok(JSON.stringify(deck.slides).includes("Rainwater capture reduces street flooding"));
  assert.ok(deck.slides.every((slide) => !slide.notes), "speaker notes must not be written");
  const normal = buildBlueprint({ topic: "Riverbend Community Garden Plan", audience: "Council", purpose: "Inform", tone: "professional", slideTarget: 10, documents: [PPTX] });
  assert.notEqual(normal.arc, "rebuild");
});

test("Word files: heading styles and the Title are read, and mark the rebuilt slides exactly", async () => {
  const { default: JSZip } = await import("jszip");
  const { extractDocument } = await import("../../src/lib/documents/extract.ts");
  const para = (style, text) => `<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
  const body = [
    para("Title", "Harbour Cleanup Day"),
    para("Normal", "A guide for volunteers &amp; team leads."),
    para("Heading1", "Meeting point"),
    para("Normal", "Meet at the north pier at 8am"),
    para("Normal", "Bring water"),
    para("Heading1", "Safety"),
    para("Normal", "Gloves are provided at the tent."),
  ].join("");
  const zip = new JSZip();
  zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
  zip.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr/></w:body></w:document>`);
  const extracted = await extractDocument({ filename: "harbour.docx", mimeType: "", buffer: await zip.generateAsync({ type: "nodebuffer" }) });
  assert.deepEqual(extracted.meta.docHeadings, ["Harbour Cleanup Day", "Meeting point", "Safety"]);
  assert.ok(extracted.content.includes("volunteers & team leads"), "entities decoded");

  const outline = outlineFromDocument({ filename: "harbour.docx", content: extracted.content, chunks: extracted.chunks, numericSeries: [], meta: { docHeadings: extracted.meta.docHeadings } });
  assert.equal(outline.title, "Harbour Cleanup Day");
  assert.equal(outline.subtitle, "A guide for volunteers & team leads.");
  // "Meet at the north pier at 8am" / "Bring water" are short, but only styled lines are headings here.
  assert.deepEqual(outline.sections.map((section) => [section.heading, section.points.length]), [["Meeting point", 2], ["Safety", 1]]);
});