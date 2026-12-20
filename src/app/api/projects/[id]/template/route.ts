import { jsonError } from "@/lib/api";
import { isUuid, readJsonBody, templateRouteError } from "@/lib/template-api";
import { applyTemplate, previewTemplateApply, previewUpdateToLatest, revertLastTemplateChange, updateDeckToLatest } from "@/lib/template-apply";
import { ownedParams } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

type Params = { params: Promise<{ id: string }> };

/**
 * { action: "preview" | "apply", templateId } | { action: "update-preview" | "update-latest" } | { action: "revert" }
 * Preview changes nothing. Apply copies the template into the deck (snapshot-on-apply) after recording a version.
 */
export async function POST(request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params);
    if (!isUuid(id)) return jsonError("Project not found", 404);
    const read = await readJsonBody(request);
    if (!read.ok) return read.response;
    const { action, templateId } = read.body;
    if ((action === "preview" || action === "apply") && !isUuid(templateId)) return jsonError("Choose a custom template.", 422);
    switch (action) {
      case "preview":
        return Response.json({ report: await previewTemplateApply(id, templateId as string) });
      case "apply":
        return Response.json(await applyTemplate(id, templateId as string));
      case "update-preview":
        return Response.json(await previewUpdateToLatest(id));
      case "update-latest":
        return Response.json(await updateDeckToLatest(id));
      case "revert":
        return Response.json({ project: await revertLastTemplateChange(id) });
      default:
        return jsonError("Unknown action.", 422);
    }
  } catch (error) {
    return templateRouteError(error);
  }
}
