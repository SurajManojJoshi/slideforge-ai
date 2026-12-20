import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { projects, slides } from "@/db/schema";
import { handleRouteError, jsonError, slidePatchSchema } from "@/lib/api";
import { getProjectBundle, logRevision } from "@/lib/repo";
import { markProjectError, runPipeline } from "@/lib/pipeline";
import { ownedParams } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";
export const maxDuration = 150;

type Params = { params: Promise<{ id: string; slideId: string }> };

export async function PATCH(request: Request, { params }: Params) {
  try {
    const { id, slideId } = await ownedParams(params);
    const payload = await request.json().catch(() => null);
    const parsed = slidePatchSchema.safeParse(payload);
    if (!parsed.success) return jsonError(parsed.error.issues[0]?.message ?? "Invalid slide update", 422);
    const [existing] = await db
      .select()
      .from(slides)
      .where(and(eq(slides.id, slideId), eq(slides.projectId, id)))
      .limit(1);
    if (!existing) return jsonError("Slide not found", 404);
    const input = parsed.data;
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (input.title !== undefined) patch.title = input.title;
    if (input.layout !== undefined) patch.layout = input.layout;
    if (input.eyebrow !== undefined) patch.eyebrow = input.eyebrow;
    if (input.purpose !== undefined) patch.purpose = input.purpose;
    if (input.notes !== undefined) patch.notes = input.notes;
    if (input.locked !== undefined) patch.locked = input.locked;
    if (input.content !== undefined) {
      patch.content = input.content;
      if (input.title === undefined && typeof input.content.title === "string") patch.title = input.content.title;
    }
    await db.update(slides).set(patch).where(eq(slides.id, slideId));
    await logRevision(id, "edited", `Updated slide “${(input.title ?? existing.title).slice(0, 60)}”.`);
    const bundle = await getProjectBundle(id);
    return Response.json({ project: bundle });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  try {
    const { id, slideId } = await ownedParams(params);
    const [existing] = await db
      .select()
      .from(slides)
      .where(and(eq(slides.id, slideId), eq(slides.projectId, id)))
      .limit(1);
    if (!existing) return jsonError("Slide not found", 404);
    await db.delete(slides).where(eq(slides.id, slideId));
    const remaining = await db.select().from(slides).where(eq(slides.projectId, id));
    for (const [index, slide] of remaining
      .sort((a, b) => a.position - b.position)
      .entries()) {
      await db.update(slides).set({ position: index }).where(eq(slides.id, slide.id));
    }
    await logRevision(id, "deleted", `Deleted slide “${existing.title}”.`);
    const bundle = await getProjectBundle(id);
    return Response.json({ project: bundle });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(_request: Request, { params }: Params) {
  const owned = await ownedParams(params).catch(() => null);
  if (!owned) return jsonError("Project not found", 404);
  const { id, slideId } = owned;
  try {
    const [project] = await db.select().from(projects).where(eq(projects.id, id)).limit(1);
    if (!project) return jsonError("Project not found", 404);
    const result = await runPipeline({ projectId: id, mode: "slides", slideIds: [slideId] });
    const bundle = await getProjectBundle(id);
    return Response.json({ project: bundle, result });
  } catch (error) {
    await markProjectError(id, error instanceof Error ? error.message : "Regeneration failed");
    return handleRouteError(error);
  }
}
