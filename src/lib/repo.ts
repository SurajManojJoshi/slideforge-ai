import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { brandProfiles, documents, exportsTable, projectVersions, projects, revisions, runs, slides } from "@/db/schema";
import type { NumericSeries, DocumentChunk } from "@/lib/documents/extract";
import type { PdfFigure } from "@/lib/documents/figures";
import type { SourceDocument } from "@/lib/generate/evidence";
import type { LayoutId, Reference, SlideContent, ThemeOverrides, ThemeTokens } from "@/lib/types";
import { readSnapshot, resolveTheme } from "@/lib/resolve-theme";
import { LAYOUT_MAP } from "@/lib/layouts";

export type SlideBundle = {
  id: string;
  position: number;
  layout: LayoutId;
  title: string;
  eyebrow: string | null;
  purpose: string | null;
  notes: string | null;
  content: SlideContent;
  sources: Reference[];
  origin: string;
  locked: boolean;
};

export type ProjectBundle = {
  id: string;
  title: string;
  topic: string;
  audience: string;
  purpose: string;
  tone: string;
  themeId: string;
  themeOverrides: Record<string, unknown>;
  /** Set when a custom template has been applied (snapshot-on-apply); null for decks using a built-in theme. */
  template: { id: string; version: number; name: string } | null;
  slideTarget: number;
  engine: string;
  model: string | null;
  status: string;
  stage: string;
  provenance: string;
  brief: unknown;
  plannedOutline: unknown;
  settings: unknown;
  coverage: unknown;
  validation: unknown;
  qualityScore: number | null;
  createdAt: string;
  updatedAt: string;
  theme: ThemeTokens;
  slides: SlideBundle[];
  documents: {
    id: string;
    filename: string;
    kind: string;
    bytes: number;
    charCount: number;
    pageCount: number | null;
    chunkCount: number;
    numericSeries: number;
    warnings: string[];
    ocrUsed: boolean;
    createdAt: string;
  }[];
  exports: {
    id: string;
    format: string;
    filename: string;
    bytes: number;
    slideCount: number;
    engine: string;
    createdAt: string;
  }[];
  activity: { id: string; agent: string; stage: string; status: string; message: string; durationMs: number; createdAt: string }[];
  revisions: { id: string; action: string; summary: string; createdAt: string }[];
};

export async function listProjects(ownerId = "") {
  const rows = await db
    .select({
      id: projects.id,
      title: projects.title,
      topic: projects.topic,
      audience: projects.audience,
      themeId: projects.themeId,
      status: projects.status,
      stage: projects.stage,
      engine: projects.engine,
      qualityScore: projects.qualityScore,
      slideTarget: projects.slideTarget,
      updatedAt: projects.updatedAt,
      // Fully qualified on purpose: in a single-table select Drizzle renders `${column}` WITHOUT its table name, which
      // turned these into `where "project_id" = "id"` (both read from the inner table) and always counted 0.
      slideCount: sql<number>`(select count(*)::int from "slides" as s where s."project_id" = "projects"."id")`,
      exportCount: sql<number>`(select count(*)::int from "presentation_exports" as e where e."project_id" = "projects"."id")`,
    })
    .from(projects)
    .where(eq(projects.ownerId, ownerId))
    .orderBy(desc(projects.updatedAt))
    .limit(30);
  return rows.map((row) => ({ ...row, updatedAt: row.updatedAt.toISOString() }));
}

