import { handleRouteError, jsonError } from "@/lib/api";
import { ToolInputError, readToolInput } from "@/lib/tools/request";
import { summarizeDocument } from "@/lib/tools/summary";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Stateless: the document is extracted and summarised in memory; nothing is stored. */
export async function POST(request: Request) {
  try {
    const { document, fields } = await readToolInput(request, ["pptx", "pdf", "docx", "markdown", "text"], "PowerPoint, PDF, Word, Markdown or text");
    const summary = summarizeDocument({ filename: document.filename, kind: document.kind, content: document.content, chunks: document.chunks, sections: document.sections, title: fields.title });
    if (!summary.keyPoints.length && !summary.sections.some((section) => section.summary)) {
      return jsonError("There is not enough running text to summarise. Try a document with full sentences.", 422);
    }
    return Response.json({ summary, warnings: document.warnings });
  } catch (error) {
    if (error instanceof ToolInputError) return jsonError(error.message, error.status);
    return handleRouteError(error);
  }
}
