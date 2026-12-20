import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { documents } from "@/db/schema";
import { handleRouteError, jsonError } from "@/lib/api";
import { DocumentError, MAX_UPLOAD_BYTES, SUPPORTED_TYPES, extractDocument } from "@/lib/documents/extract";
import { suggestTitle } from "@/lib/documents/title";
import { extractFigures } from "@/lib/documents/figures";
import { owns, visitor, visitorForSave } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET() {
  try {
    const rows = await db
      .select({
        id: documents.id,
        projectId: documents.projectId,
        filename: documents.filename,
        kind: documents.kind,
        bytes: documents.bytes,
        charCount: documents.charCount,
        pageCount: documents.pageCount,
        chunkCount: documents.chunkCount,
        status: documents.status,
        ocrUsed: documents.ocrUsed,
        warnings: documents.warnings,
        createdAt: documents.createdAt,
      })
      .from(documents)
      .where(eq(documents.ownerId, await visitor()))
      .orderBy(desc(documents.createdAt))
      .limit(40);
    return Response.json({
      documents: rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
      supported: SUPPORTED_TYPES.map((type) => ({ kind: type.kind, label: type.label })),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

const MAX_FILES_PER_REQUEST = 6;
/** Per-file limit × file count, plus room for multipart boundaries and form fields. */
const MAX_REQUEST_BYTES = MAX_FILES_PER_REQUEST * MAX_UPLOAD_BYTES + 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  try {
    // Refuse obviously oversized bodies before buffering them into memory.
    const declared = Number(request.headers.get("content-length") ?? 0);
    if (declared > MAX_REQUEST_BYTES) {
      return jsonError(`Upload too large. Send at most ${MAX_FILES_PER_REQUEST} files of ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))}MB each.`, 413);
    }
    const form = await request.formData();
    const files = form.getAll("files").filter((value): value is File => value instanceof File);
    if (!files.length) return jsonError("No files were provided. Attach at least one document.", 422);
    if (files.length > MAX_FILES_PER_REQUEST) return jsonError(`A maximum of ${MAX_FILES_PER_REQUEST} documents can be uploaded per request.`, 422);
    const rawProjectId = form.get("projectId");
    const projectId = typeof rawProjectId === "string" && rawProjectId.trim() ? rawProjectId.trim() : null;
    // Validate before doing any extraction work; a malformed id would otherwise fail at insert time as a 500.
    if (projectId && !UUID.test(projectId)) return jsonError("Invalid projectId.", 422);
    if (projectId && !(await owns("project", projectId))) return jsonError("Project not found", 404);
    const ownerId = await visitorForSave();

    const uploaded: Record<string, unknown>[] = [];
    const errors: { filename: string; message: string }[] = [];

    for (const file of files) {
      try {
        const buffer = Buffer.from(await file.arrayBuffer());
        const extracted = await extractDocument({ filename: file.name, mimeType: file.type, buffer });
        // The PDF's own figures and tables, so a deck about it can show them (no image service involved).
        const figures = extracted.kind === "pdf" ? await extractFigures(buffer) : [];
        const [row] = await db
          .insert(documents)
          .values({
            ownerId,
            projectId,
            filename: extracted.filename,
            kind: extracted.kind,
            mimeType: extracted.mimeType,
            bytes: extracted.bytes,
            charCount: extracted.charCount,
            pageCount: extracted.pageCount,
            chunkCount: extracted.chunks.length,
            status: "ready",
            ocrUsed: extracted.ocrUsed,
            warnings: extracted.warnings,
            content: extracted.content,
            meta: {
              ...extracted.meta,
              chunks: extracted.chunks,
              numericSeries: extracted.numericSeries,
              figures,
              headings: Array.isArray(extracted.meta.headings) ? extracted.meta.headings : [],
            },
          })
          .returning({ id: documents.id });
        uploaded.push({
          id: row.id,
          filename: extracted.filename,
          kind: extracted.kind,
          bytes: extracted.bytes,
          charCount: extracted.charCount,
          pageCount: extracted.pageCount,
          chunkCount: extracted.chunks.length,
          numericSeries: extracted.numericSeries.length,
          warnings: extracted.warnings,
          ocrUsed: extracted.ocrUsed,
          // The file's own title (first slide or heading), so a rebuilt deck is about the file, not its file name.
          suggestedTitle: suggestTitle({ sections: extracted.sections, content: extracted.content, filename: extracted.filename }),
        });
      } catch (error) {
        errors.push({
          filename: file.name,
          message:
            error instanceof DocumentError
              ? error.message
              : "Extraction failed. The file may be corrupted, encrypted or malformed.",
        });
      }
    }

    if (!uploaded.length) {
      return Response.json({ error: "No documents could be processed.", errors }, { status: 422 });
    }
    // Every row was inserted with projectId already set, so no follow-up UPDATE per document is needed.
    return Response.json({ documents: uploaded, errors }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
