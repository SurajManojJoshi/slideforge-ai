import { jsonError } from "@/lib/api";
import { isUuid, templateRouteError } from "@/lib/template-api";
import { duplicateTemplate } from "@/lib/template-repo";
import { ownedParams, visitor } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ownedParams(params, "template");
    if (!isUuid(id)) return jsonError("Template not found", 404);
    return Response.json({ template: await duplicateTemplate(id, await visitor()) }, { status: 201 });
  } catch (error) {
    return templateRouteError(error);
  }
}
