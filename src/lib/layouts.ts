import type { LayoutId } from "@/lib/types";

export type LayoutDefinition = {
  id: LayoutId;
  label: string;
  category: "opening" | "narrative" | "evidence" | "diagram" | "closing";
  purpose: string;
  bestFor: string;
  fields: string[];
  density: "low" | "medium" | "high";
  chartable?: boolean;
};

export const LAYOUTS: LayoutDefinition[] = [
  { id: "title", label: "Title", category: "opening", purpose: "Establish topic, audience and promise", bestFor: "Opening slide", fields: ["title", "subtitle", "eyebrow"], density: "low" },
  { id: "agenda", label: "Agenda", category: "opening", purpose: "Set expectations for the narrative", bestFor: "Second slide", fields: ["columns", "bullets"], density: "medium" },
  { id: "section", label: "Section divider", category: "opening", purpose: "Signal a chapter change", bestFor: "Narrative breaks", fields: ["title", "subtitle", "body"], density: "low" },
  { id: "bullets", label: "Statement + points", category: "narrative", purpose: "Land three sharp points with context", bestFor: "Explanations", fields: ["body", "bullets"], density: "medium" },
  { id: "two-column", label: "Two-column", category: "narrative", purpose: "Contrast two ideas side by side", bestFor: "Options, trade-offs", fields: ["columns"], density: "medium" },
  { id: "cards", label: "Card grid", category: "narrative", purpose: "Group parallel ideas into scannable units", bestFor: "Pillars, capabilities", fields: ["cards"], density: "medium" },
  { id: "timeline", label: "Timeline", category: "diagram", purpose: "Sequence phases against time", bestFor: "Roadmaps", fields: ["timeline"], density: "medium" },
  { id: "process", label: "Process flow", category: "diagram", purpose: "Show causal steps with hand-offs", bestFor: "Operating flows", fields: ["steps"], density: "medium" },
  { id: "architecture", label: "Architecture diagram", category: "diagram", purpose: "Show layered system structure", bestFor: "Technical architecture", fields: ["tiers"], density: "high" },
  { id: "diagram", label: "Diagram (native shapes)", category: "diagram", purpose: "Show nodes and connectors that stay editable in PowerPoint", bestFor: "Flows, systems, hierarchies", fields: ["diagram"], density: "medium" },
  { id: "org-chart", label: "Org / hierarchy chart", category: "diagram", purpose: "Show ownership and reporting lines", bestFor: "Operating models", fields: ["hierarchy"], density: "medium" },
  { id: "chart", label: "Data chart", category: "evidence", purpose: "Quantify a claim with real values", bestFor: "Metrics, trends", fields: ["chart"], density: "medium", chartable: true },
  { id: "table", label: "Comparison table", category: "evidence", purpose: "Align dense facts into a matrix", bestFor: "Risks, options, criteria", fields: ["table"], density: "high" },
  { id: "kpi", label: "KPI dashboard", category: "evidence", purpose: "Show headline numbers with context", bestFor: "Results, targets", fields: ["metrics"], density: "medium" },
  { id: "problem-solution", label: "Problem → solution", category: "narrative", purpose: "Frame urgency and the response", bestFor: "Business cases", fields: ["columns", "bullets"], density: "medium" },
  { id: "case-study", label: "Case study", category: "evidence", purpose: "Ground the argument in one example", bestFor: "Proof points", fields: ["body", "metrics", "bullets"], density: "medium" },
  { id: "quote", label: "Key insight", category: "narrative", purpose: "Pause on one memorable line", bestFor: "Pivots, principles", fields: ["quote"], density: "low" },
  { id: "image-focus", label: "Image focus", category: "narrative", purpose: "Let a visual carry the message", bestFor: "Vision, product", fields: ["image", "body"], density: "low" },
  { id: "code", label: "Code explanation", category: "evidence", purpose: "Explain an implementation with annotated code", bestFor: "Engineering decks", fields: ["code", "bullets"], density: "high" },
  { id: "math", label: "Mathematical explanation", category: "evidence", purpose: "Show the formula and term meanings", bestFor: "Research, modelling", fields: ["formula", "body"], density: "medium" },
  { id: "research-findings", label: "Research findings", category: "evidence", purpose: "Present findings with evidence and confidence", bestFor: "Document grounded decks", fields: ["findings"], density: "high" },
  { id: "before-after", label: "Before / after", category: "narrative", purpose: "Show transformation clearly", bestFor: "Change programmes", fields: ["comparison"], density: "medium" },
  { id: "product-showcase", label: "Product showcase", category: "narrative", purpose: "Present capabilities with proof", bestFor: "Product launches", fields: ["image", "cards"], density: "medium" },
  { id: "conclusion", label: "Conclusion", category: "closing", purpose: "Consolidate decisions and next steps", bestFor: "Final recommendation", fields: ["bullets", "cards"], density: "medium" },
  { id: "references", label: "References", category: "closing", purpose: "Expose provenance for every claim", bestFor: "Grounded decks", fields: ["references"], density: "high" },
  { id: "qa", label: "Q&A", category: "closing", purpose: "Close with an invitation to discuss", bestFor: "Final slide", fields: ["title", "body"], density: "low" },
  // Visual layouts: drawn once as a shared scene, so the canvas and the PPTX match and every part stays editable.
  { id: "statement", label: "Big statement", category: "narrative", purpose: "Give one definition or idea the whole slide", bestFor: "Definitions, key messages", fields: ["body", "bullets", "image"], density: "low" },
  { id: "big-number", label: "Big number", category: "evidence", purpose: "Let one figure carry the slide", bestFor: "Headline statistics", fields: ["metrics", "body", "bullets"], density: "low" },
  { id: "split", label: "Split screen", category: "narrative", purpose: "Contrast two sides at full height", bestFor: "Pros and cons, then vs now", fields: ["columns", "body"], density: "medium" },
  { id: "image-full", label: "Full-bleed image", category: "narrative", purpose: "Open a chapter with a picture", bestFor: "Vision, places, products", fields: ["image", "body"], density: "low" },
  { id: "editorial", label: "Editorial", category: "narrative", purpose: "Lead paragraph with numbered notes, magazine style", bestFor: "Context, background", fields: ["body", "bullets"], density: "medium" },
  { id: "icon-grid", label: "Icon grid", category: "narrative", purpose: "Show parallel ideas with an icon each", bestFor: "Advantages, features, types", fields: ["cards", "bullets"], density: "medium" },
  { id: "summary", label: "Visual summary", category: "closing", purpose: "Recap the deck in a few numbered panels", bestFor: "Conclusions, takeaways", fields: ["cards", "bullets"], density: "medium" },
  { id: "step-list", label: "Step-by-step", category: "diagram", purpose: "Walk through numbered steps", bestFor: "How-tos, procedures", fields: ["steps", "bullets"], density: "medium" },
  { id: "staircase", label: "Staircase", category: "diagram", purpose: "Show steps that build on each other", bestFor: "Maturity, growth, roadmaps", fields: ["steps", "cards"], density: "medium" },
  { id: "cycle", label: "Cycle diagram", category: "diagram", purpose: "Show a loop that repeats", bestFor: "Life cycles, feedback loops", fields: ["steps", "kicker"], density: "medium" },
  { id: "funnel", label: "Funnel", category: "diagram", purpose: "Show stages that narrow down", bestFor: "Pipelines, filtering, conversion", fields: ["steps"], density: "medium" },
  { id: "pyramid", label: "Pyramid", category: "diagram", purpose: "Show levels from top to foundation", bestFor: "Hierarchies of needs, priorities", fields: ["steps"], density: "medium" },
  { id: "hub", label: "Hub and spoke", category: "diagram", purpose: "Show parts around one centre", bestFor: "Ecosystems, components", fields: ["cards", "kicker"], density: "medium" },
  { id: "mindmap", label: "Mind map", category: "diagram", purpose: "Branch a topic into themes and ideas", bestFor: "Overviews, brainstorming", fields: ["columns", "kicker"], density: "medium" },
  { id: "tree", label: "Tree diagram", category: "diagram", purpose: "Classify a topic into types and examples", bestFor: "Types, taxonomies", fields: ["columns", "kicker"], density: "medium" },
  { id: "venn", label: "Venn diagram", category: "diagram", purpose: "Show what two or three sets share", bestFor: "Overlaps, common ground", fields: ["columns", "body"], density: "medium" },
  { id: "swot", label: "SWOT matrix", category: "evidence", purpose: "Strengths, weaknesses, opportunities and threats", bestFor: "Strategic analysis", fields: ["columns"], density: "high" },
  { id: "matrix", label: "Quadrant matrix", category: "evidence", purpose: "Place four options on two axes", bestFor: "Prioritisation, positioning", fields: ["cards", "axes"], density: "medium" },
  { id: "fishbone", label: "Fishbone", category: "diagram", purpose: "Trace causes back to one effect", bestFor: "Root-cause analysis", fields: ["columns", "body"], density: "high" },
  { id: "gantt", label: "Gantt roadmap", category: "diagram", purpose: "Lay phases out against time", bestFor: "Plans, roadmaps", fields: ["timeline"], density: "medium" },
  { id: "timeline-vertical", label: "Vertical timeline", category: "diagram", purpose: "Tell a history top to bottom", bestFor: "History, milestones", fields: ["timeline"], density: "medium" },
  { id: "swimlane", label: "Swimlane", category: "diagram", purpose: "Show who does what, lane by lane", bestFor: "Cross-team processes", fields: ["tiers"], density: "high" },
  { id: "layers", label: "Layered stack", category: "diagram", purpose: "Stack layers from top to bottom", bestFor: "Technology stacks, models", fields: ["tiers", "steps"], density: "medium" },
  { id: "dashboard", label: "Dashboard", category: "evidence", purpose: "Metric tiles with a supporting chart", bestFor: "Results, monitoring", fields: ["metrics", "chart"], density: "high" },
];

