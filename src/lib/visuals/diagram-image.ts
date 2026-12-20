/**
 * Image diagrams (Mermaid that the native subset parser cannot express).
 * The stored, sanitised SVG is the source of truth; the PNG used in PowerPoint is derived at export time,
 * so it can always be regenerated and never drifts from the SVG. Every function here is failure-tolerant:
 * a broken or missing visual yields `{ ok: false }` and the caller degrades to a placeholder — it must never
 * fail deck generation or export.
 */
import sharp from "sharp";
import { sanitizeSvg } from "@/lib/visuals/svg-sanitize";
import { readDiagram } from "@/lib/visuals/diagram";

/** 2× the largest diagram box the exporter uses (≤ 880 × 292 design px → 1760 × 584 px). */
export const DIAGRAM_RASTER = { width: 1760, height: 600 } as const;

export type RasterResult = { ok: true; png: Buffer; width: number; height: number } | { ok: false; reason: string };

export async function rasterizeSvg(svg: string, target: { width: number; height: number } = DIAGRAM_RASTER): Promise<RasterResult> {
  const clean = sanitizeSvg(svg); // always re-sanitise: never rasterise bytes we did not just check
  if (!clean.ok) return { ok: false, reason: clean.reason };
  try {
    const scale = Math.min(target.width / clean.width, target.height / clean.height);
    const density = Math.min(1200, Math.max(72, Math.round(72 * scale)));
    const png = await sharp(Buffer.from(clean.svg), { density, limitInputPixels: 60_000_000 })
      .resize({ width: target.width, height: target.height, fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png({ compressionLevel: 9 })
      .toBuffer();
    return { ok: true, png, width: target.width, height: target.height };
  } catch (error) {
    return { ok: false, reason: `The diagram picture could not be rendered: ${error instanceof Error ? error.message.slice(0, 120) : "unknown error"}` };
  }
}

export type DiagramImage = { dataUrl: string; alt: string } | { error: string };

type AssetLike = { id: string; mimeType: string; dataBase64: string; altText: string };

/**
 * For every slide whose diagram is `render: "image"`, produce the PNG data URL (or an error message) keyed by slide id.
 * Slides with native or no diagrams are skipped.
 */
export async function hydrateDiagramImages(
  slideRows: { id: string; content: { diagram?: unknown } | null }[],
  assetMap: Map<string, AssetLike>,
): Promise<Map<string, DiagramImage>> {
  const out = new Map<string, DiagramImage>();
  for (const slide of slideRows) {
    const diagram = readDiagram(slide.content?.diagram);
    if (!diagram || diagram.render !== "image") continue;
    const asset = diagram.imageAssetId ? assetMap.get(diagram.imageAssetId) : undefined;
    if (!asset) {
      out.set(slide.id, { error: "The stored diagram picture is missing. Re-create it from the Mermaid source." });
      continue;
    }
    const svg = Buffer.from(asset.dataBase64, "base64").toString("utf8");
    const raster = await rasterizeSvg(svg);
    out.set(slide.id, raster.ok ? { dataUrl: `data:image/png;base64,${raster.png.toString("base64")}`, alt: asset.altText || diagram.title } : { error: raster.reason });
  }
  return out;
}
