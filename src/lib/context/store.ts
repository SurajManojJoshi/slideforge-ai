import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { documents } from "@/db/schema";
import { DocumentError, chunkContent, extractDocument, validateUpload, type DocumentChunk, type NumericSeries } from "@/lib/documents/extract";
import { contentHash, searchPassages, type Passage, type RetrievedPassage } from "@/lib/context/retrieve";
import { hashString, safeFilename, unique, wordCount } from "@/lib/text";

/**
 * Project Context Store.
 * Full text is always preserved (never only embeddings); chunks and metadata sit beside it so every
 * generated claim can be traced back to a file, page or pasted note.
 */

export type StoredSource = {
  id: string;
  filename: string;
  kind: string;
  sourceType: string;
  bytes: number;
  charCount: number;
  pageCount: number | null;
  chunkCount: number;
  numericSeries: number;
  status: string;
  ocrUsed: boolean;
  ocrConfidence: number | null;
  included: boolean;
  reviewed: boolean;
  warnings: string[];
  contentHash: string;
  createdAt: string;
  duplicate?: boolean;
};

type SourceMeta = {
  chunks?: DocumentChunk[];
  numericSeries?: NumericSeries[];
  headings?: string[];
  sections?: { heading: string; locator: string; text: string }[];
  corrections?: { at: string; note: string }[];
};

function meta(row: { meta: unknown }): SourceMeta {
  const value = (row.meta ?? {}) as SourceMeta;
  return {
    chunks: Array.isArray(value.chunks) ? value.chunks : [],
    numericSeries: Array.isArray(value.numericSeries) ? value.numericSeries : [],
    headings: Array.isArray(value.headings) ? value.headings : [],
    sections: Array.isArray(value.sections) ? value.sections : [],
    corrections: Array.isArray(value.corrections) ? value.corrections : [],
  };
}

