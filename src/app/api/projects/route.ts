import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { documents, projects } from "@/db/schema";
import { applyBrief, createProjectSchema, handleRouteError, jsonError, projectSettingsFrom } from "@/lib/api";
import { getProjectBundle, listProjects, logRevision } from "@/lib/repo";
import { runPipeline } from "@/lib/pipeline";
import { DEFAULT_THEME_ID, THEMES } from "@/lib/themes";
import { getGeminiConfig } from "@/lib/capabilities";
import { rateLimited } from "@/lib/security/rate-limit";
import { visitor, visitorForSave } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET() {
  try {
    const rows = await listProjects(await visitor());
    return Response.json({ projects: rows });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  const limited = rateLimited(request, "deck");
  if (limited) return limited;
  try {
    const payload = await request.json().catch(() => null);
    const parsed = createProjectSchema.safeParse(payload);
    if (!parsed.success) {
      return jsonError(parsed.error.issues[0]?.message ?? "Invalid project payload", 422, {
        issues: parsed.error.issues,
      });
    }
    const input = applyBrief(parsed.data);
    const themeId = THEMES.some((theme) => theme.id === input.themeId) ? input.themeId : DEFAULT_THEME_ID;
    const ownerId = await visitorForSave();
    const [created] = await db
      .insert(projects)
      .values({
        ownerId,
        title: input.topic.slice(0, 140),
        topic: input.topic,
        audience: input.audience,
        purpose: input.purpose,
        tone: input.tone,
        slideTarget: input.slideTarget,
        themeId,
        status: "generating",
        stage: "queued",
        engine: getGeminiConfig().configured ? "gemini" : "blueprint",
        settings: projectSettingsFrom(input),
      })
      .returning();

    if (input.documentIds.length) {
      await db.update(documents).set({ projectId: created.id }).where(and(inArray(documents.id, input.documentIds), eq(documents.ownerId, ownerId)));
    }

    const result = await runPipeline({ projectId: created.id, mode: "full" });
    await logRevision(created.id, "created", `New deck “${created.topic}” with ${result.slideCount} slides.`);
    const bundle = await getProjectBundle(created.id);
    return Response.json({ project: bundle, result }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
