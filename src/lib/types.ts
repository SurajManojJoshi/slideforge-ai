export const LAYOUT_IDS = [
  "title",
  "agenda",
  "section",
  "bullets",
  "two-column",
  "cards",
  "timeline",
  "process",
  "architecture",
  "diagram",
  "org-chart",
  "chart",
  "table",
  "kpi",
  "problem-solution",
  "case-study",
  "quote",
  "image-focus",
  "code",
  "math",
  "research-findings",
  "before-after",
  "product-showcase",
  "conclusion",
  "references",
  "qa",
  // Visual layouts (design engine): drawn from a shared scene by both the canvas and the PPTX exporter.
  "statement",
  "big-number",
  "split",
  "image-full",
  "editorial",
  "icon-grid",
  "summary",
  "step-list",
  "staircase",
  "cycle",
  "funnel",
  "pyramid",
  "hub",
  "mindmap",
  "tree",
  "venn",
  "swot",
  "matrix",
  "fishbone",
  "gantt",
  "timeline-vertical",
  "swimlane",
  "layers",
  "dashboard",
] as const;

export type LayoutId = (typeof LAYOUT_IDS)[number];

export type Reference = {
  label: string;
  kind: "document" | "web" | "ai" | "none";
  locator?: string;
  detail?: string;
};

export type ChartSpec = {
  type: "bar" | "line" | "area" | "pie" | "donut";
  data: { label: string; value: number }[];
  unit?: string;
  caption?: string;
  origin?: "source" | "illustrative";
};

export type TableSpec = {
  headers: string[];
  rows: string[][];
  caption?: string;
};

export type MetricSpec = {
  label: string;
  value: string;
  delta?: string;
  note?: string;
  origin?: "source" | "illustrative";
};

export type SlideContent = {
  title: string;
  eyebrow?: string;
  subtitle?: string;
  kicker?: string;
  body?: string;
  bullets?: string[];
  columns?: { title: string; body?: string; points?: string[] }[];
  cards?: { icon?: string; title: string; body: string; metric?: string }[];
  timeline?: { period: string; title: string; detail?: string }[];
  steps?: { title: string; detail?: string }[];
  tiers?: { label: string; nodes: string[] }[];
  hierarchy?: { level: string; nodes: string[] }[];
  chart?: ChartSpec;
  table?: TableSpec;
  metrics?: MetricSpec[];
  quote?: { text: string; attribution?: string };
  code?: { language: string; content: string; caption?: string };
  formula?: {
    expression: string;
    explanation?: string;
    terms?: { symbol: string; meaning: string }[];
  };
  findings?: { finding: string; evidence?: string; confidence?: "high" | "medium" | "low" }[];
  comparison?: {
    beforeLabel?: string;
    afterLabel?: string;
    before: string[];
    after: string[];
  };
  image?: {
    prompt?: string;
    caption?: string;
    tone?: string;
    assetId?: string;
    url?: string;
    dataUrl?: string;
    alt?: string;
    credit?: string;
    licence?: string;
    fit?: "cover" | "contain";
    aspect?: "landscape" | "portrait" | "square";
    /** Non-destructive crop, normalised 0–1 of the ORIGINAL image (see visuals/image-crop.ts). Cover fit only. */
    crop?: { x: number; y: number; w: number; h: number };
    /** Point of interest, 0–1 of the original. Decides what survives when the slot forces extra trimming. */
    focal?: { x: number; y: number };
    /** Runtime-only: pixel size of the bitmap handed to the exporter (never persisted). */
    naturalWidth?: number;
    naturalHeight?: number;
  };
  /**
   * Full-slide background picture. `opacity` is how strongly the picture shows through the theme-coloured veil that
   * keeps text readable (0.1 = barely visible … 0.9 = vivid). Rendered on the canvas and embedded in the PPTX.
   */
  background?: {
    assetId?: string;
    url?: string;
    alt?: string;
    credit?: string;
    licence?: string;
    opacity?: number;
    focal?: { x: number; y: number };
  };
  /** Stored as v1 or v2; every reader normalises through `readDiagram` / `migrateDiagram`. */
  diagram?: import("@/lib/visuals/diagram").StoredDiagram;
  references?: Reference[];
  footnote?: string;
  /** Axis captions for the quadrant matrix (x runs left → right, y bottom → top). */
  axes?: { x?: string; y?: string };
};

export type ThemeOverrides = {
  primary?: string;
  accent?: string;
  background?: string;
  ink?: string;
  headingFont?: string;
  bodyFont?: string;
  margin?: number;
  radius?: number;
  footer?: boolean;
  logoText?: string;
}

export type PresentationBrief = {
  topic: string;
  audience: string;
  purpose: string;
  tone: string;
  slideTarget: number;
  domain: string;
  narrative: string[];
  constraints: string[];
  researchMode: "documents" | "live-none" | "model-knowledge";
  missingInfo: string[];
  sourceSummary: { documents: number; chunks: number; numericSeries: number };
  /** How the request was read: subject, domain, deck type, audience style, with reasons. */
  understanding?: {
    subject: string;
    phrase: string;
    title: string;
    domain: string;
    domainLabel: string;
    secondaryDomain: string | null;
    kind: string;
    style: string;
    reasons: string[];
  } | null;
  arc?: string;
  slideCountReason?: string | null;
  research?: { status: string; message: string; title: string | null; url: string | null };
};

