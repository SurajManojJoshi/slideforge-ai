import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { assets, exportsTable, projects, revisions, runs, slides } from "@/db/schema";
import { buildBlueprint, creditFor } from "@/lib/generate/blueprint";
import { mapSlideText } from "@/lib/generate/consistency";
import { pointsFor } from "@/lib/generate/summarize";
import { applyApprovedOutline } from "@/lib/generate/outline";
import { extractEvidence, sharesKeyword } from "@/lib/generate/evidence";
import { resolveTheme } from "@/lib/resolve-theme";
import { getSourceDocuments, snapshotProject } from "@/lib/repo";
import { detectRenderer, LIMITS, getGeminiConfig } from "@/lib/capabilities";
import { buildPptx, type BuildSlide } from "@/lib/pptx/build";
import { tagBuiltDeck } from "@/lib/pptx/enhance";
import { validatePptxArchive } from "@/lib/pptx/validate";
import { matrixSummary } from "@/lib/pptx/matrix";
import { verifyAndRepair } from "@/lib/pptx/matrix-repair";
import { buildValidation, repairSlide, reviewDeck, type ReviewableSlide } from "@/lib/validation/review";
import { writeDeckCopy, writeSingleSlide, describeAiError } from "@/lib/ai/deck-writer";
import { analyzeIntent, applyContentSettings } from "@/lib/generate/intent";
import { auditContent, repairContent } from "@/lib/generate/quality";
import { buildCoverageReport, buildSections } from "@/lib/context/retrieve";
import type { GenerationSettings, LayoutId, OutlineItem, PresentationValidation, SlideContent, SlideDraft, ValidationIssue } from "@/lib/types";
import { LAYOUT_MAP } from "@/lib/layouts";
import { slugify } from "@/lib/text";
import { hydrateDiagramImages } from "@/lib/visuals/diagram-image";
import { ensureResearch, type ResearchOutcome } from "@/lib/generate/research-store";
import { buildBackgroundDataMap, buildImageDataMap } from "@/lib/visuals/image-export";
import { directDeck, type DirectorChange } from "@/lib/design/director";

export type PipelineResult = {
  projectId: string;
  engine: string;
  model: string | null;
  slideCount: number;
  qualityScore: number;
  validation: PresentationValidation;
  exportId: string;
  warnings: string[];
  aiMessage: string | null;
};

type RunEntry = {
  agent: string;
  stage: string;
  status: "complete" | "failed" | "skipped";
  message: string;
  durationMs: number;
  detail?: Record<string, unknown>;
};

const BODY_FIELDS = ["body", "bullets", "columns", "cards", "timeline", "steps", "tiers", "hierarchy", "chart", "table", "metrics", "quote", "code", "formula", "findings", "comparison"] as const;
const hasBody = (content: SlideContent) => BODY_FIELDS.some((field) => (Array.isArray(content[field]) ? (content[field] as unknown[]).length > 0 : Boolean(content[field])));

function toReviewable(slide: SlideDraft): ReviewableSlide {
  return {
    layout: slide.layout,
    title: slide.title,
    content: slide.content,
    sources: slide.sources,
  };
}

