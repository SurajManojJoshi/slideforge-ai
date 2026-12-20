import { applyLayoutVariant } from "@/lib/template-spec";
import { THEMES, getTheme } from "@/lib/themes";
import { recordSlideGeometry, type BuildSlide } from "@/lib/pptx/build";
import { renderAndAudit, scoreRenderIssues } from "@/lib/render/analyze";
import { LAYOUT_FIXTURES, STRESS_FIXTURES } from "@/lib/lab";
import { LAYOUTS } from "@/lib/layouts";
import type { LayoutId, ThemeTokens } from "@/lib/types";
import { bakeManualLayout, migrateDiagram } from "@/lib/visuals/diagram";
import { maxCrop, slotAspectFor } from "@/lib/visuals/image-crop";

/**
 * Visual regression laboratory.
 * Renders real bitmaps for content extremes (short/long titles, sparse/dense copy, tables, charts,
 * multilingual strings) across themes, then records measured metrics and issues per case.
 * Baselines are numeric (ink coverage, font floor, overflow count) so the run is verifiable in CI.
 */

export type RenderCase = {
  id: string;
  label: string;
  layout: LayoutId;
  themeId: string;
  score: number;
  ok: boolean;
  inkCoverage: number;
  contentArea: number;
  smallestFont: number;
  overflow: number;
  issues: { code: string; severity: string }[];
  png: string;
  ms: number;
};

export type RenderLabReport = {
  ranAt: string;
  cases: number;
  themes: number;
  layouts: number;
  passed: number;
  failed: number;
  meanScore: number;
  meanInkCoverage: number;
  smallestFont: number;
  overflows: number;
  critical: number;
  status: "pass" | "fail";
  byCode: Record<string, number>;
  samples: RenderCase[];
  note: string;
};

const LONG_TITLE =
  "A deliberately overlong headline that keeps running past any sensible heading budget so wrapping and fitting behaviour is exercised under real measurement";

