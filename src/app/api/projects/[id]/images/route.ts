import { z } from "zod";
import { handleRouteError, jsonError } from "@/lib/api";
import { getProjectBundle } from "@/lib/repo";
import { providerStatus } from "@/lib/images/providers";
import { IMAGE_STYLES, suggestImageStyle, type ImageStyleId } from "@/lib/images/styles";
import { smartPlacement } from "@/lib/images/placement";
import { applyAsset, deckStyle, generateCandidates, illustrateDeck, makeInfographic, placeOwnPictures, removeBackground, setBackgroundOpacity, setDeckStyle, webPictureDeck, autoPictureDeck } from "@/lib/images/service";
import { ImageProviderError } from "@/lib/images/providers";
import { buildInfographic } from "@/lib/images/infographic";
import { ownedParams } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";
// Generation is slow (online ~8–20 s per picture, local GPUs longer); "illustrate deck" makes several.
export const maxDuration = 300;

type Params = { params: Promise<{ id: string }> };

const styleIds = IMAGE_STYLES.map((style) => style.id) as [ImageStyleId, ...ImageStyleId[]];
const uuid = z.string().uuid();

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("generate"), slideId: uuid, purpose: z.enum(["illustration", "background"]).default("illustration"), style: z.enum(styleIds).optional(), count: z.number().int().min(1).max(3).default(3), startVariation: z.number().int().min(0).max(10_000).default(0), subject: z.string().trim().max(300).optional() }),
  z.object({ action: z.literal("apply"), slideId: uuid, assetId: uuid, placement: z.enum(["auto", "side", "main", "background"]).default("auto") }),
  z.object({ action: z.literal("infographic"), slideId: uuid }),
  z.object({ action: z.literal("illustrate"), style: z.enum(styleIds).optional(), limit: z.number().int().min(1).max(8).default(5) }),
  // Free-licence web photos (Openverse) on the slides that need a picture.
  z.object({ action: z.literal("web"), limit: z.number().int().min(1).max(8).default(3) }),
  // "Best for the topic": the 2–3 pictures that help most (web photos first, AI pictures only to fill a gap).
  z.object({ action: z.literal("auto"), limit: z.number().int().min(1).max(5).default(3) }),
  // The user's own pictures (uploaded first as assets of this deck), placed in order on the slides that need one.
  z.object({ action: z.literal("place"), assetIds: z.array(uuid).min(1).max(12) }),
  z.object({ action: z.literal("style"), style: z.enum(styleIds) }),
  z.object({ action: z.literal("remove-background"), slideId: uuid }),
  z.object({ action: z.literal("background-strength"), slideId: uuid, opacity: z.number().min(0.1).max(0.9) }),
]);

/** Image studio state: who generates, the deck style, and where each slide would get a picture. */
export async function GET(_request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params);
    const project = await getProjectBundle(id);
    if (!project) return jsonError("Project not found", 404);
    const settings = (project.settings ?? {}) as Record<string, unknown>;
    return Response.json({
      provider: providerStatus(),
      style: typeof settings.imageStyle === "string" ? deckStyle(settings) : suggestImageStyle({ audience: project.audience, tone: project.tone }),
      styleChosen: typeof settings.imageStyle === "string",
      styles: IMAGE_STYLES.map(({ id: styleId, label, description, icon, offline }) => ({ id: styleId, label, description, icon, offline: Boolean(offline) })),
      slides: project.slides.map((slide) => ({
        slideId: slide.id,
        ...smartPlacement(slide.layout, slide.content),
        hasImage: Boolean(slide.content.image?.assetId),
        hasBackground: Boolean(slide.content.background?.assetId),
        infographic: Boolean(buildInfographic(slide, project.theme)),
      })),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params);
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return jsonError(parsed.error.issues[0]?.message ?? "Invalid image request", 422);
    const body = parsed.data;
    const reload = async () => getProjectBundle(id);

    switch (body.action) {
      case "generate": {
        const result = await generateCandidates({ projectId: id, slideId: body.slideId, purpose: body.purpose, style: body.style, count: body.count, startVariation: body.startVariation, subject: body.subject });
        if (!result.candidates.length) return jsonError(result.errors[0] ?? "No picture could be generated.", 502, { provider: result.provider });
        return Response.json(result);
      }
      case "apply": {
        const applied = await applyAsset({ projectId: id, slideId: body.slideId, assetId: body.assetId, placement: body.placement });
        return Response.json({ ...applied, project: await reload() });
      }
      case "infographic": {
        const made = await makeInfographic(id, body.slideId);
        return Response.json({ ...made, project: await reload() });
      }
      case "illustrate": {
        const result = await illustrateDeck({ projectId: id, style: body.style, limit: body.limit });
        return Response.json({ ...result, project: await reload() });
      }
      case "web": {
        const result = await webPictureDeck({ projectId: id, limit: body.limit });
        return Response.json({ ...result, project: await reload() });
      }
      case "auto": {
        const result = await autoPictureDeck({ projectId: id, limit: body.limit });
        return Response.json({ ...result, project: await reload() });
      }
      case "place": {
        const result = await placeOwnPictures({ projectId: id, assetIds: body.assetIds });
        return Response.json({ ...result, project: await reload() });
      }
      case "style": {
        await setDeckStyle(id, body.style);
        return Response.json({ style: body.style });
      }
      case "remove-background": {
        await removeBackground(id, body.slideId);
        return Response.json({ project: await reload() });
      }
      case "background-strength": {
        await setBackgroundOpacity(id, body.slideId, body.opacity);
        return Response.json({ project: await reload() });
      }
    }
  } catch (error) {
    if (error instanceof ImageProviderError) return jsonError(error.message, error.status);
    return handleRouteError(error);
  }
}
