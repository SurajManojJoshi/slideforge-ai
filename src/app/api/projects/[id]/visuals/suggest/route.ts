import { rateLimited } from "@/lib/security/rate-limit";
import { handleRouteError, jsonError } from "@/lib/api";
import { getProjectBundle } from "@/lib/repo";
import { generateJson } from "@/lib/ai/gemini";
import { getGeminiConfig } from "@/lib/capabilities";
import { deriveDeckIntents, refineIntentWording } from "@/lib/visuals/intent";
import { searchOpenverse, type OpenverseHit } from "@/lib/visuals/openverse";
import { z } from "zod";
import { ownedParams } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Params = { params: Promise<{ id: string }> };

/** Photo searches per request. Openverse's anonymous tier allows ~1 request/second, so a deck is processed in small pages. */
const PAGE = 6;

const bodySchema = z.object({ offset: z.number().int().min(0).max(500).default(0), refine: z.boolean().default(false) });

/**
 * Bulk "suggest visuals for the deck". Returns a REVIEWABLE list — it never inserts anything. The person confirms each
 * image individually (the Assets panel calls the normal import route on click).
 */
export async function POST(request: Request, { params }: Params) {
  const limited = rateLimited(request, "edit");
  if (limited) return limited;
  try {
    const { id } = await ownedParams(params);
    const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return jsonError("Invalid request.", 422);
    const project = await getProjectBundle(id);
    if (!project) return jsonError("Project not found", 404);

    let items = deriveDeckIntents(project.slides.map((slide) => ({ id: slide.id, layout: slide.layout, title: slide.title, content: slide.content })));
    let modelNote: string | null = null;
    if (parsed.data.refine) {
      if (!getGeminiConfig().configured) {
        modelNote = "No Gemini key is configured, so the deterministic suggestions are shown unchanged.";
      } else {
        items = await refineIntentWording(items, {
          generate: async (options) => (await generateJson<unknown>({ ...options, temperature: 0.2, attempts: 1, timeoutMs: 20_000 }, z.unknown())).data,
        });
      }
    }

    const photoSlides = items.filter((item) => item.intent.kind === "photo" && item.intent.query);
    const page = photoSlides.slice(parsed.data.offset, parsed.data.offset + PAGE);
    const hitsBySlide = new Map<string, OpenverseHit[]>();
    let searchError: string | null = null;
    for (const item of page) {
      const outcome = await searchOpenverse({ query: item.intent.query!, orientation: item.intent.aspect, limit: 6 });
      if (!outcome.ok) {
        searchError = outcome.message; // stop on the first failure instead of hammering a throttled or unreachable provider
        break;
      }
      hitsBySlide.set(item.slideId, outcome.hits.slice(0, 3));
    }

    const count = (kind: string) => items.filter((item) => item.intent.kind === kind).length;
    return Response.json({
      suggestions: items.map((item, index) => ({ position: index + 1, ...item, hits: hitsBySlide.get(item.slideId) ?? [], searched: hitsBySlide.has(item.slideId) })),
      summary: { photo: count("photo"), diagram: count("diagram"), chart: count("chart"), icon: count("icon"), none: count("none") },
      nextOffset: parsed.data.offset + PAGE < photoSlides.length ? parsed.data.offset + PAGE : null,
      searchError,
      modelNote,
      note: "Suggestions only — nothing has been added to your deck. Insert an image to confirm it; licence and creator are stored with it.",
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
