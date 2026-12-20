import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { documents, projects, slides } from "@/db/schema";
import { handleRouteError, jsonError } from "@/lib/api";
import { getProjectBundle, logRevision } from "@/lib/repo";
import { ownedParams } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * Duplicates a deck: project row, every slide and (optionally) the project knowledge.
 * Sources are copied rather than re-linked so deleting the copy can never mutate the original.
 */
export async function POST(request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params);
    const body = (await request.json().catch(() => ({}))) as { title?: string; includeSources?: boolean };
    const [source] = await db.select().from(projects).where(eq(projects.id, id)).limit(1);
    if (!source) return jsonError("Project not found", 404);
    const slideRows = await db.select().from(slides).where(eq(slides.projectId, id)).orderBy(asc(slides.position));
    if (!slideRows.length) return jsonError("This deck has no slides to duplicate yet.", 422);

    const includeSources = body.includeSources !== false;
    const [copy] = await db
      .insert(projects)
      .values({
        ownerId: source.ownerId,
        title: (body.title?.trim() || `${source.title} (copy)`).slice(0, 160),
        topic: source.topic,
        audience: source.audience,
        purpose: source.purpose,
        tone: source.tone,
        themeId: source.themeId,
        themeOverrides: source.themeOverrides,
        // A duplicate must keep rendering identically, so it carries the template snapshot too.
        templateId: source.templateId,
        templateVersion: source.templateVersion,
        templateSnapshot: source.templateSnapshot,
        slideTarget: source.slideTarget,
        engine: source.engine,
        model: source.model,
        status: "ready",
        stage: source.stage,
        provenance: "duplicate",
        brief: source.brief,
        settings: source.settings,
        plannedOutline: source.plannedOutline,
        coverage: source.coverage,
        validation: source.validation,
        qualityScore: source.qualityScore,
      })
      .returning();

    await db.insert(slides).values(
      slideRows.map((slide, index) => ({
        projectId: copy.id,
        position: index,
        layout: slide.layout,
        title: slide.title,
        eyebrow: slide.eyebrow,
        purpose: slide.purpose,
        notes: slide.notes,
        content: slide.content,
        sources: slide.sources,
        origin: slide.origin,
        locked: slide.locked,
      })),
    );

    let copiedSources = 0;
    if (includeSources) {
      const documentRows = await db.select().from(documents).where(eq(documents.projectId, id));
      if (documentRows.length) {
        await db.insert(documents).values(
          documentRows.map((document) => ({
            ownerId: document.ownerId,
            projectId: copy.id,
            filename: document.filename,
            kind: document.kind,
            mimeType: document.mimeType,
            bytes: document.bytes,
            charCount: document.charCount,
            pageCount: document.pageCount,
            chunkCount: document.chunkCount,
            status: document.status,
            ocrUsed: document.ocrUsed,
            sourceType: document.sourceType,
            contentHash: document.contentHash,
            ocrConfidence: document.ocrConfidence,
            included: document.included,
            reviewed: document.reviewed,
            warnings: document.warnings,
            content: document.content,
            meta: document.meta,
          })),
        );
        copiedSources = documentRows.length;
      }
    }

    await logRevision(copy.id, "duplicated", `Created from “${source.title}” with ${slideRows.length} slides${copiedSources ? ` and ${copiedSources} source(s)` : ""}.`);
    const bundle = await getProjectBundle(copy.id);
    return Response.json({ project: bundle, slides: slideRows.length, sources: copiedSources }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
