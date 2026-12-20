import { rateLimited } from "@/lib/security/rate-limit";
import { jsonError } from "@/lib/api";
import { generateTemplate, reviseTemplate } from "@/lib/template-ai";
import { readJsonBody, templateRouteError } from "@/lib/template-api";
import { validateSpec } from "@/lib/template-spec";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Preview only — nothing is saved. { description } generates; { instruction, spec } revises the CURRENT spec.
 * Without a Gemini key a clearly-labelled keyword fallback is used (`result.source === "fallback"`).
 */
export async function POST(request: Request) {
  const limited = rateLimited(request, "edit");
  if (limited) return limited;
  try {
    const read = await readJsonBody(request);
    if (!read.ok) return read.response;
    const { description, instruction, spec } = read.body;
    if (instruction !== undefined) {
      const current = validateSpec(spec);
      if (!current.ok) return jsonError(`The current design is not valid: ${current.message}`, 422);
      return Response.json({ result: await reviseTemplate(current.spec, String(instruction)) });
    }
    return Response.json({ result: await generateTemplate(String(description ?? "")) });
  } catch (error) {
    if (error instanceof Error && /at least a few words/.test(error.message)) return jsonError(error.message, 422);
    return templateRouteError(error);
  }
}
