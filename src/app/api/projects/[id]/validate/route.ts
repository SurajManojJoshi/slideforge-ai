import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { projects, slides } from "@/db/schema";
import { handleRouteError, jsonError } from "@/lib/api";
import { resolveTheme } from "@/lib/resolve-theme";
import { repairSlide, reviewDeck } from "@/lib/validation/review";
import { rebuildExport } from "@/lib/export";
import { getProjectBundle, logRevision, logRun, snapshotProject } from "@/lib/repo";
import { ownedParams } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params);
    const body = (await request.json().catch(() => ({}))) as { repair?: boolean };
    const [project] = await db.select().from(projects).where(eq(projects.id, id)).limit(1);
    if (!project) return jsonError("Project not found", 404);
    const rows = await db.select().from(slides).where(eq(slides.projectId, id)).orderBy(asc(slides.position));
    if (!rows.length) return jsonError("There are no slides to inspect yet.", 422);
    const theme = resolveTheme(project);
    const issues = reviewDeck(
      rows.map((slide) => ({ id: slide.id, layout: slide.layout, title: slide.title, content: slide.content, sources: slide.sources })),
      theme,
    );
    let repaired = 0;
    // Check and fix may change slides: save a version first, so History can undo it.
    if (body.repair !== false) await snapshotProject({ projectId: id, label: "Before Check and fix", action: "validated" });
    if (body.repair !== false) {
      const affected = new Set(issues.filter((issue) => issue.severity !== "minor").map((issue) => issue.slideIndex));
      for (const [index, slide] of rows.entries()) {
        if (!affected.has(index + 1)) continue;
        const repairedSlide = repairSlide({ layout: slide.layout, title: slide.title, content: slide.content, sources: slide.sources });
        if (!repairedSlide.changed) continue;
        await db
          .update(slides)
          .set({ title: repairedSlide.slide.title, content: repairedSlide.slide.content, updatedAt: new Date() })
          .where(eq(slides.id, slide.id));
        repaired += 1;
      }
    }
    await logRun({
      projectId: id,
      agent: "Visual Inspector",
      stage: "inspect",
      status: "complete",
      message: `On-demand inspection: ${issues.length} issue(s) across ${rows.length} slides, ${repaired} slide(s) repaired.`,
      durationMs: 0,
      detail: { issues: issues.slice(0, 30) },
    });
    await logRevision(id, "validated", `Inspection found ${issues.length} issue(s); ${repaired} slide(s) repaired.`);
    const exportResult = await rebuildExport(id, { repair: body.repair !== false });
    const bundle = await getProjectBundle(id);
    return Response.json({ project: bundle, issues, repaired, export: exportResult });
  } catch (error) {
    return handleRouteError(error);
  }
}
