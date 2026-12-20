import { jsonError } from "@/lib/api";
import { isUuid, readJsonBody, templateRouteError } from "@/lib/template-api";
import { archiveTemplate, getTemplate, templatesUsedByDecks, updateTemplate } from "@/lib/template-repo";
import { ownedParams } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params, "template");
    if (!isUuid(id)) return jsonError("Template not found", 404);
    const template = await getTemplate(id);
    if (!template) return jsonError("Template not found", 404);
    return Response.json({ template, decksUsing: await templatesUsedByDecks(id) });
  } catch (error) {
    return templateRouteError(error);
  }
}

/** { meta?, spec?, note?, expectedVersion? } — a changed spec writes a new immutable version in one transaction. */
export async function PATCH(request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params, "template");
    if (!isUuid(id)) return jsonError("Template not found", 404);
    const read = await readJsonBody(request);
    if (!read.ok) return read.response;
    const { meta, spec, note, expectedVersion } = read.body;
    if (expectedVersion !== undefined && !Number.isInteger(expectedVersion)) return jsonError("expectedVersion must be an integer.", 422);
    const template = await updateTemplate(id, { meta, spec, note: typeof note === "string" ? note : undefined, expectedVersion: expectedVersion as number | undefined });
    return Response.json({ template });
  } catch (error) {
    return templateRouteError(error);
  }
}

/** Soft delete (archive). Decks that used the template keep their own snapshot and are unaffected. `?restore=1` un-archives. */
export async function DELETE(request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params, "template");
    if (!isUuid(id)) return jsonError("Template not found", 404);
    const restore = new URL(request.url).searchParams.get("restore") === "1";
    return Response.json({ template: await archiveTemplate(id, !restore), decksUnaffected: await templatesUsedByDecks(id) });
  } catch (error) {
    return templateRouteError(error);
  }
}
