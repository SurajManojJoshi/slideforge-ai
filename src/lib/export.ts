import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { assets, exportsTable, projects, slides } from "@/db/schema";
import { resolveTheme } from "@/lib/resolve-theme";
import { buildPptx, type BuildSlide } from "@/lib/pptx/build";
import { validatePptxArchive } from "@/lib/pptx/validate";
import { verifyAndRepair } from "@/lib/pptx/matrix-repair";
import { matrixSummary } from "@/lib/pptx/matrix";
import { tagBuiltDeck } from "@/lib/pptx/enhance";
import { buildValidation, reviewDeck } from "@/lib/validation/review";
import { detectRenderer } from "@/lib/capabilities";
import { getProjectBundle, logRevision, logRun } from "@/lib/repo";
import type { LayoutId, PresentationValidation } from "@/lib/types";
import { LAYOUT_MAP } from "@/lib/layouts";
import { slugify } from "@/lib/text";
import { hydrateDiagramImages } from "@/lib/visuals/diagram-image";
import { buildBackgroundDataMap, buildImageDataMap } from "@/lib/visuals/image-export";

export type ExportResult = {
  exportId: string;
  filename: string;
  bytes: number;
  slideCount: number;
  validation: PresentationValidation;
  /** Which diagram slides were exported as editable shapes and which as pictures (1-based slide numbers). */
  diagrams: { native: number[]; picture: number[]; notes: string[] };
};

/** `repair`: fix the slides the matrix fails before the file is kept (Check and fix). A plain export only measures. */
export async function rebuildExport(projectId: string, options: { repair?: boolean } = {}): Promise<ExportResult> {
  const [project] = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!project) throw new Error("Project not found");
  const slideRows = await db.select().from(slides).where(eq(slides.projectId, projectId)).orderBy(asc(slides.position));
  if (!slideRows.length) {
    const error = new Error("This deck has no slides yet. Generate slides before exporting.");
    (error as Error & { status?: number }).status = 422;
    throw error;
  }
  const theme = resolveTheme(project);
  const assetRows = await db.select().from(assets).where(eq(assets.projectId, projectId));
  const assetMap = new Map(assetRows.map((row) => [row.id, row]));
  // Never throws: a failed diagram picture becomes a placeholder + warning, not a failed export.
  const diagramImages = await hydrateDiagramImages(slideRows, assetMap);
  const imageData = await buildImageDataMap(slideRows, assetMap);
  const backgroundData = await buildBackgroundDataMap(slideRows, assetMap);
  const buildSlides: (BuildSlide & { locked?: boolean; notes?: string | null })[] = slideRows.map((slide) => {
    return {
    id: slide.id,
    locked: slide.locked,
    backgroundData: backgroundData.get(slide.id) ?? null,
    diagramImage: diagramImages.get(slide.id) ?? null,
    layout: (LAYOUT_MAP[slide.layout as LayoutId] ? slide.layout : "bullets") as LayoutId,
    title: slide.title,
    content: slide.content,
      notes: slide.notes,
      eyebrow: slide.eyebrow ?? undefined,
      sources: slide.sources,
      imageData: imageData.get(slide.id) ?? null,
    };
  });
  const startedAt = Date.now();
  const verified = await verifyAndRepair({
    slides: buildSlides,
    passes: options.repair ? 2 : 0,
    review: (list) =>
      reviewDeck(
        list.map((slide, index) => ({ id: slide.id, layout: slide.layout, title: slide.title, content: slide.content, sources: slideRows[index].sources, notes: slide.notes ?? undefined })),
        theme,
        { checkLayoutContent: true },
      ),
    build: async (list) => tagBuiltDeck(await buildPptx({ title: project.title, slides: list, theme }), project.settings?.language, list),
  });
  for (const change of verified.changed) await db.update(slides).set({ content: change.content, updatedAt: new Date() }).where(eq(slides.id, change.id));
  const built = verified.built;
  const integrity = await validatePptxArchive(built.buffer, buildSlides.length);
  const renderer = await detectRenderer();
  const validation = buildValidation({ issues: verified.issues, repaired: verified.changed.length, renderer, integrity });
  validation.matrix = verified.matrix;
  const filename = `${slugify(project.title)}-${new Date().toISOString().slice(0, 10)}.pptx`;
  const [row] = await db
    .insert(exportsTable)
    .values({
      projectId,
      format: "pptx",
      filename,
      bytes: built.bytes,
      slideCount: built.slideCount,
      engine: project.engine,
      dataBase64: built.buffer.toString("base64"),
      validation,
    })
    .returning({ id: exportsTable.id });

  await db
    .update(projects)
    .set({
      validation,
      qualityScore: validation.score,
      status: integrity.ok ? "ready" : "attention",
      updatedAt: new Date(),
    })
    .where(eq(projects.id, projectId));

  await logRun({
    projectId,
    agent: "PowerPoint Engineer",
    stage: "export",
    status: integrity.ok ? "complete" : "failed",
    message: `Manual export rebuilt ${built.slideCount} slides (${(built.bytes / 1024).toFixed(0)} KB). Archive checks ${integrity.ok ? "passed" : `failed: ${integrity.problems.join("; ")}`}. ${matrixSummary(verified.matrix)}${verified.changed.length ? `; matrix repaired ${verified.changed.length} slide(s)` : ""}.`,
    durationMs: Date.now() - startedAt,
    engine: project.engine,
    model: project.model,
    detail: { integrity, warnings: built.warnings, nativeDiagrams: built.nativeDiagrams, pictureDiagrams: built.pictureDiagrams, matrixRepairs: verified.changed.map(({ id, actions }) => ({ id, actions })) },
  });
  await logRevision(projectId, "exported", `Exported ${filename} (${built.slideCount} slides).`);
  const bundle = await getProjectBundle(projectId);
  void bundle;

  return {
    exportId: row.id,
    filename,
    bytes: built.bytes,
    slideCount: built.slideCount,
    validation,
    diagrams: { native: built.nativeDiagrams, picture: built.pictureDiagrams, notes: built.engineNotes.filter((note) => /^Diagram on slide/.test(note)) },
  };
}