const EXTREMES: { id: string; label: string; layout: LayoutId; build: (theme: ThemeTokens) => BuildSlide }[] = [
  {
    id: "short-title",
    label: "Short title",
    layout: "bullets",
    build: () => ({ layout: "bullets", title: "Cost", eyebrow: "Minimal", content: { title: "Cost", bullets: ["One point only"] } }),
  },
  {
    id: "long-title",
    label: "Long title",
    layout: "bullets",
    build: () => ({ layout: "bullets", title: LONG_TITLE, eyebrow: "Long headline", content: { title: LONG_TITLE, bullets: ["The headline must wrap or shrink without clipping the slide", "Body copy stays readable"] } }),
  },
  {
    id: "dense-copy",
    label: "Dense copy",
    layout: "bullets",
    build: () => ({
      layout: "bullets",
      title: "Dense argument with four long bullets",
      eyebrow: "Density",
      content: {
        title: "Dense argument with four long bullets",
        body: "A thesis paragraph that fills the left column completely so the density rule and the fitting algorithm both have to act rather than silently overflow the frame.",
        bullets: [
          "First bullet running to roughly thirty words so the vertical budget is consumed quickly and the reviewer is forced to make a decision instead of rendering a clipped frame",
          "Second bullet with figures such as 42% and 18 months to check that numerals do not destabilise wrapping across the text pipeline",
          "Third bullet naming a specific owner, a control and a review cadence so the content resembles a real consulting exhibit rather than filler",
          "Fourth bullet closes the container and confirms that the block still fits after the measured shrink pass",
        ],
      },
    }),
  },
  {
    id: "table",
    label: "Dense table",
    layout: "table",
    build: () => ({
      layout: "table",
      title: "Risk register with six rows",
      eyebrow: "Table",
      content: {
        title: "Risk register with six rows",
        table: {
          headers: ["Risk", "Exposure", "Control", "Owner"],
          rows: [
            ["Capacity surprise", "High", "Quarterly headroom model", "Platform"],
            ["Shadow platforms", "Medium", "Onboarding gate", "Architecture"],
            ["Key-person dependency", "High", "Runbook coverage target", "Service owners"],
            ["Cost drift", "Medium", "Tagged showback", "FinOps"],
            ["Rollback gaps", "High", "Rehearsed reversal", "Reliability"],
            ["Residency ambiguity", "Medium", "Region matrix", "Security"],
          ],
          caption: "Qualitative assessment",
        },
      },
    }),
  },
  {
    id: "chart",
    label: "Ten-point chart",
    layout: "chart",
    build: () => ({
      layout: "chart",
      title: "Adoption across ten periods",
      eyebrow: "Chart",
      content: {
        title: "Adoption across ten periods",
        subtitle: "Values read from the uploaded workbook.",
        chart: {
          type: "line",
          origin: "source",
          data: Array.from({ length: 10 }, (_, index) => ({ label: `P${index + 1}`, value: 120 + index * 24 })),
          caption: "Source: fixture series",
        },
      },
    }),
  },
  {
    id: "multilingual",
    label: "Long non-English strings",
    layout: "cards",
    build: () => ({
      layout: "cards",
      title: "Mehrsprachige Plattformstrategie für Filialen",
      eyebrow: "Language",
      content: {
        title: "Mehrsprachige Plattformstrategie für Filialen",
        cards: [
          { icon: "01", title: "Fundament besitzen", body: "Standardisierte Rechen-, Netz- und Identitätsdienste für alle Filialen.", metric: "80 %" },
          { icon: "02", title: "القياس قبل التوسع", body: "SLOs und Kostenverantwortung vor dem Ausbau definieren und messen.", metric: "SLO" },
          { icon: "03", title: "基盤を所有する", body: "計算資源とネットワークを標準化し、再利用可能な構成にする。", metric: "再利用" },
        ],
      },
    }),
  },
  {
    id: "sparse",
    label: "Sparse quote",
    layout: "quote",
    build: () => ({ layout: "quote", title: "One idea", eyebrow: "Insight", content: { title: "One idea", quote: { text: "Ownership decides more than tooling.", attribution: "Synthesis" } } }),
  },
  {
    id: "diagram-manual",
    label: "Diagram (manual layout, upward + routed connectors)",
    layout: "diagram",
    build: () => {
      const diagram = migrateDiagram({
        version: 2,
        type: "architecture",
        title: "Manual diagram",
        layout: "manual",
        nodes: [
          { id: "a", label: "Client", tone: "primary", shape: "roundRect", x: 40, y: 210, w: 130, h: 52 },
          { id: "b", label: "API gateway", shape: "roundRect", x: 300, y: 40, w: 150, h: 52 },
          { id: "c", label: "Decision", shape: "diamond", x: 340, y: 190, w: 120, h: 80 },
          { id: "d", label: "Worker pool", shape: "roundRect", x: 600, y: 60, w: 150, h: 52 },
          { id: "e", label: "Database", shape: "ellipse", x: 600, y: 200, w: 150, h: 60 },
        ],
        edges: [
          { id: "e1", from: "a", to: "b", label: "request" },
          { id: "e2", from: "a", to: "c" },
          { id: "e3", from: "b", to: "d" },
          { id: "e4", from: "d", to: "e", style: "dashed", waypoints: [{ x: 780, y: 86 }, { x: 780, y: 230 }] },
          { id: "e5", from: "c", to: "e", label: "persist" },
        ],
      });
      return { layout: "diagram", title: "Manual diagram", eyebrow: "Architecture", content: { title: "Manual diagram", diagram, footnote: "Manual positions, upward and waypoint connectors" } };
    },
  },
  {
    id: "diagram-baked",
    label: "Diagram (auto layout baked to manual, 14 nodes)",
    layout: "diagram",
    build: () => {
      const nodes = Array.from({ length: 14 }, (_, i) => ({ id: `n${i}`, label: `Step ${i + 1}`, shape: "roundRect" as const, tone: i === 0 ? ("primary" as const) : ("surface" as const), column: i % 5, row: Math.floor(i / 5) }));
      const edges = nodes.slice(1).map((node, i) => ({ id: `e${i}`, from: nodes[i].id, to: node.id }));
      const diagram = bakeManualLayout({ version: 1, type: "process", title: "Many steps", nodes, edges } as never);
      return { layout: "diagram", title: "Many steps", eyebrow: "Process", content: { title: "Many steps", diagram } };
    },
  },
  {
    id: "image-cropped",
    label: "Image slot with crop and focal point",
    layout: "bullets",
    build: () => {
      const crop = maxCrop(1600, 900, slotAspectFor("bullets")!, { x: 0.7, y: 0.4 }, 0.6);
      const tiny = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
      return {
        layout: "bullets",
        title: "Cropped photograph",
        eyebrow: "Visual",
        content: { title: "Cropped photograph", bullets: ["Crop is non-destructive", "Focal point decides what survives", "Original bytes are never modified"], image: { assetId: "lab", fit: "cover", crop, focal: { x: 0.7, y: 0.4 }, alt: "Lab photograph" } },
        imageData: { dataUrl: tiny, alt: "Lab photograph" },
      };
    },
  },
  {
    id: "title-cover",
    label: "Cover with long subtitle",
    layout: "title",
    build: () => ({
      layout: "title",
      title: "Enterprise platform strategy for the next eighteen months",
      content: {
        title: "Enterprise platform strategy for the next eighteen months",
        eyebrow: "Executive briefing",
        subtitle: "Executive leadership team · Approve a phased platform investment with quarterly decision gates and named owners",
        body: "12 slides",
        footnote: "February 2026",
      },
    }),
  },
];

