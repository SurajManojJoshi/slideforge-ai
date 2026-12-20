/**
 * Input for the stateless tool endpoints: either one uploaded file (multipart field "file") or pasted text (JSON or
 * multipart field "text"). Files are extracted in memory with the same validation as uploads and are never stored.
 */
import { DocumentError, MAX_UPLOAD_BYTES, chunkContent, extractDocument, type ExtractedDocument } from "@/lib/documents/extract";

export const TOOL_TEXT_LIMIT = 200_000;

export class ToolInputError extends Error {
  status: number;
  constructor(message: string, status = 422) {
    super(message);
    this.status = status;
  }
}

export type ToolInput = { document: ExtractedDocument; fields: Record<string, string>; fromFile: boolean };

/** Reads the request; `kinds` lists the accepted file kinds (as detected by the extractor). */
export async function readToolInput(request: Request, kinds: string[], kindsLabel: string): Promise<ToolInput> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_UPLOAD_BYTES + 512 * 1024) throw new ToolInputError(`The file is too large. The limit is ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB.`, 413);
  const type = request.headers.get("content-type") ?? "";
  const fields: Record<string, string> = {};
  let file: File | null = null;
  let text = "";

  if (type.includes("multipart/form-data")) {
    const form = await request.formData().catch(() => null);
    if (!form) throw new ToolInputError("The upload could not be read.");
    for (const [key, value] of form.entries()) {
      if (key === "file" && value instanceof File) file = value;
      else if (typeof value === "string") fields[key] = value.slice(0, key === "text" ? TOOL_TEXT_LIMIT + 1 : 400);
    }
    text = fields.text ?? "";
  } else {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") throw new ToolInputError("Send a file or some text.");
    for (const [key, value] of Object.entries(body)) if (typeof value === "string") fields[key] = value.slice(0, key === "text" ? TOOL_TEXT_LIMIT + 1 : 400);
    text = fields.text ?? "";
  }

  if (file && file.size > 0) {
    let document: ExtractedDocument;
    try {
      document = await extractDocument({ filename: file.name, mimeType: file.type, buffer: Buffer.from(await file.arrayBuffer()) });
    } catch (error) {
      if (error instanceof DocumentError) throw new ToolInputError(error.message, error.status === 413 ? 413 : 422);
      throw new ToolInputError("The file could not be read. It may be corrupted, encrypted or malformed.");
    }
    if (!kinds.includes(document.kind)) throw new ToolInputError(`This tool accepts ${kindsLabel} files.`);
    return { document, fields, fromFile: true };
  }

  const trimmed = text.replace(/\r/g, "").trim();
  if (trimmed.length < 20) throw new ToolInputError("Upload a file or paste at least a few sentences of text.");
  if (trimmed.length > TOOL_TEXT_LIMIT) throw new ToolInputError(`Paste at most ${TOOL_TEXT_LIMIT.toLocaleString("en")} characters.`, 413);
  const filename = "Your text";
  return {
    document: {
      filename,
      kind: "text",
      mimeType: "text/plain",
      bytes: Buffer.byteLength(trimmed),
      content: trimmed,
      charCount: trimmed.length,
      pageCount: null,
      chunks: chunkContent(trimmed, filename),
      numericSeries: [],
      warnings: [],
      ocrUsed: false,
      meta: {},
      sections: [],
    },
    fields,
    fromFile: false,
  };
}
