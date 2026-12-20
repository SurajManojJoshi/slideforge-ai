import { createHash } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import sharp from "sharp";
import { db } from "@/db";
import { assets } from "@/db/schema";
import { handleRouteError, jsonError } from "@/lib/api";
import { getProjectBundle } from "@/lib/repo";
import { sanitizeSvg } from "@/lib/visuals/svg-sanitize";
import { GuardError, guardedFetchBytes } from "@/lib/visuals/net-guard";
import { normalizeRaster } from "@/lib/visuals/image-sanitize";
import { ownedParams } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Params = { params: Promise<{ id: string }> };

const MAX_ASSET_BYTES = 4 * 1024 * 1024;
const ALLOWED = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/svg+xml"];

function orientationOf(width: number, height: number): "landscape" | "portrait" | "square" {
  if (Math.abs(width - height) / Math.max(width, height) < 0.08) return "square";
  return width > height ? "landscape" : "portrait";
}

export async function GET(_request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params);
    const rows = await db
      .select({
        id: assets.id,
        filename: assets.filename,
        mimeType: assets.mimeType,
        bytes: assets.bytes,
        width: assets.width,
        height: assets.height,
        orientation: assets.orientation,
        origin: assets.origin,
        sourceUrl: assets.sourceUrl,
        credit: assets.credit,
        licence: assets.licence,
        altText: assets.altText,
        createdAt: assets.createdAt,
      })
      .from(assets)
      .where(eq(assets.projectId, id))
      .orderBy(desc(assets.createdAt));
    return Response.json({ assets: rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString(), url: `/api/projects/${id}/assets/${row.id}` })) });
  } catch (error) {
    return handleRouteError(error);
  }
}

/** Upload an image, or import one from a licensed search result (URL fetched server-side). */
export async function POST(request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params);
    const project = await getProjectBundle(id);
    if (!project) return jsonError("Project not found", 404);
    const contentType = request.headers.get("content-type") ?? "";
    let buffer: Buffer;
    let filename: string;
    let mimeType: string;
    let origin = "upload";
    let sourceUrl: string | null = null;
    let credit: string | null = null;
    let licence: string | null = null;
    let altText = "";

    if (contentType.includes("application/json")) {
      const body = (await request.json().catch(() => null)) as { url?: string; credit?: string; licence?: string; alt?: string; filename?: string } | null;
      if (!body?.url) return jsonError("Provide an image URL from a licensed source.", 422);
      // SSRF-hardened: https only, public addresses only (checked per redirect hop, socket pinned), streamed size cap, content-type allow-list.
      try {
        const fetched = await guardedFetchBytes(body.url, { maxBytes: MAX_ASSET_BYTES, timeoutMs: 15_000, acceptTypes: ALLOWED });
        buffer = fetched.body;
        mimeType = fetched.contentType;
      } catch (guardError) {
        if (guardError instanceof GuardError) return jsonError(guardError.message, guardError.status);
        throw guardError;
      }
      filename = body.filename?.slice(0, 120) || body.url.split("/").pop()?.slice(0, 80) || "imported-image";
      origin = "search";
      sourceUrl = body.url;
      credit = body.credit?.slice(0, 160) ?? null;
      licence = body.licence?.slice(0, 80) ?? null;
      altText = body.alt?.slice(0, 200) ?? "";
    } else {
      const form = await request.formData();
      const file = form.get("file");
      if (!(file instanceof File)) return jsonError("Attach an image file.", 422);
      if (file.size > MAX_ASSET_BYTES) return jsonError("Images are capped at 4MB.", 413);
      mimeType = file.type || "image/png";
      if (!ALLOWED.includes(mimeType)) return jsonError("Only PNG, JPEG, WebP, GIF or SVG images are accepted.", 415);
      buffer = Buffer.from(await file.arrayBuffer());
      filename = file.name.replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "upload.png";
      altText = String(form.get("alt") ?? "").slice(0, 200);
    }

    // SVG is active content. Upload it only after it has been rebuilt from the allow-list; reject otherwise.
    if (mimeType === "image/svg+xml") {
      const clean = sanitizeSvg(buffer.toString("utf8"));
      if (!clean.ok) return jsonError(`That SVG was rejected: ${clean.reason}`, 422);
      buffer = Buffer.from(clean.svg, "utf8");
    }

    let width: number | null = null;
    let height: number | null = null;
    if (mimeType === "image/svg+xml") {
      try {
        const meta = await sharp(buffer).metadata();
        width = meta.width ?? null;
        height = meta.height ?? null;
      } catch {
        /* size unknown: the sanitiser already guaranteed a usable viewBox, so this is cosmetic */
      }
    } else {
      // Strip EXIF/GPS, apply orientation, and make sure the bytes really are the declared raster format.
      try {
        const normalized = await normalizeRaster(buffer, mimeType);
        buffer = normalized.buffer;
        mimeType = normalized.mimeType;
        width = normalized.width;
        height = normalized.height;
      } catch {
        return jsonError("That file could not be decoded as an image.", 415);
      }
    }

    const sha = createHash("sha256").update(buffer).digest("hex").slice(0, 24);
    const [row] = await db
      .insert(assets)
      .values({
        projectId: id,
        kind: "image",
        filename,
        mimeType,
        bytes: buffer.byteLength,
        width,
        height,
        orientation: orientationOf(width ?? 1600, height ?? 900),
        origin,
        sourceUrl,
        credit,
        licence,
        altText,
        sha,
        dataBase64: buffer.toString("base64"),
      })
      .onConflictDoNothing()
      .returning({ id: assets.id });

    const assetId = row?.id ?? (await db.select({ id: assets.id }).from(assets).where(eq(assets.sha, sha)).limit(1))[0]?.id;
    if (!assetId) return jsonError("Could not store the image.", 500);
    return Response.json(
      {
        asset: {
          id: assetId,
          filename,
          width,
          height,
          orientation: orientationOf(width ?? 1600, height ?? 900),
          credit,
          licence,
          altText,
          url: `/api/projects/${id}/assets/${assetId}`,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
