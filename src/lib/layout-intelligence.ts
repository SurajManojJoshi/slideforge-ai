/**
 * Layout intelligence — content-aware layout switching and recommendations.
 *
 * Problem this fixes: the studio's layout dropdown used to change only `slide.layout`. Most layouts
 * read a *specific* content field (`timeline`, `steps`, `cards`, `metrics`, `table`, …); when that field
 * was missing the slide rendered with a title and an empty body — in the browser and in the exported
 * PPTX — with no warning. Measured on the real builder: 7 of 9 switches from a bullets slide were blank.
 *
 * Approach (deterministic, no model calls):
 *   1. `isContentCompatible` — does the content contain what the target layout renders?
 *   2. `convertContentForLayout` — when it does not, DERIVE the missing structure from the text the slide
 *      already has. Existing fields are never removed or modified, so switching back loses nothing.
 *   3. `recommendLayouts` — rank layouts that fit the content, with a reason for each.
 *
 * Layouts that need genuinely new data (chart, diagram, org-chart, architecture, image, code, formula,
 * references) are never auto-filled with invented content; they report `needsInput` instead.
 *
 * Design reference: Presenton selects a layout per slide from the content's shape, and PPT Master reasons
 * about structure before laying out. Only those ideas informed this module; no code was copied.
 * Pure module (types plus the pure visual-layout registry), safe for both server and client bundles.
 */
import type { LayoutId, SlideContent } from "@/lib/types";
import { findYear } from "@/lib/text";
import { SCENE_SPECS, isSceneLayout, sceneCompatible, type SceneLayoutId } from "@/lib/design/visual-layouts";

export type Conversion = {
  content: SlideContent;
  /** true when a field was derived; false when the content already fits or nothing could be derived. */
  converted: boolean;
  /** Content now contains what the layout renders. */
  compatible: boolean;
  /** The user must supply data the system will not invent (chart values, dates, a quote's author…). */
  needsInput: boolean;
  notes: string[];
};

export type LayoutRecommendation = {
  layout: LayoutId;
  score: number;
  reason: string;
  /** true when the layout already has its native content (no derivation needed). */
  native: boolean;
  needsInput: boolean;
};

type Item = { title: string; detail: string; period?: string; /** title was auto-shortened; `detail` then holds the full sentence */ shortened?: boolean };

/** Renderer capacities (see pptx/build.ts). Derived structures are capped so nothing overflows. */
const CAP = { cards: 4, timeline: 5, steps: 5, metrics: 4, findings: 4, table: 6, comparison: 4, column: 4 } as const;

/** Layouts whose body needs data that cannot be honestly derived from prose. */
const DATA_LAYOUTS = new Set<LayoutId>([
  "chart",
  "diagram",
  "org-chart",
  "architecture",
  "image-focus",
  "code",
  "math",
  "references",
  // Visual layouts whose structure carries meaning that prose cannot honestly supply: a picture, who-does-what
  // lanes, the four SWOT headings, what two sets share, causes of one effect.
  "image-full",
  "swimlane",
  "swot",
  "venn",
  "fishbone",
]);

const nonEmpty = (value: unknown): boolean => (Array.isArray(value) ? value.length > 0 : Boolean(value));

/** Does the content contain what this layout actually renders? */
export function isContentCompatible(layout: LayoutId, content: SlideContent): boolean {
  if (isSceneLayout(layout)) return sceneCompatible(layout, content);
  switch (layout) {
    case "title":
    case "section":
    case "qa":
      return true;
    case "agenda":
      return nonEmpty(content.columns) || nonEmpty(content.bullets);
    case "bullets":
      return nonEmpty(content.bullets) || Boolean(content.body?.trim());
    case "two-column":
    case "problem-solution":
      return nonEmpty(content.columns);
    case "cards":
    case "product-showcase":
      return nonEmpty(content.cards);
    case "timeline":
      return nonEmpty(content.timeline);
    case "process":
      return nonEmpty(content.steps);
    case "architecture":
      return nonEmpty(content.tiers);
    case "org-chart":
      return nonEmpty(content.hierarchy);
    case "chart":
      return nonEmpty(content.chart?.data);
    case "table":
      return nonEmpty(content.table?.rows);
    case "kpi":
      return nonEmpty(content.metrics);
    case "case-study":
      return nonEmpty(content.bullets) || nonEmpty(content.metrics);
    case "quote":
      return Boolean(content.quote?.text?.trim()) || Boolean(content.body?.trim());
    case "image-focus":
      return Boolean(content.image);
    case "diagram":
      return Boolean(content.diagram);
    case "code":
      return Boolean(content.code?.content?.trim());
    case "math":
      return Boolean(content.formula?.expression?.trim());
    case "research-findings":
      return nonEmpty(content.findings);
    case "before-after":
      return Boolean(content.comparison && (content.comparison.before.length || content.comparison.after.length));
    case "conclusion":
      return nonEmpty(content.bullets) || nonEmpty(content.cards);
    case "references":
      return nonEmpty(content.references);
    default:
      return true;
  }
}

