import { z } from "zod";
import { handleRouteError, jsonError } from "@/lib/api";
import { ToolInputError, readToolInput } from "@/lib/tools/request";
import { scriptFromSections, splitPastedSlides } from "@/lib/tools/script-from-deck";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const styleSchema = z.enum(["student", "teacher", "business", "investor", "technical", "general"]).catch("general");

/** Stateless: slides are read in memory and the script is returned; nothing is stored. */
export async function POST(request: Request) {
  try {
    const { document, fields, fromFile } = await readToolInput(request, ["pptx", "pdf"], "PowerPoint (.pptx) or PDF");
    const sections = fromFile ? document.sections : splitPastedSlides(document.content);
    if (!sections.filter((section) => section.trim()).length) return jsonError("No slide text was found.", 422);
    const fallbackTitle = fromFile ? document.filename.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ") : "";
    const script = scriptFromSections({
      title: fields.title?.trim() || fallbackTitle,
      sections,
      style: styleSchema.parse(fields.style),
      audience: fields.audience?.trim().slice(0, 120) || undefined,
    });
    if (!script) return jsonError("No slide text was found.", 422);
    return Response.json({ script, slides: script.sections.length, warnings: document.warnings });
  } catch (error) {
    if (error instanceof ToolInputError) return jsonError(error.message, error.status);
    return handleRouteError(error);
  }
}
