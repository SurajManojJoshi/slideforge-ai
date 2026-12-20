import { eq } from "drizzle-orm";
import { db } from "@/db";
import { projects } from "@/db/schema";
import { handleRouteError, jsonError, projectPatchSchema } from "@/lib/api";
import { getProjectBundle, logRevision } from "@/lib/repo";
import { THEMES } from "@/lib/themes";
import { ownedParams } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params);
    const bundle = await getProjectBundle(id);
    if (!bundle) return jsonError("Project not found", 404);
    return Response.json({ project: bundle });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PATCH(request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params);
    const payload = await request.json().catch(() => null);
    const parsed = projectPatchSchema.safeParse(payload);
    if (!parsed.success) return jsonError(parsed.error.issues[0]?.message ?? "Invalid update", 422);
    const input = parsed.data;
    if (input.themeId && !THEMES.some((theme) => theme.id === input.themeId)) {
      return jsonError("Unknown theme id", 422);
    }
    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (input.title !== undefined) updates.title = input.title;
    if (input.audience !== undefined) updates.audience = input.audience;
    if (input.purpose !== undefined) updates.purpose = input.purpose;
    if (input.tone !== undefined) updates.tone = input.tone;
    if (input.themeId !== undefined) {
      updates.themeId = input.themeId;
      // Choosing a built-in theme ends any custom-template snapshot; otherwise the snapshot would silently win.
      updates.templateId = null;
      updates.templateVersion = null;
      updates.templateSnapshot = null;
    }
    if (input.themeOverrides !== undefined) updates.themeOverrides = input.themeOverrides;
    await db.update(projects).set(updates).where(eq(projects.id, id));
    await logRevision(id, "updated", `Deck settings updated (${Object.keys(updates).filter((key) => key !== "updatedAt").join(", ")}).`);
    const bundle = await getProjectBundle(id);
    if (!bundle) return jsonError("Project not found", 404);
    return Response.json({ project: bundle });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params);
    await db.delete(projects).where(eq(projects.id, id));
    return Response.json({ ok: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
