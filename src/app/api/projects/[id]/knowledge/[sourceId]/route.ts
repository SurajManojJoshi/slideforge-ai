import { handleRouteError, jsonError } from "@/lib/api";
import { correctSourceText, deleteSource, getSource, reprocessSource, setSourceIncluded } from "@/lib/context/store";
import { ownedParams } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; sourceId: string }> };

export async function GET(_request: Request, { params }: Params) {
  try {
    const { id, sourceId } = await ownedParams(params);
    const source = await getSource(id, sourceId);
    if (!source) return jsonError("Source not found", 404);
    return Response.json({ source });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PATCH(request: Request, { params }: Params) {
  try {
    const { id, sourceId } = await ownedParams(params);
    const body = (await request.json().catch(() => null)) as { content?: string; included?: boolean; note?: string; action?: string } | null;
    if (!body) return jsonError("No change supplied.", 422);
    if (typeof body.included === "boolean") {
      await setSourceIncluded(id, sourceId, body.included);
      return Response.json({ source: await getSource(id, sourceId) });
    }
    if (body.action === "reprocess") {
      return Response.json(await reprocessSource(id, sourceId));
    }
    if (typeof body.content === "string") {
      const source = await correctSourceText(id, sourceId, body.content, body.note ?? "Manual correction");
      return Response.json({ source });
    }
    return jsonError("Supply corrected text or an included flag.", 422);
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  try {
    const { id, sourceId } = await ownedParams(params);
    return Response.json(await deleteSource(id, sourceId));
  } catch (error) {
    return handleRouteError(error);
  }
}