export async function getProjectBundle(id: string): Promise<ProjectBundle | null> {
  const [project] = await db.select().from(projects).where(eq(projects.id, id)).limit(1);
  if (!project) return null;
  const [slideRows, documentRows, exportRows, runRows, revisionRows] = await Promise.all([
    db.select().from(slides).where(eq(slides.projectId, id)).orderBy(slides.position),
    // Summary columns only. This runs on nearly every editor request (including autosave), and the full row carries the
    // extracted text (up to 400k chars) plus every chunk in `meta`; only the numeric-series count is needed from meta.
    db
      .select({
        id: documents.id,
        filename: documents.filename,
        kind: documents.kind,
        bytes: documents.bytes,
        charCount: documents.charCount,
        pageCount: documents.pageCount,
        chunkCount: documents.chunkCount,
        numericSeriesCount: sql<number>`case when jsonb_typeof(${documents.meta}->'numericSeries') = 'array' then jsonb_array_length(${documents.meta}->'numericSeries') else 0 end`,
        warnings: documents.warnings,
        ocrUsed: documents.ocrUsed,
        createdAt: documents.createdAt,
      })
      .from(documents)
      .where(eq(documents.projectId, id))
      .orderBy(desc(documents.createdAt)),
    db
      .select({
        id: exportsTable.id,
        format: exportsTable.format,
        filename: exportsTable.filename,
        bytes: exportsTable.bytes,
        slideCount: exportsTable.slideCount,
        engine: exportsTable.engine,
        createdAt: exportsTable.createdAt,
      })
      .from(exportsTable)
      .where(eq(exportsTable.projectId, id))
      .orderBy(desc(exportsTable.createdAt)),
    db.select().from(runs).where(eq(runs.projectId, id)).orderBy(desc(runs.createdAt)).limit(24),
    db.select().from(revisions).where(eq(revisions.projectId, id)).orderBy(desc(revisions.createdAt)).limit(12),
  ]);

  return {
    id: project.id,
    title: project.title,
    topic: project.topic,
    audience: project.audience,
    purpose: project.purpose,
    tone: project.tone,
    themeId: project.themeId,
    themeOverrides: project.themeOverrides as Record<string, unknown>,
    slideTarget: project.slideTarget,
    engine: project.engine,
    model: project.model,
    status: project.status,
    stage: project.stage,
    provenance: project.provenance,
    brief: project.brief,
    plannedOutline: project.plannedOutline,
    settings: project.settings,
    coverage: project.coverage,
    validation: project.validation,
    qualityScore: project.qualityScore,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
    template: (() => {
      const snapshot = readSnapshot(project.templateSnapshot);
      return snapshot ? { id: snapshot.templateId, version: snapshot.templateVersion, name: snapshot.name } : null;
    })(),
    theme: resolveTheme(project),
    slides: slideRows.map((slide) => ({
      id: slide.id,
      position: slide.position,
      layout: (LAYOUT_MAP[slide.layout as LayoutId] ? slide.layout : "bullets") as LayoutId,
      title: slide.title,
      eyebrow: slide.eyebrow,
      purpose: slide.purpose,
      notes: slide.notes,
      content: slide.content,
      sources: slide.sources,
      origin: slide.origin,
      locked: slide.locked,
    })),
    documents: documentRows.map((document) => ({
      id: document.id,
      filename: document.filename,
      kind: document.kind,
      bytes: document.bytes,
      charCount: document.charCount,
      pageCount: document.pageCount,
      chunkCount: document.chunkCount,
      numericSeries: Number(document.numericSeriesCount) || 0,
      warnings: document.warnings,
      ocrUsed: document.ocrUsed,
      createdAt: document.createdAt.toISOString(),
    })),
    exports: exportRows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
    activity: runRows.map((row) => ({
      id: row.id,
      agent: row.agent,
      stage: row.stage,
      status: row.status,
      message: row.message,
      durationMs: row.durationMs,
      createdAt: row.createdAt.toISOString(),
    })),
    revisions: revisionRows.map((row) => ({
      id: row.id,
      action: row.action,
      summary: row.summary,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

export async function getSourceDocuments(projectId: string): Promise<SourceDocument[]> {
  // Upload order, so a deck rebuilt from several files follows the order they were added in.
  const rows = await db.select().from(documents).where(eq(documents.projectId, projectId)).orderBy(asc(documents.createdAt));
  return rows.map((row) => {
    const meta = row.meta as { chunks?: DocumentChunk[]; numericSeries?: NumericSeries[]; figures?: PdfFigure[]; headings?: string[]; docHeadings?: string[]; url?: string; title?: string; license?: string; attribution?: string; retrievedAt?: string; provider?: string };
    const web = row.sourceType === "web";
    return {
      id: row.id,
      filename: row.filename,
      content: row.content,
      chunks: Array.isArray(meta.chunks) ? meta.chunks : [],
      numericSeries: Array.isArray(meta.numericSeries) ? meta.numericSeries : [],
      ...(Array.isArray(meta.figures) && meta.figures.length ? { figures: meta.figures } : {}),
      pageCount: row.pageCount,
      meta: {
        headings: Array.isArray(meta.headings) ? meta.headings : [],
        // Word heading styles: the exact section breaks when the file is rebuilt as slides.
        ...(Array.isArray(meta.docHeadings) && meta.docHeadings.length ? { docHeadings: meta.docHeadings } : {}),
        // Research articles keep their link and licence so the provenance slide can attribute them properly.
        ...(web ? { sourceType: "web", url: meta.url, title: meta.title, license: meta.license, attribution: meta.attribution, retrievedAt: meta.retrievedAt, provider: meta.provider } : {}),
      },
    } satisfies SourceDocument;
  });
}

export async function logRun(input: {
  projectId: string;
  agent: string;
  stage: string;
  status?: "complete" | "failed" | "skipped";
  message?: string;
  detail?: Record<string, unknown>;
  durationMs?: number;
  engine?: string;
  model?: string | null;
}) {
  await db.insert(runs).values({
    projectId: input.projectId,
    agent: input.agent,
    stage: input.stage,
    status: input.status ?? "complete",
    message: input.message ?? "",
    detail: input.detail ?? {},
    durationMs: Math.round(input.durationMs ?? 0),
    engine: input.engine ?? "blueprint",
    model: input.model ?? null,
  });
}

export async function logRevision(projectId: string, action: string, summary: string, payload: Record<string, unknown> = {}) {
  await db.insert(revisions).values({ projectId, action, summary, payload });
}

export async function touchProject(projectId: string) {
  await db.update(projects).set({ updatedAt: new Date() }).where(eq(projects.id, projectId));
}

export async function getExportRow(projectId: string, exportId: string) {
  const [row] = await db
    .select()
    .from(exportsTable)
    .where(and(eq(exportsTable.projectId, projectId), eq(exportsTable.id, exportId)))
    .limit(1);
  return row ?? null;
}

export function isLayout(value: string): value is LayoutId {
  return Boolean(LAYOUT_MAP[value as LayoutId]);
}

export async function deleteSlides(projectId: string, ids: string[]) {
  if (!ids.length) return;
  await db.delete(slides).where(and(eq(slides.projectId, projectId), inArray(slides.id, ids)));
}


export type VersionSummary = {
  id: string;
  label: string;
  action: string;
  slideCount: number;
  engine: string;
  createdAt: string;
};

export async function listVersions(projectId: string): Promise<VersionSummary[]> {
  const rows = await db
    .select({
      id: projectVersions.id,
      label: projectVersions.label,
      action: projectVersions.action,
      slideCount: projectVersions.slideCount,
      engine: projectVersions.engine,
      createdAt: projectVersions.createdAt,
    })
    .from(projectVersions)
    .where(eq(projectVersions.projectId, projectId))
    .orderBy(desc(projectVersions.createdAt))
    .limit(25);
  return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
}

/** Stores a full slide snapshot so a deck can be restored exactly, not approximately. */
export async function snapshotProject(input: {
  projectId: string;
  label: string;
  action?: string;
}): Promise<VersionSummary | null> {
  const [project] = await db.select().from(projects).where(eq(projects.id, input.projectId)).limit(1);
  if (!project) return null;
  const rows = await db.select().from(slides).where(eq(slides.projectId, input.projectId)).orderBy(asc(slides.position));
  if (!rows.length) return null;
  const snapshot = rows.map((slide) => ({
    layout: slide.layout,
    title: slide.title,
    eyebrow: slide.eyebrow,
    purpose: slide.purpose,
    notes: slide.notes,
    content: slide.content,
    sources: slide.sources,
    origin: slide.origin,
  }));
  const [created] = await db
    .insert(projectVersions)
    .values({
      projectId: input.projectId,
      label: input.label.slice(0, 120),
      action: input.action ?? "snapshot",
      slideCount: snapshot.length,
      engine: project.engine,
      slides: snapshot,
    })
    .returning();
  // Keep a bounded ring per project so history cannot grow without limit.
  const all = await db
    .select({ id: projectVersions.id })
    .from(projectVersions)
    .where(eq(projectVersions.projectId, input.projectId))
    .orderBy(desc(projectVersions.createdAt));
  const staleIds = all.slice(20).map((stale) => stale.id);
  if (staleIds.length) await db.delete(projectVersions).where(inArray(projectVersions.id, staleIds));
  return {
    id: created.id,
    label: created.label,
    action: created.action,
    slideCount: created.slideCount,
    engine: created.engine,
    createdAt: created.createdAt.toISOString(),
  };
}

export async function restoreVersion(projectId: string, versionId: string): Promise<number> {
  const [version] = await db
    .select()
    .from(projectVersions)
    .where(and(eq(projectVersions.projectId, projectId), eq(projectVersions.id, versionId)))
    .limit(1);
  if (!version) throw Object.assign(new Error("Version not found"), { status: 404 });
  const stored = version.slides as {
    layout: string;
    title: string;
    eyebrow: string | null;
    purpose: string | null;
    notes: string | null;
    content: SlideContent;
    sources: Reference[];
    origin: string;
  }[];
  if (!Array.isArray(stored) || !stored.length) throw Object.assign(new Error("This version contains no slides."), { status: 422 });
  // Delete + insert must be atomic: if the insert failed after the delete, the deck would be left with no slides.
  await db.transaction(async (tx) => {
    await tx.delete(slides).where(eq(slides.projectId, projectId));
    await tx.insert(slides).values(
      stored.map((slide, index) => ({
        projectId,
        position: index,
        layout: LAYOUT_MAP[slide.layout as LayoutId] ? slide.layout : "bullets",
        title: slide.title,
        eyebrow: slide.eyebrow,
        purpose: slide.purpose,
        notes: slide.notes,
        content: slide.content,
        sources: Array.isArray(slide.sources) ? slide.sources : [],
        origin: slide.origin ?? "restored",
      })),
    );
  });
  await logRevision(projectId, "restored", `Restored version “${version.label}” (${stored.length} slides).`);
  await touchProject(projectId);
  return stored.length;
}

export type BrandSummary = {
  id: string;
  name: string;
  description: string;
  themeId: string;
  logoText: string;
  overrides: ThemeOverrides;
  createdAt: string;
};

export async function listBrands(ownerId = ""): Promise<BrandSummary[]> {
  const rows = await db.select().from(brandProfiles).where(eq(brandProfiles.ownerId, ownerId)).orderBy(desc(brandProfiles.createdAt)).limit(30);
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    themeId: row.themeId,
    logoText: row.logoText,
    overrides: row.overrides,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function createBrand(input: {
  ownerId?: string;
  name: string;
  description?: string;
  themeId: string;
  overrides?: ThemeOverrides;
  logoText?: string;
}): Promise<BrandSummary> {
  const [created] = await db
    .insert(brandProfiles)
    .values({
      ownerId: input.ownerId ?? "",
      name: input.name.slice(0, 80),
      description: (input.description ?? "").slice(0, 200),
      themeId: input.themeId,
      overrides: input.overrides ?? {},
      logoText: (input.logoText ?? "").slice(0, 80),
    })
    .returning();
  return {
    id: created.id,
    name: created.name,
    description: created.description,
    themeId: created.themeId,
    logoText: created.logoText,
    overrides: created.overrides,
    createdAt: created.createdAt.toISOString(),
  };
}

export async function applyBrand(projectId: string, brandId: string): Promise<void> {
  const [brand] = await db.select().from(brandProfiles).where(eq(brandProfiles.id, brandId)).limit(1);
  if (!brand) throw Object.assign(new Error("Brand profile not found"), { status: 404 });
  await db
    .update(projects)
    .set({ themeId: brand.themeId, themeOverrides: brand.overrides, templateId: null, templateVersion: null, templateSnapshot: null, updatedAt: new Date() })
    .where(eq(projects.id, projectId));
  await logRevision(projectId, "brand-applied", `Applied brand profile “${brand.name}”.`);
}

/** Export metadata without the (large) base64 payload — for the download page. */
export async function getExportSummary(projectId: string, exportId: string) {
  const [row] = await db
    .select({
      id: exportsTable.id,
      filename: exportsTable.filename,
      bytes: exportsTable.bytes,
      slideCount: exportsTable.slideCount,
      validation: exportsTable.validation,
      createdAt: exportsTable.createdAt,
    })
    .from(exportsTable)
    .where(and(eq(exportsTable.projectId, projectId), eq(exportsTable.id, exportId)))
    .limit(1);
  return row ?? null;
}
