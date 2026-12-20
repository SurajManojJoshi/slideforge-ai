import { handleRouteError } from "@/lib/api";
import { runStressLab, runTemplateLab } from "@/lib/lab";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as { themeIds?: string[]; mode?: string };
    const themeIds = Array.isArray(body.themeIds) ? body.themeIds.filter((value): value is string => typeof value === "string").slice(0, 12) : undefined;
    if (body.mode === "stress") {
      return Response.json(await runStressLab({ limit: themeIds?.length ? themeIds.length : undefined }));
    }
    const report = await runTemplateLab({ themeIds });
    return Response.json(report);
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function GET() {
  return POST(new Request("http://localhost/api/system/template-lab", { method: "POST", body: "{}" }));
}
