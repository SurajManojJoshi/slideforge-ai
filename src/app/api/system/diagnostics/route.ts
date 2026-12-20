import { handleRouteError } from "@/lib/api";
import { runDiagnostics } from "@/lib/diagnostics";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST() {
  try {
    const report = await runDiagnostics();
    return Response.json(report);
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function GET() {
  return POST();
}
