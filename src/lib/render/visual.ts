import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { projects, slides } from "@/db/schema";
import { getTheme } from "@/lib/themes";
import { resolveTheme } from "@/lib/resolve-theme";
import { applyLayoutVariant } from "@/lib/template-spec";
import { recordSlideGeometry, type BuildSlide } from "@/lib/pptx/build";
import { auditGeometry, renderAndAudit, scoreRenderIssues } from "@/lib/render/analyze";
import type { LayoutId } from "@/lib/types";
import type { RenderAudit, RenderedSlide } from "@/lib/render/types";
import { LAYOUT_MAP } from "@/lib/layouts";

export type SlideRender = {
  page: number;
  slideId: string;
  layout: string;
  title: string;
  png: string;
  width: number;
  height: number;
  score: number;
  issues: { code: string; severity: string; message: string; fix: string }[];
  metrics: {
    inkCoverage: number;
    contentArea: number;
    smallestFont: number;
    largestFont: number;
    overflowCount: number;
    edgeMargins: { top: number; right: number; bottom: number; left: number };
  };
};

/**
 * Renders every slide from the export geometry and audits the real pixels.
 * No LibreOffice required: the SVG mirror of the exported layout is rasterised with sharp,
 * so the numbers describe an actual bitmap, not an estimate.
 */
export async function renderProjectSlides(projectId: string, limit = 24): Promise<{ renders: SlideRender[]; audit: RenderAudit }> {
  const [project] = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!project) throw Object.assign(new Error("Project not found"), { status: 404 });
  const rows = await db.select().from(slides).where(eq(slides.projectId, projectId)).orderBy(asc(slides.position));
  if (!rows.length) {
    return {
      renders: [],
      audit: { checkedAt: new Date().toISOString(), renderer: "sharp-svg", slides: 0, passed: 0, failed: 0, issues: 0, score: 100, perSlide: [] },
    };
  }
  const theme = resolveTheme(project);
  const renders: SlideRender[] = [];
  const perSlide: RenderAudit["perSlide"] = [];
  let issueCount = 0;

  for (const [index, row] of rows.slice(0, limit).entries()) {
    const spec: BuildSlide = {
      id: row.id,
      layout: (LAYOUT_MAP[row.layout as LayoutId] ? row.layout : "bullets") as LayoutId,
      title: row.title,
      eyebrow: row.eyebrow ?? undefined,
      content: row.content,
    };
    const geometry = recordSlideGeometry(spec, theme, index + 1, rows.length, project.title);
    const rendered = await renderAndAudit(geometry, applyLayoutVariant(theme, String(spec.layout)));
    issueCount += rendered.issues.length;
    const critical = rendered.issues.filter((issue) => issue.severity === "critical").length;
    perSlide.push({ page: index + 1, layout: row.layout, title: row.title, ok: critical === 0, issues: rendered.issues.length });
    renders.push({
      page: index + 1,
      slideId: row.id,
      layout: row.layout,
      title: row.title,
      png: rendered.png.toString("base64"),
      width: rendered.px.width,
      height: rendered.px.height,
      score: scoreRenderIssues(rendered.issues),
      issues: rendered.issues.map((issue) => ({ code: issue.code, severity: issue.severity, message: issue.message, fix: issue.fix })),
      metrics: {
        inkCoverage: rendered.metrics.inkCoverage,
        contentArea: rendered.metrics.contentArea,
        smallestFont: Number(rendered.metrics.smallestFont.toFixed(1)),
        largestFont: Number(rendered.metrics.largestFont.toFixed(1)),
        overflowCount: rendered.metrics.overflowCount,
        edgeMargins: rendered.metrics.edgeMargins,
      },
    });
  }

  const failed = perSlide.filter((slide) => !slide.ok).length;
  return {
    renders,
    audit: {
      checkedAt: new Date().toISOString(),
      renderer: "sharp-svg",
      slides: renders.length,
      passed: renders.length - failed,
      failed,
      issues: issueCount,
      score: Math.round(renders.reduce((sum, render) => sum + render.score, 0) / Math.max(1, renders.length)),
      perSlide,
    },
  };
}

/** Geometry-only pass used by the visual laboratory (fast, no raster). */
export function auditProjectGeometryOnly(projectTitle: string, slides: { layout: LayoutId; title: string; content: unknown; eyebrow?: string | null; notes?: string | null }[], themeId: string) {
  const theme = getTheme(themeId);
  return slides.map((slide, index) => {
    const geometry = recordSlideGeometry(
      { layout: slide.layout, title: slide.title, eyebrow: slide.eyebrow ?? undefined, content: slide.content as BuildSlide["content"] },
      theme,
      index + 1,
      slides.length,
      projectTitle,
    );
    return { geometry, issues: auditGeometry(geometry, theme) };
  });
}