/** Human-readable description of what a layout is missing, or null when it is fine. */
export function describeLayoutGap(layout: LayoutId, content: SlideContent): string | null {
  if (isContentCompatible(layout, content)) return null;
  const needs: Partial<Record<LayoutId, string>> = {
    chart: "chart data (labels and values)",
    diagram: "a diagram",
    "org-chart": "an organisation hierarchy",
    architecture: "architecture tiers",
    "image-focus": "an image",
    code: "a code block",
    math: "a formula",
    references: "a reference list",
    timeline: "timeline entries",
    process: "process steps",
    cards: "cards",
    "product-showcase": "cards",
    table: "table rows",
    kpi: "metrics",
    "research-findings": "findings",
    "before-after": "before/after points",
    "two-column": "two columns of content",
    "problem-solution": "a problem and a response column",
    quote: "a quotation",
    bullets: "bullet points or body text",
    agenda: "agenda items",
    conclusion: "bullet points or cards",
    "case-study": "bullets or metrics",
    statement: "one statement in the body text",
    "big-number": "a metric whose value is a number",
    split: "exactly two columns",
    "image-full": "a picture",
    editorial: "a lead paragraph and at least two points",
    "icon-grid": "three to six cards or points",
    summary: "two to four takeaways",
    "step-list": "two or more steps or points",
    staircase: "three to five steps",
    cycle: "three to six steps",
    funnel: "three to five stages",
    pyramid: "three to five levels",
    hub: "three to six parts",
    mindmap: "three or more branches (columns or cards)",
    tree: "two or more branches (columns or cards)",
    venn: "two or three columns (and the shared part as body text)",
    swot: "four columns: strengths, weaknesses, opportunities and threats",
    matrix: "exactly four cards (one per quadrant)",
    fishbone: "three or more cause columns (and the effect as body text)",
    gantt: "three or more timeline entries",
    "timeline-vertical": "three or more timeline entries",
    swimlane: "two or more lanes (tiers with steps)",
    layers: "two or more layers (tiers or steps)",
    dashboard: "two or more metrics",
  };
  return `The ${layout} layout needs ${needs[layout] ?? "content it does not have"}.`;
}

// ---------------------------------------------------------------------------------------------
// Item extraction: turn whatever structure the slide currently has into a flat list of items.
// ---------------------------------------------------------------------------------------------

const clean = (text: string): string => text.replace(/\s+/g, " ").trim();
const stripEnd = (text: string): string => text.replace(/[\s.;:,–—-]+$/u, "");

/** "Label: detail" / "Label — detail" are split; otherwise long sentences get a shortened title. */
export function splitPoint(raw: string): { title: string; detail: string; shortened: boolean } {
  const text = clean(raw);
  const delimited = text.match(/^(.{2,70}?)\s*(?::|—|–|\s-\s)\s+(.+)$/u);
  if (delimited) return { title: stripEnd(delimited[1]), detail: delimited[2].trim(), shortened: false };
  const words = text.split(" ");
  if (words.length <= 7 || text.length <= 48) return { title: stripEnd(text), detail: "", shortened: false };
  const clause = text.match(/^(.{14,60}?)[,;]\s+(.+)$/u);
  // Not where the sentence carries on: "Common fractions can be positive or negative" / "and they can be proper or
  // improper." became a process step (2026-12-13). That tail is not a detail without its head.
  const continues = /^(and|or|but|nor|so|yet|which|who|whom|whose|where|when|while|whereas|although|though|because|as|that|then|they|it|this|these|he|she|we|its|their)\b/i;
  if (clause && !continues.test(clause[2])) return { title: stripEnd(clause[1]), detail: clause[2].trim(), shortened: false };
  return { title: `${words.slice(0, 5).join(" ")}…`, detail: text, shortened: true };
}

const PERIOD = /\b(?:19|20)\d{2}\b|\bQ[1-4]\b|\bH[12]\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|\b(?:day|week|month|year|phase|stage|sprint)\s*\d+\b/i;

const MONTH_YEAR = /\b(?:(january|february|march|april|may|june|july|august|september|october|november|december)\s+)?((?:1[0-9]|20)\d{2})s?\b/i;

/** A timeline whose entries mostly share one date: three "2026" findings were a scooter deck's timeline (2026-12-18). */
const SAME_DATES_NOTE = "Most entries share one date, so they are not a timeline yet — give each entry its own date.";
function repeatsDates(timeline: { period: string }[]): boolean {
  // At most one date told twice: with four findings, three of them "2026", a repair later dropped the fourth.
  return timeline.length >= 2 && new Set(timeline.map((entry) => entry.period.trim().toLowerCase())).size < Math.max(2, timeline.length - 1);
}

