/**
 * Non-destructive image crop + focal point.
 *
 * - `crop` is a rectangle in NORMALISED coordinates (0–1) of the ORIGINAL image. The stored bytes are never modified.
 * - `focal` is the point of interest (0–1). It decides what survives when a slot's aspect ratio forces extra trimming.
 * - Slot aspect ratios are the EXPORT slots (what PowerPoint receives). The canvas switches to an aspect-locked box of
 *   the same ratio for slides that carry a crop, so both renderers show the same region (see `cssForCrop`).
 * - Crop only applies to `fit: "cover"`; with `contain` the whole picture is shown, so a crop would be meaningless.
 * Old slides without `crop`/`focal` take none of these code paths.
 */
import { z } from "zod";

export const cropSchema = z
  .object({
    x: z.number().finite().min(0).max(1),
    y: z.number().finite().min(0).max(1),
    w: z.number().finite().min(0.02).max(1),
    h: z.number().finite().min(0.02).max(1),
  })
  .refine((c) => c.x + c.w <= 1 + 1e-6 && c.y + c.h <= 1 + 1e-6, { message: "The crop rectangle must lie inside the image." });

export const focalSchema = z.object({ x: z.number().finite().min(0).max(1), y: z.number().finite().min(0).max(1) });

export type Crop = z.infer<typeof cropSchema>;
export type Focal = z.infer<typeof focalSchema>;

/** Export slot aspect ratios (width / height). Layouts without an image slot cannot be cropped. */
export const IMAGE_SLOT_ASPECT: Record<string, number> = {
  bullets: 330 / 268,
  "image-focus": 480 / 380,
  // Visual layouts (design/visual-layouts.ts): the statement's square side picture and the full-bleed slide.
  statement: 1,
  "image-full": 960 / 540,
};

export const slotAspectFor = (layout: string): number | null => IMAGE_SLOT_ASPECT[layout] ?? null;

/** A figure at least this wide (width / height) spans a bullets slide, its points below it, instead of sitting beside them. */
export const WIDE_FIGURE = 1.9;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));
const CENTRE: Focal = { x: 0.5, y: 0.5 };

/** Pixel aspect ratio of a normalised crop on an image of the given size. */
export const cropAspect = (crop: Crop, imgW: number, imgH: number) => (crop.w * imgW) / (crop.h * imgH);

/**
 * The largest crop with the slot's aspect ratio, scaled by `zoom` (1 = as large as possible, smaller = tighter),
 * centred on `focal` and kept inside the image.
 */
export function maxCrop(imgW: number, imgH: number, slotAspect: number, focal: Focal = CENTRE, zoom = 1): Crop {
  const z = clamp(zoom, 0.05, 1);
  const maxWpx = Math.min(imgW, imgH * slotAspect);
  // Math.min(1, …): floating-point error must never push a full-height/width crop past the image edge.
  const w = Math.min(1, (maxWpx * z) / imgW);
  const h = Math.min(1, (maxWpx * z) / slotAspect / imgH);
  return { x: clamp(focal.x - w / 2, 0, 1 - w), y: clamp(focal.y - h / 2, 0, 1 - h), w, h };
}

/** True when the crop's pixel aspect ratio is within `tolerance` (relative) of the slot's. */
export const cropMatchesSlot = (crop: Crop, imgW: number, imgH: number, slotAspect: number, tolerance = 0.015) =>
  Math.abs(cropAspect(crop, imgW, imgH) / slotAspect - 1) <= tolerance;

/**
 * The region of the original that is actually visible in a slot.
 *  - contain → everything in the base region (crop or whole image), letterboxed.
 *  - cover → the base region trimmed to the slot's aspect ratio around the focal point.
 */
export function resolveVisibleRegion(input: { imgW: number; imgH: number; slotAspect: number; fit?: "cover" | "contain"; crop?: Crop | null; focal?: Focal | null }): Crop {
  const { imgW, imgH, slotAspect } = input;
  const base: Crop = input.fit === "contain" ? { x: 0, y: 0, w: 1, h: 1 } : input.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  if (input.fit === "contain") return base;
  const aspect = cropAspect(base, imgW, imgH);
  if (Math.abs(aspect / slotAspect - 1) < 1e-4) return base;
  const focal = input.focal ?? { x: base.x + base.w / 2, y: base.y + base.h / 2 };
  if (aspect > slotAspect) {
    // Too wide: trim width.
    const w = (base.h * imgH * slotAspect) / imgW;
    return { x: clamp(focal.x - w / 2, base.x, base.x + base.w - w), y: base.y, w, h: base.h };
  }
  const h = (base.w * imgW) / slotAspect / imgH;
  return { x: base.x, y: clamp(focal.y - h / 2, base.y, base.y + base.h - h), w: base.w, h };
}

