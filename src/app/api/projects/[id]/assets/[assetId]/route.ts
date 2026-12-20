import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { assets } from "@/db/schema";
import { handleRouteError, jsonError } from "@/lib/api";
import { ownedParams } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; assetId: string }> };

export async function GET(_request: Request, { params }: Params) {
  try {
    const { id, assetId } = await ownedParams(params);
    const [row] = await db
      .select()
      .from(assets)
      .where(and(eq(assets.projectId, id), eq(assets.id, assetId)))
      .limit(1);
    if (!row) return jsonError("Asset not found", 404);
    const buffer = Buffer.from(row.dataBase64, "base64");
    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": row.mimeType,
        // Defence in depth: even a sanitised SVG is served inert (no scripts, no network, no framing tricks).
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
        "Content-Length": String(buffer.byteLength),
        "Cache-Control": "private, max-age=3600",
        "Content-Disposition": `inline; filename="${row.filename.replace(/["\\]/g, "")}"`,
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  try {
    const { id, assetId } = await ownedParams(params);
    await db.delete(assets).where(and(eq(assets.projectId, id), eq(assets.id, assetId)));
    return Response.json({ deleted: assetId });
  } catch (error) {
    return handleRouteError(error);
  }
}
