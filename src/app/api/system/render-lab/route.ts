import { handleRouteError } from "@/lib/api";
import { runRenderLab } from "@/lib/render/lab";

export const dynamic = "force-dynamic";
export const maxDuration = 240;

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as { themes?: string[]; limit?: number };
    const report = await runRenderLab({ themeIds: Array.isArray(body.themes) ? body.themes.slice(0, 12) : undefined, limit: body.limit });
    return Response.json(report);
  } catch (error) {
    return handleRouteError(error);
  }
}