/** Integer pixel rectangle for `sharp.extract`, always inside the image and at least 1×1. */
export function cropPixels(region: Crop, imgW: number, imgH: number) {
  const left = clamp(Math.round(region.x * imgW), 0, imgW - 1);
  const top = clamp(Math.round(region.y * imgH), 0, imgH - 1);
  const width = clamp(Math.round(region.w * imgW), 1, imgW - left);
  const height = clamp(Math.round(region.h * imgH), 1, imgH - top);
  return { left, top, width, height };
}

/**
 * CSS for an `<img>` absolutely positioned inside an overflow-hidden box whose aspect ratio equals the crop's pixel
 * aspect ratio, so that exactly the crop region is visible and nothing is distorted.
 */
export function cssForCrop(crop: Crop) {
  return {
    position: "absolute" as const,
    width: `${(100 / crop.w).toFixed(4)}%`,
    height: `${(100 / crop.h).toFixed(4)}%`,
    left: `${((-100 * crop.x) / crop.w).toFixed(4)}%`,
    top: `${((-100 * crop.y) / crop.h).toFixed(4)}%`,
    maxWidth: "none",
  };
}

/** Inverse of `cssForCrop`: the source region those percentages reveal. Used to prove canvas ≡ export. */
export function regionFromCss(css: { width: string; height: string; left: string; top: string }): Crop {
  const w = 100 / parseFloat(css.width);
  const h = 100 / parseFloat(css.height);
  return { x: (-parseFloat(css.left) / 100) * w, y: (-parseFloat(css.top) / 100) * h, w, h };
}

/**
 * When an image is replaced, keep what the author meant — "this tight" and "aimed at the subject" — without
 * reusing a rectangle that is meaningless for the new picture. The old focal point belongs to the old image, so the
 * new crop is centred on the new asset's focal point (centre when it has none).
 */
export function carryCropIntent(
  old: { crop?: Crop | null; focal?: Focal | null },
  oldSize: { w: number; h: number } | null,
  next: { w: number; h: number },
  slotAspect: number,
  newFocal?: Focal | null,
): { crop?: Crop; focal?: Focal } {
  if (!old.crop || !oldSize) return {};
  const oldMax = Math.min(oldSize.w, oldSize.h * slotAspect);
  const zoom = oldMax > 0 ? clamp((old.crop.w * oldSize.w) / oldMax, 0.05, 1) : 1;
  const focal = newFocal ?? CENTRE;
  return { crop: maxCrop(next.w, next.h, slotAspect, focal, zoom), focal };
}

/** Validate untrusted crop/focal input from a slide payload. Returns an error message or null. */
export function validateImageGeometry(image: unknown): string | null {
  if (typeof image !== "object" || image === null) return null;
  const { crop, focal } = image as { crop?: unknown; focal?: unknown };
  if (crop !== undefined) {
    const parsed = cropSchema.safeParse(crop);
    if (!parsed.success) return `Invalid image crop: ${parsed.error.issues[0]?.message ?? "bad rectangle"}`;
  }
  if (focal !== undefined) {
    const parsed = focalSchema.safeParse(focal);
    if (!parsed.success) return "Invalid image focal point.";
  }
  return null;
}

/** Move a crop by a normalised delta, keeping it inside the image. */
export function moveCrop(crop: Crop, dx: number, dy: number): Crop {
  return { ...crop, x: clamp(crop.x + dx, 0, 1 - crop.w), y: clamp(crop.y + dy, 0, 1 - crop.h) };
}

/**
 * Resize from the bottom-right handle by a normalised width delta. The slot aspect ratio is locked, the top-left
 * corner stays put, and the result never leaves the image or shrinks below 5% of the largest possible crop.
 */
export function resizeCrop(crop: Crop, dw: number, imgW: number, imgH: number, slotAspect: number): Crop {
  const maxW = Math.min(1 - crop.x, ((1 - crop.y) * slotAspect * imgH) / imgW);
  const minW = Math.min(maxW, 0.05 * Math.min(1, (imgH * slotAspect) / imgW));
  const w = clamp(crop.w + dw, minW, maxW);
  return { x: crop.x, y: crop.y, w, h: Math.min(1 - crop.y, (w * imgW) / slotAspect / imgH) };
}