export async function runPipeline(input: {
  projectId: string;
  mode?: "full" | "slides";
  slideIds?: string[];
  approvedOutline?: OutlineItem[] | null;
}): Promise<PipelineResult> {
  const mode = input.mode ?? "full";
  const [project] = await db.select().from(projects).where(eq(projects.id, input.projectId)).limit(1);
  if (!project) throw new Error("Project not found");

  const startedAt = Date.now();
  const entries: RunEntry[] = [];
  const warnings: string[] = [];
  const theme = resolveTheme(project);

  await db
    .update(projects)
    .set({ status: "generating", stage: "brief", updatedAt: new Date() })
    .where(eq(projects.id, project.id));

  const stageStart = () => Date.now();
  const pushRun = (entry: RunEntry) => entries.push(entry);

  const settings: GenerationSettings = {
    purpose: project.purpose,
    audienceType: project.audience,
    depth: "intermediate" as const,
    tone: project.tone,
    language: "English",
    format: "16:9 presentation",
    includeExamples: true,
    includeReferences: true,
    aspect: "16:9",
    auto: true,
    ...(project.settings ?? {}),
  };

  // 0. Topic research (optional, free, attributed) — stored as a normal source document so it is reused and removable.
  let research: ResearchOutcome = { status: "skipped", message: "Targeted regeneration reuses the existing sources." };
  if (mode === "full") {
    const researchStart = stageStart();
    research = await ensureResearch({ projectId: project.id, topic: project.topic, audience: project.audience, purpose: project.purpose, settings: settings as never }).catch((error) => ({
      status: "failed" as const,
      message: `Research could not run (${error instanceof Error ? error.message : "error"}); the deck was built from your sources.`,
    }));
    pushRun({
      agent: "Research Assistant",
      stage: "research",
      status: research.status === "failed" ? "failed" : research.status === "skipped" ? "skipped" : "complete",
      message: research.message,
      durationMs: Date.now() - researchStart,
      detail: { status: research.status, title: research.title ?? null, url: research.url ?? null },
    });
    if (research.status === "failed") warnings.push(research.message);
    // Research corrected a misspelt topic (and saved it): every later step writes about the corrected subject.
    if (research.topic) project.topic = research.topic;
  }

  // 1. Intent Analyst — deterministic brief from explicit user inputs + source inventory.
  const documents = await getSourceDocuments(project.id);
  const sourceInventory = {
    documents: documents.length,
    chunks: documents.reduce((total, document) => total + document.chunks.length, 0),
    numericSeries: documents.reduce((total, document) => total + document.numericSeries.length, 0),
  };
  const briefStart = stageStart();
  const blueprint = buildBlueprint({
    topic: project.topic,
    audience: project.audience,
    purpose: project.purpose,
    tone: project.tone,
    slideTarget: project.slideTarget,
    documents,
    language: settings.language,
    autoLanguage: settings.auto,
    audienceStyle: settings.audienceStyle ?? "auto",
    autoSlideCount: Boolean(settings.autoSlideCount) && !input.approvedOutline?.length,
    depth: settings.depth,
    includeExamples: settings.includeExamples,
    rebuild: Boolean(settings.rebuild),
  });
  warnings.push(...blueprint.warnings.filter((warning) => !warning.startsWith("No source documents")));
  const slideCount = blueprint.slideCount ?? project.slideTarget;
  pushRun({
    agent: "Intent Analyst",
    stage: "brief",
    status: "complete",
    message: `Brief locked: ${slideCount} slides for ${project.audience}; domain framing “${blueprint.domain}”. ${blueprint.understanding?.reasons.join(" ") ?? ""}${blueprint.slideCountReason ? ` Slide count: ${blueprint.slideCountReason}` : ""}`.trim(),
    durationMs: Date.now() - briefStart,
    detail: { audience: project.audience, purpose: project.purpose, tone: project.tone, understanding: blueprint.understanding ?? null, slideCountReason: blueprint.slideCountReason ?? null },
  });

  // 2. Research Analyst — real extraction only. No live web access is claimed.
  const evidenceStart = stageStart();
  const evidence = extractEvidence({ topic: project.topic, documents });
  pushRun({
    agent: "Research Analyst",
    stage: "evidence",
    status: "complete",
    message: documents.length
      ? `${sourceInventory.chunks} source chunk(s) scanned; ${evidence.facts.length} relevant extract(s), ${evidence.series.length} numeric series, ${evidence.conflicts.length} conflict(s). Live web research was not used.`
      : "No source documents attached. Facts, quotations and citations are withheld rather than fabricated.",
    durationMs: Date.now() - evidenceStart,
    detail: { ...sourceInventory, conflicts: evidence.conflicts.length },
  });

  // 2b. Outline approval — a human-edited outline overrides the planned narrative order.
  const approved = input.approvedOutline?.length ? input.approvedOutline : null;
  // Slides the person wrote into the outline keep the layout they chose (the layout director leaves them alone). A plain
  // list is the default, not a choice: pinned, four added slides in a row were all bullets (2026-12-11).
  const authoredKeys = new Set<string>();
  const plannedTitles = new Map(blueprint.slides.map((slide, index) => [slide.key ?? `slide-${index}`, slide.title]));
  if (approved) {
    const plannedKeys = new Set(blueprint.slides.map((slide, index) => slide.key ?? `slide-${index}`));
    for (const item of approved) if (!plannedKeys.has(item.key) && item.layout !== "bullets") authoredKeys.add(item.key);
    const applied = applyApprovedOutline(blueprint, approved);
    blueprint.slides = applied.slides;
    blueprint.narrative = applied.slides.map((slide) => `${slide.layout}: ${slide.title}`);
    pushRun({
      agent: "Outline Approver",
      stage: "outline-approval",
      status: "complete",
      message: `Applied the approved ${approved.length}-slide outline: ${applied.renamed} retitled, ${applied.added} authored, ${applied.dropped} removed before generation.`,
      durationMs: 0,
      detail: { approved: approved.length, ...applied, slides: applied.slides.map((slide) => slide.title) },
    });
  }

  // 3. Storyline Architect — deterministic structure guarantees a coherent, varied narrative.
  const outlineStart = stageStart();
  const ARC_LABEL: Record<string, string> = {
    decision: "business decision storyline (context → response → evidence → ask)",
    technical: "technical storyline (context → architecture → how it works → trade-offs)",
    explainer: "teaching storyline (why it matters → what it is → how it works → examples → takeaways → quiz)",
    teacher: "lesson storyline (why it matters → what it is → key ideas → examples → takeaways → check your understanding)",
    pitch: "investor pitch storyline (problem → solution → market → business → ask)",
    rebuild: "rebuild of your file (its own slides and headings, in its order)",
    paper: "research-paper talk (background → contributions → approach → results → future work, sentences retrieved per topic)",
  };
  pushRun({
    agent: "Storyline Architect",
    stage: "outline",
    status: "complete",
    message: `${blueprint.slides.length} slides planned across ${new Set(blueprint.slides.map((slide) => slide.layout)).size} distinct layouts using the ${ARC_LABEL[blueprint.arc ?? "decision"]}.${blueprint.repeatsRemoved ? ` ${blueprint.repeatsRemoved} repeated point(s) removed.` : ""}${blueprint.knowledge?.richness ? ` ${blueprint.knowledge.richness} usable facts, examples and concepts summarised from ${blueprint.knowledge.sources.length} source(s).` : ""}`,
    durationMs: Date.now() - outlineStart,
    detail: { narrative: blueprint.narrative.slice(0, 24), arc: blueprint.arc ?? "decision", knowledge: blueprint.knowledge ?? null },
  });

  // 3b. Content engine — resolve settings, apply them, then gate the writing.
  const intent = analyzeIntent({
    topic: project.topic,
    audience: project.audience,
    purpose: project.purpose,
    tone: project.tone,
    slideTarget: slideCount,
    settings,
    documentCount: documents.length,
  });
  const applied = applyContentSettings(
    blueprint.slides.map((slide) => ({
      ...slide,
      content: slide.content as unknown as Record<string, unknown>,
      slidePurpose: slide.layout === "title" ? "title" : slide.layout === "conclusion" ? "conclusion" : slide.layout === "references" ? "references" : slide.layout === "chart" ? "data" : slide.layout === "case-study" ? "case-study" : slide.layout === "process" ? "process" : slide.layout === "table" ? "comparison" : "generic",
    })),
    intent,
  );
  blueprint.slides = applied.slides as unknown as SlideDraft[];
  warnings.push(...applied.warnings);
  pushRun({
    agent: "Content Engine",
    stage: "intent",
    status: "complete",
    message: `Resolved brief: ${intent.slideCount} slides, ${intent.audienceType} audience, ${intent.depth} depth, ${intent.language}, examples ${intent.includeExamples ? "on" : "off"}, references ${intent.includeReferences ? "on" : "off"}. ${applied.removed.length ? `Adjusted structure: ${applied.removed.join("; ")}.` : ""}`,
    durationMs: 0,
    detail: { intent, removed: applied.removed, adjusted: applied.adjusted },
  });

  // 4. Content Writer — optional Gemini rewrite over the fixed structure.
  const contentStart = stageStart();
  let drafts: SlideDraft[] = blueprint.slides;
  let deckTitle = blueprint.title;
  let engine = "blueprint";
  let model: string | null = null;
  let aiMessage: string | null = null;

  if (mode === "full") {
    const config = getGeminiConfig();
    // A deck made from the person's own document keeps their wording: the AI never rewrites uploaded content.
    // Topic research is stored as a "web" document too, but that is evidence for the writer, not the person's wording.
    const uploads = documents.filter((document) => document.meta?.sourceType !== "web");
    if (config.configured && !uploads.length) {
      try {
        const written = await writeDeckCopy({
          blueprint,
          evidence,
          audience: project.audience,
          purpose: project.purpose,
          tone: project.tone,
        });
        if (written) {
          drafts = written.slides;
          deckTitle = written.title;
          engine = "gemini";
          model = written.meta.model;
          pushRun({
            agent: "Content Writer",
            stage: "content",
            status: "complete",
            message: `AI writer (${model}) rewrote copy for ${written.meta.rewrote} slides in ${(written.meta.latencyMs / 1000).toFixed(1)}s. Structure, layouts and evidence mapping preserved.${written.meta.failed ? ` Some slides kept their built-in copy: ${written.meta.failed}` : ""}`,
            durationMs: Date.now() - contentStart,
            detail: { model, latencyMs: written.meta.latencyMs },
          });
        }
      } catch (error) {
        aiMessage = describeAiError(error);
        warnings.push(aiMessage);
        pushRun({
          agent: "Content Writer",
          stage: "content",
          status: "failed",
          message: `${aiMessage} Deterministic blueprint copy retained; nothing fabricated or hidden.`,
          durationMs: Date.now() - contentStart,
        });
      }
    } else {
      pushRun({
        agent: "Content Writer",
        stage: "content",
        status: "skipped",
        message: uploads.length
          ? "The deck follows the uploaded document, so its own wording was kept (the AI writer does not rewrite documents)."
          : "No AI key is configured (GEMINI_API_KEYS, GROQ_API_KEY, OPENROUTER_API_KEY or AI_COMPAT_*), so the built-in engine wrote the copy.",
        durationMs: Date.now() - contentStart,
      });
    }
  } else {
    pushRun({
      agent: "Content Writer",
      stage: "content",
      status: "skipped",
      message: "Targeted regeneration only — untouched slides were preserved.",
      durationMs: Date.now() - contentStart,
    });
  }

  // 4b. A slide still without a body (no AI writer, or one added or renamed in the outline) takes the source sentences
  // that name its subject, so no slide ships as a bare title. Before the layout director, which lays them out.
  // Without a writer, cards planned for another subject also give way when the sources say enough about the new one:
  // "Examples" renamed "Machine learning" kept cards on bioenergy trade-offs and game theory (2026-12-11).
  if (mode === "full") {
    const filled: string[] = [];
    for (const [index, slide] of drafts.entries()) {
      const planned = slide.key ? plannedTitles.get(slide.key) : undefined;
      const stale = engine !== "gemini" && Boolean(slide.content.cards?.length || slide.content.columns?.length) && planned !== undefined && planned !== slide.title && !sharesKeyword(planned, slide.title);
      // A Q&A slide is the floor's, never source sentences ("In Proceedings of the Workshop on…" closed a paper talk).
      // Nor is a Sources slide or an agenda: titled "Sources", it took "The source of electrons for photosynthesis is
      // water" and every other sentence with the word in it (review 2026-12-13).
      if (["title", "qa", "references", "agenda"].includes(slide.layout) || (hasBody(slide.content) && !stale)) continue;
      const said: string[] = [];
      drafts.forEach((other, i) => i !== index && mapSlideText(other, (text) => (said.push(text), text)));
      const points = pointsFor(documents, slide.title, project.topic, said);
      if (points.length < (stale ? 3 : 2)) continue;
      const kind = (source: string) => (documents.find((document) => document.filename === source)?.meta?.sourceType === "web" ? ("web" as const) : ("document" as const));
      const { cards: _cards, columns: _columns, ...kept } = slide.content;
      drafts[index] = {
        ...slide,
        // A list the layout director lays out again from what it now says.
        layout: stale ? "bullets" : slide.layout,
        content: { ...(stale ? kept : slide.content), bullets: points.map((point) => point.text), footnote: stale ? creditFor(points) : (slide.content.footnote ?? creditFor(points)) },
        sources: points.map((point) => ({ label: point.source, kind: kind(point.source), locator: point.locator })),
      };
      filled.push(slide.title);
    }
    if (filled.length) pushRun({ agent: "Content Writer", stage: "content", status: "complete", message: `Filled ${filled.length} slide(s) nobody wrote from the source sentences about their subject: ${filled.join(", ")}.`, durationMs: 0 });
  }

  // 5. Visual Designer — content-aware layout direction for the whole deck, then the theme.
  const designStart = stageStart();
  let directionNote = "";
  let directionChanges: DirectorChange[] = [];
  if (mode === "full") {
    const direction = directDeck(drafts, {
      theme,
      faithful: Boolean(settings.rebuild),
      pinned: drafts.map((slide) => Boolean(slide.key && authoredKeys.has(slide.key))),
      salt: deckTitle,
    });
    drafts = direction.slides;
    directionChanges = direction.changes;
    directionNote = direction.changes.length
      ? `Layout director re-laid out ${direction.changes.length} slide(s) from their content (${direction.before} → ${direction.after} distinct layouts${direction.repeats ? "" : ", no layout repeated on consecutive slides"}). `
      : "Layout director kept the planned layouts (already varied and suited to the content). ";
  }
  const layoutCoverage = new Set(drafts.map((slide) => slide.layout)).size;
  pushRun({
    agent: "Visual Designer",
    stage: "design",
    status: "complete",
    message: `${directionNote}Theme “${theme.name}” applied with ${layoutCoverage} layout archetypes; margins ${theme.spacing.margin}px, accent ${theme.colors.accent}.`,
    durationMs: Date.now() - designStart,
    detail: {
      themeId: theme.id,
      layouts: Array.from(new Set(drafts.map((slide) => slide.layout))),
      direction: directionChanges.map((change) => ({ slide: change.index + 1, from: change.from, to: change.to, reason: change.reason })),
    },
  });

  // 6. Diagram & Data Specialist — only real numeric series become charts.
  const dataStart = stageStart();
  pushRun({
    agent: "Diagram & Data Specialist",
    stage: "data",
    status: evidence.series.length ? "complete" : "skipped",
    message: evidence.series.length
      ? `${evidence.series.length} numeric series mapped to native PowerPoint charts from uploaded data.`
      : "No numeric source data, so no chart was generated rather than inventing values.",
    durationMs: Date.now() - dataStart,
  });

  // 7 + 8. Quality Reviewer / Visual Inspector — bounded repair loop.
  const reviewStart = stageStart();
  const renderer = await detectRenderer();
  let issues: ValidationIssue[] = [];
  let repaired = 0;
  for (let attempt = 0; attempt <= LIMITS.maxRepairs; attempt += 1) {
    issues = reviewDeck(drafts.map(toReviewable), theme);
    const blocking = issues.filter((issue) => issue.severity !== "minor");
    if (blocking.length === 0 || attempt === LIMITS.maxRepairs) break;
    const affected = new Set(blocking.map((issue) => issue.slideIndex).filter(Boolean));
    let changedInPass = 0;
    drafts = drafts.map((slide, index) => {
      if (!affected.has(index + 1)) return slide;
      const repairedSlide = repairSlide(toReviewable(slide));
      if (!repairedSlide.changed) return slide;
      changedInPass += 1;
      return { ...slide, title: repairedSlide.slide.title, content: repairedSlide.slide.content };
    });
    repaired += changedInPass;
    if (changedInPass === 0) break;
  }
  const remainingCritical = issues.filter((issue) => issue.severity === "critical" && !issue.resolved);
  pushRun({
    agent: "Quality Reviewer",
    stage: "review",
    status: remainingCritical.length ? "failed" : "complete",
    message: `${issues.length} issue(s) detected; ${repaired} slide repair(s) applied across ${LIMITS.maxRepairs} bounded passes. ${remainingCritical.length} critical issue(s) remain.`,
    durationMs: Date.now() - reviewStart,
    detail: { issues: issues.slice(0, 20) },
  });
  pushRun({
    agent: "Visual Inspector",
    stage: "inspect",
    status: renderer.available ? "complete" : "skipped",
    message: renderer.available
      ? `${renderer.name} available: ${renderer.detail}`
      : `Pixel rendering unavailable — ${renderer.detail}`,
    durationMs: 0,
    detail: { renderer },
  });

  // 8b. Content quality gate — writing quality, separate from geometric layout review.
  const contentStart2 = Date.now();
  const sourceText = documents.length ? documents.map((document) => document.content).join("\n") : undefined;
  let contentAudit = auditContent({
    slides: drafts,
    topic: project.topic,
    settings,
    sourceCount: documents.length,
    hasNumericEvidence: evidence.series.length > 0,
    sourceText,
  });
  let contentRepairs = 0;
  for (let pass = 0; pass < 2; pass += 1) {
    const failing = contentAudit.issues.filter((issue) => issue.severity !== "minor");
    if (!failing.length) break;
    const bySlide = new Map<number, typeof failing>();
    for (const issue of failing) bySlide.set(issue.slideIndex, [...(bySlide.get(issue.slideIndex) ?? []), issue]);
    let changedThisPass = 0;
    drafts = drafts.map((slide, index) => {
      const issues = bySlide.get(index + 1);
      if (!issues) return slide;
      const repaired = repairContent(slide, issues, settings);
      if (repaired.changed) changedThisPass += 1;
      return repaired.slide;
    });
    contentRepairs += changedThisPass;
    contentAudit = auditContent({
      slides: drafts,
      topic: project.topic,
      settings,
      sourceCount: documents.length,
      hasNumericEvidence: evidence.series.length > 0,
      sourceText,
    });
    if (!changedThisPass) break;
  }
  issues.push(
    ...contentAudit.issues.map((issue) => ({
      code: `content-${issue.code}`,
      severity: issue.severity,
      message: `Slide ${issue.slideIndex}: ${issue.message}`,
      slideIndex: issue.slideIndex,
      fix: issue.fix,
    })),
  );
  pushRun({
    agent: "Content Quality",
    stage: "quality",
    status: contentAudit.summary.critical ? "failed" : "complete",
    message: `Content gate: ${contentAudit.summary.critical} critical, ${contentAudit.summary.major} major, ${contentAudit.summary.minor} minor issue(s) across ${contentAudit.summary.slides} slides; ${contentRepairs} slide(s) revised. Score ${contentAudit.score}/100 (writing only, not layout).`,
    durationMs: Date.now() - contentStart2,
    detail: { audit: contentAudit },
  });

  // 9. PowerPoint Engineer — build native OOXML and verify the archive independently.
  const buildStart = stageStart();
  if (mode === "full") {
    await db.delete(slides).where(eq(slides.projectId, project.id));
    if (drafts.length) {
      await db.insert(slides).values(
        drafts.map((draft, index) => ({
          projectId: project.id,
          position: index,
          layout: draft.layout,
          title: draft.title,
          eyebrow: draft.eyebrow ?? draft.content.eyebrow ?? null,
          purpose: draft.purpose ?? null,
          content: draft.content,
          sources: draft.sources ?? [],
          origin: engine === "gemini" ? "gemini" : "blueprint",
        })),
      );
    }
  } else {
    const ids = input.slideIds ?? [];
    const existing = await db.select().from(slides).where(eq(slides.projectId, project.id)).orderBy(asc(slides.position));
    for (const slideId of ids) {
      const row = existing.find((candidate) => candidate.id === slideId);
      if (!row) continue;
      const planned = drafts[Math.min(row.position, drafts.length - 1)];
      if (!planned) continue;
      // Direct the regenerated slide against the deck as it stands: every other slide is pinned, so the new layout
      // suits the content and differs from its neighbours.
      const context: SlideDraft[] = existing.map((other) =>
        other.id === row.id ? planned : { layout: other.layout as LayoutId, title: other.title, eyebrow: other.eyebrow ?? undefined, content: other.content },
      );
      const directed = directDeck(context, { theme, pinned: existing.map((other) => other.id !== row.id), salt: project.title });
      const base: SlideDraft = { ...planned, layout: directed.slides[row.position]?.layout ?? planned.layout, content: directed.slides[row.position]?.content ?? planned.content };
      let replacement: SlideDraft = base;
      if (getGeminiConfig().configured) {
        const written = await writeSingleSlide({
          deckTitle: project.title,
          audience: project.audience,
          slide: base,
          evidence,
        });
        if (written) {
          replacement = written;
          engine = "gemini";
          model = getGeminiConfig().model;
        }
      }
      await db
        .update(slides)
        .set({
          layout: replacement.layout,
          title: replacement.title,
          eyebrow: replacement.eyebrow ?? replacement.content.eyebrow ?? null,
          purpose: replacement.purpose ?? row.purpose,
          content: replacement.content,
          sources: replacement.sources ?? [],
          origin: getGeminiConfig().configured ? "gemini" : "blueprint",
          updatedAt: new Date(),
        })
        .where(eq(slides.id, slideId));
    }
  }

  const stored = await db.select().from(slides).where(eq(slides.projectId, project.id)).orderBy(asc(slides.position));
  if (!stored.length) throw new Error("No slides were produced; refusing to export an empty deck.");

  const coverage = buildCoverageReport({
    sources: documents.map((document) => ({
      sourceId: document.id ?? document.filename,
      source: document.filename,
      sections: buildSections({ headings: (document.meta?.headings as string[]) ?? [], chunks: document.chunks }),
    })),
    slideTexts: stored.map((slide, index) => ({
      index: index + 1,
      text: [slide.title, JSON.stringify(slide.content)].join(" "),
    })),
  });

  const assetRows = await db.select().from(assets).where(eq(assets.projectId, project.id));
  const assetMap = new Map(assetRows.map((row) => [row.id, row]));
  const diagramImages = await hydrateDiagramImages(stored, assetMap);
  const imageData = await buildImageDataMap(stored, assetMap);
  const backgroundData = await buildBackgroundDataMap(stored, assetMap);
  const buildSlides: (BuildSlide & { locked?: boolean })[] = stored.map((slide) => ({
    id: slide.id,
    locked: slide.locked,
    diagramImage: diagramImages.get(slide.id) ?? null,
    imageData: imageData.get(slide.id) ?? null,
    backgroundData: backgroundData.get(slide.id) ?? null,
    layout: (LAYOUT_MAP[slide.layout as LayoutId] ? slide.layout : "bullets") as LayoutId,
    title: slide.title,
    content: slide.content,
    eyebrow: slide.eyebrow ?? undefined,
    sources: slide.sources,
  }));

  const filename = `${slugify(deckTitle)}-${new Date().toISOString().slice(0, 10)}.pptx`;
  // Build, measure the real file, fix what it fails (crowding, shrunk or clashing text), rebuild: at most 2 passes.
  const matrixStart = stageStart();
  const verified = await verifyAndRepair({
    slides: buildSlides,
    passes: 2,
    review: (list) => (list === buildSlides ? issues : reviewDeck(list.map((slide, index) => ({ layout: slide.layout as LayoutId, title: slide.title, content: slide.content, sources: stored[index].sources })), theme)),
    build: async (list) => tagBuiltDeck(await buildPptx({ title: deckTitle, slides: list, theme }), settings.language, list),
  });
  for (const change of verified.changed) await db.update(slides).set({ content: change.content, updatedAt: new Date() }).where(eq(slides.id, change.id));
  const built = verified.built;
  warnings.push(...built.warnings);
  const integrity = await validatePptxArchive(built.buffer, buildSlides.length);
  const validation = buildValidation({ issues: verified.issues, repaired: repaired + verified.changed.length, renderer, integrity });
  validation.matrix = verified.matrix;
  pushRun({
    agent: "Quality Matrix",
    stage: "verify",
    status: validation.matrix.verdict === "pass" ? "complete" : "failed",
    message: `${matrixSummary(validation.matrix)}${verified.changed.length ? `; repaired ${verified.changed.length} slide(s) and re-verified` : ""}.`,
    durationMs: Date.now() - matrixStart,
    detail: { passed: validation.matrix.passed, slides: validation.matrix.slides, fonts: validation.matrix.fonts, repairs: verified.changed.map(({ id, actions }) => ({ id, actions })) },
  });
  pushRun({
    agent: "PowerPoint Engineer",
    stage: "export",
    status: integrity.ok ? "complete" : "failed",
    message: `Wrote ${built.slideCount} native slides (${(built.bytes / 1024).toFixed(0)} KB) with editable text frames, shapes, tables and charts.`,
    durationMs: Date.now() - buildStart,
    detail: { bytes: built.bytes, engineNotes: built.engineNotes, integrity },
  });

  // 10. Final Delivery Manager — archive verification before the file is offered for download.
  const deliveryStart = stageStart();
  const [exportRow] = await db
    .insert(exportsTable)
    .values({
      projectId: project.id,
      format: "pptx",
      filename,
      bytes: built.bytes,
      slideCount: built.slideCount,
      engine,
      dataBase64: built.buffer.toString("base64"),
      validation,
    })
    .returning({ id: exportsTable.id });
  pushRun({
    agent: "Final Delivery Manager",
    stage: "delivery",
    status: integrity.ok ? "complete" : "failed",
    message: integrity.ok
      ? `Archive verified: ${integrity.slideCount}/${integrity.expectedSlides} slides, ${(integrity.bytes / 1024).toFixed(0)} KB. Quality score ${validation.score}/100.`
      : `Archive failed validation: ${integrity.problems.join("; ")}`,
    durationMs: Date.now() - deliveryStart,
    detail: { filename, exportId: exportRow.id },
  });

  if (entries.length) {
    await db.insert(runs).values(
      entries.map((entry) => ({
        projectId: project.id,
        agent: entry.agent,
        stage: entry.stage,
        status: entry.status,
        message: entry.message,
        detail: entry.detail ?? {},
        durationMs: entry.durationMs,
        engine,
        model,
      })),
    );
  }

  await db
    .update(projects)
    .set({
      title: deckTitle,
      engine,
      model,
      status: integrity.ok ? "ready" : "attention",
      stage: "delivered",
      qualityScore: Math.round((validation.score + contentAudit.score) / 2),
      validation,
      // Keep researchedAt (written by ensureResearch during this run) rather than overwriting it with the stale copy.
      settings: { ...settings, ...((await db.select({ settings: projects.settings }).from(projects).where(eq(projects.id, project.id)).limit(1))[0]?.settings ?? {}) },
      ...(mode === "full" && blueprint.slideCountReason ? { slideTarget: slideCount } : {}),
      coverage,
      brief: {
        topic: project.topic,
        audience: project.audience,
        purpose: project.purpose,
        tone: project.tone,
        slideTarget: slideCount,
        domain: blueprint.domain,
        narrative: blueprint.narrative,
        constraints: blueprint.constraints,
        understanding: blueprint.understanding ?? null,
        arc: blueprint.arc ?? "decision",
        slideCountReason: blueprint.slideCountReason ?? null,
        research: { status: research.status, message: research.message, title: research.title ?? null, url: research.url ?? null },
        researchMode: documents.length ? "documents" : "model-knowledge",
        missingInfo: documents.length ? [] : ["No source documents attached — attach evidence before external circulation"],
        sourceSummary: sourceInventory,
      },
      updatedAt: new Date(),
    })
    .where(eq(projects.id, project.id));

  await db.insert(revisions).values({
    projectId: project.id,
    action: mode === "full" ? "generated" : "regenerated",
    summary:
      mode === "full"
        ? `Generated ${built.slideCount} slides with ${engine === "gemini" ? `the AI writer (${model})` : "the built-in engine"}; quality ${validation.score}/100; ${repaired} repair(s).`
        : `Regenerated ${input.slideIds?.length ?? 0} slide(s); quality ${validation.score}/100.`,
    payload: { warnings, issues: issues.length, integrity, durationMs: Date.now() - startedAt },
  });

  await snapshotProject({
    projectId: project.id,
    label: mode === "full" ? `Generated · ${built.slideCount} slides` : `Regenerated ${input.slideIds?.length ?? 0} slide(s)`,
    action: mode === "full" ? "generated" : "regenerated",
  });

  return {
    projectId: project.id,
    engine,
    model,
    slideCount: built.slideCount,
    qualityScore: validation.score,
    validation,
    exportId: exportRow.id,
    warnings,
    aiMessage,
  };
}

export async function markProjectError(projectId: string, message: string) {
  await db
    .update(projects)
    .set({ status: "error", stage: "failed", updatedAt: new Date() })
    .where(eq(projects.id, projectId));
  await db.insert(runs).values({
    projectId,
    agent: "Orchestrator",
    stage: "error",
    status: "failed",
    message,
    durationMs: 0,
  });
}
