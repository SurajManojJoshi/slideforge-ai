import { rateLimited } from "@/lib/security/rate-limit";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { projects, slides } from "@/db/schema";
import { handleRouteError, jsonError } from "@/lib/api";
import { getProjectBundle, getSourceDocuments, logRevision, logRun } from "@/lib/repo";
import { EDIT_COMMANDS, editSlide, type EditCommandId } from "@/lib/ai/editor";
import { projectPassages } from "@/lib/context/store";
import { searchPassages } from "@/lib/context/retrieve";
import type { LayoutId, SlideDraft } from "@/lib/types";
import { LAYOUT_MAP } from "@/lib/layouts";
import { ownedParams } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

type Params = { params: Promise<{ id: string; slideId: string }> };

export async function POST(request: Request, { params }: Params) {
  const limited = rateLimited(request, "edit");
  if (limited) return limited;
  try {
    const { id, slideId } = await ownedParams(params);
    const body = (await request.json().catch(() => null)) as { command?: string; instruction?: string; scope?: "slide" | "selected" | "all"; slideIds?: string[] } | null;
    const command = (body?.command ?? "professional") as EditCommandId;
    if (!EDIT_COMMANDS.some((entry) => entry.id === command)) return jsonError("Unknown edit command.", 422);
    const scope = body?.scope ?? "slide";

    const [project] = await db.select().from(projects).where(eq(projects.id, id)).limit(1);
    if (!project) return jsonError("Project not found", 404);

    const all = await db.select().from(slides).where(eq(slides.projectId, id)).orderBy(asc(slides.position));
    if (!all.length) return jsonError("This deck has no slides to edit.", 422);
    const anchor = all.find((slide) => slide.id === slideId);
    if (!anchor) return jsonError("Slide not found", 404);

    const targets =
      scope === "all" ? all : scope === "selected" ? all.filter((slide) => (body?.slideIds ?? []).includes(slide.id) || slide.id === slideId) : [anchor];

    const documents = await getSourceDocuments(id);
    const passages = await projectPassages(id);
    const sourceLabels = documents.map((document) => document.filename);
    const results: { slideId: string; title: string; changed: boolean; engine: string; message: string }[] = [];

    for (const target of targets) {
      const index = all.findIndex((slide) => slide.id === target.id);
      const next = all[index + 1];
      const draft: SlideDraft = {
        layout: (LAYOUT_MAP[target.layout as LayoutId] ? target.layout : "bullets") as LayoutId,
        title: target.title,
        notes: target.notes ?? undefined,
        content: target.content,
        sources: target.sources,
      };
      const retrieved = searchPassages(passages, `${target.title} ${JSON.stringify(target.content).slice(0, 200)}`, { limit: 4 });
      const edit = await editSlide({
        slide: draft,
        command,
        instruction: body?.instruction,
        evidence: retrieved.map((passage) => `${passage.locator}: ${passage.text}`).join("\n"),
        sourceLabels,
        nextSlideTitle: next?.title,
      });
      if (!edit.changed) {
        results.push({ slideId: target.id, title: target.title, changed: false, engine: edit.engine, message: edit.message });
        continue;
      }
      await db
        .update(slides)
        .set({
          title: edit.slide.title,
          layout: edit.slide.layout,
          notes: edit.slide.notes ?? target.notes,
          content: edit.slide.content,
          origin: edit.engine === "gemini" ? "gemini-edit" : "manual-edit",
          updatedAt: new Date(),
        })
        .where(and(eq(slides.projectId, id), eq(slides.id, target.id)));
      results.push({ slideId: target.id, title: edit.slide.title, changed: true, engine: edit.engine, message: edit.message });
    }

    const label = EDIT_COMMANDS.find((entry) => entry.id === command)?.label ?? command;
    await logRun({
      projectId: id,
      agent: "AI Slide Editor",
      stage: "edit",
      status: "complete",
      message: `${label} applied to ${results.filter((result) => result.changed).length}/${targets.length} slide(s) at scope “${scope}”.`,
      detail: { command, scope, results },
      engine: results.some((result) => result.engine === "gemini") ? "gemini" : "blueprint",
    });
    await logRevision(id, "ai-edit", `${label} (${scope}) on ${targets.map((target) => target.title).slice(0, 3).join(", ")}`);
    const bundle = await getProjectBundle(id);
    return Response.json({ project: bundle, results, command, scope });
  } catch (error) {
    return handleRouteError(error);
  }
}
