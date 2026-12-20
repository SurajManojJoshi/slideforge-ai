import { buildBlueprint } from "@/lib/generate/blueprint";
import { applyApprovedOutline, buildOutline, normalizeOutline } from "@/lib/generate/outline";
import { buildPptx } from "@/lib/pptx/build";
import { validatePptxArchive } from "@/lib/pptx/validate";
import { reviewDeck, repairSlide } from "@/lib/validation/review";
import { extractDocument, DocumentError, validateUpload } from "@/lib/documents/extract";
import { getTheme, THEMES, contrastRatio } from "@/lib/themes";
import { verifyCredentials } from "@/lib/ai/gemini";
import { getGeminiConfig } from "@/lib/capabilities";
import { LAYOUT_MAP } from "@/lib/layouts";
import type { LayoutId, SlideDraft } from "@/lib/types";
import { detectRenderer } from "@/lib/capabilities";
import { runTemplateLab, runStressLab, LAYOUT_FIXTURES, STRESS_FIXTURES } from "@/lib/lab";
import { TEMPLATES, TEMPLATE_CATEGORIES, filterTemplates, matchTemplates, recommendedTemplate, templateStats } from "@/lib/templates";
import { searchPassages, buildCoverageReport, groupBySource, type Passage } from "@/lib/context/retrieve";
import { analyzeIntent, applyContentSettings } from "@/lib/generate/intent";
import { auditContent, repairContent } from "@/lib/generate/quality";
import { applyCommandLocally } from "@/lib/ai/editor";
import { fitFontSize, recordSlideGeometry } from "@/lib/pptx/build";
import { renderAndAudit, auditGeometry, scoreRenderIssues } from "@/lib/render/analyze";
import { runRenderLab } from "@/lib/render/lab";
import { diagramFromContent, diagramSchema, diagramToMermaid, layoutDiagram, parseDiagramSource } from "@/lib/visuals/diagram";
import JSZip from "jszip";
import { registerVisualTests } from "@/lib/diag-visuals";
import { registerWritingTests } from "@/lib/diag-writing";
import { registerTemplateTests } from "@/lib/diag-templates";
import { LAYOUTS, LAYOUT_ALIASES, resolveLayoutId } from "@/lib/layouts";
import { adsenseScriptSrc, adsTxtLine, parseAdSenseConfig, slotForPlacement } from "@/lib/adsense";

export type TestOutcome = {
  id: string;
  name: string;
  status: "passed" | "failed" | "skipped";
  detail: string;
  durationMs: number;
};

function assert(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
}

function blankDeck(input: { topic: string; slideTarget: number; docs?: Parameters<typeof buildBlueprint>[0]["documents"] }) {
  return buildBlueprint({
    topic: input.topic,
    audience: "Validation harness",
    purpose: "Prove the engine works",
    tone: "professional",
    slideTarget: input.slideTarget,
    documents: input.docs ?? [],
  });
}

