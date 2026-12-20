import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { brandProfiles } from "@/db/schema";
import { handleRouteError, jsonError } from "@/lib/api";
import { applyBrand, getProjectBundle } from "@/lib/repo";
import { ownedParams, owns } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const applySchema = z.object({ projectId: z.string().uuid() });

export async function POST(request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params, "brand");
    const parsed = applySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return jsonError("projectId is required to apply a brand profile.", 422);
    if (!(await owns("project", parsed.data.projectId))) return jsonError("Project not found", 404);
    await applyBrand(parsed.data.projectId, id);
    const bundle = await getProjectBundle(parsed.data.projectId);
    return Response.json({ project: bundle });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params, "brand");
    await db.delete(brandProfiles).where(eq(brandProfiles.id, id));
    return Response.json({ ok: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
