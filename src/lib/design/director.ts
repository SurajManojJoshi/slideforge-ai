/**
 * Layout director — content-aware art direction for a whole deck.
 *
 * The generators plan each beat with one fixed layout, so two decks with different words used to look like the same
 * template. The director re-decides every slide's layout from three signals and then arranges the deck as a whole:
 *
 *   1. intent cues — what the slide is FOR, read from its beat key, title and eyebrow (a definition, a history,
 *      types, how it works, architecture, advantages, a comparison, statistics, a roadmap, a conclusion…);
 *   2. content shape — what the slide CONTAINS (ordered steps, dated entries, figures, columns, tiers), scored by
 *      the same recommender the studio uses (layout-intelligence);
 *   3. the deck — a beam search over all slides that never puts the same layout on two consecutive slides, avoids
 *      neighbouring layouts of the same family, spreads layouts across the deck and alternates text-heavy slides
 *      with visual ones.
 *
 * Guarantees: a slide only moves to a layout that renders its content natively, or after a conversion that
 * invents nothing (no generic headings, no numbered placeholder dates, no shortened titles, nothing dropped);
 * visual layouts must also fit without overflowing or shrinking text below 9.5 pt. Structural slides (title,
 * agenda, section, references, Q&A) and slides with special data (quote, chart, diagram, code, formula, case
 * study…) keep their layout. Deterministic: the same deck always gets the same design; a different deck title
 * rotates near-equal choices, so decks do not all look alike.
 *
 * Pure module (no React, no pptxgenjs): runs in the pipeline, in tests and in the browser.
 */
import type { LayoutId, SlideContent, SlideDraft, ThemeTokens } from "@/lib/types";
import { convertContentForLayout, isContentCompatible, recommendLayouts } from "@/lib/layout-intelligence";
import { SCENE_SPECS, buildScene, hasSlideImage, isSceneLayout, sceneFits, sceneHides, sceneQuality } from "@/lib/design/visual-layouts";
import { getTheme } from "@/lib/themes";
import { hashString } from "@/lib/text";

/** Layouts whose slide keeps its layout: structure, or data that only that layout presents honestly. */
// A tree or fishbone is only planned from a source section that lists types or causes: that is the point of the slide.
const FIXED = new Set<LayoutId>(["title", "agenda", "section", "references", "qa", "quote", "chart", "diagram", "org-chart", "code", "math", "case-study", "image-focus", "product-showcase", "tree", "fishbone"]);

/** Layouts the director may move a slide into (others are only kept, never chosen). */
const TARGETS: LayoutId[] = [
  "bullets",
  "two-column",
  "cards",
  "timeline",
  "process",
  "architecture",
  "table",
  "kpi",
  "before-after",
  "problem-solution",
  "research-findings",
  "conclusion",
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
];

/** Layouts with a specific narrative frame only move to layouts that keep that frame. */
const NARROW: Partial<Record<LayoutId, LayoutId[]>> = {
  "problem-solution": ["problem-solution", "split"],
  "before-after": ["before-after", "split"],
  timeline: ["timeline", "timeline-vertical", "gantt"],
  kpi: ["kpi", "big-number", "dashboard"],
  table: ["table", "swot", "matrix"],
};

/** Layouts that read as the same visual idea; two of a family in a row feel repetitive even when the ids differ. */
const FAMILY: Partial<Record<LayoutId, string>> = {
  bullets: "list",
  editorial: "list",
  "step-list": "list",
  conclusion: "list",
  cards: "grid",
  "icon-grid": "grid",
  summary: "grid",
  "product-showcase": "grid",
  process: "flow",
  staircase: "flow",
  cycle: "flow",
  timeline: "time",
  "timeline-vertical": "time",
  gantt: "time",
  kpi: "figures",
  "big-number": "figures",
  dashboard: "figures",
  chart: "figures",
  "two-column": "columns",
  split: "columns",
  "problem-solution": "columns",
  "before-after": "columns",
  venn: "columns",
  mindmap: "branch",
  tree: "branch",
  hub: "branch",
  "org-chart": "branch",
  architecture: "stack",
  layers: "stack",
  swimlane: "stack",
  pyramid: "stack",
  funnel: "stack",
  table: "matrix",
  swot: "matrix",
  matrix: "matrix",
  "research-findings": "matrix",
};

