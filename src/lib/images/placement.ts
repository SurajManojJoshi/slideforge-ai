/**
 * Smart image placement + smart cropping.
 *
 *  - side       : text slides with an image slot (Statement + points) get the picture beside the text.
 *  - main       : the Image focus layout is built around a picture.
 *  - background : cover, section, quote, Q&A and card slides have no image slot, so a soft background with a
 *                 readability veil is used instead of squeezing a picture in.
 *  - none       : data and structure slides (charts, tables, KPIs, diagrams, code, maths, timelines, sources…) stay
 *                 clean — a picture would compete with the information. The person can still force a background.
 *
 * Cropping: the focal point found by the quality checker centres the crop on the subject for the layout's exact slot
 * shape, so what the canvas shows is what PowerPoint receives.
 */
import type { LayoutId, SlideContent } from "@/lib/types";
import { maxCrop, slotAspectFor } from "@/lib/visuals/image-crop";
import { convertContentForLayout } from "@/lib/layout-intelligence";

export type Placement = "side" | "main" | "background" | "none";

const SIDE = new Set(["bullets"]);
const MAIN = new Set(["image-focus"]);
// Not "conclusion": its takeaways sit directly on the background, and a busy photo behind them hurt reading (2026-12-11).
const BACKGROUND = new Set(["title", "section", "quote", "qa", "cards", "product-showcase", "two-column", "problem-solution", "case-study"]);

export function smartPlacement(layout: string, content: SlideContent): { placement: Placement; reason: string } {
  if (SIDE.has(layout)) {
    const words = [content.body ?? "", ...(content.bullets ?? [])].join(" ").split(/\s+/).filter(Boolean).length;
    if ((content.bullets?.length ?? 0) > 5 || words > 90) return { placement: "background", reason: "This slide is text-heavy, so a soft background keeps every word readable." };
    return { placement: "side", reason: "A picture beside the points supports them without hiding any text." };
  }
  if (MAIN.has(layout)) return { placement: "main", reason: "This layout is built around a picture." };
  if (BACKGROUND.has(layout)) return { placement: "background", reason: "This layout has no picture slot; a soft background adds atmosphere and keeps the text readable." };
  return { placement: "none", reason: "Charts, tables, diagrams and other data slides stay clean — a picture would compete with the information." };
}

type AssetInfo = { id: string; url: string; width: number | null; height: number | null; alt: string; credit: string | null; licence: string | null };

/**
 * Puts an asset on a slide at the given placement. Returns the new content and layout ("side" on a non-bullets slide
 * switches to the Statement + points layout when the content converts cleanly; otherwise it falls back to background).
 */
export function applyPlacement(input: { layout: LayoutId; content: SlideContent; asset: AssetInfo; placement: Exclude<Placement, "none">; focal: { x: number; y: number } }): { layout: LayoutId; content: SlideContent; placement: Exclude<Placement, "none"> } {
  const { asset, focal } = input;
  let layout = input.layout;
  let content = { ...input.content };
  let placement = input.placement;

  if (placement === "background") {
    content.background = {
      assetId: asset.id,
      url: asset.url,
      alt: asset.alt,
      credit: asset.credit ?? undefined,
      licence: asset.licence ?? undefined,
      opacity: content.background?.opacity ?? (layout === "title" || layout === "section" ? 0.45 : 0.3),
      focal,
    };
    return { layout, content, placement };
  }

  const target: LayoutId = placement === "main" ? (MAIN.has(layout) ? layout : "image-focus") : "bullets";
  if (target !== layout) {
    const converted = convertContentForLayout(content, target, layout);
    if (converted.converted || converted.compatible || target === "image-focus") {
      content = converted.converted ? converted.content : content;
      layout = target;
    } else {
      // The slide's content does not fit a picture slot: keep it intact and use a background instead.
      return applyPlacement({ ...input, placement: "background" });
    }
  }
  const aspect = slotAspectFor(layout);
  const crop = aspect && asset.width && asset.height ? maxCrop(asset.width, asset.height, aspect, focal, 1) : undefined;
  content.image = {
    assetId: asset.id,
    url: asset.url,
    alt: asset.alt,
    credit: asset.credit ?? undefined,
    licence: asset.licence ?? undefined,
    fit: "cover",
    ...(crop ? { crop, focal } : { focal }),
  };
  return { layout, content, placement };
}
