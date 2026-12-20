import { blankSpec, specToTheme, validateSpec, type TemplateSpecV1 } from "@/lib/template-spec";
import type { LayoutId, SlideContent, ThemeTokens } from "@/lib/types";
import { LAYOUTS } from "@/lib/layouts";
import { THEMES, getTheme } from "@/lib/themes";
import { PREVIEW_SLIDES } from "@/lib/preview-slides";
import { buildPptx, type BuildSlide } from "@/lib/pptx/build";
import { validatePptxArchive } from "@/lib/pptx/validate";
import { reviewDeck } from "@/lib/validation/review";

/**
 * Template test laboratory.
 * Renders one fixture per registered layout into a real PPTX for every theme, then asserts:
 *  1. the builder never fell back to the universal layout (a fallback means a broken template),
 *  2. the archive is valid OOXML with every slide present and notes attached,
 *  3. deterministic review finds no critical issues in the fixtures themselves,
 *  4. every registered layout was exercised (coverage).
 * Inspired by the `examples/golden` + `check_baseline.py` pattern observed in the MIT-licensed
 * openwebui-generate-slides repository; implemented independently.
 */
export const LAYOUT_FIXTURES: Record<LayoutId, SlideContent> = {
  title: { title: "Template laboratory", eyebrow: "Golden fixture", subtitle: "Audience · purpose", body: "25 layouts · all themes", footnote: "Fixture" },
  agenda: {
    title: "What we will cover",
    eyebrow: "Agenda",
    columns: [
      { title: "Context", points: ["Force one", "Force two", "Force three"] },
      { title: "Design", points: ["Lever one", "Lever two"] },
      { title: "Evidence", points: ["Measured", "Extracted"] },
    ],
  },
  section: { title: "Section divider", subtitle: "Second act", body: "Bridge copy", footnote: "02" },
  bullets: {
    title: "Statement with three points",
    eyebrow: "Narrative",
    body: "A thesis paragraph that frames the argument without overloading the slide.",
    bullets: ["First specific point", "Second specific point", "Third specific point"],
  },
  "two-column": {
    title: "Two-column trade-off",
    eyebrow: "Comparison",
    columns: [
      { title: "Optimise for", points: ["Speed", "Reuse", "Clarity"] },
      { title: "Accept as cost", points: ["Migration effort", "Stricter gates"] },
    ],
  },
  cards: {
    title: "Card grid",
    eyebrow: "Pillars",
    cards: [
      { icon: "01", title: "Own", body: "One accountable owner per outcome.", metric: "Signal one" },
      { icon: "02", title: "Measure", body: "Baseline before scaling.", metric: "Signal two" },
      { icon: "03", title: "Adapt", body: "Reversible change with evidence.", metric: "Signal three" },
    ],
  },
  timeline: {
    title: "Sequence over four phases",
    eyebrow: "Roadmap",
    timeline: [
      { period: "Q1", title: "Baseline", detail: "Instrument the estate." },
      { period: "Q2", title: "Pilot", detail: "One workload end to end." },
      { period: "Q3", title: "Scale", detail: "Extend the paved road." },
      { period: "Q4", title: "Optimise", detail: "Retire legacy variants." },
    ],
    footnote: "Timings are planning assumptions",
  },
  process: {
    title: "Operating flow",
    eyebrow: "Process",
    steps: [
      { title: "Intake", detail: "Request with owner and target." },
      { title: "Design", detail: "Checked against the paved road." },
      { title: "Build", detail: "Provisioned from templates." },
      { title: "Operate", detail: "SLOs reviewed weekly." },
    ],
  },
  architecture: {
    title: "Reference architecture",
    eyebrow: "Layers",
    tiers: [
      { label: "Experience", nodes: ["Portal", "Automation"] },
      { label: "Control", nodes: ["Identity", "Observability"] },
      { label: "Platform", nodes: ["Compute", "Data", "Network"] },
      { label: "Foundation", nodes: ["Facilities", "Backup"] },
    ],
  },
  diagram: {
    title: "Native diagram",
    eyebrow: "Diagram",
    diagram: {
      version: 1,
      type: "process",
      title: "Native diagram",
      nodes: [
        { id: "a", label: "Request", shape: "roundRect", tone: "primary", column: 0, row: 0 },
        { id: "b", label: "Design review", shape: "roundRect", tone: "surface", column: 1, row: 0 },
        { id: "c", label: "Provisioning", shape: "roundRect", tone: "surface", column: 2, row: 0 },
        { id: "d", label: "Operate", shape: "roundRect", tone: "surface", column: 3, row: 0 },
      ],
      edges: [
        { id: "e1", from: "a", to: "b", style: "solid" },
        { id: "e2", from: "b", to: "c", label: "approved", style: "solid" },
        { id: "e3", from: "c", to: "d", style: "solid" },
      ],
    },
    footnote: "Nodes and arrows export as native PowerPoint shapes",
  },
  "org-chart": {
    title: "Who owns what",
    eyebrow: "Operating model",
    hierarchy: [
      { level: "Accountable", nodes: ["Platform owner"] },
      { level: "Owns", nodes: ["Reliability", "Security", "FinOps"] },
      { level: "Informs", nodes: ["App teams", "Data"] },
    ],
  },
  chart: {
    title: "Measured adoption",
    eyebrow: "Evidence",
    subtitle: "Values read from the uploaded source.",
    chart: {
      type: "bar",
      origin: "source",
      data: [
        { label: "Q1", value: 180 },
        { label: "Q2", value: 240 },
        { label: "Q3", value: 310 },
        { label: "Q4", value: 400 },
      ],
      caption: "Source: fixture series",
    },
  },
  table: {
    title: "Risks and controls",
    eyebrow: "Assurance",
    table: {
      headers: ["Risk", "Exposure", "Control"],
      rows: [
        ["Capacity", "High", "Quarterly model"],
        ["Cost drift", "Medium", "Showback"],
        ["Dependency", "High", "Runbooks"],
      ],
      caption: "Qualitative assessment",
    },
  },
  kpi: {
    title: "Measurement framework",
    eyebrow: "Scorecard",
    metrics: [
      { label: "Availability", value: "SLO", note: "Weekly burn", origin: "illustrative" },
      { label: "Change failure", value: "Baseline", note: "Rollbacks ÷ deploys", origin: "illustrative" },
      { label: "Cost per workload", value: "Allocated", note: "Tagged", origin: "illustrative" },
      { label: "MTTR", value: "Measured", note: "Alert to recovery", origin: "illustrative" },
    ],
    footnote: "Framework levels, not audited results",
  },
  "problem-solution": {
    title: "Problem and response",
    eyebrow: "Framing",
    columns: [
      { title: "Status quo cost", points: ["Heroic effort", "Unclear ownership"] },
      { title: "Designed response", points: ["Paved road", "Named owners"] },
    ],
  },
  "case-study": {
    title: "Worked scenario",
    eyebrow: "Case",
    subtitle: "Illustrative pattern, not a benchmark.",
    bullets: ["Pilot scope was narrow", "Templates replaced scripts", "Rollback rehearsed"],
    metrics: [
      { label: "Adoption", value: "Pilot → scale", origin: "illustrative" },
      { label: "Cost", value: "Baseline → target", origin: "illustrative" },
    ],
  },
  quote: {
    title: "Key insight",
    eyebrow: "Insight",
    quote: { text: "Ownership and evidence decide more than tooling choice.", attribution: "Synthesis" },
    footnote: "No external quotation implied",
  },
  "image-focus": {
    title: "Image-led message",
    eyebrow: "Vision",
    image: { prompt: "Visual placeholder", caption: "Labelled placeholder" },
    body: "Supporting copy for an image-led slide.",
  },
  code: {
    title: "Implementation extract",
    eyebrow: "Technical",
    code: { language: "typescript", content: "export function fit(box: Box) {\n  return Math.min(box.w, 960);\n}", caption: "Verbatim extract" },
    bullets: ["Read as evidence", "Keep the contract"],
  },
  math: {
    title: "Cost model",
    eyebrow: "Formula",
    formula: {
      expression: "C = (U × R) + F",
      explanation: "Unit cost times rate plus fixed overhead.",
      terms: [
        { symbol: "U", meaning: "Units consumed" },
        { symbol: "R", meaning: "Rate per unit" },
        { symbol: "F", meaning: "Fixed overhead" },
      ],
    },
  },
  "research-findings": {
    title: "Source-grounded findings",
    eyebrow: "Evidence",
    subtitle: "Extracts with confidence and locators.",
    findings: [
      { finding: "Workloads grew fourfold across four quarters.", evidence: "review.md p.1", confidence: "high" },
      { finding: "Ownership is undocumented below the control plane.", evidence: "review.md p.2", confidence: "medium" },
    ],
  },
  "before-after": {
    title: "Before and after",
    eyebrow: "Transformation",
    comparison: {
      beforeLabel: "Today",
      afterLabel: "After two quarters",
      before: ["Manual builds", "Implicit ownership"],
      after: ["Versioned templates", "Named owners"],
    },
  },
  "product-showcase": {
    title: "Product showcase",
    eyebrow: "Capabilities",
    cards: [
      { icon: "01", title: "Generate", body: "Structured first draft." },
      { icon: "02", title: "Inspect", body: "Deterministic layout QA." },
      { icon: "03", title: "Export", body: "Native, editable PPTX." },
    ],
  },
  conclusion: {
    title: "Decisions and next step",
    eyebrow: "Recommendation",
    cards: [
      { icon: "1", title: "Decide", body: "Approve the first workstream." },
      { icon: "2", title: "Fund", body: "Baseline the measurement framework." },
    ],
    bullets: ["Decision requested: mandate the pilot", "Next step: 30-day evidence sprint"],
  },
  references: {
    title: "Sources and provenance",
    eyebrow: "References",
    subtitle: "Every claim traceable to a document and locator.",
    references: [
      { label: "reliability-review.md", kind: "document", locator: "3 sections processed" },
      { label: "platform-quarters.csv", kind: "document", locator: "2 numeric series" },
    ],
  },
  qa: {
    title: "Questions and discussion",
    eyebrow: "Q&A",
    subtitle: "Evidence pack available",
    body: "Objections are inputs.",
    bullets: ["Which lever starts first?", "What evidence would change your mind?"],
  },
  // Visual layouts (design/visual-layouts.ts).
  statement: {
    title: "What a platform team is",
    eyebrow: "Definition",
    body: "A platform team builds the paved road: shared tools that let product teams ship safely without waiting on anyone.",
    bullets: ["Self-service by default", "Guardrails, not gates", "Measured by adoption"],
  },
  "big-number": {
    title: "Recovery time fell sharply",
    eyebrow: "Headline result",
    metrics: [
      { label: "Faster incident recovery", value: "63%", delta: "vs last year", note: "Median across all services" },
      { label: "Services migrated", value: "41", note: "Of 52 in scope" },
    ],
  },
  split: {
    title: "Build or buy the platform",
    eyebrow: "Decision",
    columns: [
      { title: "Build", points: ["Fits our workflows exactly", "Full control of the roadmap", "Needs a standing team"] },
      { title: "Buy", points: ["Live in weeks", "Vendor carries upkeep", "Less room to customise"] },
    ],
  },
  "image-full": {
    title: "Where the work happens",
    eyebrow: "Field visit",
    body: "Three sites, one shared operating rhythm.",
    image: { dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", alt: "Operations floor", credit: "Fixture", licence: "CC0" },
  },
  editorial: {
    title: "How we got here",
    eyebrow: "Background",
    body: "Five years of growth left us with three stacks, four deploy paths and no shared view of cost.",
    bullets: ["Teams chose tools in isolation", "Costs were billed centrally", "Incidents crossed team lines", "No one owned the whole path"],
  },
  "icon-grid": {
    title: "Why teams adopt it",
    eyebrow: "Advantages",
    cards: [
      { title: "Security", body: "Patched base images and secrets handled for you." },
      { title: "Speed", body: "New services live in under an hour." },
      { title: "Cost", body: "Spend visible per team, every day." },
      { title: "Reliability", body: "Standard alerts and runbooks from day one." },
      { title: "Learning", body: "Docs and examples in one place." },
      { title: "Community", body: "Office hours and a shared roadmap." },
    ],
  },
  summary: {
    title: "What to remember",
    eyebrow: "Summary",
    cards: [
      { title: "One paved road", body: "Shared tools beat bespoke pipelines." },
      { title: "Measure adoption", body: "Usage is the product's real score." },
      { title: "Fund it as a product", body: "A standing team with a roadmap." },
    ],
  },
  "step-list": {
    title: "Onboarding a new service",
    eyebrow: "How it works",
    steps: [
      { title: "Pick a template", detail: "Choose the service type from the catalogue." },
      { title: "Connect the repository", detail: "Pipelines and checks are added automatically." },
      { title: "Set an owner", detail: "Alerts and costs route to that team." },
      { title: "Ship", detail: "The first deploy goes out behind a flag." },
    ],
  },
  staircase: {
    title: "Maturity in four steps",
    eyebrow: "Path",
    steps: [
      { title: "Ad hoc", detail: "Manual deploys, tribal knowledge." },
      { title: "Repeatable", detail: "Scripts and shared checklists." },
      { title: "Managed", detail: "Self-service with guardrails." },
      { title: "Optimised", detail: "Data-driven, continuously improved." },
    ],
  },
  cycle: {
    title: "The improvement loop",
    eyebrow: "Cycle",
    kicker: "Continuous delivery",
    steps: [
      { title: "Plan", detail: "Agree the outcome and measure." },
      { title: "Build", detail: "Small changes behind flags." },
      { title: "Release", detail: "Progressive rollout." },
      { title: "Learn", detail: "Review data and feedback." },
    ],
  },
  funnel: {
    title: "From idea to production",
    eyebrow: "Pipeline",
    steps: [
      { title: "Ideas", detail: "Every request logged in one queue." },
      { title: "Shaped", detail: "Scoped with a clear outcome." },
      { title: "Built", detail: "Delivered in small slices." },
      { title: "Adopted", detail: "Used by at least one team." },
    ],
  },
  pyramid: {
    title: "What the platform rests on",
    eyebrow: "Levels",
    steps: [
      { title: "Experience", detail: "Fast, joyful developer workflows." },
      { title: "Automation", detail: "Pipelines, policies and templates." },
      { title: "Observability", detail: "Logs, metrics and traces for all." },
      { title: "Infrastructure", detail: "Reliable compute, network and storage." },
    ],
  },
  hub: {
    title: "Everything around the platform",
    eyebrow: "Ecosystem",
    kicker: "Developer platform",
    cards: [
      { title: "Catalogue", body: "Every service and owner." },
      { title: "Pipelines", body: "Build, test and deploy." },
      { title: "Security", body: "Scanning and secrets." },
      { title: "Observability", body: "Shared dashboards." },
      { title: "Cost", body: "Spend per team." },
      { title: "Docs", body: "Guides and examples." },
    ],
  },
  mindmap: {
    title: "Mapping the platform",
    eyebrow: "Overview",
    kicker: "Platform",
    columns: [
      { title: "People", points: ["Platform team", "Champions", "Product teams"] },
      { title: "Process", points: ["Intake", "Roadmap", "Reviews"] },
      { title: "Technology", points: ["Kubernetes", "Pipelines", "Catalogue"] },
      { title: "Measures", points: ["Adoption", "Lead time", "Cost"] },
    ],
  },
  tree: {
    title: "Types of cloud service",
    eyebrow: "Classification",
    kicker: "Cloud services",
    columns: [
      { title: "IaaS", points: ["Virtual machines", "Block storage"] },
      { title: "PaaS", points: ["Managed databases", "App platforms"] },
      { title: "SaaS", points: ["Email", "CRM"] },
    ],
  },
  venn: {
    title: "Where the platform team sits",
    eyebrow: "Overlap",
    body: "Platform engineering",
    columns: [
      { title: "Operations", points: ["Reliability", "Incident response"] },
      { title: "Development", points: ["Tooling", "Developer experience"] },
    ],
  },
  swot: {
    title: "Platform programme SWOT",
    eyebrow: "Analysis",
    columns: [
      { title: "Strengths", points: ["Strong sponsor", "Skilled core team"] },
      { title: "Weaknesses", points: ["Legacy stacks", "Thin documentation"] },
      { title: "Opportunities", points: ["Cloud credits", "Hiring freeze elsewhere"] },
      { title: "Threats", points: ["Shadow tooling", "Budget pressure"] },
    ],
  },
  matrix: {
    title: "Where to start",
    eyebrow: "Prioritisation",
    axes: { x: "Ease", y: "Impact" },
    cards: [
      { title: "Big bets", body: "High impact but hard: plan carefully." },
      { title: "Quick wins", body: "High impact and easy: do first." },
      { title: "Avoid", body: "Low impact and hard: drop." },
      { title: "Fill-ins", body: "Low impact and easy: when time allows." },
    ],
  },
  fishbone: {
    title: "Why deploys fail",
    eyebrow: "Root causes",
    body: "Failed deploys",
    columns: [
      { title: "People", points: ["Unclear ownership", "Rushed reviews"] },
      { title: "Process", points: ["Manual steps", "No rollback plan"] },
      { title: "Tools", points: ["Flaky tests", "Drifting configs"] },
      { title: "Environment", points: ["Shared staging", "Quota limits"] },
    ],
  },
  gantt: {
    title: "Rollout plan",
    eyebrow: "Roadmap",
    timeline: [
      { period: "Q1", title: "Foundations", detail: "Catalogue and pipelines." },
      { period: "Q2", title: "Pilot", detail: "Three teams onboarded." },
      { period: "Q3", title: "Scale", detail: "All new services." },
      { period: "Q4", title: "Migrate", detail: "Legacy services moved." },
    ],
  },
  "timeline-vertical": {
    title: "How cloud computing grew",
    eyebrow: "History",
    timeline: [
      { period: "2006", title: "Elastic compute", detail: "Rentable servers by the hour." },
      { period: "2008", title: "Platforms", detail: "Managed app hosting arrives." },
      { period: "2014", title: "Containers", detail: "Portable workloads go mainstream." },
      { period: "2020", title: "Serverless at scale", detail: "Functions become a default." },
    ],
  },
  swimlane: {
    title: "Who does what in a release",
    eyebrow: "Process",
    tiers: [
      { label: "Product team", nodes: ["Write change", "Open review", "Merge"] },
      { label: "Platform", nodes: ["Run checks", "Deploy canary", "Promote"] },
      { label: "Operations", nodes: ["Watch alerts", "Confirm health"] },
    ],
  },
  layers: {
    title: "The platform stack",
    eyebrow: "Architecture",
    tiers: [
      { label: "Experience", nodes: ["Portal", "CLI", "Docs"] },
      { label: "Services", nodes: ["Pipelines", "Catalogue", "Secrets"] },
      { label: "Runtime", nodes: ["Kubernetes", "Serverless"] },
      { label: "Infrastructure", nodes: ["Compute", "Network", "Storage"] },
    ],
  },
  dashboard: {
    title: "Platform health this quarter",
    eyebrow: "Dashboard",
    metrics: [
      { label: "Teams onboarded", value: "18", delta: "+6" },
      { label: "Lead time", value: "2.1 d", delta: "−40%" },
      { label: "Change failure", value: "4%", delta: "−3 pts" },
      { label: "Monthly cost", value: "$84k", delta: "−9%" },
    ],
    chart: { type: "bar", data: [{ label: "Payments", value: 42 }, { label: "Search", value: 31 }, { label: "Accounts", value: 24 }, { label: "Mobile", value: 18 }], unit: " deploys", caption: "Deploys per team this month" },
  },
};

export type ThemeLabResult = {
  themeId: string;
  themeName: string;
  mode: string;
  slides: number;
  bytes: number;
  fallbacks: number;
  criticalIssues: number;
  archiveOk: boolean;
  problems: string[];
  durationMs: number;
};

export type LabReport = {
  ranAt: string;
  layoutsCovered: number;
  layoutsRegistered: number;
  themesCovered: number;
  themesTotal: number;
  status: "pass" | "fail";
  results: ThemeLabResult[];
  missingFixtures: string[];
  detail: string;
};

function fixtureDeck(): BuildSlide[] {
  return LAYOUTS.map((layout, index) => ({
    id: `fixture-${layout.id}`,
    layout: layout.id,
    title: LAYOUT_FIXTURES[layout.id].title,
    eyebrow: LAYOUT_FIXTURES[layout.id].eyebrow,
    content: LAYOUT_FIXTURES[layout.id],
    notes: `Fixture notes for the ${layout.label} layout (${layout.category}, ${layout.density} density).`,
  })).map((slide, index) => ({ ...slide, id: `fixture-${index}` }));
}

export async function runTemplateLab(options?: { themeIds?: string[]; /** Custom templates compiled to tokens (see CUSTOM_LAB_SPECS). */ themes?: ThemeTokens[] }): Promise<LabReport> {
  const themes: ThemeTokens[] = (options?.themes?.length
    ? options.themes
    : options?.themeIds?.length
      ? options.themeIds.map((id) => getTheme(id))
      : THEMES) as ThemeTokens[];
  const deck = fixtureDeck();
  const registered = LAYOUTS.map((layout) => layout.id);
  const missingFixtures = registered.filter((id) => !LAYOUT_FIXTURES[id]);
  const results: ThemeLabResult[] = [];

  for (const theme of themes) {
    const started = Date.now();
    const built = await buildPptx({ title: `Template lab — ${theme.name}`, slides: deck, theme });
    const archive = await validatePptxArchive(built.buffer, deck.length);
    const fallbacks = built.warnings.filter((warning) => /fell back to the universal/i.test(warning)).length;
    const reviewIssues = reviewDeck(
      deck.map((slide) => ({ layout: slide.layout, title: slide.title, content: slide.content })),
      theme,
    );
    const criticalIssues = reviewIssues.filter((issue) => issue.severity === "critical").length;
    results.push({
      themeId: theme.id,
      themeName: theme.name,
      mode: theme.mode,
      slides: built.slideCount,
      bytes: built.bytes,
      fallbacks,
      criticalIssues,
      archiveOk: archive.ok,
      problems: archive.problems.slice(0, 4),
      durationMs: Date.now() - started,
    });
  }

  const failing = results.filter((result) => result.fallbacks > 0 || !result.archiveOk || result.criticalIssues > 0 || result.slides !== registered.length);
  const status: "pass" | "fail" = failing.length === 0 && missingFixtures.length === 0 ? "pass" : "fail";
  return {
    ranAt: new Date().toISOString(),
    layoutsCovered: registered.length - missingFixtures.length,
    layoutsRegistered: registered.length,
    themesCovered: results.filter((result) => result.fallbacks === 0 && result.archiveOk).length,
    themesTotal: results.length,
    status,
    results,
    missingFixtures,
    detail:
      status === "pass"
        ? `All ${registered.length} registered layouts built native OOXML without fallback in ${results.length} theme(s); every archive verified.`
        : `${failing.length} theme(s) failed the template laboratory: ${failing.map((result) => `${result.themeName} (${result.fallbacks} fallback, ${result.problems.length} archive problem)`).join("; ")}`,
  };
}


/**
 * Stress fixtures deliberately break the design: over-long titles, dense paragraphs,
 * 4×30-word bullets, a 6×4 table, a 10-point chart and multilingual text.
 * The laboratory asserts the renderer survives (valid archive, no fallback) and reports
 * how many issues deterministic QA detected — detection is the point, not silence.
 */
export const STRESS_FIXTURES: { layout: LayoutId; title: string; content: SlideContent }[] = [
  {
    layout: "bullets",
    title: "A deliberately overlong slide title that keeps running well beyond any sensible heading budget so overflow handling is exercised",
    content: {
      title: "A deliberately overlong slide title that keeps running well beyond any sensible heading budget",
      eyebrow: "Stress · long title",
      body: "This paragraph exists to push the thesis container past its comfortable length, so the deterministic reviewer reports density while the exporter still produces a readable, shrink-to-fit text frame rather than clipping silently.",
      bullets: [
        "First bullet that is intentionally verbose, describing a scenario with enough qualifying clauses that it exceeds the twenty-six word guidance used by the reviewer to protect legibility on a projected slide",
        "Second bullet repeating the same structural pressure so the vertical budget is consumed quickly and the density rule has to fire twice across the same container",
        "Third bullet with symbols & punctuation — en dashes, “curly quotes”, 100% figures, and a footnote marker † that must survive the text pipeline",
        "Fourth bullet closes the container budget and forces the repair loop to make a decision rather than silently shrinking type below the legible floor",
      ],
      footnote: "Stress fixture · dense text",
    },
  },
  {
    layout: "table",
    title: "Stress · a dense comparison table with long cells",
    content: {
      title: "Stress · a dense comparison table with long cells",
      eyebrow: "Stress · table",
      table: {
        headers: ["Risk", "Exposure", "Control", "Owner"],
        rows: [
          ["Capacity surprise during peak trading windows", "High", "Quarterly headroom model plus weekly burn review", "Platform lead"],
          ["Shadow platforms built outside the paved road", "Medium", "Onboarding gate and exception register", "Architecture"],
          ["Key-person dependency across on-call rotations", "High", "Runbook coverage target with paired rotations", "Service owners"],
          ["Cost drift on burst workloads", "Medium", "Tagged showback reviewed with FinOps monthly", "FinOps"],
          ["Unexercised rollback paths", "High", "Rehearsed reversal before each release", "Reliability"],
          ["Data residency ambiguity in new regions", "Medium", "Region matrix approved by legal", "Security"],
        ],
        caption: "Stress fixture: six rows, four columns, long cells.",
      },
    },
  },
  {
    layout: "chart",
    title: "Stress · ten-point chart with long labels",
    content: {
      title: "Stress · ten-point chart with long labels",
      eyebrow: "Stress · chart",
      chart: {
        type: "line",
        origin: "source",
        data: [
          { label: "Jan–Mar", value: 120 },
          { label: "Apr–Jun", value: 148 },
          { label: "Jul–Sep", value: 176 },
          { label: "Oct–Dec", value: 203 },
          { label: "Jan–Mar", value: 231 },
          { label: "Apr–Jun", value: 254 },
          { label: "Jul–Sep", value: 279 },
          { label: "Oct–Dec", value: 305 },
          { label: "Jan–Mar", value: 332 },
          { label: "Apr–Jun", value: 361 },
        ],
        caption: "Stress fixture: ten points, repeated quarter labels.",
      },
    },
  },
  {
    layout: "cards",
    title: "お客様のためのプラットフォーム戦略 — multi-script test",
    content: {
      title: "お客様のためのプラットフォーム戦略 — multi-script test",
      eyebrow: "Stress · multilingual",
      cards: [
        { icon: "01", title: "基盤を所有する", body: "Compute, network and identity primitives are standardised, documented and owned.", metric: "80% paved" },
        { icon: "02", title: "القياس قبل التوسع", body: "Instrument objectives and cost ownership before the estate grows further.", metric: "SLO per tier" },
        { icon: "03", title: "Concevoir le changement", body: "Contract interfaces, isolate failure domains and rehearse degradation.", metric: "Tested domains" },
      ],
      footnote: "Stress fixture · Japanese, Arabic, French and English in one slide",
    },
  },
  {
    layout: "title",
    title: "Empty-ish cover must still render",
    content: { title: "Empty-ish cover must still render", eyebrow: "Stress · minimal content" },
  },
  {
    layout: "conclusion",
    title: "Stress · closing with no supporting fields",
    content: { title: "Stress · closing with no supporting fields" },
  },
];

export type StressLabResult = {
  themeId: string;
  themeName: string;
  slides: number;
  bytes: number;
  fallbacks: number;
  archiveOk: boolean;
  issuesDetected: number;
  criticalDetected: number;
  durationMs: number;
};

export async function runStressLab(options?: { limit?: number; themes?: ThemeTokens[] }): Promise<{
  ranAt: string;
  templatesRun: number;
  slidesBuilt: number;
  archivesValid: number;
  fallbacks: number;
  issuesDetected: number;
  results: StressLabResult[];
  status: "pass" | "fail";
  detail: string;
}> {
  const themes = (options?.themes?.length ? options.themes : options?.limit ? THEMES.slice(0, options.limit) : THEMES) as ThemeTokens[];
  const slides: BuildSlide[] = STRESS_FIXTURES.map((fixture, index) => ({
    id: `stress-${index}`,
    layout: fixture.layout,
    title: fixture.title,
    eyebrow: fixture.content.eyebrow,
    content: fixture.content,
    notes: "Stress fixture used by the template laboratory.",
  }));
  // Include the standard preview fixtures too, so a stress run still covers normal content.
  const previewSlides: BuildSlide[] = PREVIEW_SLIDES.map((fixture, index) => ({
    id: `preview-${index}`,
    layout: fixture.layout,
    title: fixture.title,
    content: fixture.content,
    notes: "Preview fixture.",
  }));
  const deck = [...previewSlides, ...slides];
  const results: StressLabResult[] = [];

  for (const theme of themes) {
    const started = Date.now();
    const built = await buildPptx({ title: `Stress lab — ${theme.name}`, slides: deck, theme });
    const archive = await validatePptxArchive(built.buffer, deck.length);
    const issues = reviewDeck(
      deck.map((slide) => ({ layout: slide.layout, title: slide.title, content: slide.content })),
      theme,
    );
    results.push({
      themeId: theme.id,
      themeName: theme.name,
      slides: built.slideCount,
      bytes: built.bytes,
      fallbacks: built.warnings.filter((warning) => /fell back to the universal/i.test(warning)).length,
      archiveOk: archive.ok,
      issuesDetected: issues.length,
      criticalDetected: issues.filter((issue) => issue.severity === "critical").length,
      durationMs: Date.now() - started,
    });
  }

  const failing = results.filter((result) => !result.archiveOk || result.fallbacks > 0 || result.slides !== deck.length);
  return {
    ranAt: new Date().toISOString(),
    templatesRun: results.length,
    slidesBuilt: results.reduce((sum, result) => sum + result.slides, 0),
    archivesValid: results.filter((result) => result.archiveOk).length,
    fallbacks: results.reduce((sum, result) => sum + result.fallbacks, 0),
    issuesDetected: results.reduce((sum, result) => sum + result.issuesDetected, 0),
    results,
    status: failing.length === 0 ? "pass" : "fail",
    detail:
      failing.length === 0
        ? `${results.length} systems × ${deck.length} stress slides: every archive valid, zero renderer fallbacks, ${results.reduce((sum, result) => sum + result.issuesDetected, 0)} issues detected by deterministic QA (expected — detection is the point).`
        : `${failing.length} system(s) failed stress rendering: ${failing.map((result) => result.themeName).join(", ")}`,
  };
}


/**
 * Representative custom templates for the laboratory. They deliberately sit at the edges of what the schema allows:
 * a high-contrast dark design with every layout variant dialled up, a light serif design, extreme margins (24 and 96),
 * and the largest permitted type scale (which stresses long titles together with the stress deck).
 */
export function customLabThemes(): ThemeTokens[] {
  const base = blankSpec();
  const variantsAll: Record<string, never> = Object.fromEntries(
    LAYOUTS.map((layout) => [layout.id, { density: "compact", margin: "wide", accentUsage: "block", decoration: "bars", eyebrowRule: false, uppercaseEyebrow: false, coverStyle: "band", tableStyle: "lines", chartStyle: "outline" }]),
  ) as never;
  const make = (name: string, patch: (spec: TemplateSpecV1) => TemplateSpecV1) => {
    const spec = patch(JSON.parse(JSON.stringify(base)) as TemplateSpecV1);
    const validated = validateSpec(spec);
    if (!validated.ok) throw new Error(`lab spec “${name}” invalid: ${validated.message}`);
    return specToTheme(validated.spec, { id: `custom:lab-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, name: `Custom · ${name}`, mood: "Laboratory fixture" });
  };
  return [
    make("High-contrast dark", (spec) => ({
      ...spec,
      tokens: { ...spec.tokens, colors: { primary: "#7cc4ff", secondary: "#a9b8ff", accent: "#ffd166", neutral: "#2a3441", background: "#0b0f14", ink: "#f5f8fb", muted: "#b6c2cf", surface: "#141b24" } },
      signature: { ...spec.signature, coverStyle: "band", accentUsage: "block", headingWeight: 800 },
      chrome: { ...spec.chrome, decoration: "grid" },
      layoutVariants: variantsAll,
    })),
    make("Light serif", (spec) => ({
      ...spec,
      tokens: { ...spec.tokens, fonts: { heading: "Georgia", body: "Garamond", mono: "Courier New" }, colors: { ...spec.tokens.colors, primary: "#5b2a2a", accent: "#a67c00", surface: "#faf6ef", background: "#fffdf8" } },
      signature: { ...spec.signature, coverStyle: "editorial", accentUsage: "rule", headingWeight: 600 },
      export: { safeFonts: true },
    })),
    make("Extreme margins (narrow)", (spec) => ({ ...spec, tokens: { ...spec.tokens, spacing: { margin: 24, gutter: 8, radius: 0 } } })),
    make("Extreme margins (wide)", (spec) => ({ ...spec, tokens: { ...spec.tokens, spacing: { margin: 96, gutter: 48, radius: 32 } } })),
    make("Largest type scale (long titles)", (spec) => ({ ...spec, tokens: { ...spec.tokens, typeScale: { display: 96, title: 60, h1: 48, h2: 36, body: 24, small: 18, caption: 14 } } })),
  ];
}