export async function runRenderLab(options?: { themeIds?: string[]; limit?: number; /** Custom templates compiled to tokens. */ themes?: ThemeTokens[] }): Promise<RenderLabReport> {
  const themeIds = options?.themeIds?.length ? options.themeIds : ["executive-business", "minimal-dark", "technical-engineering", "creative-portfolio", "corporate-blue", "editorial-warm"];
  const themes = options?.themes?.length ? options.themes : themeIds.map((id) => getTheme(id));
  const cases: RenderCase[] = [];
  const byCode: Record<string, number> = {};

  for (const theme of themes) {
    for (const extreme of EXTREMES) {
      const started = Date.now();
      const spec = extreme.build(theme);
      spec.eyebrow = spec.eyebrow;
      const geometry = recordSlideGeometry(spec, theme, 1, 1, "Render laboratory");
      // Audit against the tokens this layout is actually rendered with (variant-resolved; same object for built-ins).
      const rendered = await renderAndAudit(geometry, applyLayoutVariant(theme, String(spec.layout)));
      const critical = rendered.issues.filter((issue) => issue.severity === "critical").length;
      for (const issue of rendered.issues) byCode[issue.code] = (byCode[issue.code] ?? 0) + 1;
      cases.push({
        id: `${theme.id}:${extreme.id}`,
        label: `${theme.name} · ${extreme.label}`,
        layout: extreme.layout,
        themeId: theme.id,
        score: scoreRenderIssues(rendered.issues),
        ok: critical === 0,
        inkCoverage: rendered.metrics.inkCoverage,
        contentArea: rendered.metrics.contentArea,
        smallestFont: Number(rendered.metrics.smallestFont.toFixed(1)),
        overflow: rendered.metrics.overflowCount,
        issues: rendered.issues.map((issue) => ({ code: issue.code, severity: issue.severity })),
        png: rendered.png.toString("base64"),
        ms: Date.now() - started,
      });
    }
  }

  // Golden layouts (all 25) in one theme: a fast structural render sweep.
  const goldenTheme = themes[0];
  for (const layout of LAYOUTS) {
    const started = Date.now();
    const fixture = LAYOUT_FIXTURES[layout.id];
    const spec: BuildSlide = { layout: layout.id, title: fixture.title, eyebrow: fixture.eyebrow, content: fixture };
    const geometry = recordSlideGeometry(spec, goldenTheme, 1, 1, "Render laboratory");
    const rendered = await renderAndAudit(geometry, goldenTheme);
    const critical = rendered.issues.filter((issue) => issue.severity === "critical").length;
    for (const issue of rendered.issues) byCode[issue.code] = (byCode[issue.code] ?? 0) + 1;
    cases.push({
      id: `${goldenTheme.id}:golden:${layout.id}`,
      label: `${goldenTheme.name} · ${layout.label}`,
      layout: layout.id,
      themeId: goldenTheme.id,
      score: scoreRenderIssues(rendered.issues),
      ok: critical === 0,
      inkCoverage: rendered.metrics.inkCoverage,
      contentArea: rendered.metrics.contentArea,
      smallestFont: Number(rendered.metrics.smallestFont.toFixed(1)),
      overflow: rendered.metrics.overflowCount,
      issues: rendered.issues.map((issue) => ({ code: issue.code, severity: issue.severity })),
      png: rendered.png.toString("base64"),
      ms: Date.now() - started,
    });
  }

  const failed = cases.filter((entry) => !entry.ok);
  const overflows = cases.reduce((sum, entry) => sum + entry.overflow, 0);
  const critical = cases.reduce((sum, entry) => sum + entry.issues.filter((issue) => issue.severity === "critical").length, 0);
  const meanScore = Math.round(cases.reduce((sum, entry) => sum + entry.score, 0) / Math.max(1, cases.length));
  const status: "pass" | "fail" = failed.length === 0 && overflows === 0 ? "pass" : "fail";

  return {
    ranAt: new Date().toISOString(),
    cases: cases.length,
    themes: themes.length,
    layouts: LAYOUTS.length,
    passed: cases.length - failed.length,
    failed: failed.length,
    meanScore,
    meanInkCoverage: Number((cases.reduce((sum, entry) => sum + entry.inkCoverage, 0) / Math.max(1, cases.length)).toFixed(4)),
    smallestFont: Math.min(...cases.map((entry) => entry.smallestFont || 99)),
    overflows,
    critical,
    status,
    byCode,
    samples: cases
      .slice()
      .sort((a, b) => a.score - b.score)
      .slice(0, 6),
    note:
      "Rendered with sharp from the exported slide geometry (same render functions and fitted font sizes as the PPTX). Metrics describe real bitmaps; they do not replace human design review, and they are not a PowerPoint-compatibility test.",
  };
}
