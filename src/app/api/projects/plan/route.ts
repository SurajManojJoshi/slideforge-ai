import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { documents, projects } from "@/db/schema";
import { applyBrief, createProjectSchema, handleRouteError, jsonError, projectSettingsFrom } from "@/lib/api";
import { ensureResearch } from "@/lib/generate/research-store";
import { buildBlueprint } from "@/lib/generate/blueprint";
import { buildOutline } from "@/lib/generate/outline";
import { DEFAULT_THEME_ID, THEMES } from "@/lib/themes";
import { getSourceDocuments, logRevision } from "@/lib/repo";
import { getGeminiConfig } from "@/lib/capabilities";
import { rateLimited } from "@/lib/security/rate-limit";
import { visitorForSave } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Plan stage: produces an editable, human-approvable outline BEFORE any paid model
 * call or slide generation. Mirrors the outline-review workflow documented by Gamma
 * and implemented by AIPPT-style workbenches, with SlideForge's deterministic planner
 * as the source of the structure.
 */
export async function POST(request: Request) {
  const limited = rateLimited(request, "plan");
  if (limited) return limited;
  try {
    const payload = await request.json().catch(() => null);
    const parsed = createProjectSchema.safeParse(payload);
    if (!parsed.success) {
      return jsonError(parsed.error.issues[0]?.message ?? "Invalid planning payload", 422, { issues: parsed.error.issues });
    }
    const input = applyBrief(parsed.data);
    // build: true = the studio is creating the deck right away (no outline review); it is logged as a new deck.
    const building = Boolean(payload && typeof payload === "object" && (payload as { build?: unknown }).build === true);
    const settings = projectSettingsFrom(input);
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
        status: "planned",
        stage: "outline-review",
        engine: getGeminiConfig().configured ? "gemini" : "blueprint",
        settings,
      })
      .returning();

    if (input.documentIds.length) {
      await db.update(documents).set({ projectId: created.id }).where(and(inArray(documents.id, input.documentIds), eq(documents.ownerId, ownerId)));
    }

    // Research happens at planning time too, so the outline the user approves reflects the real material.
    const research = await ensureResearch({ projectId: created.id, topic: input.topic, audience: input.audience, purpose: input.purpose, settings }).catch(() => ({ status: "failed" as const, message: "Research could not run; the outline uses your sources only." }));
    // A misspelt topic is corrected by research ("Clod computhing" → "Cloud computing"); the deck uses the corrected words.
    const topic = ("topic" in research && research.topic) || input.topic;
    const documentsForPlan = await getSourceDocuments(created.id);
    const blueprint = buildBlueprint({
      topic,
      audience: input.audience,
      purpose: input.purpose,
      tone: input.tone,
      slideTarget: input.slideTarget,
      documents: documentsForPlan,
      language: settings.language,
      autoLanguage: settings.auto,
      audienceStyle: settings.audienceStyle,
      autoSlideCount: settings.autoSlideCount,
      depth: settings.depth,
      includeExamples: settings.includeExamples,
      rebuild: Boolean(settings.rebuild),
    });
    const outline = buildOutline(blueprint);
    // The user's length stands unless the count was chosen on purpose (auto length, a paper, a rebuilt file), as in the
    // pipeline. An outline cut short by a failed look-up (Wikipedia 429) saved 3 as the target, and the deck built after
    // research succeeded stayed at 3 slides (review 2026-12-13).
    const slideTarget = blueprint.slideCountReason ? (blueprint.slideCount ?? input.slideTarget) : input.slideTarget;

    await db
      .update(projects)
      .set({
        plannedOutline: outline,
        slideTarget,
        brief: {
          topic,
          audience: input.audience,
          purpose: input.purpose,
          tone: input.tone,
          slideTarget,
          domain: blueprint.domain,
          narrative: blueprint.narrative,
          constraints: blueprint.constraints,
          understanding: blueprint.understanding ?? null,
          arc: blueprint.arc ?? "decision",
          slideCountReason: blueprint.slideCountReason ?? null,
          research: { status: research.status, message: research.message, title: "title" in research ? research.title ?? null : null, url: "url" in research ? research.url ?? null : null },
          researchMode: documentsForPlan.length ? "documents" : "model-knowledge",
          missingInfo: documentsForPlan.length ? [] : ["No source documents attached — statistics and citations are withheld"],
          sourceSummary: {
            documents: documentsForPlan.length,
            chunks: documentsForPlan.reduce((total, document) => total + document.chunks.length, 0),
            numericSeries: documentsForPlan.reduce((total, document) => total + document.numericSeries.length, 0),
          },
        },
        updatedAt: new Date(),
      })
      .where(eq(projects.id, created.id));
    if (building) await logRevision(created.id, "created", `New deck “${topic}”, ${outline.length} slides planned.`);
    else await logRevision(created.id, "planned", `Planned a ${outline.length}-slide outline for review before generation.`);

    return Response.json(
      {
        projectId: created.id,
        outline,
        brief: {
          title: blueprint.title,
          audience: input.audience,
          domain: blueprint.domain,
          constraints: blueprint.constraints,
          warnings: [
            ...(blueprint.understanding?.reasons ?? []),
            ...(blueprint.slideCountReason ? [`Slide count: ${blueprint.slideCountReason}`] : []),
            research.message,
            ...blueprint.warnings,
          ],
          arc: blueprint.arc ?? "decision",
          slideCountReason: blueprint.slideCountReason ?? null,
          research: { status: research.status, message: research.message, title: "title" in research ? research.title ?? null : null },
          sources: documentsForPlan.map((document) => ({
            filename: document.filename,
            chunks: document.chunks.length,
            numericSeries: document.numericSeries.length,
          })),
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
