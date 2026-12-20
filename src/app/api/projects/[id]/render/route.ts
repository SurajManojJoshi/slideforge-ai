import { handleRouteError } from "@/lib/api";
import { logRun } from "@/lib/repo";
import { renderProjectSlides } from "@/lib/render/visual";
import { ownedParams } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

type Params = { params: Promise<{ id: string }> };

/** Renders the exported slide geometry to real PNGs and audits the pixels. */
export async function POST(_request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params);
    const result = await renderProjectSlides(id);
    await logRun({
      projectId: id,
      agent: "Visual Inspector",
      stage: "render",
      status: result.audit.failed ? "failed" : "complete",
      message: `Rendered ${result.audit.slides} slide(s) at 1280px with sharp; ${result.audit.issues} issue(s), visual score ${result.audit.score}/100.`,
      detail: { audit: result.audit },
    });
    return Response.json(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
