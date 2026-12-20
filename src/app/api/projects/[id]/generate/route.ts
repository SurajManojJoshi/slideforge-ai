import { rateLimited } from "@/lib/security/rate-limit";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { projects } from "@/db/schema";
import { handleRouteError, jsonError } from "@/lib/api";
import { runPipeline, markProjectError } from "@/lib/pipeline";
import { getProjectBundle } from "@/lib/repo";
import { normalizeOutline } from "@/lib/generate/outline";
import { ownedParams } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params) {
  const limited = rateLimited(request, "deck");
  if (limited) return limited;
  const owned = await ownedParams(params).catch(() => null);
  if (!owned) return jsonError("Project not found", 404);
  const { id } = owned;
  try {
    const [project] = await db.select().from(projects).where(eq(projects.id, id)).limit(1);
    if (!project) return jsonError("Project not found", 404);
    const body = (await request.json().catch(() => ({}))) as { mode?: string; slideIds?: string[]; outline?: unknown };
    const approvedOutline = normalizeOutline(body.outline);
    const mode = body.mode === "slides" ? "slides" : "full";
    const slideIds = Array.isArray(body.slideIds) ? body.slideIds.filter((value): value is string => typeof value === "string") : [];
    if (mode === "slides" && slideIds.length === 0) {
      return jsonError("Select at least one slide to regenerate.", 422);
    }
    if (mode === "full") {
      await db
        .update(projects)
        .set({ status: "generating", stage: "outline", updatedAt: new Date() })
        .where(eq(projects.id, id));
    }
    if (body.outline !== undefined && !approvedOutline) {
      return jsonError("The approved outline must contain at least two valid slides with titles.", 422);
    }
    const result = await runPipeline({ projectId: id, mode, slideIds, approvedOutline });
    const bundle = await getProjectBundle(id);
    return Response.json({ project: bundle, result });
  } catch (error) {
    await markProjectError(id, error instanceof Error ? error.message : "Generation failed");
    return handleRouteError(error);
  }
}
