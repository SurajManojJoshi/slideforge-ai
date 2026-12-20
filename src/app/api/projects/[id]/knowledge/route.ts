import { handleRouteError, jsonError } from "@/lib/api";
import { getProjectBundle } from "@/lib/repo";
import { ingestFile, ingestText, listSources, searchProject } from "@/lib/context/store";
import { DocumentError } from "@/lib/documents/extract";
import { ownedParams } from "@/lib/security/visitor";


export const dynamic = "force-dynamic";
export const maxDuration = 120;

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params);
    const project = await getProjectBundle(id);
    if (!project) return jsonError("Project not found", 404);
    const url = new URL(request.url);
    const query = url.searchParams.get("q") ?? "";
    const sourceIds = url.searchParams.get("sources")?.split(",").filter(Boolean);
    const sources = await listSources(id);
    const results = query.trim() ? (await searchProject(id, query, { sourceIds, limit: 10 })) : [];
    return Response.json({
      projectId: id,
      sources,
      search: { query, results },
      totals: {
        sources: sources.length,
        chunks: sources.reduce((sum, source) => sum + source.chunkCount, 0),
        words: sources.reduce((sum, source) => sum + Math.round(source.charCount / 6), 0),
        review: sources.filter((source) => source.status !== "ready").length,
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params);
    const project = await getProjectBundle(id);
    if (!project) return jsonError("Project not found", 404);
    const contentType = request.headers.get("content-type") ?? "";

    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const files = form.getAll("files").filter((value): value is File => value instanceof File);
      if (!files.length) return jsonError("Attach at least one file.", 422);
      if (files.length > 8) return jsonError("A maximum of 8 files can be added at once.", 422);
      const added = [];
      const errors: { filename: string; message: string }[] = [];
      for (const file of files) {
        try {
          const buffer = Buffer.from(await file.arrayBuffer());
          const source = await ingestFile({ projectId: id, filename: file.name, mimeType: file.type, buffer });
          added.push(source);
        } catch (error) {
          errors.push({ filename: file.name, message: error instanceof DocumentError ? error.message : "Could not process this file." });
        }
      }
      if (!added.length) return Response.json({ error: "No files could be processed.", errors }, { status: 422 });
      return Response.json({ sources: added, errors }, { status: 201 });
    }

    const body = (await request.json().catch(() => null)) as { text?: string; title?: string; sourceType?: "paste" | "note" } | null;
    if (!body?.text?.trim()) return jsonError("Provide text to add to the project knowledge store.", 422);
    const source = await ingestText({ projectId: id, title: body.title ?? "Pasted notes", text: body.text, sourceType: body.sourceType ?? "paste" });
    return Response.json({ source }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