/** The date a point is about ("In May 2012, …" → "May 2012"), so a timeline shows real dates, never "Phase 1". */
function dateIn(text: string): string | undefined {
  const match = text.match(MONTH_YEAR);
  if (match?.[1]) return `${match[1].charAt(0).toUpperCase()}${match[1].slice(1).toLowerCase()} ${match[2]}`;
  return findYear(text)?.raw; // "1000 free charging stations" is a count, not the year 1000
}

/** Dated points in date order (a timeline reads left to right in time); undated input keeps its order. */
function chronological<T extends { title: string; detail: string; period?: string }>(items: T[]): T[] {
  const year = (item: T) => findYear(item.period ?? `${item.title} ${item.detail}`)?.year ?? NaN;
  return items.every((item) => !Number.isNaN(year(item))) ? [...items].sort((a, b) => year(a) - year(b)) : items;
}

function itemsFromContent(content: SlideContent, preferred?: keyof SlideContent): Item[] {
  const sources: Record<string, () => Item[]> = {
    steps: () => (content.steps ?? []).map((s) => ({ title: s.title, detail: s.detail ?? "" })),
    timeline: () => (content.timeline ?? []).map((t) => ({ title: t.title, detail: t.detail ?? "", period: t.period })),
    cards: () => (content.cards ?? []).map((c) => ({ title: c.title, detail: c.body ?? "" })),
    findings: () => (content.findings ?? []).map((f) => ({ title: f.finding, detail: f.evidence ?? "" })),
    metrics: () => (content.metrics ?? []).map((m) => ({ title: m.label, detail: [m.value, m.delta, m.note].filter(Boolean).join(" · ") })),
    columns: () =>
      (content.columns ?? []).flatMap((c) =>
        c.points?.length ? c.points.map((p) => ({ title: p, detail: "" })) : [{ title: c.title, detail: c.body ?? "" }],
      ),
    table: () =>
      (content.table?.rows ?? []).map((r) => ({ title: r[0] ?? "", detail: r.slice(1).filter(Boolean).join(" · ") })),
    bullets: () =>
      (content.bullets ?? []).map((b) => {
        const s = splitPoint(b);
        return { title: s.title, detail: s.detail, shortened: s.shortened };
      }),
    body: () =>
      (content.body ?? "")
        .split(/(?<=[.!?])\s+/u)
        .map((s) => clean(s))
        .filter((s) => s.length > 3)
        .map((s) => {
          const p = splitPoint(s);
          return { title: p.title, detail: p.detail, shortened: p.shortened };
        }),
  };
  const order = ["steps", "timeline", "cards", "findings", "metrics", "columns", "table", "bullets", "body"];
  const first = preferred && sources[preferred as string] ? [preferred as string] : [];
  for (const key of [...first, ...order]) {
    const items = sources[key]().filter((i) => clean(i.title).length > 0);
    if (items.length) return items;
  }
  return [];
}

const asBullet = (item: Item): string => {
  if (item.shortened) return item.detail; // the full sentence; the shortened title would only duplicate it
  const head = item.period ? `${item.period}: ${item.title}` : item.title;
  return item.detail && item.detail !== item.title ? `${head}: ${item.detail}` : head;
};

// ---------------------------------------------------------------------------------------------
// Numbers → metrics
// ---------------------------------------------------------------------------------------------

// Units: "%" and "×" stand alone; alphabetic units need a word boundary so "5 months" is not "5 m".
// The lookbehind ignores digits glued to letters ("Q3", "H2") and numbers inside larger tokens; the lookahead does the
// same on the right ("90d", "4G", "3rd"), so a label's period or a model name never becomes a headline figure.
const NUMBER = /(?<![A-Za-z\d.,])(?:[$€£₹]\s?)?\d[\d,]*(?:\.\d+)?(?:\s?(?:%|×)|\s?(?:x|k|m|bn|b|million|billion|crore|lakh)\b)?(?![A-Za-z\d])/giu;

