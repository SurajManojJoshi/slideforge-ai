import { z } from "zod";
import { handleRouteError, jsonError } from "@/lib/api";
import { buildPptx } from "@/lib/pptx/build";
import { THEMES, getTheme } from "@/lib/themes";
import { slugify } from "@/lib/text";
import { DIAGRAM_TOOL_LIMITS, diagramFromText } from "@/lib/tools/diagram-input";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const bodySchema = z.object({
  text: z.string().min(1).max(DIAGRAM_TOOL_LIMITS.chars),
  mode: z.enum(["auto", "process", "flowchart", "mindmap", "timeline"]).default("auto"),
  title: z.string().trim().max(120).optional(),
  themeId: z.string().max(60).optional(),
});

/**
 * Stateless: re-parses the text on the server (the same parser as the browser preview, so the request cannot smuggle
 * an arbitrary diagram) and returns a one-slide PowerPoint whose boxes and arrows are native, editable shapes.
 */
export async function POST(request: Request) {
  try {
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return jsonError(parsed.error.issues[0]?.message ?? "Invalid diagram request", 422);
    const { text, mode, title, themeId } = parsed.data;
    const result = diagramFromText(text, mode, title);
    if (!result.ok) return jsonError(result.error, 422);
    const theme = getTheme(THEMES.some((entry) => entry.id === themeId) ? themeId : "minimal-light");
    const slideTitle = title || result.spec.title || "Diagram";
    const { buffer } = await buildPptx({
      title: slideTitle,
      slides: [{ layout: "diagram", title: slideTitle, content: { title: slideTitle, diagram: { ...result.spec, render: "native" } } }],
      theme,
    });
    const filename = `${slugify(slideTitle).slice(0, 60) || "diagram"}.pptx`;
    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
