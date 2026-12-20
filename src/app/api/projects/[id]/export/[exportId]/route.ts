import { handleRouteError, jsonError } from "@/lib/api";
import { getExportRow } from "@/lib/repo";
import { ownedParams } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; exportId: string }> };

export async function GET(_request: Request, { params }: Params) {
  try {
    const { id, exportId } = await ownedParams(params);
    const row = await getExportRow(id, exportId);
    if (!row) return jsonError("Export not found", 404);
    const buffer = Buffer.from(row.dataBase64, "base64");
    if (buffer.byteLength === 0) return jsonError("Stored export is empty", 500);
    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "Content-Disposition": `attachment; filename="${row.filename.replace(/["\\]/g, "")}"`,
        "Content-Length": String(buffer.byteLength),
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