export const LAYOUT_MAP: Record<LayoutId, LayoutDefinition> = Object.fromEntries(
  LAYOUTS.map((layout) => [layout.id, layout]),
) as Record<LayoutId, LayoutDefinition>;

export function isLayoutId(value: string): value is LayoutId {
  return value in LAYOUT_MAP;
}

/**
 * Layout aliases. Model-authored or imported outlines rarely use our exact ids
 * ("comparison", "process-flow", "title-slide"), so resolve them deterministically
 * instead of failing or silently degrading to a bullet list.
 * Pattern observed in the MIT-licensed openwebui-generate-slides `_LAYOUT_ALIASES`.
 */
export const LAYOUT_ALIASES: Record<string, LayoutId> = {
  cover: "title",
  "title-slide": "title",
  intro: "title",
  overview: "agenda",
  "table-of-contents": "agenda",
  toc: "agenda",
  divider: "section",
  "section-break": "section",
  chapter: "section",
  "bullet-list": "bullets",
  text: "bullets",
  comparison: "two-column",
  compare: "two-column",
  "two-col": "two-column",
  "problem-solution": "problem-solution",
  problem: "problem-solution",
  "three-column": "cards",
  grid: "cards",
  features: "cards",
  pillars: "cards",
  roadmap: "timeline",
  milestones: "timeline",
  "process-flow": "process",
  workflow: "process",
  steps: "process",
  "architecture-diagram": "architecture",
  diagram: "architecture",
  org: "org-chart",
  team: "org-chart",
  organisation: "org-chart",
  organization: "org-chart",
  data: "chart",
  "bar-chart": "chart",
  "line-chart": "chart",
  metrics: "kpi",
  stats: "kpi",
  statistics: "kpi",
  statistic: "kpi",
  "key-numbers": "kpi",
  numbers: "kpi",
  risks: "table",
  case: "case-study",
  example: "case-study",
  insight: "quote",
  quotation: "quote",
  image: "image-focus",
  picture: "image-focus",
  visual: "image-focus",
  snippet: "code",
  codeblock: "code",
  formula: "math",
  equation: "math",
  findings: "research-findings",
  evidence: "research-findings",
  research: "research-findings",
  transformation: "before-after",
  "then-now": "before-after",
  product: "product-showcase",
  showcase: "product-showcase",
  recommendation: "conclusion",
  next: "conclusion",
  sources: "references",
  citations: "references",
  bibliography: "references",
  closing: "qa",
  "q-a": "qa",
  questions: "qa",
  thanks: "qa",
  // Visual layouts. ("statement", "summary", "layers" and "matrix" are now layouts of their own.)
  definition: "statement",
  "key-message": "statement",
  "big-stat": "big-number",
  "hero-number": "big-number",
  "headline-number": "big-number",
  "split-screen": "split",
  "pros-cons": "split",
  "full-bleed": "image-full",
  "hero-image": "image-full",
  "full-image": "image-full",
  magazine: "editorial",
  icons: "icon-grid",
  "icon-cards": "icon-grid",
  "feature-cards": "icon-grid",
  recap: "summary",
  "visual-summary": "summary",
  takeaways: "summary",
  "numbered-steps": "step-list",
  checklist: "step-list",
  "how-to": "step-list",
  stairs: "staircase",
  maturity: "staircase",
  "cycle-diagram": "cycle",
  loop: "cycle",
  lifecycle: "cycle",
  "life-cycle": "cycle",
  "funnel-diagram": "funnel",
  pipeline: "funnel",
  "pyramid-diagram": "pyramid",
  "hub-and-spoke": "hub",
  "hub-spoke": "hub",
  ecosystem: "hub",
  "mind-map": "mindmap",
  "tree-diagram": "tree",
  classification: "tree",
  taxonomy: "tree",
  types: "tree",
  "venn-diagram": "venn",
  overlap: "venn",
  "swot-analysis": "swot",
  quadrant: "matrix",
  "2x2": "matrix",
  "fishbone-diagram": "fishbone",
  ishikawa: "fishbone",
  "cause-effect": "fishbone",
  "root-cause": "fishbone",
  "gantt-chart": "gantt",
  "vertical-timeline": "timeline-vertical",
  history: "timeline-vertical",
  "swim-lane": "swimlane",
  "swim-lanes": "swimlane",
  stack: "layers",
  "tech-stack": "layers",
  "metric-dashboard": "dashboard",
};

