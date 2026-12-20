import { handleRouteError, jsonError } from "@/lib/api";
import { rebuildExport } from "@/lib/export";
import { getProjectBundle } from "@/lib/repo";
import { ownedParams } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

type Params = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params);
    const result = await rebuildExport(id);
    const bundle = await getProjectBundle(id);
    return Response.json({ export: result, project: bundle });
  } catch (error) {
    if (error instanceof Error && error.message === "Project not found") return jsonError("Project not found", 404);
    if (error instanceof Error && error.message.includes("no slides")) return jsonError(error.message, 422);
    return handleRouteError(error);
  }
}
