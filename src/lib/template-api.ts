import { handleRouteError, jsonError } from "@/lib/api";
import { TemplateError } from "@/lib/template-repo";

/** Request bodies for template routes are capped; a spec is ~2 KB, so 64 KB is generous and stops abuse early. */
export const MAX_BODY_BYTES = 64 * 1024;

export async function readJsonBody(request: Request): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; response: Response }> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) return { ok: false, response: jsonError("That request is too large.", 413) };
  const text = await request.text().catch(() => "");
  if (text.length > MAX_BODY_BYTES) return { ok: false, response: jsonError("That request is too large.", 413) };
  if (!text.trim()) return { ok: true, body: {} };
  try {
    const parsed = JSON.parse(text) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return { ok: false, response: jsonError("Expected a JSON object.", 422) };
    return { ok: true, body: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, response: jsonError("The request body is not valid JSON.", 400) };
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

/** TemplateError → its 4xx/409; anything else goes through the app's generic handler (no stack traces). */
export function templateRouteError(error: unknown) {
  if (error instanceof TemplateError) return jsonError(error.message, error.status);
  const code = (error as { code?: string; cause?: { code?: string } })?.code ?? (error as { cause?: { code?: string } })?.cause?.code;
  if (code === "22P02") return jsonError("Invalid identifier.", 422);
  if (code === "23505") return jsonError("That conflicts with an existing template (for example a second default). Try again.", 409);
  if (code === "ECONNREFUSED" || code === "42P01") return jsonError("The database is not available or not migrated yet.", 503);
  return handleRouteError(error);
}
