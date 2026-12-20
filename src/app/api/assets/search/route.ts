import { handleRouteError, jsonError } from "@/lib/api";
import { searchOpenverse } from "@/lib/visuals/openverse";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Openverse image search (public API; licence, creator and Openverse's own attribution line come back with every result).
 * Server-side only so no provider key ever reaches the browser. Results are suggestions: nothing is inserted until the user confirms.
 */
export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const outcome = await searchOpenverse({
      query: url.searchParams.get("q") ?? "",
      orientation: url.searchParams.get("orientation") ?? undefined,
      licence: url.searchParams.get("licence") ?? undefined,
      limit: Number(url.searchParams.get("limit") ?? 12),
    });
    if (!outcome.ok) {
      if (outcome.kind === "invalid") return jsonError(outcome.message, 422);
      return Response.json({ results: [], provider: "Openverse", unavailable: outcome.kind === "unreachable", error: outcome.message, retryAfterSec: outcome.retryAfterSec });
    }
    return Response.json({
      results: outcome.hits,
      total: outcome.total,
      provider: "Openverse",
      note: "Licence, creator and attribution are shown for each image. Check the licence before commercial use; attribution is stored with the asset when inserted.",
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