/**
 * Layouts that SAY something about the content (overlap, causes, narrowing, levels, a loop, a classification, lanes,
 * progression). They are chosen only when the slide's intent or a strong content signal calls for them — never just
 * for variety ("never force a diagram when a simple layout works better").
 */
const SEMANTIC = new Set<LayoutId>(["venn", "swot", "fishbone", "matrix", "funnel", "pyramid", "cycle", "tree", "mindmap", "gantt", "swimlane", "layers", "staircase"]);

/** Layouts that draw the slide's picture. */
const SHOWS_IMAGE = new Set<LayoutId>(["bullets", "statement", "image-full", "image-focus"]);

/** Bold, full-height compositions: memorable once, repetitive twice. */
const SIGNATURE = new Set<LayoutId>(["split", "image-full", "statement", "big-number", "summary", "editorial"]);

/** Text-dense layouts: two in a row read as a document, not a presentation. */
const TEXT_HEAVY = new Set<LayoutId>(["bullets", "editorial", "two-column", "table", "research-findings", "conclusion", "problem-solution", "before-after"]);

/** Intent cues: what a slide is for → the layouts that express it best (weights add up per slide). */
const CUES: { pattern: RegExp; prefer: Partial<Record<LayoutId, number>> }[] = [
  { pattern: /\b(definition|define[sd]?|what (?:is|are)|meaning|in a nutshell|explain(?:ed)? simply)\b/i, prefer: { statement: 42, editorial: 14, "big-number": 0 } },
  { pattern: /\b(why it matters|why now|context|background|landscape|today|current state|the problem|problem)\b/i, prefer: { editorial: 24, statement: 18, "big-number": 16, "icon-grid": 8 } },
  { pattern: /\b(key ideas?|levers?|pillars?|principles?|concepts?|components?|elements?|building blocks)\b/i, prefer: { "icon-grid": 30, hub: 22, mindmap: 14, cards: 10 } },
  { pattern: /\b(types?|kinds?|categor(?:y|ies)|classification|taxonomy|families|forms of|varieties)\b/i, prefer: { tree: 42, mindmap: 26, "icon-grid": 14 } },
  { pattern: /\b(how (?:it|they|this) works?|how to|process|workflow|method|procedure|activity|steps?|mechanism|pipeline)\b/i, prefer: { process: 20, "step-list": 22, cycle: 12, staircase: 14, swimlane: 16, funnel: 8 } },
  { pattern: /\b(cycle|loop|life ?cycle|iterat\w*|feedback|continuous)\b/i, prefer: { cycle: 44 } },
  { pattern: /\b(funnel|conversion|stages? of|filter\w*|shortlist\w*|narrowing)\b/i, prefer: { funnel: 42 } },
  { pattern: /\b(hierarchy of|levels? of|foundation|maturity|pyramid|needs)\b/i, prefer: { pyramid: 34, staircase: 24 } },
  { pattern: /\b(history|milestones?|origins?|evolution|timeline|over the years|journey so far|chronolog\w*)\b/i, prefer: { "timeline-vertical": 36, timeline: 26 } },
  // Not "future" or "outlook": "Conclusion and future work" is a list of findings, not phases on a staircase.
  { pattern: /\b(roadmap|plan|go-to-market|lesson plan|next steps?|phases?|rollout|schedule|what'?s next)\b/i, prefer: { gantt: 34, timeline: 22, staircase: 18, "timeline-vertical": 10 } },
  { pattern: /\b(architecture|stack|layers?|operating model|system design|structure|tiers?|platform)\b/i, prefer: { layers: 34, architecture: 26, swimlane: 14, hub: 8 } },
  { pattern: /\b(examples?|use cases?|applications?|in practice|real world|where it is used)\b/i, prefer: { "icon-grid": 24, cards: 18, hub: 14, mindmap: 8 } },
  { pattern: /\b(benefits?|advantages?|strengths?|value|why (?:teams|people|customers) (?:adopt|choose)|wins?)\b/i, prefer: { "icon-grid": 34, cards: 14, hub: 10 } },
  { pattern: /\b(challenges?|risks?|barriers?|limitations?|misconceptions?|pitfalls?|obstacles?|concerns?)\b/i, prefer: { "icon-grid": 18, editorial: 14, fishbone: 12, "step-list": 8 } },
  { pattern: /\b(causes?|root cause|why .{0,30}fail\w*|drivers?|contributing factors?)\b/i, prefer: { fishbone: 44 } },
  { pattern: /\b(vs\.?|versus|compar\w*|trade-?offs?|pros|cons|benefits (?:vs|and) challenges|either|alternatives?|options?)\b/i, prefer: { split: 40, "two-column": 20, venn: 10, table: 10 } },
  { pattern: /\b(overlap|common ground|intersection|shared|in common|where .{0,20}meet)\b/i, prefer: { venn: 44 } },
  { pattern: /\bswot\b|strengths?.{0,40}weakness/i, prefer: { swot: 60 } },
  { pattern: /\b(prioriti[sz]\w*|positioning|quadrant|2x2|impact (?:and|vs) effort)\b/i, prefer: { matrix: 44 } },
  { pattern: /\b(data|statistics?|figures?|numbers?|kpis?|metrics?|market|traction|results?|by the numbers|scale of|impact)\b/i, prefer: { "big-number": 26, dashboard: 30, kpi: 18 } },
  { pattern: /\b(takeaways?|conclusion|summary|recap|key points|remember|in short|wrap-?up)\b/i, prefer: { summary: 42, conclusion: 18 } },
  { pattern: /\b(objectives?|goals?|learning outcomes?|aims?|you will)\b/i, prefer: { "step-list": 22, "icon-grid": 16, summary: 12 } },
  { pattern: /\b(tips?|guidance|best practices?|dos and don'?ts)\b/i, prefer: { "icon-grid": 22, editorial: 14, "step-list": 12 } },
  { pattern: /\b(questions?|explore|think about|discussion prompts?)\b/i, prefer: { "icon-grid": 18, cards: 14 } },
  { pattern: /\b(connections?|relationships?|related|links?|ecosystem|around)\b/i, prefer: { hub: 36, mindmap: 26 } },
  { pattern: /\b(solution|response|our approach|what we propose|business model|offer)\b/i, prefer: { "icon-grid": 22, hub: 16, cards: 12 } },
  { pattern: /\b(who does what|roles?|responsibilit\w*|hand-?offs?|across teams)\b/i, prefer: { swimlane: 36 } },
  { pattern: /\b(overview|map(?:ping)?|landscape|big picture|at a glance)\b/i, prefer: { mindmap: 30, hub: 18 } },
];

export type DirectorChange = { index: number; from: LayoutId; to: LayoutId; reason: string; derived: boolean };

export type DirectorResult = {
  slides: SlideDraft[];
  changes: DirectorChange[];
  /** Distinct layouts before and after. */
  before: number;
  after: number;
  /** Consecutive slides sharing a layout, after direction (0 unless a slide had no alternative). */
  repeats: number;
};

type Candidate = { layout: LayoutId; content: SlideContent; score: number; derived: boolean; reason: string };

const SHORTENED = /shortened automatically/i;
const DROPPED = /did not fit|exceeded/i;

function cueScores(slide: SlideDraft): { scores: Map<LayoutId, number>; reasons: Map<LayoutId, string> } {
  const scores = new Map<LayoutId, number>();
  const reasons = new Map<LayoutId, string>();
  const intent = [slide.key?.replace(/-/g, " "), slide.title, slide.eyebrow ?? slide.content.eyebrow, slide.purpose].filter(Boolean).join(" · ");
  for (const cue of CUES) {
    const match = intent.match(cue.pattern);
    if (!match) continue;
    for (const [layout, weight] of Object.entries(cue.prefer) as [LayoutId, number][]) {
      scores.set(layout, (scores.get(layout) ?? 0) + weight);
      if (weight > 0 && !reasons.has(layout)) reasons.set(layout, `“${match[0].trim()}” suits a ${layout.replace(/-/g, " ")} layout`);
    }
  }
  return { scores, reasons };
}

/** Visual layouts must fit their content without overflow or text squeezed below 9.5 pt. */
function sceneFitsWell(layout: LayoutId, slide: SlideDraft, content: SlideContent, theme: ThemeTokens): boolean {
  if (!isSceneLayout(layout)) return true;
  if (!sceneFits(layout, content) || sceneHides(layout, content)) return false;
  if (layout === "image-full" && !hasSlideImage(content)) return false;
  // Number-led layouts only for real figures: "Baseline to set" or "Tracked" are not headline numbers.
  if ((layout === "big-number" || layout === "dashboard") && (content.metrics ?? []).some((metric) => !/\d/.test(metric.value ?? ""))) return false;
  const scene = buildScene({ layout, title: slide.title, eyebrow: slide.eyebrow ?? content.eyebrow, content, theme, chrome: false });
  if (!scene) return false;
  const quality = sceneQuality(scene);
  return quality.overflow === 0 && quality.minSize >= 9.5;
}

function candidatesFor(slide: SlideDraft, index: number, options: { theme: ThemeTokens; faithful: boolean; pinned: boolean; salt: string }): Candidate[] {
  const own = slide.layout;
  if (options.pinned || FIXED.has(own)) return [{ layout: own, content: slide.content, score: 0, derived: false, reason: "kept" }];
  const { scores: cues, reasons } = cueScores(slide);
  const shape = new Map(recommendLayouts(slide.content, undefined, 40).map((rec) => [rec.layout, rec]));
  const out: Candidate[] = [];
  // A framed contrast (problem → response, before → after) may become a split screen, never a plain two-column list.
  const pool = NARROW[own] ?? (TARGETS.includes(own) ? TARGETS : [own, ...TARGETS]);
  for (const layout of pool) {
    // A slide with a picture (a paper's method diagram) only moves to a layout that shows it.
    if (hasSlideImage(slide.content) && layout !== own && !SHOWS_IMAGE.has(layout)) continue;
    let content = slide.content;
    let derived = false;
    if (!isContentCompatible(layout, content)) {
      if (options.faithful) continue;
      const conversion = convertContentForLayout(content, layout, own);
      if (!conversion.compatible || conversion.needsInput || conversion.notes.some((note) => SHORTENED.test(note) || DROPPED.test(note))) continue;
      content = conversion.content;
      derived = true;
    }
    const rec = shape.get(layout);
    const cue = cues.get(layout) ?? 0;
    // The recommender adds +10 for native content; the gate looks at the content signal alone.
    const signal = rec ? rec.score - (rec.native ? 10 : 0) + (rec.needsInput ? 12 : 0) : 0;
    if (SEMANTIC.has(layout) && layout !== own && cue <= 0 && signal < 80) continue;
    if (!sceneFitsWell(layout, slide, content, options.theme)) continue;
    // Near-equal options rotate with the deck (stable for one deck, different across decks).
    const jitter = (parseInt(hashString(`${options.salt}|${index}|${layout}`), 36) % 11) - 5;
    const score =
      cue +
      (rec ? rec.score * 0.5 : 18) +
      (layout === own ? (options.faithful ? 30 : 12) : 0) +
      (derived ? -8 : 6) +
      (isSceneLayout(layout) ? 4 : 0) +
      jitter;
    const reason = layout === own ? "kept the planned layout" : reasons.get(layout) ?? rec?.reason ?? "fits the content";
    out.push({ layout, content, score, derived, reason });
  }
  if (!out.some((candidate) => candidate.layout === own)) out.push({ layout: own, content: slide.content, score: -40, derived: false, reason: "kept" });
  return out.sort((a, b) => b.score - a.score || a.layout.localeCompare(b.layout)).slice(0, 12);
}

type Beam = { score: number; picks: number[]; counts: Map<LayoutId, number> };

/**
 * Re-decides layouts for a whole deck. `pinned[i]` keeps slide i as it is (user-authored slides, slides outside a
 * targeted regeneration); `faithful` (rebuilt files) only allows layouts that render the existing content as is.
 */
export function directDeck(
  slides: SlideDraft[],
  options: { theme?: ThemeTokens; faithful?: boolean; pinned?: boolean[]; salt?: string } = {},
): DirectorResult {
  const theme = options.theme ?? getTheme("minimal-light");
  const salt = options.salt ?? slides[0]?.title ?? "";
  const pools = slides.map((slide, index) => candidatesFor(slide, index, { theme, faithful: Boolean(options.faithful), pinned: Boolean(options.pinned?.[index]), salt }));

  let beams: Beam[] = [{ score: 0, picks: [], counts: new Map() }];
  const WIDTH = 40;
  for (let i = 0; i < slides.length; i += 1) {
    const next: Beam[] = [];
    for (const beam of beams) {
      const prev = i > 0 ? pools[i - 1][beam.picks[i - 1]].layout : null;
      const prev2 = i > 1 ? pools[i - 2][beam.picks[i - 2]].layout : null;
      const prev3 = i > 2 ? pools[i - 3][beam.picks[i - 3]].layout : null;
      pools[i].forEach((candidate, pick) => {
        const layout = candidate.layout;
        let score = beam.score + candidate.score;
        if (prev && layout === prev) score -= 1000;
        if (prev && FAMILY[layout] && FAMILY[layout] === FAMILY[prev]) score -= 30;
        if (prev2 && layout === prev2) score -= 22;
        if (prev3 && layout === prev3) score -= 10;
        const used = beam.counts.get(layout) ?? 0;
        if (!FIXED.has(layout)) score -= used * (SIGNATURE.has(layout) ? 44 : 24);
        if (prev && TEXT_HEAVY.has(layout) && TEXT_HEAVY.has(prev)) score -= 14;
        const counts = new Map(beam.counts);
        counts.set(layout, used + 1);
        next.push({ score, picks: [...beam.picks, pick], counts });
      });
    }
    next.sort((a, b) => b.score - a.score || a.picks.join(",").localeCompare(b.picks.join(",")));
    beams = next.slice(0, WIDTH);
  }

  const best = beams[0];
  const changes: DirectorChange[] = [];
  const directed = slides.map((slide, index) => {
    const pick = pools[index][best.picks[index]];
    if (pick.layout === slide.layout) return slide;
    changes.push({ index, from: slide.layout, to: pick.layout, reason: pick.reason, derived: pick.derived });
    return { ...slide, layout: pick.layout, content: pick.content };
  });
  let repeats = 0;
  for (let i = 1; i < directed.length; i += 1) if (directed[i].layout === directed[i - 1].layout) repeats += 1;
  return {
    slides: directed,
    changes,
    before: new Set(slides.map((slide) => slide.layout)).size,
    after: new Set(directed.map((slide) => slide.layout)).size,
    repeats,
  };
}

/** Labels for messages: "cycle", "big number", … */
export const layoutLabel = (layout: LayoutId) => (isSceneLayout(layout) ? SCENE_SPECS[layout].label.toLowerCase() : layout.replace(/-/g, " "));