function toStored(row: typeof documents.$inferSelect): StoredSource {
  const parsed = meta(row);
  return {
    id: row.id,
    filename: row.filename,
    kind: row.kind,
    sourceType: row.sourceType,
    bytes: row.bytes,
    charCount: row.charCount,
    pageCount: row.pageCount,
    chunkCount: row.chunkCount,
    numericSeries: (parsed.numericSeries ?? []).length,
    status: row.status,
    ocrUsed: row.ocrUsed,
    ocrConfidence: row.ocrConfidence,
    included: row.included,
    reviewed: row.reviewed,
    warnings: Array.isArray(row.warnings) ? row.warnings : [],
    contentHash: row.contentHash,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Duplicate detection is project-scoped: the same page pasted twice must not double-count as evidence. */
export async function findDuplicate(projectId: string, hash: string): Promise<StoredSource | null> {
  if (!hash) return null;
  const rows = await db
    .select()
    .from(documents)
    .where(and(eq(documents.projectId, projectId), eq(documents.contentHash, hash)))
    .limit(1);
  return rows[0] ? toStored(rows[0]) : null;
}

function buildRows(input: {
  projectId: string;
  filename: string;
  kind: string;
  sourceType: string;
  mimeType: string;
  bytes: number;
  content: string;
  chunks: DocumentChunk[];
  numericSeries: NumericSeries[];
  pageCount: number | null;
  warnings: string[];
  ocrUsed: boolean;
  ocrConfidence: number | null;
  extraMeta?: Record<string, unknown>;
}) {
  return {
    projectId: input.projectId,
    filename: input.filename,
    kind: input.kind,
    sourceType: input.sourceType,
    mimeType: input.mimeType,
    bytes: input.bytes,
    charCount: input.content.length,
    pageCount: input.pageCount,
    chunkCount: input.chunks.length,
    status: input.warnings.length ? "review" : "ready",
    ocrUsed: input.ocrUsed,
    ocrConfidence: input.ocrConfidence,
    warnings: input.warnings,
    content: input.content,
    contentHash: contentHash({ filename: input.filename, text: input.content }),
    meta: {
      ...(input.extraMeta ?? {}),
      chunks: input.chunks,
      numericSeries: input.numericSeries,
      headings: (input.extraMeta?.headings as string[] | undefined) ?? [],
    } satisfies SourceMeta,
  };
}

export async function ingestFile(input: {
  projectId: string;
  filename: string;
  mimeType: string;
  buffer: Buffer;
  sourceType?: "upload" | "image";
}): Promise<StoredSource> {
  validateUpload({ filename: input.filename, mimeType: input.mimeType, bytes: input.buffer.byteLength });
  const extracted = await extractDocument({ filename: input.filename, mimeType: input.mimeType, buffer: input.buffer });
  const hash = contentHash({ filename: extracted.filename, text: extracted.content });
  const duplicate = await findDuplicate(input.projectId, hash);
  if (duplicate) return { ...duplicate, duplicate: true };

  const [row] = await db
    .insert(documents)
    .values(
      buildRows({
        projectId: input.projectId,
        filename: extracted.filename,
        kind: extracted.kind,
        sourceType: input.sourceType ?? "upload",
        mimeType: extracted.mimeType,
        bytes: extracted.bytes,
        content: extracted.content,
        chunks: extracted.chunks,
        numericSeries: extracted.numericSeries,
        pageCount: extracted.pageCount,
        warnings: extracted.warnings,
        ocrUsed: extracted.ocrUsed,
        ocrConfidence: extracted.ocrUsed ? 72 : null,
        extraMeta: extracted.meta,
      }),
    )
    .returning();
  return toStored(row);
}

/** Large pasted text / notes: bounded chunking, same store, same provenance rules. */
export async function ingestText(input: {
  projectId: string;
  title: string;
  text: string;
  sourceType?: "paste" | "note";
}): Promise<StoredSource> {
  const text = input.text.replace(/\u0000/g, "").replace(/\r\n?/g, "\n").trim();
  if (wordCount(text) < 8) throw new DocumentError("Paste at least a sentence or two so the deck has something to ground on.", 422);
  if (text.length > 400_000) throw new DocumentError("Pasted text is capped at 400,000 characters. Split it into several notes.", 413);
  const filename = `${safeFilename(input.title || "Pasted notes")}.txt`;
  const hash = contentHash({ filename, text });
  const duplicate = await findDuplicate(input.projectId, hash);
  if (duplicate) return { ...duplicate, duplicate: true };

  const paragraphs = text.split(/\n{2,}/).filter((paragraph) => paragraph.trim());
  const headings = unique(
    paragraphs
      .map((paragraph) => paragraph.trim())
      .filter((paragraph) => paragraph.length > 6 && paragraph.length < 90 && !/[.!?]$/.test(paragraph)),
    (heading) => heading.toLowerCase(),
  ).slice(0, 16);
  const chunks = chunkContent(text, filename);
  const [row] = await db
    .insert(documents)
    .values(
      buildRows({
        projectId: input.projectId,
        filename,
        kind: "text",
        sourceType: input.sourceType ?? "paste",
        mimeType: "text/plain",
        bytes: Buffer.byteLength(text, "utf8"),
        content: text,
        chunks,
        numericSeries: [],
        pageCount: null,
        warnings: [],
        ocrUsed: false,
        ocrConfidence: null,
        extraMeta: { headings, words: wordCount(text) },
      }),
    )
    .returning();
  return toStored(row);
}

export async function listSources(projectId: string): Promise<StoredSource[]> {
  const rows = await db.select().from(documents).where(eq(documents.projectId, projectId)).orderBy(desc(documents.createdAt));
  return rows.map(toStored);
}

export async function getSource(projectId: string, sourceId: string) {
  const [row] = await db
    .select()
    .from(documents)
    .where(and(eq(documents.projectId, projectId), eq(documents.id, sourceId)))
    .limit(1);
  if (!row) return null;
  const parsed = meta(row);
  return {
    ...toStored(row),
    content: row.content,
    headings: parsed.headings ?? [],
    chunks: parsed.chunks ?? [],
    numericSeries: parsed.numericSeries ?? [],
    corrections: parsed.corrections ?? [],
  };
}

export async function projectPassages(projectId: string, sourceIds?: string[]): Promise<Passage[]> {
  const rows = await db.select().from(documents).where(eq(documents.projectId, projectId));
  const passages: Passage[] = [];
  for (const row of rows) {
    if (!row.included) continue;
    if (sourceIds?.length && !sourceIds.includes(row.id)) continue;
    const parsed = meta(row);
    for (const [index, chunk] of (parsed.chunks ?? []).entries()) {
      passages.push({
        id: `${row.id}-${chunk.id}-${index}`,
        sourceId: row.id,
        source: row.filename,
        locator: chunk.locator || row.filename,
        section: parsed.headings?.[Math.min(index, Math.max(0, (parsed.headings?.length ?? 1) - 1))] ?? undefined,
        text: chunk.text,
        ordinal: index,
      });
    }
  }
  return passages;
}

export async function searchProject(projectId: string, query: string, options?: { sourceIds?: string[]; limit?: number }): Promise<RetrievedPassage[]> {
  if (!query.trim()) return [];
  return searchPassages(await projectPassages(projectId), query, { limit: options?.limit ?? 8, sourceIds: options?.sourceIds });
}

export async function setSourceIncluded(projectId: string, sourceId: string, included: boolean) {
  await db
    .update(documents)
    .set({ included, updatedAt: new Date() })
    .where(and(eq(documents.projectId, projectId), eq(documents.id, sourceId)));
}

/** Manual OCR correction: the corrected text becomes authoritative and chunks are rebuilt from it. */
export async function correctSourceText(projectId: string, sourceId: string, text: string, note: string) {
  const existing = await getSource(projectId, sourceId);
  if (!existing) throw Object.assign(new Error("Source not found"), { status: 404 });
  const clean = text.replace(/\u0000/g, "").trim();
  if (wordCount(clean) < 4) throw new DocumentError("Corrected text is too short to use as a source.", 422);
  const chunks = chunkContent(clean, existing.filename);
  const parsed = meta({ meta: { chunks: existing.chunks, headings: existing.headings, corrections: existing.corrections } });
  await db
    .update(documents)
    .set({
      content: clean,
      charCount: clean.length,
      chunkCount: chunks.length,
      contentHash: contentHash({ filename: existing.filename, text: clean }),
      reviewed: true,
      status: "ready",
      warnings: [],
      meta: {
        chunks,
        numericSeries: existing.numericSeries ?? [],
        headings: existing.headings,
        corrections: [...(parsed.corrections ?? []), { at: new Date().toISOString(), note: note.slice(0, 160) }],
      },
      updatedAt: new Date(),
    })
    .where(and(eq(documents.projectId, projectId), eq(documents.id, sourceId)));
  return getSource(projectId, sourceId);
}

export async function reprocessSource(projectId: string, sourceId: string) {
  const existing = await getSource(projectId, sourceId);
  if (!existing) throw Object.assign(new Error("Source not found"), { status: 404 });
  const chunks = chunkContent(existing.content, existing.filename);
  await db
    .update(documents)
    .set({ chunkCount: chunks.length, meta: { ...meta({ meta: { chunks: existing.chunks, headings: existing.headings } }), chunks }, updatedAt: new Date() })
    .where(and(eq(documents.projectId, projectId), eq(documents.id, sourceId)));
  return { chunks: chunks.length, note: "Re-chunked from preserved full text. Original binary is not retained, so re-upload to re-run extraction or OCR." };
}

/** Deletion removes the full text, chunks and metadata together (no orphaned context). */
export async function deleteSource(projectId: string, sourceId: string) {
  const [row] = await db
    .select({ id: documents.id })
    .from(documents)
    .where(and(eq(documents.projectId, projectId), eq(documents.id, sourceId)))
    .limit(1);
  if (!row) throw Object.assign(new Error("Source not found"), { status: 404 });
  await db.delete(documents).where(eq(documents.id, sourceId));
  return { deleted: sourceId, removes: ["full text", "chunks", "metadata", "numeric series"] };
}

export function sourceFingerprint(filename: string, text: string) {
  return hashString(`${filename}:${text.length}`);
}