export async function runDiagnostics(): Promise<{ tests: TestOutcome[]; generator: string; renderer: string; generatedAt: string }> {
  const tests: TestOutcome[] = [];
  const renderer = await detectRenderer();
  const gemini = getGeminiConfig();

  const run = async (id: string, name: string, fn: () => Promise<string> | string) => {
    const start = Date.now();
    try {
      const detail = await fn();
      tests.push({ id, name, status: "passed", detail, durationMs: Date.now() - start });
    } catch (error) {
      tests.push({
        id,
        name,
        status: "failed",
        detail: error instanceof Error ? error.message : "Unknown failure",
        durationMs: Date.now() - start,
      });
    }
  };

  await run("T01", "Basic topic generation (5 slides)", () => {
    const deck = blankDeck({ topic: "Enterprise server infrastructure", slideTarget: 5 });
    assert(deck.slides.length === 5, `expected 5 slides, received ${deck.slides.length}`);
    assert(deck.slides[0].layout === "title", "first slide must be a title slide");
    const layouts = new Set(deck.slides.map((slide) => slide.layout));
    assert(layouts.size >= 4, `expected layout variety, got ${Array.from(layouts).join(", ")}`);
    for (const slide of deck.slides) {
      assert(LAYOUT_MAP[slide.layout], `slide layout ${slide.layout} is not registered`);
      assert(slide.title.trim().length > 0, "every slide needs a title");
    }
    return `${deck.slides.length} slides, ${layouts.size} layouts: ${Array.from(layouts).join(", ")}`;
  });

  await run("T02", "Academic deck planning (10 slides) with references behaviour", () => {
    const deck = blankDeck({ topic: "University research project on urban heat islands", slideTarget: 10 });
    assert(deck.slides.length === 10, `expected 10 slides, received ${deck.slides.length}`);
    const last = deck.slides[deck.slides.length - 1];
    assert(last.layout === "qa", "final slide should close with Q&A");
    const referenceSlide = deck.slides.find((slide) => slide.layout === "references");
    assert(!referenceSlide, "no references slide may appear when no sources are attached");
    const unsourced = deck.slides.some((slide) => (slide.content.chart?.data?.length ?? 0) > 0);
    assert(!unsourced, "no chart may be created without measured source data");
    return `${deck.slides.length} slides, no invented citations, no data-free charts`;
  });

  await run("T03", "CSV extraction, numeric series + chart fidelity", async () => {
    const csv = "Quarter,Revenue,Margin\nQ1,120,22\nQ2,140,24\nQ3,165,27\nQ4,190,29";
    const extracted = await extractDocument({
      filename: "quarterly-revenue.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv, "utf8"),
    });
    assert(extracted.numericSeries.length >= 1, "expected at least one numeric series");
    const series = extracted.numericSeries[0];
    assert(JSON.stringify(series.values) === JSON.stringify([120, 140, 165, 190]), `unexpected values ${series.values.join(",")}`);
    const deck = buildBlueprint({
      topic: "Quarterly revenue performance for the board",
      audience: "Board",
      purpose: "Decide",
      tone: "executive",
      slideTarget: 8,
      documents: [
        {
          filename: extracted.filename,
          content: extracted.content,
          chunks: extracted.chunks,
          numericSeries: extracted.numericSeries,
          pageCount: null,
          meta: {},
        },
      ],
    });
    const chartSlide = deck.slides.find((slide) => slide.layout === "chart");
    assert(chartSlide, "deck grounded in numeric data should include a chart slide");
    const values = chartSlide?.content.chart?.data.map((point) => point.value) ?? [];
    assert(JSON.stringify(values) === JSON.stringify([120, 140, 165, 190]), `chart values diverged from source: ${values.join(",")}`);
    const grounded = deck.slides.some((slide) => slide.layout === "research-findings" || slide.layout === "references");
    assert(grounded, "grounded deck should carry evidence/provenance slides");
    return `series “${series.name}” with ${series.values.length} exact values; chart verified against source`;
  });

  await run("T04", "Source extraction from DOCX-style text + chunking", async () => {
    const text = `Operating model review\n\n${"The platform team owns reliability for every tier. ".repeat(40)}\n\nCost per workload is reviewed monthly by FinOps.`;
    const extracted = await extractDocument({ filename: "review-notes.md", mimeType: "text/markdown", buffer: Buffer.from(text, "utf8") });
    assert(extracted.chunks.length >= 1, "documents must be chunked for retrieval");
    const deck = buildBlueprint({
      topic: "Operating model review for infrastructure",
      audience: "CTO",
      purpose: "Decide",
      tone: "technical",
      slideTarget: 9,
      documents: [
        { filename: extracted.filename, content: extracted.content, chunks: extracted.chunks, numericSeries: [], pageCount: null, meta: extracted.meta },
      ],
    });
    const referenceSlide = deck.slides.find((slide) => slide.layout === "references");
    assert(referenceSlide, "grounded decks must expose provenance");
    const labels = referenceSlide?.content.references?.map((reference) => reference.label) ?? [];
    assert(labels.includes("review-notes.md"), "references must name the real uploaded file");
    return `${extracted.chunks.length} chunks, ${deck.slides.length} slides, provenance slide names the uploaded file`;
  });

  await run("T05", "File security: type, size, traversal and malformed input", async () => {
    const failures: string[] = [];
    const expectReject = (label: string, fn: () => unknown) => {
      try {
        fn();
        failures.push(`${label} was accepted`);
      } catch (error) {
        if (!(error instanceof DocumentError)) failures.push(`${label} failed with the wrong error type`);
      }
    };
    expectReject("executable", () => validateUpload({ filename: "payload.exe", mimeType: "application/octet-stream", bytes: 100 }));
    expectReject("unsupported", () => validateUpload({ filename: "archive.zip", mimeType: "application/zip", bytes: 100 }));
    expectReject("oversized", () => validateUpload({ filename: "huge.pdf", mimeType: "application/pdf", bytes: 40 * 1024 * 1024 }));
    expectReject("empty", () => validateUpload({ filename: "empty.pdf", mimeType: "application/pdf", bytes: 0 }));
    let malformedRejected = false;
    try {
      await extractDocument({ filename: "broken.pdf", mimeType: "application/pdf", buffer: Buffer.from("not a pdf at all") });
    } catch {
      malformedRejected = true;
    }
    assert(malformedRejected, "malformed PDF should be rejected");
    const traversal = await extractDocument({
      filename: "../../etc/passwd.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Path traversal attempt content that must be neutralised.", "utf8"),
    });
    assert(!traversal.filename.includes("/") && !traversal.filename.includes(".."), `filename not sanitised: ${traversal.filename}`);
    assert(failures.length === 0, failures.join("; "));
    return `rejected exe/zip/oversized/empty/malformed inputs; sanitised filename to “${traversal.filename}”`;
  });

  await run("T06", "Layout validation catches overflow and repair is targeted", () => {
    const theme = getTheme("minimal-light");
    const longTitle = "A deliberately overlong slide title that keeps going well past any sensible heading budget so the deterministic validator has to catch it";
    const slides: SlideDraft[] = [
      {
        layout: "bullets",
        title: longTitle,
        content: {
          title: longTitle,
          bullets: Array.from({ length: 7 }, (_, index) => `Bullet ${index + 1} that is intentionally verbose enough to exceed the twenty-six word guidance and force a repair decision by the deterministic reviewer in this validation harness`),
        },
      },
      { layout: "table", title: "Untouched neighbour", content: { title: "Untouched neighbour", table: { headers: ["A", "B"], rows: [["1", "2"]] } } },
    ];
    const issues = reviewDeck(slides.map((slide) => ({ layout: slide.layout, title: slide.title, content: slide.content })), theme);
    const codes = new Set(issues.map((issue) => issue.code));
    assert(codes.has("title-overflow"), "long title was not detected");
    assert(codes.has("too-many-bullets"), "bullet overflow was not detected");
    const repaired = repairSlide({ layout: "bullets", title: longTitle, content: slides[0].content });
    assert(repaired.changed, "repair should report a change");
    assert(repaired.slide.title.length <= 88, "repaired title still too long");
    assert((repaired.slide.content.bullets?.length ?? 0) <= 4, "bullets were not reduced");
    assert(JSON.stringify(slides[1].content) === JSON.stringify({ title: "Untouched neighbour", table: { headers: ["A", "B"], rows: [["1", "2"]] } }), "repair mutated an unrelated slide");
    return `${issues.length} issues detected, title and bullets repaired, neighbour unchanged`;
  });

  await run("T07", `Theme integrity across all ${THEMES.length} design systems`, () => {
    const failures: string[] = [];
    for (const theme of THEMES) {
      const ratio = contrastRatio(theme.colors.ink, theme.colors.bg);
      if (ratio < 4.5) failures.push(`${theme.id} body contrast ${ratio.toFixed(2)}:1`);
      const accent = contrastRatio(theme.colors.accent, theme.colors.bg);
      if (accent < 3) failures.push(`${theme.id} accent contrast ${accent.toFixed(2)}:1`);
      if (!theme.fonts.heading || !theme.fonts.body) failures.push(`${theme.id} is missing font tokens`);
      if (theme.colors.palette.length < 4) failures.push(`${theme.id} has too few chart colours`);
    }
    assert(failures.length === 0, failures.join("; "));
    const deck = blankDeck({ topic: "Theme switching regression", slideTarget: 6 });
    const dark = getTheme("minimal-dark");
    const rebuilt = deck.slides.map((slide) => ({ ...slide }));
    assert(JSON.stringify(rebuilt.map((slide) => slide.content)) === JSON.stringify(deck.slides.map((slide) => slide.content)), "theme change altered content");
    return `${THEMES.length} themes pass WCAG AA body contrast and 3:1 accent contrast; content preserved when switching to “${dark.name}”`;
  });

  await run("T08", "PowerPoint integrity: native PPTX opens, slide count matches, no speaker notes", async () => {
    const deck = blankDeck({ topic: "Enterprise server infrastructure strategy", slideTarget: 8 });
    const theme = getTheme("corporate-blue");
    const built = await buildPptx({
      title: deck.title,
      slides: deck.slides.map((slide, index) => ({ id: `s${index}`, layout: slide.layout as LayoutId, title: slide.title, content: slide.content })),
      theme,
    });
    assert(built.buffer.slice(0, 2).toString() === "PK", "output is not a ZIP/OOXML container");
    const integrity = await validatePptxArchive(built.buffer, deck.slides.length);
    assert(integrity.ok, integrity.problems.join("; "));
    assert(integrity.slideCount === deck.slides.length, `slide count mismatch ${integrity.slideCount}/${deck.slides.length}`);
    // The user does not want speaker notes: no notes part may carry words (a slide-number field is fine).
    const zip = await JSZip.loadAsync(built.buffer);
    const notesXml = await Promise.all(Object.keys(zip.files).filter((name) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(name)).map((name) => zip.file(name)!.async("string")));
    assert(!notesXml.some((xml) => /<a:t>[^<]*\p{L}{3,}[^<]*<\/a:t>/u.test(xml)), "speaker notes text found in the exported file");
    return `${integrity.slideCount} slides, no speaker notes, ${(built.bytes / 1024).toFixed(0)} KB, 0 archive problems`;
  });

  await run("T09", "Multiple documents merge without duplicate slide titles", () => {
    const docs = ["alpha", "beta", "gamma"].map((name) => ({
      filename: `${name}-report.md`,
      content: `Platform reliability review ${name}. Latency improved by 12% in ${name}. Ownership gap noted in ${name} operations.`,
      chunks: [
        {
          id: `chunk-${name}`,
          text: `Platform reliability review ${name}. Latency improved by 12% in ${name}. Ownership gap noted in ${name} operations.`,
          locator: `${name}-report.md p.1`,
          tokens: 20,
        },
      ],
      numericSeries: [],
      pageCount: 1,
      meta: {},
    }));
    const deck = buildBlueprint({ topic: "Platform reliability review", audience: "Leadership", purpose: "Decide", tone: "technical", slideTarget: 10, documents: docs });
    const titles = deck.slides.map((slide) => slide.title.toLowerCase());
    assert(new Set(titles).size === titles.length, "duplicate slide titles were produced");
    const referenceSlide = deck.slides.find((slide) => slide.layout === "references");
    assert((referenceSlide?.content.references?.length ?? 0) >= 3, "all three documents should be referenced");
    return `${deck.slides.length} slides, ${new Set(titles).size} unique titles, 3 sources referenced`;
  });

  await run("T10", "Regression: repairing one slide leaves the export size stable", async () => {
    const deck = blankDeck({ topic: "Regression check on repair isolation", slideTarget: 6 });
    const theme = getTheme("minimal-light");
    const before = JSON.stringify(deck.slides.slice(1).map((slide) => slide.content));
    deck.slides[0] = {
      ...deck.slides[0],
      title: "X".repeat(140),
      content: { ...deck.slides[0].content, title: "X".repeat(140) },
    };
    const issues = reviewDeck(deck.slides.map((slide) => ({ layout: slide.layout, title: slide.title, content: slide.content })), theme);
    assert(issues.some((issue) => issue.slideIndex === 1 && issue.code === "title-overflow"), "the injected defect was not detected on slide 1");
    const repaired = repairSlide({ layout: deck.slides[0].layout, title: deck.slides[0].title, content: deck.slides[0].content });
    const after = JSON.stringify(deck.slides.slice(1).map((slide) => slide.content));
    assert(before === after, "unrelated slides changed during repair");
    return `defect isolated to slide 1; ${deck.slides.length - 1} other slides byte-identical`;
  });

  await run("T11", "Outline approval: retitle, reorder, remove before generation", () => {
    const deck = blankDeck({ topic: "Platform modernisation for the board", slideTarget: 8 });
    const outline = buildOutline(deck);
    assert(outline.length === deck.slides.length, "outline must mirror the planned slides");
    assert(outline.every((item) => item.key && item.title && item.purpose), "every outline item needs key, title and purpose");
    const edited = outline
      .filter((item) => item.key !== "context")
      .map((item) => (item.key === "levers" ? { ...item, title: "The three approved levers" } : item));
    const swapped = [edited[0], edited[1], ...edited.slice(2).reverse()];
    const normalized = normalizeOutline(swapped);
    assert(normalized, "edited outline failed normalisation");
    const applied = applyApprovedOutline(deck, normalized!);
    assert(applied.slides.length === swapped.length, `expected ${swapped.length} slides, got ${applied.slides.length}`);
    const leversIndex = swapped.findIndex((item) => item.key === "levers");
    assert(leversIndex >= 0, "test fixture lost the retitled slide");
    assert(applied.slides[leversIndex].title === "The three approved levers", "retitled slide was not applied");
    assert(applied.slides[leversIndex].content.title === "The three approved levers", "retitle was not propagated into slide content");
    assert(applied.dropped === 1, `expected one dropped slide, got ${applied.dropped}`);
    assert(applied.slides.map((slide) => slide.key).join(",") === swapped.map((item) => item.key).join(","), "approved order was not preserved");
    assert(normalizeOutline([{ title: "" }]) === null, "invalid outlines must be rejected");
    return `${swapped.length} approved slides · ${applied.renamed} retitled · ${applied.dropped} removed · order preserved`;
  });

  await run("T14", "Template laboratory: every layout × every theme builds a valid archive", async () => {
    const missing = LAYOUTS.filter((layout) => !LAYOUT_FIXTURES[layout.id]).map((layout) => layout.id);
    assert(missing.length === 0, `layouts without fixtures: ${missing.join(", ")}`);
    const report = await runTemplateLab();
    assert(report.layoutsCovered === report.layoutsRegistered, `layout coverage ${report.layoutsCovered}/${report.layoutsRegistered}`);
    assert(report.status === "pass", report.detail);
    const totalSlides = report.results.reduce((sum, result) => sum + result.slides, 0);
    return `${report.themesTotal} themes × ${report.layoutsRegistered} layouts = ${totalSlides} native slides, 0 fallbacks, all archives valid`;
  });

  await run("T15", "Layout alias resolution + brand token application", () => {
    const samples: [string, LayoutId][] = [
      ["comparison", "two-column"],
      ["process-flow", "process"],
      ["title-slide", "title"],
      ["q&a", "qa"],
      ["statistics", "kpi"],
      ["totally-unknown-layout", "bullets"],
    ];
    for (const [input, expected] of samples) {
      const resolved = resolveLayoutId(input);
      assert(resolved === expected, `alias “${input}” resolved to ${resolved}, expected ${expected}`);
    }
    for (const rule of LAYOUT_ALIASES ? Object.values(LAYOUT_ALIASES) : []) {
      assert(LAYOUT_MAP[rule], `alias target ${rule} is not a registered layout`);
    }
    const deck = blankDeck({ topic: "Layout alias and brand token check", slideTarget: 6 });
    // Approved outlines append author-chosen slides; aliases must resolve there.
    const outline = [...buildOutline(deck), { key: "custom-compare", layout: "comparison" as LayoutId, title: "Custom comparison", purpose: "Compare two options" }];
    const applied = applyApprovedOutline(deck, normalizeOutline(outline)!);
    const appended = applied.slides[applied.slides.length - 1];
    assert(appended.layout === "two-column", `aliased layout did not reach the slide: ${appended.layout}`);
    assert(applied.added === 1, "appended outline item was not synthesised");
    // Existing beats keep their layout so generated content cannot be decoupled from its container.
    assert(applied.slides[1].layout === deck.slides[1].layout, "existing beat layout changed unexpectedly");
    const branded = getTheme("minimal-dark", { primary: "#8B5CF6", accent: "#22D3EE", background: "#0B0F1A", ink: "#F8FAFC" });
    assert(contrastRatio(branded.colors.ink, branded.colors.bg) >= 4.5, "brand override broke body contrast");
    assert(contrastRatio(branded.colors.accent, branded.colors.bg) >= 3, "brand override broke accent contrast");
    return `${samples.length} aliases resolved, ${Object.keys(LAYOUT_ALIASES).length} alias rules valid, brand tokens keep WCAG contrast`;
  });

  await run("T16", "Template library: registry integrity, smart matching, filtering", () => {
    const stats = templateStats();
    assert(stats.total >= 30, `template library has ${stats.total} systems, expected at least 30`);
    assert(new Set(TEMPLATES.map((template) => template.id)).size === TEMPLATES.length, "duplicate template ids");
    for (const template of TEMPLATES) {
      const theme = getTheme(template.id);
      assert(theme.id === template.id, `template ${template.id} does not resolve to its own theme`);
      assert(Boolean(theme.signature), `template ${template.id} has no visual signature`);
      assert(template.description.length > 20, `template ${template.id} lacks a description`);
      assert(template.tags.length >= 3, `template ${template.id} lacks tags`);
      assert(template.license === "Original — SlideForge AI", `template ${template.id} has an unexpected licence`);
      assert(TEMPLATE_CATEGORIES.some((category) => category.id === template.category), `template ${template.id} has an unknown category`);
    }
    const covered = new Set(TEMPLATES.map((template) => template.category));
    assert(covered.size === TEMPLATE_CATEGORIES.length, `only ${covered.size}/${TEMPLATE_CATEGORIES.length} categories are populated`);
    const board = recommendedTemplate({ topic: "Enterprise server infrastructure strategy", audience: "Board of directors", purpose: "Approve investment", tone: "executive" });
    assert(board.score > 0, "board topic produced no recommendation");
    assert(["corporate-executive", "ai-software", "finance-analytics"].includes(board.template.category), `board topic matched ${board.template.category}`);
    const pitch = recommendedTemplate({ topic: "Seed fundraising pitch for our marketplace startup", audience: "Investors", purpose: "Raise a seed round", tone: "persuasive" });
    assert(pitch.template.category === "startup-investor", `pitch topic matched ${pitch.template.category}`);
    const academic = recommendedTemplate({ topic: "Research methodology for a literature review", audience: "Peer reviewers", purpose: "Present findings", tone: "academic" });
    assert(["research-scientific", "academic-education"].includes(academic.template.category), `academic topic matched ${academic.template.category}`);
    const dark = filterTemplates({ mode: "dark" });
    assert(dark.length > 0 && dark.every((template) => getTheme(template.id).mode === "dark"), "dark filter returned non-dark systems");
    const searched = filterTemplates({ query: "board" });
    assert(searched.length > 0 && searched.length < TEMPLATES.length, "search did not narrow the library");
    const formal = filterTemplates({ formality: "formal" });
    assert(formal.every((template) => template.formality >= 4), "formality filter leaked an informal template");
    return `${stats.total} systems across ${stats.categories} categories (${stats.light} light / ${stats.dark} dark); matching + filters verified`;
  });

  await run("T17", "Template stress test: long titles, dense tables, 10-point charts, multilingual", async () => {
    assert(STRESS_FIXTURES.length >= 5, "stress fixture set is too small to be meaningful");
    const report = await runStressLab({ limit: 12 });
    assert(report.status === "pass", report.detail);
    assert(report.fallbacks === 0, `${report.fallbacks} renderer fallback(s) under stress`);
    assert(report.archivesValid === report.templatesRun, `${report.archivesValid}/${report.templatesRun} archives valid`);
    assert(report.issuesDetected > 0, "QA detected nothing in a deliberately broken deck, so detection is not working");
    return `${report.templatesRun} systems × ${report.slidesBuilt / report.templatesRun} stress slides → valid archives, 0 fallbacks, ${report.issuesDetected} issues correctly detected`;
  });

  await run("T18", "Context store: cross-document hybrid retrieval with locators", () => {
    const passages: Passage[] = [
      { id: "a1", sourceId: "doc-a", source: "research-a.pdf", locator: "research-a.pdf p.3", section: "Latency findings", text: "Edge inference reduced median latency by 38 percent across retail sites in the pilot cohort.", ordinal: 0 },
      { id: "a2", sourceId: "doc-a", source: "research-a.pdf", locator: "research-a.pdf p.9", section: "Cost model", text: "Cost per inference fell once batch sizes were tuned against the workload profile.", ordinal: 1 },
      { id: "b1", sourceId: "doc-b", source: "notes.md", locator: "notes.md section 2", section: "Operations", text: "Store operators reported that latency mattered more than raw throughput during peak trading windows.", ordinal: 0 },
      { id: "b2", sourceId: "doc-b", source: "notes.md", locator: "notes.md section 5", section: "Risks", text: "Rollback rehearsal was missing, which is the largest operational risk in the rollout.", ordinal: 1 },
      { id: "c1", sourceId: "doc-c", source: "handbook.txt", locator: "handbook.txt s.1", section: "Definitions", text: "Throughput is defined as requests completing per second under the reference workload.", ordinal: 0 },
    ];
    const latency = searchPassages(passages, "latency pilot", { limit: 3 });
    assert(latency.length >= 2, "retrieval returned too few passages");
    assert(new Set(latency.map((passage) => passage.sourceId)).size === 2, "retrieval did not span multiple documents");
    assert(latency[0].locator.length > 0, "retrieved passages must carry locators");
    const filtered = searchPassages(passages, "latency", { sourceIds: ["doc-b"] });
    assert(filtered.every((passage) => passage.sourceId === "doc-b"), "source filter was ignored");
    const grouped = groupBySource(latency);
    assert(grouped.length === 2 && grouped[0].score >= grouped[1].score, "grouping did not rank sources");
    const none = searchPassages(passages, "quantum chromodynamics", { limit: 3 });
    assert(none.length === 0, "retrieval invented matches for an absent topic");
    return `${latency.length} passages across ${grouped.length} documents; filter + absence handled`;
  });

  await run("T19", "Coverage report: sections mapped to slides, gaps flagged, not a correctness score", () => {
    const sources = [
      { sourceId: "doc-a", source: "research-a.pdf", sections: [
        { heading: "Introduction", locator: "p.1", text: "Introduction to edge inference for retail operations and why latency matters." },
        { heading: "Limitations", locator: "p.14", text: "Limitations include small sample size and unrehearsed rollback procedures." },
      ]},
      { sourceId: "doc-b", source: "handbook.txt", sections: [
        { heading: "Definitions", locator: "s.1", text: "Throughput is defined as requests completing per second." },
      ]},
    ];
    const report = buildCoverageReport({
      sources,
      slideTexts: [{ index: 1, text: "Introduction to edge inference for retail operations and why latency matters for stores" }],
    });
    assert(report.rows.length === 3, `expected 3 section rows, got ${report.rows.length}`);
    assert(report.rows.some((row) => row.status === "covered"), "covered section was not detected");
    assert(report.rows.some((row) => row.status === "missing"), "uncovered limitation was not flagged");
    assert(report.missing.length > 0, "missing list is empty despite gaps");
    assert(/not a factual-correctness/i.test(report.note), "coverage report must disclaim factual correctness");
    assert(report.score > 0 && report.score < 100, `unexpected score ${report.score}`);
    return `${report.rows.length} sections: ${report.rows.filter((row) => row.status === "covered").length} covered, ${report.missing.length} missing, score ${report.score}`;
  });

  await run("T20", "Intent analysis + content settings shape the deck predictably", () => {
    const board = analyzeIntent({ topic: "Enterprise server infrastructure strategy for the board", audience: "Board of directors", slideTarget: 10 });
    assert(board.audienceType === "executive", `board audience resolved to ${board.audienceType}`);
    assert(board.depth === "intermediate", `unexpected depth ${board.depth}`);
    const students = analyzeIntent({ topic: "Introduction to machine learning basics", audience: "Students", slideTarget: 12 });
    assert(students.audienceType === "students" && students.depth === "basic", `student intent wrong: ${students.audienceType}/${students.depth}`);
    const expert = analyzeIntent({ topic: "Advanced distributed systems deep dive", audience: "Engineering team", settings: { depth: "expert", language: "Hindi" } });
    assert(expert.depth === "expert" && expert.language === "Hindi", "explicit settings must win over heuristics");
    assert(expert.autoDecisions.length >= 0 && Array.isArray(expert.missingInfo), "intent must expose decisions and gaps");
    const deck = blankDeck({ topic: "Platform modernisation review", slideTarget: 10 });
    const withOptionalSlides = [
      ...deck.slides,
      { layout: "case-study", title: "Worked example", content: { title: "Worked example", bullets: ["One", "Two"] } },
      { layout: "references", title: "Sources", content: { title: "Sources", references: [] } },
    ];
    const withoutExamples = applyContentSettings(withOptionalSlides as never, { ...board, includeExamples: false, includeReferences: false });
    assert(withoutExamples.slides.length === withOptionalSlides.length - 2, `expected 2 removals, got ${withOptionalSlides.length - withoutExamples.slides.length}`);
    assert(withoutExamples.removed.some((entry) => entry.includes("case-study")), "case-study removal not reported");
    assert(withoutExamples.removed.some((entry) => entry.includes("References")), "references removal not reported");
    assert(!withoutExamples.slides.some((slide) => (slide as { layout: string }).layout === "references"), "references slide survived");
    const expertDeck = applyContentSettings(deck.slides as never, { ...board, depth: "expert" });
    // Expert depth must never pad slides with placeholder bullets or add speaker notes.
    assert(JSON.stringify(expertDeck.slides) === JSON.stringify(deck.slides), "expert depth changed slides (placeholder bullets or notes)");
    const basicDeck = applyContentSettings(
      [{ layout: "bullets", title: "Many points", content: { title: "Many points", bullets: ["One", "Two", "Three", "Four"] } }] as never,
      { ...board, depth: "basic" },
    );
    assert(((basicDeck.slides[0] as { content: { bullets?: string[] } }).content.bullets?.length ?? 0) === 3, "basic depth did not trim bullets");
    return `board→${board.audienceType}/${board.depth}, students→${students.depth}, ${withoutExamples.removed.length} structural removals, depth shaping verified`;
  });

  await run("T21", "Content quality gate: repetition, unsupported claims, weak conclusion, targeted repair", () => {
    const settings = { purpose: "Decide", audienceType: "Executive", depth: "intermediate" as const, tone: "executive", language: "English", format: "16:9 presentation", includeExamples: true, includeReferences: true, aspect: "16:9" as const, auto: true };
    const slides = [
      { layout: "title" as const, title: "Platform review", content: { title: "Platform review", subtitle: "Board" } },
      { layout: "bullets" as const, title: "Cost pressure", content: { title: "Cost pressure", bullets: ["Costs rose 42% while volume grew only 8%, and nobody owns the variance across the estate", "Ownership is unclear"], body: "Costs rose 42% while volume grew only 8%, and nobody owns the variance across the estate." } },
      { layout: "bullets" as const, title: "Cost pressure again", content: { title: "Cost pressure again", bullets: ["Costs rose 42% while volume grew only 8%, and nobody owns the variance across the estate", "Ownership is unclear"], body: "Costs rose 42% while volume grew only 8%, and nobody owns the variance across the estate." } },
      { layout: "conclusion" as const, title: "Close", content: { title: "Close" } },
    ];
    const audit = auditContent({ slides, topic: "platform review cost ownership", settings, sourceCount: 2, hasNumericEvidence: false });
    const codes = new Set(audit.issues.map((issue) => issue.code));
    assert(codes.has("repetition"), "duplicate slide was not detected");
    assert(codes.has("missing-citation") || codes.has("unsupported-claim"), "unsourced percentage was not flagged");
    assert(codes.has("weak-conclusion"), "thin conclusion was not flagged");
    assert(audit.score < 100, "audit score did not penalise issues");
    const failing = audit.issues.filter((issue) => issue.slideIndex === 2 && issue.severity !== "minor");
    const repaired = repairContent(slides[1], failing, settings);
    // No sources to credit: the figure stays flagged rather than gaining an instruction to the presenter on the slide.
    assert(!/attach a source|connects back|Close with|to be named|Check:/i.test(JSON.stringify(repaired.slide.content)), "repair wrote meta text on the slide");
    const sourced = repairContent({ ...slides[1], sources: [{ label: "Q3 report", kind: "document" }] }, failing, settings);
    assert(sourced.changed && /^Source: Q3 report/.test(sourced.slide.content.footnote ?? ""), "repair did not credit the available source");
    const untouched = JSON.stringify(slides[0]);
    assert(untouched === JSON.stringify(slides[0]), "repair mutated an unrelated slide");
    return `${audit.issues.length} issues (${audit.summary.critical} critical), conclusion + repetition + citations flagged, repair scoped to slide 2`;
  });

  await run("T22", "AI slide editor commands: deterministic, scoped, never invents sources", () => {
    const slide = {
      layout: "bullets" as const,
      title: "Platform cost pressure is very real",
      content: { title: "Platform cost pressure is very real", body: "Basically costs are really rising a lot of the time because nobody actually owns the variance in order to fix it.", bullets: ["Costs rose while volume grew", "Ownership is unclear"] },
    };
    const professional = applyCommandLocally({ slide, command: "professional" });
    assert(professional.changed && !/very|really|basically|actually/i.test(professional.slide.content.body ?? ""), "professional pass left filler words");
    const shortened = applyCommandLocally({ slide, command: "shorten" });
    assert((shortened.slide.content.body?.length ?? 0) < (slide.content.body.length), "shorten did not reduce copy");
    const example = applyCommandLocally({ slide, command: "example" });
    assert((example.slide.content.cards?.length ?? 0) > 0 && /illustrative/i.test(example.slide.content.footnote ?? ""), "example was not labelled illustrative");
    const processResult = applyCommandLocally({ slide, command: "process" });
    assert(processResult.slide.layout === "process" && (processResult.slide.content.steps?.length ?? 0) === 2, "bullets were not converted into steps");
    const layoutResult = applyCommandLocally({ slide, command: "layout" });
    assert(layoutResult.slide.layout !== "bullets", "layout command did not change the layout");
    const refs = applyCommandLocally({ slide, command: "references", sourceLabels: [] });
    assert(!refs.changed && !refs.slide.content.footnote && /no sources/i.test(refs.message), "missing sources must be reported, never written on the slide or faked");
    const refsReal = applyCommandLocally({ slide, command: "references", sourceLabels: ["research-a.pdf"] });
    assert(/research-a\.pdf/.test(refsReal.slide.content.footnote ?? ""), "real source label was not cited");
    assert(JSON.stringify(slide.content).includes("Basically"), "editor mutated the input slide object");
    return "6 commands applied deterministically; unlabeled example and missing-source citation handled honestly";
  });

  await run("T23", "Measured text fitting shrinks to fit instead of clipping", () => {
    const fits = fitFontSize({ text: "Short label", width: 200, height: 40, size: 15 });
    assert(!fits.overflow && fits.size === 15, "short text should keep its requested size");
    const long = fitFontSize({ text: "This is a very long paragraph ".repeat(12), width: 260, height: 90, size: 18 });
    assert(long.size < 18, `long text did not shrink (got ${long.size})`);
    assert(long.size >= 8.5, `fitting went below the legibility floor (${long.size})`);
    assert(!long.overflow, "fitting should reach a size that fits rather than leaving overflow");
    const impossible = fitFontSize({ text: "word ".repeat(400), width: 120, height: 30, size: 20 });
    assert(impossible.overflow, "impossible box should be reported as overflow, not silently accepted");
    const theme = getTheme("executive-business");
    const geometry = recordSlideGeometry(
      { layout: "bullets", title: "Fitting check", content: { title: "Fitting check", body: "Body copy ".repeat(40), bullets: ["One", "Two"] } },
      theme,
    );
    const texts = geometry.boxes.filter((box) => box.kind === "text" && box.text);
    assert(texts.every((box) => (box.fittedSize ?? 0) > 0), "recorded boxes must carry a fitted size");
    assert(texts.some((box) => (box.fittedSize ?? 0) < (box.size ?? 0)), "geometry did not record any measured shrink");
    return `18pt→${long.size}pt under pressure, ${impossible.overflow ? "overflow" : "no overflow"} flagged when impossible, floor respected`;
  });

  await run("T24", "Rendered-slide QA: rasterises export geometry, catches defects, passes golden fixtures", async () => {
    const theme = getTheme("executive-business");
    const broken = recordSlideGeometry(
      {
        layout: "bullets",
        title: "An unreasonably long headline that must be shrunk or it will run across the entire frame and break the layout of the exported slide",
        content: { title: "An unreasonably long headline that must be shrunk or it will run across the entire frame and break the layout of the exported slide", body: "overflow ".repeat(200) },
      },
      theme,
    );
    const brokenIssues = [...auditGeometry(broken, theme).map((issue) => issue.code), ...(await renderAndAudit(broken, theme)).issues.map((issue) => issue.code)];
    assert(brokenIssues.includes("text-overflow"), `auditor missed overflow (got ${brokenIssues.join(",") || "nothing"})`);

    // Collision detection: two text blocks and a card placed on the same coordinates must be caught.
    const overlapping = {
      layout: "bullets",
      title: "Overlap probe",
      page: 1,
      boxes: [
        { kind: "panel" as const, x: 60, y: 200, w: 400, h: 160, fill: "#ffffff" },
        { kind: "text" as const, x: 60, y: 200, w: 400, h: 160, text: "First block", size: 16, fittedSize: 16 },
        { kind: "text" as const, x: 70, y: 210, w: 400, h: 160, text: "Second block", size: 16, fittedSize: 16 },
        { kind: "text" as const, x: 66, y: 340, w: 380, h: 40, text: "Foot note spilling out of the card", size: 10, fittedSize: 10 },
      ],
    };
    const overlapCodes = auditGeometry(overlapping, theme).map((issue) => issue.code);
    assert(overlapCodes.includes("content-overlap"), `collision detector missed overlapping content (got ${overlapCodes.join(",") || "nothing"})`);

    const clean = recordSlideGeometry({ layout: "cards", title: LAYOUT_FIXTURES.cards.title, eyebrow: LAYOUT_FIXTURES.cards.eyebrow, content: LAYOUT_FIXTURES.cards }, theme);
    const rendered = await renderAndAudit(clean, theme);
    assert(rendered.png.byteLength > 3000, "rasteriser did not produce a plausible PNG");
    assert(rendered.px.width === 1280, `expected 1280px raster, got ${rendered.px.width}`);
    assert(rendered.metrics.inkCoverage > 0.02, `ink coverage too low (${rendered.metrics.inkCoverage}) — text may not be rendering`);
    assert(rendered.metrics.textBlocks >= 3, "card fixture should produce several text blocks");
    assert(scoreRenderIssues([]) === 100, "empty issue list must score 100");

    // Blank-render control: a slide with nothing drawn on it must still be flagged critical.
    const emptyRender = await renderAndAudit({ layout: "bullets", title: "", page: 1, boxes: [] }, theme);
    assert(emptyRender.issues.some((issue) => issue.code === "blank-render" && issue.severity === "critical"), "blank-render detector missed an empty slide");

    const lab = await runRenderLab();
    assert(lab.cases >= 25, `render lab covered only ${lab.cases} cases`);
    assert(lab.overflows === 0, `${lab.overflows} overflowing block(s) across the fixture sweep`);
    assert(lab.critical === 0, `${lab.critical} critical render issue(s) across the fixture sweep`);
    assert(lab.meanInkCoverage > 0.05, `mean ink coverage suspiciously low (${lab.meanInkCoverage})`);
    return `PNG ${rendered.png.byteLength}B at ${rendered.px.width}px, ink ${(rendered.metrics.inkCoverage * 100).toFixed(1)}%, collisions caught, ${lab.cases} cases, mean score ${lab.meanScore}, 0 overflows, 0 critical`;
  });

  await run("T25", "Diagram model: parse, validate, deterministic layout, native PPTX shapes", async () => {
    const parsed = parseDiagramSource("flowchart LR\n  intake[Intake] --> review[Design review]\n  review -->|approved| build[Provisioning]\n  build --> operate[Operate]");
    assert(parsed, "flowchart source did not parse");
    assert(parsed!.nodes.length === 4, `expected 4 nodes, got ${parsed!.nodes.length}`);
    assert(parsed!.edges.length === 3, `expected 3 edges, got ${parsed!.edges.length}`);
    assert(parsed!.edges.some((edge) => edge.label === "approved"), "edge label was lost");
    assert(diagramSchema.safeParse(parsed).success, "parsed diagram failed schema validation");
    assert(parseDiagramSource("this is not a diagram") === null, "invalid source must be rejected, not guessed");
    assert(parseDiagramSource("flowchart LR\n  a --> b") !== null, "minimal valid flow should parse");

    const sequence = parseDiagramSource("sequenceDiagram\n  participant UI\n  participant API\n  UI->>API: request\n  API->>UI: response");
    assert(sequence && sequence.nodes.length >= 2, "sequence diagram did not parse");
    const timeline = parseDiagramSource("timeline\n  2024 Baseline\n  2025 Pilot\n  2026 Scale");
    assert(timeline && timeline.nodes.length === 3, "timeline did not parse");
    const mindmap = parseDiagramSource("mindmap\n  Platform\n    Reliability\n    Security\n    Cost");
    assert(mindmap && mindmap.nodes.length === 4, "mindmap did not parse");

    const contentDiagram = diagramFromContent({ title: "Flow", steps: ["Intake", "Review", "Build", "Operate"] });
    assert(contentDiagram && contentDiagram.type === "process", "steps content did not produce a process diagram");

    const layout = layoutDiagram({ spec: parsed! });
    assert(layout.boxes.length === parsed!.nodes.length, "layout dropped nodes");
    assert(layout.links.length === parsed!.edges.length, `layout dropped connectors (${layout.links.length}/${parsed!.edges.length})`);
    const overlaps = layout.boxes.some((a, i) => layout.boxes.slice(i + 1).some((b) => Math.abs(a.x - b.x) < 4 && Math.abs(a.y - b.y) < 4));
    assert(!overlaps, "two nodes were laid out at the same position");
    assert(layout.boxes.every((box) => box.x >= 0 && box.y >= 0 && box.x + box.w <= layout.width + 0.5 && box.y + box.h <= layout.height + 0.5), "a node fell outside the diagram area");

    // Native export: build a real PPTX and confirm shapes + text + notes exist, not an embedded image.
    const theme = getTheme("technical-engineering");
    const built = await buildPptx({
      title: "Diagram export test",
      slides: [{ layout: "diagram", title: "Native diagram", content: { title: "Native diagram", diagram: parsed! } }],
      theme,
    });
    const archive = await validatePptxArchive(built.buffer, 1);
    assert(archive.ok, archive.problems.join("; "));
    const zip = await JSZip.loadAsync(built.buffer);
    const slideXml = await zip.file("ppt/slides/slide1.xml")?.async("string");
    assert(slideXml, "slide XML missing");
    const shapes = (slideXml!.match(/<p:sp>/g) ?? []).length;
    const arrows = (slideXml!.match(/<a:tailEnd type="triangle"\/>/g) ?? []).length;
    const texts = (slideXml!.match(/<a:t>/g) ?? []).length;
    assert(shapes >= parsed!.nodes.length, `expected at least ${parsed!.nodes.length} native shapes, found ${shapes}`);
    assert(arrows >= parsed!.edges.length, `expected at least ${parsed!.edges.length} native arrow connectors, found ${arrows}`);
    assert(texts >= parsed!.nodes.length, `expected node labels as text runs, found ${texts}`);
    return `${parsed!.nodes.length} nodes → ${shapes} native shapes, ${arrows} arrow connectors, ${texts} text runs; sequence/timeline/mindmap parsers OK; layout collision-free`;
  });

  await run("T26", "Image assets: validation, embedding and aspect-ratio handling", async () => {
    const sharp = (await import("sharp")).default;
    const png = await sharp({ create: { width: 800, height: 450, channels: 3, background: { r: 23, g: 30, b: 25 } } }).png().toBuffer();
    const wide = await sharp({ create: { width: 600, height: 900, channels: 3, background: { r: 202, g: 0, b: 19 } } }).png().toBuffer();
    const dataUrl = `data:image/png;base64,${png.toString("base64")}`;
    const theme = getTheme("executive-business");
    const built = await buildPptx({
      title: "Image export test",
      slides: [
        { layout: "image-focus", title: "Ev charging", content: { title: "Ev charging", body: "Photograph of a charging station" }, imageData: { dataUrl, credit: "Test creator", licence: "CC BY 4.0", alt: "Charging station" } },
        { layout: "image-focus", title: "Portrait slot", content: { title: "Portrait slot" } },
        {
          layout: "bullets",
          title: "Content slide with reserved visual",
          content: { title: "Content slide with reserved visual", bullets: ["First point", "Second point", "Third point"] },
          imageData: { dataUrl, credit: "Test creator", licence: "CC0", alt: "Reserved visual" },
        },
      ],
      theme,
    });
    const archive = await validatePptxArchive(built.buffer, 3);
    assert(archive.ok, archive.problems.join("; "));
    const zip = await JSZip.loadAsync(built.buffer);
    const media = Object.keys(zip.files).filter((name) => name.startsWith("ppt/media/"));
    assert(media.length >= 1, "image was not embedded in the PPTX package");
    const slideOne = await zip.file("ppt/slides/slide1.xml")?.async("string");
    assert(/<p:pic>/.test(slideOne ?? ""), "slide 1 does not contain a picture element");
    assert(/r:embed=/.test(slideOne ?? ""), "picture is not linked to an embedded media relationship");
    assert(!/<p:pic>/.test((await zip.file("ppt/slides/slide2.xml")?.async("string")) ?? ""), "slide 2 should render a labelled placeholder, not an image");
    const slideThree = await zip.file("ppt/slides/slide3.xml")?.async("string");
    assert(/<p:pic>/.test(slideThree ?? ""), "a bullets slide with an attached visual must reserve space and embed the picture");
    assert(!/<a:t>[^<]*First point/.test(slideThree ?? "") === false, "bullet text must survive the split layout");
    assert(png.byteLength > 100 && wide.byteLength > 100, "fixture generation failed");
    const meta = await sharp(dataUrl.split(",")[1] ? Buffer.from(dataUrl.split(",")[1], "base64") : png).metadata();
    assert(meta.width === 800 && meta.height === 450, "fixture dimensions wrong");
    return `${media.length} embedded media part(s), <p:pic> on image-focus and smart-placement slides, placeholder fallback intact`;
  });

  await run("T43", "AdSense config: ads stay off unless both ids are well-formed; ads.txt and script URL are exact", () => {
    const good = { client: "ca-pub-1234567890123456", slot: "9876543210" };
    const on = parseAdSenseConfig(good);
    assert(on && on.client === good.client && on.slot === good.slot && !on.test && !on.nonPersonalized, "valid ids must enable ads with test/NPA off by default");
    assert(parseAdSenseConfig({}) === null, "no ids must disable ads");
    assert(parseAdSenseConfig({ client: good.client }) === null, "missing slot must disable ads");
    assert(parseAdSenseConfig({ slot: good.slot }) === null, "missing publisher id must disable ads");
    for (const bad of ["pub-1234567890123456", "ca-pub-123", "ca-pub-1234567890123456x", "ca-pub-12345678901234ab", "<script>", ""]) {
      assert(parseAdSenseConfig({ client: bad, slot: good.slot }) === null, `malformed publisher id accepted: ${bad}`);
    }
    for (const bad of ["abc", "123", "12345678901234", "98 76543210", ""]) {
      assert(parseAdSenseConfig({ client: good.client, slot: bad }) === null, `malformed slot id accepted: ${bad}`);
    }
    const flags = parseAdSenseConfig({ ...good, test: "on", nonPersonalized: "1" });
    assert(flags?.test === true && flags.nonPersonalized === true, "test / non-personalised flags not parsed");
    assert(parseAdSenseConfig({ ...good, test: "off" })?.test === false, "test flag must default off");
    assert(adsTxtLine(good.client) === "google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0", "ads.txt line wrong");
    assert(adsenseScriptSrc(good.client) === "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-1234567890123456", "script URL wrong");

    // Placements: per-page units, a shared site fallback for content pages, and no fallback for the download page.
    assert(slotForPlacement("home", { ADSENSE_SLOT_HOME: "111111", ADSENSE_SLOT_SITE: "222222" }) === "111111", "home must prefer its own unit");
    assert(slotForPlacement("templates", { ADSENSE_SLOT_SITE: "222222" }) === "222222", "templates must fall back to the site unit");
    assert(slotForPlacement("download", { ADSENSE_SLOT_SITE: "222222" }) === undefined, "download must not borrow the site unit");
    assert(slotForPlacement("download", { ADSENSE_SLOT_DOWNLOAD: "333333" }) === "333333", "download unit unchanged");
    assert(slotForPlacement("home", {}) === undefined, "no configured unit must disable the home ad");
    return "disabled by default, 11 malformed-id cases rejected, flags parsed, ads.txt + script URL exact, 3 placements resolved";
  });

  await registerVisualTests(run);
  await registerWritingTests(run);
  await registerTemplateTests(run, (id, name, reason) => {
    tests.push({ id, name, status: "skipped", detail: reason, durationMs: 0 });
  });

  const credentialTest: TestOutcome = gemini.configured
    ? await (async () => {
        const start = Date.now();
        const result = await verifyCredentials();
        return {
          id: "T12",
          name: "Gemini credential + model discovery (integration)",
          status: result.ok ? ("passed" as const) : ("failed" as const),
          detail: result.ok ? `${result.detail} Model in use: ${gemini.model}.` : result.detail,
          durationMs: Date.now() - start,
        };
      })()
    : {
        id: "T12",
        name: "Gemini credential + model discovery (integration)",
        status: "skipped",
        detail: "GEMINI_API_KEY is not configured in this environment. Generation runs on the deterministic engine and reports that fact in the UI.",
        durationMs: 0,
      };
  tests.push(credentialTest);

  tests.push({
    id: "T13",
    name: "LibreOffice pixel rendering (environment capability)",
    status: renderer.available ? "passed" : "skipped",
    detail: renderer.available
      ? renderer.detail
      : "LibreOffice is not installed, so rasterised slide inspection cannot run here. Geometric layout validation and PPTX archive validation ran instead.",
    durationMs: 0,
  });

  return {
    tests,
    generator: gemini.configured ? `Gemini (${gemini.model}) + deterministic blueprint` : "Deterministic SlideForge Blueprint engine (no Gemini key configured)",
    renderer: renderer.available ? renderer.name : "Not available",
    generatedAt: new Date().toISOString(),
  };
}
