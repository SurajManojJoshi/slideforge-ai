import { handleRouteError, jsonError } from "@/lib/api";
import { getProjectBundle } from "@/lib/repo";
import { buildPresentationScript } from "@/lib/generate/script";
import { detectAudienceStyle, type AudienceStyle } from "@/lib/generate/understand";
import { slugify } from "@/lib/text";
import { ownedParams } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const STYLES = new Set<AudienceStyle>(["student", "teacher", "business", "investor", "technical", "general"]);

/**
 * The complete presentation speech, rebuilt from the deck's CURRENT slides (so edits are always reflected).
 *   ?format=json (default) | txt | md   — txt/md are served as downloads.
 */
export async function GET(request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params);
    const project = await getProjectBundle(id);
    if (!project) return jsonError("Project not found", 404);
    if (!project.slides.length) return jsonError("This deck has no slides yet.", 422);

    const configured = (project.settings as { audienceStyle?: string } | null)?.audienceStyle;
    const style: AudienceStyle = configured && configured !== "auto" && STYLES.has(configured as AudienceStyle) ? (configured as AudienceStyle) : detectAudienceStyle(project.audience, project.topic);
    const script = buildPresentationScript({
      title: project.title,
      style,
      audience: project.audience,
      slides: project.slides.map((slide) => ({ layout: slide.layout, title: slide.title, content: slide.content })),
    });

    const format = new URL(request.url).searchParams.get("format") ?? "json";
    if (format === "txt" || format === "md") {
      const body = format === "md" ? script.markdown : script.text;
      const filename = `${slugify(project.title)}-script.${format}`;
      return new Response(body, {
        headers: {
          "Content-Type": format === "md" ? "text/markdown; charset=utf-8" : "text/plain; charset=utf-8",
          "Content-Disposition": `attachment; filename="${filename}"`,
          "Cache-Control": "no-store",
        },
      });
    }
    return Response.json({ script });
  } catch (error) {
    return handleRouteError(error);
  }
}
