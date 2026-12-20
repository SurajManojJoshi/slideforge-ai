import { jsonError } from "@/lib/api";
import { isUuid, readJsonBody, templateRouteError } from "@/lib/template-api";
import { listTemplateVersions, restoreTemplateVersion } from "@/lib/template-repo";
import { ownedParams } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params, "template");
    if (!isUuid(id)) return jsonError("Template not found", 404);
    return Response.json({ versions: await listTemplateVersions(id) });
  } catch (error) {
    return templateRouteError(error);
  }
}

/** { restore: versionNo } — appends a new version equal to the old one (history is never rewritten). */
export async function POST(request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params, "template");
    if (!isUuid(id)) return jsonError("Template not found", 404);
    const read = await readJsonBody(request);
    if (!read.ok) return read.response;
    if (!Number.isInteger(read.body.restore)) return jsonError("restore must be a version number.", 422);
    return Response.json({ template: await restoreTemplateVersion(id, read.body.restore as number) });
  } catch (error) {
    return templateRouteError(error);
  }
}
