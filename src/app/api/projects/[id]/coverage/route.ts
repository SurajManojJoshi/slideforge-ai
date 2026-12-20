import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { projects, slides } from "@/db/schema";
import { handleRouteError, jsonError } from "@/lib/api";
import { getSourceDocuments } from "@/lib/repo";
import { buildCoverageReport, buildSections } from "@/lib/context/retrieve";
import { ownedParams } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params);
    const [project] = await db.select().from(projects).where(eq(projects.id, id)).limit(1);
    if (!project) return jsonError("Project not found", 404);
    const [documents, slideRows] = await Promise.all([
      getSourceDocuments(id),
      db.select().from(slides).where(eq(slides.projectId, id)).orderBy(asc(slides.position)),
    ]);
    const report = buildCoverageReport({
      sources: documents.map((document) => ({
        sourceId: document.id ?? document.filename,
        source: document.filename,
        sections: buildSections({ headings: (document.meta?.headings as string[]) ?? [], chunks: document.chunks }),
      })),
      slideTexts: slideRows.map((slide, index) => ({ index: index + 1, text: [slide.title, JSON.stringify(slide.content)].join(" ") })),
    });
    await db.update(projects).set({ coverage: report, updatedAt: new Date() }).where(eq(projects.id, id));
    return Response.json({ coverage: report });
  } catch (error) {
    return handleRouteError(error);
  }
}