export function resolveLayoutId(value: unknown): LayoutId {
  if (typeof value !== "string") return "bullets";
  const key = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (isLayoutId(key)) return key;
  if (LAYOUT_ALIASES[key]) return LAYOUT_ALIASES[key];
  const singular = key.replace(/s$/, "");
  if (isLayoutId(singular)) return singular;
  if (LAYOUT_ALIASES[singular]) return LAYOUT_ALIASES[singular];
  return "bullets";
}

export const LAYOUT_GROUPS = [
  { label: "Opening", ids: ["title", "agenda", "section"] as LayoutId[] },
  {
    label: "Narrative",
    ids: ["bullets", "statement", "editorial", "two-column", "split", "cards", "icon-grid", "problem-solution", "quote", "image-focus", "image-full", "before-after", "product-showcase"] as LayoutId[],
  },
  {
    label: "Diagram",
    ids: ["timeline", "timeline-vertical", "gantt", "process", "step-list", "staircase", "cycle", "funnel", "pyramid", "hub", "mindmap", "tree", "venn", "fishbone", "architecture", "layers", "swimlane", "diagram", "org-chart"] as LayoutId[],
  },
  {
    label: "Evidence",
    ids: ["chart", "table", "kpi", "big-number", "dashboard", "swot", "matrix", "case-study", "code", "math", "research-findings"] as LayoutId[],
  },
  {
    label: "Closing",
    ids: ["conclusion", "summary", "references", "qa"] as LayoutId[],
  },
];
