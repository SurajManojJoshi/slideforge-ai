import { eq } from "drizzle-orm";
import { db } from "@/db";
import { projects } from "@/db/schema";
import { handleRouteError, jsonError } from "@/lib/api";
import { getProjectBundle, logRevision } from "@/lib/repo";
import { ownedParams } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params);
    const body = (await request.json().catch(() => null)) as { title?: string } | null;
    const title = body?.title?.trim();
    if (!title || title.length < 2) return jsonError("Give the deck a title of at least 2 characters.", 422);
    await db.update(projects).set({ title: title.slice(0, 160), updatedAt: new Date() }).where(eq(projects.id, id));
    await logRevision(id, "renamed", `Renamed deck to “${title.slice(0, 80)}”.`);
    const bundle = await getProjectBundle(id);
    if (!bundle) return jsonError("Project not found", 404);
    return Response.json({ project: bundle });
  } catch (error) {
    return handleRouteError(error);
  }
}
