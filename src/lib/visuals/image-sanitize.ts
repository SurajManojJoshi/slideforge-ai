/**
 * Raster normalisation for stored images: decode → apply EXIF orientation → re-encode WITHOUT metadata.
 * This removes EXIF/XMP/IPTC (GPS position, camera serial, author), and guarantees the bytes really are the declared raster
 * format (a file that merely claims to be image/png but is something else fails to decode or is rewritten as a true PNG).
 * Animated GIF/WebP keep their frames.
 */
import sharp from "sharp";

export type NormalizedRaster = { buffer: Buffer; mimeType: string; width: number | null; height: number | null; strippedMetadata: boolean };

export async function normalizeRaster(input: Buffer, declaredMime: string): Promise<NormalizedRaster> {
  const animated = declaredMime === "image/gif" || declaredMime === "image/webp";
  const source = () => sharp(input, { animated, limitInputPixels: 80_000_000, failOn: "error" }).rotate();
  const before = await sharp(input, { limitInputPixels: 80_000_000 }).metadata();
  const hadMetadata = Boolean(before.exif || before.xmp || before.iptc || before.icc);
  let pipeline = source();
  let mimeType = declaredMime;
  if (declaredMime === "image/jpeg") pipeline = pipeline.jpeg({ quality: 90, mozjpeg: false });
  else if (declaredMime === "image/webp") pipeline = pipeline.webp({ quality: 90 });
  else if (declaredMime === "image/gif") pipeline = pipeline.gif();
  else {
    pipeline = pipeline.png({ compressionLevel: 9 });
    mimeType = "image/png";
  }
  // sharp drops all metadata on output unless `withMetadata()` is called; we never call it.
  const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });
  return { buffer: data, mimeType, width: info.width ?? null, height: info.pageHeight ?? info.height ?? null, strippedMetadata: hadMetadata };
}