function extractMetrics(items: Item[]): { label: string; value: string; note?: string }[] {
  const out: { label: string; value: string; note?: string }[] = [];
  for (const item of items) {
    const text = clean(`${item.title} ${item.detail}`);
    const matches = [...text.matchAll(NUMBER)].map((m) => m[0].trim());
    const pick = matches.find((m) => {
      const bare = m.replace(/[^\d]/g, "");
      const hasUnit = /[%x×$€£₹]|[a-z]/i.test(m);
      if (!hasUnit && bare.length === 4 && Number(bare) >= 1900 && Number(bare) <= 2100) return false; // a year
      return hasUnit || bare.length >= 2;
    });
    if (!pick) continue;
    const label = clean(text.replace(pick, "").replace(/[()]/g, " ")).replace(/^[\s:–—-]+|[\s:–—-]+$/gu, "");
    const short = label.split(" ").slice(0, 6).join(" ");
    out.push({ label: short || "Figure", value: pick, note: label.length > short.length ? label : undefined });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Conversion
// ---------------------------------------------------------------------------------------------

const SHORTENED_NOTE = "Some titles were shortened automatically from longer sentences (the full sentence is kept beneath) — refine them if needed.";

const halves = <T,>(list: T[]): [T[], T[]] => {
  const cut = Math.ceil(list.length / 2);
  return [list.slice(0, cut), list.slice(cut)];
};

const PRIMARY_FIELD: Partial<Record<LayoutId, keyof SlideContent>> = {
  bullets: "bullets",
  cards: "cards",
  timeline: "timeline",
  process: "steps",
  table: "table",
  kpi: "metrics",
  "research-findings": "findings",
  "before-after": "comparison",
  "two-column": "columns",
  "problem-solution": "columns",
  agenda: "bullets",
  conclusion: "bullets",
  "case-study": "bullets",
  quote: "quote",
  "product-showcase": "cards",
  statement: "body",
  editorial: "bullets",
  "big-number": "metrics",
  dashboard: "metrics",
  split: "columns",
  "icon-grid": "cards",
  summary: "cards",
  hub: "cards",
  matrix: "cards",
  "step-list": "steps",
  staircase: "steps",
  cycle: "steps",
  funnel: "steps",
  pyramid: "steps",
  layers: "steps",
  mindmap: "columns",
  tree: "columns",
  venn: "columns",
  swot: "columns",
  fishbone: "columns",
  gantt: "timeline",
  "timeline-vertical": "timeline",
};

/** Visual layouts grouped by the field a conversion derives for them. */
const STEP_SCENES = new Set<LayoutId>(["step-list", "staircase", "cycle", "funnel", "pyramid", "layers"]);
const CARD_SCENES = new Set<LayoutId>(["icon-grid", "summary", "hub", "matrix"]);
const TIMELINE_SCENES = new Set<LayoutId>(["gantt", "timeline-vertical"]);
const METRIC_SCENES = new Set<LayoutId>(["big-number", "dashboard"]);
const BRANCH_SCENES = new Set<LayoutId>(["mindmap", "tree"]);
const sceneMax = (layout: LayoutId) => (isSceneLayout(layout) ? SCENE_SPECS[layout as SceneLayoutId].max : 6);

/**
 * Returns content that the target layout can render. Only ADDS derived fields; never removes or edits
 * existing ones. `from` (the layout being left) makes extraction prefer the structure the user was
 * looking at, so a cards slide becomes a process from its cards, not from stale hidden bullets.
 */
export function convertContentForLayout(content: SlideContent, to: LayoutId, from?: LayoutId): Conversion {
  const base: Conversion = { content, converted: false, compatible: true, needsInput: false, notes: [] };
  if (isContentCompatible(to, content)) return base;

  if (DATA_LAYOUTS.has(to)) {
    return {
      ...base,
      compatible: false,
      needsInput: true,
      notes: [`${describeLayoutGap(to, content)} It is not invented automatically — add it before presenting.`],
    };
  }

  const items = itemsFromContent(content, from ? PRIMARY_FIELD[from] : undefined);
  if (!items.length) {
    return { ...base, compatible: false, needsInput: true, notes: [`${describeLayoutGap(to, content)} The slide has no text to reshape.`] };
  }

  const next: SlideContent = { ...content };
  const notes: string[] = [];
  let needsInput = false;

  switch (to) {
    case "bullets":
    case "agenda":
    case "conclusion":
    case "case-study":
      next.bullets = items.map(asBullet);
      break;
    case "cards":
    case "product-showcase": {
      const used = items.slice(0, CAP.cards);
      const shorts = used.map((i) => splitPoint(i.title));
      next.cards = used.map((i, n) => ({ title: shorts[n].title, body: i.detail || (shorts[n].shortened ? shorts[n].detail : "") }));
      // The card title is split again: a cut there ("We adapt mutual learning in…") is a shortening too, so the layout
      // director can refuse it (2026-12-13).
      if (used.some((i) => i.shortened) || shorts.some((short) => short.shortened)) notes.push(SHORTENED_NOTE);
      if (items.length > CAP.cards) notes.push(`${items.length - CAP.cards} point(s) did not fit the ${CAP.cards}-card layout and stay in the slide's other content.`);
      break;
    }
    case "timeline": {
      const used = chronological(items.slice(0, CAP.timeline));
      next.timeline = used.map((i, n) => ({ period: i.period ?? dateIn(`${i.title} ${i.detail}`) ?? `Phase ${n + 1}`, title: i.title, detail: i.detail || undefined }));
      if (used.some((i) => !i.period && !PERIOD.test(`${i.title} ${i.detail}`))) {
        needsInput = true;
        notes.push("Periods were numbered (Phase 1, 2…) because the text has no dates — replace them with real dates.");
      }
      if (repeatsDates(next.timeline)) {
        needsInput = true;
        notes.push(SAME_DATES_NOTE);
      }
      if (used.some((i) => i.shortened)) notes.push(SHORTENED_NOTE);
      if (items.length > CAP.timeline) notes.push(`${items.length - CAP.timeline} point(s) exceeded the ${CAP.timeline}-entry timeline.`);
      break;
    }
    case "process": {
      const used = items.slice(0, CAP.steps);
      next.steps = used.map((i) => ({ title: splitPoint(i.title).title, detail: i.detail || undefined }));
      if (used.some((i) => i.shortened)) notes.push(SHORTENED_NOTE);
      if (items.length > CAP.steps) notes.push(`${items.length - CAP.steps} point(s) exceeded the ${CAP.steps}-step process.`);
      break;
    }
    case "kpi": {
      const metrics = extractMetrics(items).slice(0, CAP.metrics);
      if (!metrics.length) {
        return { ...base, compatible: false, needsInput: true, notes: ["No figures were found in this slide, so no metrics were created. Add the numbers you want to highlight."] };
      }
      next.metrics = metrics.map((m) => ({ label: m.label, value: m.value, note: m.note, origin: "source" as const }));
      notes.push("Metrics were read from numbers already written on the slide — check each label.");
      // Points without a figure have no place on a metrics slide: say so, so the director never picks it for them. Four
      // points on generative AI became one "70%" box and the other three were lost (2026-12-11).
      if (items.length > metrics.length) notes.push(`${items.length - metrics.length} point(s) without a figure did not fit the metrics.`);
      break;
    }
    case "table": {
      const rows = items.slice(0, CAP.table);
      const hasPeriod = rows.some((r) => r.period);
      const hasDetail = rows.some((r) => r.detail);
      if (hasPeriod) {
        next.table = { headers: ["When", "Item", "Detail"], rows: rows.map((r) => [r.period ?? "", r.title, r.detail]) };
      } else if (hasDetail) {
        next.table = { headers: ["Item", "Detail"], rows: rows.map((r) => [r.title, r.detail]) };
      } else {
        next.table = { headers: ["Item"], rows: rows.map((r) => [r.title]) };
      }
      // Like the other conversions: a cut copy of a sentence beside the sentence is not an "Item" (2026-12-11).
      if (rows.some((r) => r.shortened)) notes.push(SHORTENED_NOTE);
      if (items.length > CAP.table) notes.push(`${items.length - CAP.table} row(s) exceeded the ${CAP.table}-row table.`);
      break;
    }
    case "two-column": {
      if (content.body?.trim() && content.bullets?.length) {
        next.columns = [
          { title: "Overview", body: content.body },
          { title: "Key points", points: content.bullets.slice(0, CAP.column) },
        ];
      } else {
        const [left, right] = halves(items.slice(0, CAP.column * 2));
        next.columns = [
          { title: "First group", points: left.map(asBullet) },
          ...(right.length ? [{ title: "Second group", points: right.map(asBullet) }] : []),
        ];
        needsInput = true;
        notes.push("Column headings are generic — rename them to describe each group.");
      }
      break;
    }
    case "problem-solution": {
      const [left, right] = halves(items.slice(0, CAP.column * 2));
      next.columns = [
        { title: "The problem", points: left.map(asBullet) },
        { title: "The response", points: (right.length ? right : left).map(asBullet) },
      ];
      needsInput = true;
      notes.push("Items were split in half between problem and response — check that each side is in the right column.");
      break;
    }
    case "before-after": {
      const [left, right] = halves(items.slice(0, CAP.comparison * 2));
      next.comparison = { beforeLabel: "Before", afterLabel: "After", before: left.map(asBullet), after: right.map(asBullet) };
      needsInput = true;
      notes.push("Items were split in half between Before and After — check the order.");
      break;
    }
    case "research-findings": {
      if (items.slice(0, CAP.findings).some((i) => i.shortened)) notes.push(SHORTENED_NOTE);
      next.findings = items.slice(0, CAP.findings).map((i) => ({ finding: splitPoint(i.title).title, evidence: i.detail || undefined }));
      notes.push("No confidence levels were assigned — add them where you can support them.");
      break;
    }
    case "quote": {
      const text = clean(content.body ?? "") || items[0].title;
      next.quote = { text: stripEnd(text) };
      needsInput = true;
      notes.push("Add who said it — a quotation without an attribution is weak evidence.");
      break;
    }
    // ── Visual layouts ──────────────────────────────────────────────────────────────────────────
    case "statement": {
      const quoted = clean(content.quote?.text ?? "");
      if (!quoted) {
        return { ...base, compatible: false, needsInput: true, notes: ["A statement slide needs one sentence in the body text — write the idea the slide should land."] };
      }
      next.body = quoted;
      break;
    }
    case "editorial": {
      if (!content.body?.trim()) {
        return { ...base, compatible: false, needsInput: true, notes: ["The editorial layout leads with a paragraph — add body text first."] };
      }
      next.bullets = items.slice(0, sceneMax(to)).map(asBullet);
      break;
    }
    case "split": {
      const [left, right] = halves(items.slice(0, CAP.column * 2));
      next.columns = [
        { title: "First side", points: left.map(asBullet) },
        { title: "Second side", points: (right.length ? right : left).map(asBullet) },
      ];
      needsInput = true;
      notes.push("Items were split in half between the two sides — rename the headings and check each side.");
      break;
    }
    default: {
      if (STEP_SCENES.has(to)) {
        const used = items.slice(0, sceneMax(to));
        next.steps = used.map((i) => ({ title: splitPoint(i.title).title, detail: i.detail || undefined }));
        if (used.some((i) => i.shortened)) notes.push(SHORTENED_NOTE);
        if (items.length > used.length) notes.push(`${items.length - used.length} point(s) did not fit and stay in the slide's other content.`);
        break;
      }
      if (CARD_SCENES.has(to)) {
        if (to === "matrix" && items.length !== 4) {
          return { ...base, compatible: false, needsInput: true, notes: ["A quadrant matrix needs exactly four items, one per quadrant."] };
        }
        const used = items.slice(0, sceneMax(to));
        next.cards = used.map((i) => {
          const short = splitPoint(i.title);
          return { title: short.title, body: i.detail || (short.shortened ? short.detail : "") };
        });
        if (to === "matrix") {
          needsInput = true;
          notes.push("Name the two axes and check that each item sits in the right quadrant.");
        }
        if (used.some((i) => i.shortened)) notes.push(SHORTENED_NOTE);
        if (items.length > used.length) notes.push(`${items.length - used.length} point(s) did not fit and stay in the slide's other content.`);
        break;
      }
      if (TIMELINE_SCENES.has(to)) {
        const used = chronological(items.slice(0, sceneMax(to)));
        next.timeline = used.map((i, n) => ({ period: i.period ?? dateIn(`${i.title} ${i.detail}`) ?? `Phase ${n + 1}`, title: i.title, detail: i.detail || undefined }));
        if (used.some((i) => !i.period && !PERIOD.test(`${i.title} ${i.detail}`))) {
          needsInput = true;
          notes.push("Periods were numbered (Phase 1, 2…) because the text has no dates — replace them with real dates.");
        }
        if (repeatsDates(next.timeline)) {
          needsInput = true;
          notes.push(SAME_DATES_NOTE);
        }
        if (used.some((i) => i.shortened)) notes.push(SHORTENED_NOTE);
        break;
      }
      if (METRIC_SCENES.has(to)) {
        const metrics = extractMetrics(items).slice(0, sceneMax(to));
        if (!metrics.length) {
          return { ...base, compatible: false, needsInput: true, notes: ["No figures were found in this slide, so no metrics were created. Add the numbers you want to highlight."] };
        }
        next.metrics = metrics.map((m) => ({ label: m.label, value: m.value, note: m.note, origin: "source" as const }));
        notes.push("Metrics were read from numbers already written on the slide — check each label.");
        const unread = Math.min(items.length, sceneMax(to)) - metrics.length;
        if (unread > 0) notes.push(`${unread} point(s) have no figure and did not fit as metrics — add their numbers or keep the original layout.`);
        break;
      }
      if (BRANCH_SCENES.has(to)) {
        const used = items.slice(0, sceneMax(to));
        next.columns = used.map((i) => {
          const short = splitPoint(i.title);
          const detail = i.detail || (short.shortened ? short.detail : "");
          return { title: short.title, points: detail ? [detail] : [] };
        });
        if (used.some((i) => i.shortened)) notes.push(SHORTENED_NOTE);
        break;
      }
      return { ...base, compatible: false, needsInput: true, notes: [describeLayoutGap(to, content) ?? "Content does not fit this layout."] };
    }
  }

  return {
    content: next,
    converted: true,
    compatible: isContentCompatible(to, next),
    needsInput,
    notes,
  };
}

// ---------------------------------------------------------------------------------------------
// Recommendations
// ---------------------------------------------------------------------------------------------

const SEQUENCE = /\b(first|then|next|finally|step|stage|phase|after that|before)\b|^\s*\d+[.)]\s/i;
const PROBLEM = /\b(problem|issue|risk|challenge|pain|gap|today|currently|cost of|failing|broken)\b/i;
const RESPONSE = /\b(solution|fix|response|plan|approach|propose|recommend|address|resolve|introduce)\b/i;
const BEFORE = /\b(before|today|current|currently|legacy|old|from)\b/i;
const AFTER = /\b(after|future|target|new|will|to be|to)\b/i;
const EVIDENCE = /\b(study|survey|data|evidence|found|research|report|according|percent|%)\b/i;
const CYCLE = /\b(cycle|cyclical|loop|repeat|repeats|again|recur|continuous|iterat\w*|feedback)\b/i;
const FUNNEL = /\b(funnel|filter\w*|narrow\w*|shortlist\w*|qualif\w*|conver(t|sion)\w*|pipeline|leads?)\b/i;
const LEVELS = /\b(foundation|base|basic|level|levels|hierarch\w*|pyramid|peak|top|bottom|needs)\b/i;
const PLAN = /\b(plan|planned|pilot|rollout|roll out|launch|phase|milestone|deliver\w*|roadmap|target|by (?:q[1-4]|end))\b/i;
const OVERLAP = /\b(both|shared|common|overlap\w*|intersection|in common|together)\b/i;
const SWOT = /strength[\s\S]*weakness[\s\S]*opportunit[\s\S]*threat/i;
const CAUSE = /\b(cause[sd]?|root|why|because|leads? to|drivers?|factors?|contribut\w*)\b/i;

/** Ranks layouts that suit this content. `native` means no derivation is needed. */
export function recommendLayouts(content: SlideContent, current?: LayoutId, limit = 4): LayoutRecommendation[] {
  const items = itemsFromContent(content, current ? PRIMARY_FIELD[current] : undefined);
  const n = items.length;
  const text = items.map((i) => `${i.title} ${i.detail}`).join(" ");
  // A figure with a short label, not a whole sentence with a hole where its figure was: "Vespa is bringing its
  // Elettrica to" was a metric's label on a costs slide (2026-12-19).
  const numeric = extractMetrics(items).filter((metric) => !metric.note).length;
  const periods = items.filter((i) => i.period || PERIOD.test(`${i.title} ${i.detail}`)).length;
  const sequential = items.filter((i) => SEQUENCE.test(`${i.title} ${i.detail}`)).length;
  const detailed = items.filter((i) => i.detail).length;

  const raw: { layout: LayoutId; score: number; reason: string }[] = [];
  const add = (layout: LayoutId, score: number, reason: string) => raw.push({ layout, score, reason });

  if (n >= 2 && n <= 4) add("cards", detailed >= n / 2 ? 82 : 66, `${n} distinct points read well as cards`);
  if (n >= 3 && n <= 5) add("process", sequential >= 2 ? 84 : 58, sequential >= 2 ? "The wording describes an ordered sequence" : `${n} points can be shown as steps`);
  // Dates that differ: three findings all dated "2026" became a timeline with one period three times (2026-12-18).
  // "Q1 2026" and "Q2 2026" differ; so do "Phase 1" and "Phase 2". Not PERIOD's month words: "market" reads as "mar".
  const periodOf = (text: string) => {
    const key = `${text.match(/\b(?:Q[1-4]|H[12]|(?:day|week|month|year|phase|stage|sprint)\s*\d+)\b/i)?.[0].toLowerCase() ?? ""}|${dateIn(text) ?? ""}`;
    return key === "|" ? undefined : key;
  };
  const distinct = new Set(items.map((i) => i.period ?? periodOf(`${i.title} ${i.detail}`)).filter(Boolean)).size;
  const dated = periods >= Math.ceil(n / 2) && distinct >= Math.max(2, periods - 1);
  if (n >= 3) add("timeline", dated ? 90 : 34, dated ? "Most points carry dates or periods" : "Would need real dates added");
  if (numeric >= 2) add("kpi", 86, `${numeric} figures can be highlighted as metrics`);
  else if (numeric === 1) add("kpi", 42, "One figure can be highlighted");
  if (n >= 3 && n <= 6 && detailed >= n - 1) add("table", 74, "Each point is a label plus a detail, which suits a table");
  if (n >= 4) add("two-column", content.body && content.bullets?.length ? 70 : 52, "Enough points to balance across two columns");
  if (PROBLEM.test(text) && RESPONSE.test(text) && n >= 2) add("problem-solution", 84, "The text contrasts a problem with a response");
  if (BEFORE.test(text) && AFTER.test(text) && n >= 2) add("before-after", 72, "The text contrasts a current and a future state");
  if (EVIDENCE.test(text) && detailed >= 2) add("research-findings", 70, "Claims are paired with supporting evidence");
  if (n === 1 && items[0].title.length <= 220) add("quote", 60, "A single statement can stand alone as a quotation");
  if (n >= 2) add("bullets", 50, "A plain list is always readable");

  // Visual layouts. Scores sit below the classic matches above, so a clear sequence still means "process", figures
  // "kpi" and dates "timeline"; the visual alternatives follow right behind with a reason.
  const columns = (content.columns ?? []).filter((column) => column.title?.trim()).length;
  const tiers = (content.tiers ?? []).filter((tier) => tier.label?.trim()).length;
  // A loop needs more than one passing mention of "feedback": the title says so, or several points do.
  const loopy = CYCLE.test(content.title ?? "") || items.filter((i) => CYCLE.test(`${i.title} ${i.detail}`)).length >= 2;
  const causal = CAUSE.test(content.title ?? "") || items.filter((i) => CAUSE.test(`${i.title} ${i.detail}`)).length >= 2;
  if (n >= 3 && n <= 6 && loopy) add("cycle", 80, "The points describe a loop that repeats");
  if (n >= 3 && n <= 5 && FUNNEL.test(text)) add("funnel", 78, "Each stage narrows the one before it");
  if (n >= 3 && n <= 5 && LEVELS.test(text)) add("pyramid", 74, "The points build from a foundation to a peak");
  if (n >= 3 && n <= 5 && sequential >= 2) add("staircase", 62, "Each step builds on the last");
  if (n >= 2 && n <= 6) add("step-list", sequential >= 2 ? 64 : 48, "Numbered steps read in order");
  if (n >= 3 && n <= 6) add("icon-grid", detailed >= n / 2 ? 68 : 56, `${n} parallel ideas, each with an icon`);
  // The hub's side columns are ~230 px wide: full sentences there shrank to 9 pt beside empty space (rendered check,
  // 2026-12-13). It is for short parts, not for explanations.
  if (n >= 3 && n <= 6 && detailed >= n / 2 && items.every((item) => item.detail.split(/\s+/).length <= 14)) add("hub", 54, "Parts arranged around one central idea");
  if (n >= 2 && n <= 4) add("summary", 52, "A few takeaways in large numbered panels");
  if (numeric === 1) add("big-number", 80, "One figure can carry the whole slide");
  else if (numeric >= 2) add("big-number", 64, "Lead with the strongest figure");
  if (numeric >= 3) add("dashboard", 72, `${numeric} figures as dashboard tiles`);
  if (n >= 3 && dated) add("timeline-vertical", 80, "Dated points told top to bottom");
  if (n >= 3 && n <= 6 && dated && PLAN.test(text)) add("gantt", 76, "Planned phases laid out against time");
  if (content.body?.trim() && n <= 3) add("statement", 62, "One idea given the whole slide");
  if (content.body?.trim() && (content.bullets?.length ?? 0) >= 2) add("editorial", 58, "A lead paragraph with numbered notes");
  if (columns === 2) add("split", 76, "Two sides contrasted at full height");
  if (columns >= 3) add("mindmap", 72, `${columns} themes branching from one topic`);
  if (columns >= 2) add("tree", 66, "Branches classify the topic");
  if ((columns === 2 || columns === 3) && OVERLAP.test(`${text} ${content.body ?? ""}`)) add("venn", 74, "The groups share common ground");
  if (columns === 4 && SWOT.test((content.columns ?? []).map((column) => column.title).join(" "))) add("swot", 95, "Strengths, weaknesses, opportunities and threats");
  if (columns >= 3 && causal) add("fishbone", 80, "Several causes lead to one effect");
  if (tiers >= 2) add("layers", 74, "Tiers stacked as layers");
  if (tiers >= 2) add("swimlane", 64, "Each tier as a lane of steps");

  const ranked = raw
    .filter((r) => r.layout !== current)
    .map((r) => {
      const native = isContentCompatible(r.layout, content);
      const conv = native ? null : convertContentForLayout(content, r.layout, current);
      return { r, native, conv };
    })
    .filter((entry) => entry.native || (entry.conv && entry.conv.compatible))
    .map(({ r, native, conv }) => ({
      layout: r.layout,
      reason: r.reason,
      native,
      needsInput: Boolean(conv?.needsInput),
      score: Math.max(0, Math.min(100, r.score + (native ? 10 : 0) - (conv?.needsInput ? 12 : 0))),
    }))
    .sort((a, b) => b.score - a.score);

  // One entry per layout, strongest first.
  const seen = new Set<LayoutId>();
  return ranked.filter((r) => (seen.has(r.layout) ? false : (seen.add(r.layout), true))).slice(0, limit);
}
