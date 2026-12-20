/**
 * Export-time image preparation: applies the non-destructive crop with `sharp` and returns the bitmap PowerPoint
 * receives. The stored asset is never modified. Falls back to the untouched original on any failure — a cropping
 * problem must never fail an export.
 */
import sharp from "sharp";
import { cropPixels, resolveVisibleRegion, slotAspectFor, validateImageGeometry, type Crop, type Focal } from "@/lib/visuals/image-crop";

export type ExportImageSpec = { fit?: "cover" | "contain"; crop?: Crop; focal?: Focal; alt?: string };

export async function prepareImageForExport(input: {
  bytes: Buffer;
  mimeType: string;
  layout: string;
  image: ExportImageSpec | undefined;
}): Promise<{ dataUrl: string; cropped: boolean; note?: string; width?: number; height?: number }> {
  const original = `data:${input.mimeType};base64,${input.bytes.toString("base64")}`;
  const image = input.image;
  // Pixel size is needed by the exporter so pptxgenjs' cover/contain can compute a real crop instead of stretching.
  const size = await sharp(input.bytes).metadata().then((meta) => (meta.width && meta.height ? { width: meta.width, height: meta.height } : {})).catch(() => ({}));
  const slotAspect = slotAspectFor(input.layout);
  if (!image || (!image.crop && !image.focal) || image.fit === "contain" || !slotAspect) return { dataUrl: original, cropped: false, ...size };
  if (validateImageGeometry(image)) return { dataUrl: original, cropped: false, note: "Invalid crop ignored; original image used.", ...size };
  try {
    const meta = await sharp(input.bytes).metadata();
    if (!meta.width || !meta.height) return { dataUrl: original, cropped: false };
    const region = resolveVisibleRegion({ imgW: meta.width, imgH: meta.height, slotAspect, fit: "cover", crop: image.crop, focal: image.focal });
    const rect = cropPixels(region, meta.width, meta.height);
    const pipeline = sharp(input.bytes).extract(rect);
    const isPng = input.mimeType === "image/png" || input.mimeType === "image/gif" || input.mimeType === "image/svg+xml" || input.mimeType === "image/webp";
    const out = isPng ? await pipeline.png({ compressionLevel: 9 }).toBuffer() : await pipeline.jpeg({ quality: 92 }).toBuffer();
    return { dataUrl: `data:${isPng ? "image/png" : "image/jpeg"};base64,${out.toString("base64")}`, cropped: true, width: rect.width, height: rect.height };
  } catch (error) {
    return { dataUrl: original, cropped: false, note: `Crop could not be applied (${error instanceof Error ? error.message.slice(0, 80) : "unknown"}); original image used.`, ...size };
  }
}

type AssetBytes = { id: string; mimeType: string; dataBase64: string; altText: string; credit: string | null; licence: string | null };
type SlideImageInput = { id: string; layout: string; content: { image?: ExportImageSpec & { assetId?: string; dataUrl?: string; credit?: string; licence?: string } } | null };

export type SlideImageData = { dataUrl: string; credit?: string; licence?: string; alt?: string; width?: number; height?: number };

/**
 * Per-slide background pictures for the exporter: resized/cropped to the 16:9 slide around the focal point and
 * re-encoded as JPEG to keep the PPTX small. Never throws — a broken background simply is not exported.
 */
export async function buildBackgroundDataMap(
  slides: { id: string; content: { background?: { assetId?: string; opacity?: number; alt?: string; focal?: Focal } } | null }[],
  assets: Map<string, AssetBytes>,
): Promise<Map<string, { dataUrl: string; opacity: number; alt?: string }>> {
  const out = new Map<string, { dataUrl: string; opacity: number; alt?: string }>();
  for (const slide of slides) {
    const background = slide.content?.background;
    const asset = background?.assetId ? assets.get(background.assetId) : undefined;
    if (!background || !asset) continue;
    try {
      const focal = background.focal ?? { x: 0.5, y: 0.5 };
      const position = focal.y < 0.35 ? (focal.x < 0.35 ? "northwest" : focal.x > 0.65 ? "northeast" : "north") : focal.y > 0.65 ? (focal.x < 0.35 ? "southwest" : focal.x > 0.65 ? "southeast" : "south") : focal.x < 0.35 ? "west" : focal.x > 0.65 ? "east" : "centre";
      const jpeg = await sharp(Buffer.from(asset.dataBase64, "base64")).resize({ width: 1920, height: 1080, fit: "cover", position }).jpeg({ quality: 84 }).toBuffer();
      out.set(slide.id, { dataUrl: `data:image/jpeg;base64,${jpeg.toString("base64")}`, opacity: background.opacity ?? 0.3, alt: background.alt || asset.altText || undefined });
    } catch {
      /* skipped: the slide exports with its plain background */
    }
  }
  return out;
}

/** Per-slide image payload for the exporter: asset bytes (or inline data URL) with crop applied. Never throws. */
export async function buildImageDataMap(slides: SlideImageInput[], assets: Map<string, AssetBytes>): Promise<Map<string, SlideImageData>> {
  const out = new Map<string, SlideImageData>();
  for (const slide of slides) {
    const image = slide.content?.image;
    if (!image) continue;
    const asset = image.assetId ? assets.get(image.assetId) : undefined;
    let bytes: Buffer | null = null;
    let mimeType = "image/png";
    if (asset) {
      bytes = Buffer.from(asset.dataBase64, "base64");
      mimeType = asset.mimeType;
    } else if (image.dataUrl?.startsWith("data:")) {
      const [meta, b64] = image.dataUrl.split(",");
      mimeType = meta.match(/data:([^;]+)/)?.[1] ?? "image/png";
      bytes = Buffer.from(b64 ?? "", "base64");
    }
    if (!bytes || !bytes.byteLength) continue;
    const prepared = await prepareImageForExport({ bytes, mimeType, layout: slide.layout, image });
    out.set(slide.id, {
      dataUrl: prepared.dataUrl,
      credit: asset ? asset.credit ?? undefined : image.credit,
      licence: asset ? asset.licence ?? undefined : image.licence,
      alt: image.alt?.trim() || asset?.altText || undefined,
      width: prepared.width,
      height: prepared.height,
    });
  }
  return out;
}
