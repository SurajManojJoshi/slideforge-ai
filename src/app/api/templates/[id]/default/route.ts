import { jsonError } from "@/lib/api";
import { isUuid, readJsonBody, templateRouteError } from "@/lib/template-api";
import { setDefaultTemplate } from "@/lib/template-repo";
import { ownedParams, visitor } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";

/** { on: boolean } — at most one default; turning one on turns the previous one off atomically. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ownedParams(params, "template");
    if (!isUuid(id)) return jsonError("Template not found", 404);
    const read = await readJsonBody(request);
    if (!read.ok) return read.response;
    const template = await setDefaultTemplate(read.body.on === false ? null : id, await visitor());
    return Response.json({ template });
  } catch (error) {
    return templateRouteError(error);
  }
}