export type ValidationIssue = {
  id?: string;
  slideId?: string;
  slideIndex?: number;
  code: string;
  severity: "critical" | "major" | "minor";
  message: string;
  fix?: string;
  resolved?: boolean;
};

export type PresentationValidation = {
  score: number;
  checkedAt: string;
  issues: ValidationIssue[];
  repaired: number;
  integrity?: {
    ok: boolean;
    slideCount: number;
    expectedSlides: number;
    bytes: number;
    problems: string[];
  };
  renderer: {
    available: boolean;
    name: string;
    detail: string;
  };
  /** Per-slide report read back from the built .pptx (see lib/pptx/matrix.ts). */
  matrix?: import("@/lib/pptx/matrix").DeckMatrix;
};

export type ContentDepth = "basic" | "intermediate" | "expert";

export type GenerationSettings = {
  purpose: string;
  audienceType: string;
  depth: ContentDepth;
  tone: string;
  language: string;
  format: string;
  includeExamples: boolean;
  includeReferences: boolean;
  aspect: "16:9";
  auto: boolean;
  /** Storyline + voice: "auto" detects it from the audience text. */
  audienceStyle?: "auto" | "student" | "teacher" | "business" | "investor" | "technical" | "general";
  /** Research the topic on Wikipedia (free, attributed). Default on; the server can disable it globally. */
  research?: boolean;
  /** Let the engine choose the slide count from audience, depth and available material. */
  autoSlideCount?: boolean;
  /** Rebuild the uploaded file slide for slide ("Edit presentation", PPT redesign, PDF to PPT) instead of a new storyline. */
  rebuild?: boolean;
  /** Deck-wide picture style for generated images (see lib/images/styles.ts). */
  imageStyle?: string;
};

export type CoverageRow = {
  section: string;
  source: string;
  locator: string;
  status: "covered" | "partial" | "missing";
  slides: number[];
  score: number;
};

export type CoverageReport = {
  generatedAt: string;
  sources: number;
  chunks: number;
  slides: number;
  score: number;
  rows: CoverageRow[];
  missing: string[];
  note: string;
};

export type OutlineItem = {
  key: string;
  layout: LayoutId;
  title: string;
  purpose: string;
};

export type SlidePurpose =
  | "title"
  | "introduction"
  | "problem"
  | "solution"
  | "comparison"
  | "process"
  | "timeline"
  | "data"
  | "case-study"
  | "findings"
  | "recommendation"
  | "conclusion"
  | "references"
  | "generic";

export type SlideDraft = {
  key?: string;
  slidePurpose?: SlidePurpose;
  layout: LayoutId;
  title: string;
  eyebrow?: string;
  notes?: string;
  content: SlideContent;
  sources?: Reference[];
  purpose?: string;
  /** The person wrote this title in the outline review: the writer's headline keeps its words. */
  named?: boolean;
};

/** Every cover design and background decoration a template can use (each is drawn by SlideCanvas and the PPTX exporter). */
export const COVER_STYLES = ["stacked", "split", "band", "editorial", "panel", "centered", "frame", "diagonal", "circle", "bottom"] as const;
export const DECORATIONS = ["none", "grid", "orb", "arc", "bars", "dots", "diagonal", "corner", "rings", "frame"] as const;

export type TemplateSignature = {
  coverStyle: (typeof COVER_STYLES)[number];
  accentUsage: "rule" | "sidebar" | "block" | "none";
  chartStyle: "flat" | "outline" | "gradient";
  tableStyle: "zebra" | "lines" | "block";
  headingWeight: 600 | 700 | 800;
  motif: string;
};

export type ThemeTokens = {
  id: string;
  name: string;
  mood: string;
  mode: "light" | "dark";
  colors: {
    bg: string;
    surface: string;
    surfaceAlt: string;
    ink: string;
    muted: string;
    primary: string;
    secondary: string;
    accent: string;
    line: string;
    onPrimary: string;
    positive: string;
    negative: string;
    palette: string[];
  };
  fonts: { heading: string; body: string; mono: string };
  type: {
    display: number;
    title: number;
    h1: number;
    h2: number;
    body: number;
    small: number;
    caption: number;
  };
  spacing: { margin: number; gutter: number; radius: number };
  signature?: TemplateSignature;
  chrome: {
    footer: boolean;
    pageNumbers: boolean;
    eyebrowRule: boolean;
    decoration: (typeof DECORATIONS)[number];
    uppercaseEyebrow: boolean;
  };
  /**
   * Custom templates only: validated per-layout options resolved by `applyLayoutVariant` (see template-spec.ts).
   * Absent on every built-in theme, so built-in rendering is unchanged.
   */
  layoutVariants?: Partial<Record<LayoutId, import("@/lib/template-spec").LayoutVariant>>;
  /** Custom templates only: export-time settings (e.g. swap non-installed fonts for the nearest safe family). */
  export?: { safeFonts: boolean };
};

export type CapabilityReport = {
  gemini: {
    configured: boolean;
    model: string;
    models: string[];
    note: string;
  };
  renderer: { available: boolean; name: string; detail: string };
  ocr: { available: boolean; detail: string };
  limits: {
    maxUploadBytes: number;
    maxSlides: number;
    maxRepairs: number;
    maxDocumentChars: number;
  };
  extraction: { kind: string; label: string; supported: boolean }[];
};
